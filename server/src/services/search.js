import searchTextMod from '../search-text';
import { SEARCH_CHUNK_UID } from '../search-content-types';

const { cosine } = searchTextMod;
const CHUNK_UID = SEARCH_CHUNK_UID;

class SearchError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function parseDate(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

async function fetchCandidates(strapi, filters) {
  const where = {};
  if (Array.isArray(filters.uids) && filters.uids.length) {
    where.entryUid = { $in: filters.uids };
  }
  if (filters.locale) where.entryLocale = filters.locale;
  if (filters.embeddingModel) where.embeddingModel = filters.embeddingModel;
  if (filters.from || filters.to) {
    where.entryPublishedAt = {};
    if (filters.from) where.entryPublishedAt.$gte = filters.from;
    if (filters.to) where.entryPublishedAt.$lte = filters.to;
  }
  return strapi.db.query(CHUNK_UID).findMany({
    where,
    orderBy: { chunkIndex: 'asc' },
    limit: filters.maxCandidates || 5000,
  });
}

function rankChunks(chunks, queryVector, threshold) {
  const scored = [];
  for (const row of chunks) {
    const score = cosine(row.embedding, queryVector);
    if (score >= threshold) {
      scored.push({ row, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

function pickBestPerDocument(scored) {
  const map = new Map();
  for (const { row, score } of scored) {
    const key = `${row.entryUid}::${row.entryDocumentId}::${row.entryLocale || ''}`;
    const existing = map.get(key);
    if (!existing || score > existing.score) {
      map.set(key, { row, score });
    }
  }
  return [...map.values()].sort((a, b) => b.score - a.score);
}

async function hydrate(strapi, hits, limit) {
  const out = [];
  for (const { row, score } of hits.slice(0, limit)) {
    try {
      const params = { documentId: row.entryDocumentId, status: 'published' };
      if (row.entryLocale) params.locale = row.entryLocale;
      const entry = await strapi.documents(row.entryUid).findOne(params);
      if (!entry) continue;
      out.push({
        uid: row.entryUid,
        documentId: row.entryDocumentId,
        locale: row.entryLocale || null,
        slug: row.entrySlug || null,
        title: row.entryTitle || null,
        publishedAt: row.entryPublishedAt || null,
        score: Number(score.toFixed(4)),
        entry,
      });
    } catch (error) {
      strapi.log.warn(
        `[ai-assistant] search hydrate failed for ${row.entryUid}/${row.entryDocumentId}: ${error.message}`,
      );
    }
  }
  return out;
}

export default ({ strapi }) => ({
  async search({ query, uid, from, to, locale, limit }) {
    const settings = strapi.plugin('ai-assistant').service('settings');
    const config = await settings.getSearchConfig();
    if (!config.enabled) {
      throw new SearchError('Search Assistant is disabled', 400);
    }
    if (!config.embeddingProvider || !config.embeddingModel) {
      throw new SearchError('No embedding model configured', 400);
    }

    const cleanQuery = typeof query === 'string' ? query.trim() : '';
    if (!cleanQuery) throw new SearchError('Query is required', 400);

    const enabledUids = Object.keys(config.contentTypes);
    if (!enabledUids.length) {
      throw new SearchError('No content types are enabled for search', 400);
    }

    let uids = enabledUids;
    if (uid) {
      if (!enabledUids.includes(uid)) {
        throw new SearchError(`Content type ${uid} is not enabled for search`, 400);
      }
      uids = [uid];
    }

    const fromIso = parseDate(from);
    const toIso = parseDate(to);
    if (from && !fromIso) throw new SearchError('Invalid "from" date', 400);
    if (to && !toIso) throw new SearchError('Invalid "to" date', 400);

    const embedder = strapi.plugin('ai-assistant').service('embed');
    const queryVector = await embedder.embedOne({
      provider: config.embeddingProvider,
      model: config.embeddingModel,
      text: cleanQuery,
      taskType: 'RETRIEVAL_QUERY',
    });
    if (!queryVector.length) throw new SearchError('Embedding failed', 502);

    const embeddingModel = `${config.embeddingProvider}:${config.embeddingModel}`;
    const candidates = await fetchCandidates(strapi, {
      uids,
      locale: locale || undefined,
      from: fromIso,
      to: toIso,
      embeddingModel,
    });

    if (!candidates.length) {
      const chunkCount = await strapi.db.query(CHUNK_UID).count();
      if (!chunkCount) {
        throw new SearchError(
          'Search index is empty. Run "Reindex" from Settings → AI Assistant → Search.',
          503,
        );
      }
      return { results: [], threshold: config.threshold, total: 0 };
    }

    const scored = rankChunks(candidates, queryVector, config.threshold);
    const best = pickBestPerDocument(scored);
    const cap = Math.min(Math.max(Number(limit) || 10, 1), 50);
    const results = await hydrate(strapi, best, cap);

    return {
      results,
      threshold: config.threshold,
      total: best.length,
    };
  },
});
