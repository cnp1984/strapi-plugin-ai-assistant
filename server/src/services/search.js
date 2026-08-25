import searchTextMod from '../search-text';
import searchInventoryMod from '../search-inventory';
import { SEARCH_CHUNK_UID } from '../search-content-types';

const { cosine, lexicalOverlap, stripSearchIntent } = searchTextMod;
const { buildIndexPopulate } = searchInventoryMod;
const CHUNK_UID = SEARCH_CHUNK_UID;
const REWRITE_TIMEOUT_MS = 8000;
const REWRITE_SYSTEM = `You rewrite user input into search phrases for a CMS semantic index.
Return JSON only: {"query":"<short phrase>","queryAlt":"<same meaning in another language or empty>"}.
- query: topical search phrase in the SAME language as the user. Drop politeness and navigation ("where do I see", "dónde veo", "quiero buscar"). Keep product names the user mentioned.
- queryAlt: the same meaning in a second language so the index can match whichever language the content is in. If the user named a target locale, write queryAlt in that language when it differs from the user. If no locale is given and the user did not write English, queryAlt MUST be English. If the user already wrote English and no locale is given, omit queryAlt (empty string).
Do not invent a brand or model the user did not mention.
Do not assume the CMS is English.`;
const ANSWER_TIMEOUT_MS = 12000;
const ANSWER_MAX_EXCERPTS = 8;
const ANSWER_EXCERPT_CHARS = 1200;
const ANSWER_CONTEXT_CHARS = 7000;
const ANSWER_SYSTEM = `You answer a CMS visitor using only the numbered excerpts.
Return JSON only: {"answer":"<1-3 sentences>"}.
- Write in the SAME language as the question.
- Use only facts that appear in the excerpts. Do not invent products, specs, prices, URLs, or pages.
- If the excerpts do not contain an answer, set answer to one short sentence saying so, in the user's language.
- No markdown, no bullet list, no source numbers, no greeting.
- At most 80 words.`;

function asSearchPhrase(value, fallback = '') {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return fallback;
  return stripSearchIntent(raw) || raw;
}

async function rewriteWithLlm(strapi, { provider, model, query, locale }) {
  if (!provider || !model) return { query, queryAlt: '' };
  try {
    const llm = strapi.plugin('ai-assistant').service('llm');
    const user = locale
      ? `Target index locale: ${locale}\nUser query: ${query}`
      : query;
    const result = await Promise.race([
      llm.complete({
        provider,
        model,
        system: REWRITE_SYSTEM,
        user,
      }),
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('rewrite timeout')), REWRITE_TIMEOUT_MS);
      }),
    ]);
    const primary = asSearchPhrase(result?.query, query);
    const alt = asSearchPhrase(result?.queryAlt);
    const same =
      alt &&
      alt.localeCompare(primary, undefined, { sensitivity: 'accent' }) === 0;
    return { query: primary || query, queryAlt: same ? '' : alt };
  } catch (error) {
    strapi.log.warn(`[ai-assistant] search rewrite skipped: ${error.message}`);
    return { query, queryAlt: '' };
  }
}

function clipText(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max).trim()}…`;
}

function asAnswer(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').slice(0, 600);
}

function buildAnswerContext(hits) {
  const parts = [];
  let used = 0;
  for (const { row } of hits.slice(0, ANSWER_MAX_EXCERPTS)) {
    const body = clipText(row.text, ANSWER_EXCERPT_CHARS);
    if (!body) continue;
    const heading = [row.entryTitle, row.entrySlug].filter(Boolean).join(' · ');
    const block = heading ? `${heading}\n${body}` : body;
    const next = `[${parts.length + 1}] ${block}`;
    if (used + next.length > ANSWER_CONTEXT_CHARS) break;
    parts.push(next);
    used += next.length;
  }
  return parts.join('\n\n');
}

async function answerWithLlm(strapi, { provider, model, query, hits }) {
  if (!provider || !model || !hits?.length) return '';
  const context = buildAnswerContext(hits);
  if (!context) return '';
  try {
    const llm = strapi.plugin('ai-assistant').service('llm');
    const result = await Promise.race([
      llm.complete({
        provider,
        model,
        system: ANSWER_SYSTEM,
        user: `Question: ${query}\n\nExcerpts:\n${context}`,
      }),
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('answer timeout')), ANSWER_TIMEOUT_MS);
      }),
    ]);
    return asAnswer(result?.answer);
  } catch (error) {
    strapi.log.warn(`[ai-assistant] search answer skipped: ${error.message}`);
    return '';
  }
}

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

function rankChunks(chunks, queryVectors, threshold, queries) {
  const vectors = Array.isArray(queryVectors) ? queryVectors : [queryVectors];
  const phrases = Array.isArray(queries) ? queries : [queries];
  const scored = [];
  for (const row of chunks) {
    const haystack = [row.text, row.entryTitle, row.entrySlug]
      .filter(Boolean)
      .join('\n');
    let semantic = 0;
    for (const vector of vectors) {
      if (!vector?.length) continue;
      semantic = Math.max(semantic, cosine(row.embedding, vector));
    }
    let lexical = 0;
    for (const phrase of phrases) {
      lexical = Math.max(lexical, lexicalOverlap(phrase, haystack));
    }
    if (semantic < threshold && lexical < 0.5) continue;
    scored.push({
      row,
      score: Math.min(1, semantic + lexical * 0.15),
    });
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
  const extractor = strapi.plugin('ai-assistant').service('search-extract');
  const out = [];
  for (const { row, score } of hits.slice(0, limit)) {
    try {
      const params = { documentId: row.entryDocumentId, status: 'published' };
      if (row.entryLocale) params.locale = row.entryLocale;
      const populate = buildIndexPopulate(strapi, strapi.contentTypes[row.entryUid]);
      if (populate) params.populate = populate;
      const entry = await strapi.documents(row.entryUid).findOne(params);
      if (!entry) continue;
      out.push({
        uid: row.entryUid,
        documentId: row.entryDocumentId,
        locale: row.entryLocale || null,
        slug: row.entrySlug || null,
        title: row.entryTitle || extractor.pickTitle(entry) || null,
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

    const stripped = stripSearchIntent(cleanQuery) || cleanQuery;
    let searchQuery = stripped;
    let searchQueryAlt = '';
    if (config.rewriteQuery) {
      const rewritten = await rewriteWithLlm(strapi, {
        provider: config.chatProvider,
        model: config.chatModel,
        query: stripped,
        locale: locale || '',
      });
      searchQuery = rewritten.query || stripped;
      searchQueryAlt = rewritten.queryAlt || '';
    }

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
    const phrases = [...new Set(
      [searchQuery, searchQueryAlt, stripped].filter((phrase) => phrase && phrase.trim()),
    )];
    const queryVectors = [];
    for (const phrase of phrases) {
      const vector = await embedder.embedOne({
        provider: config.embeddingProvider,
        model: config.embeddingModel,
        text: phrase,
        taskType: 'RETRIEVAL_QUERY',
      });
      if (vector.length) queryVectors.push(vector);
    }
    if (!queryVectors.length) throw new SearchError('Embedding failed', 502);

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
      return {
        results: [],
        threshold: config.threshold,
        total: 0,
        query: cleanQuery,
        rewrittenQuery: searchQuery,
        rewrittenQueryAlt: searchQueryAlt || undefined,
      };
    }

    const scored = rankChunks(candidates, queryVectors, config.threshold, phrases);
    const best = pickBestPerDocument(scored);
    const cap = Math.min(Math.max(Number(limit) || 10, 1), 50);
    const results = await hydrate(strapi, best, cap);
    let answer;
    if (config.answerQuery && best.length) {
      answer = await answerWithLlm(strapi, {
        provider: config.chatProvider,
        model: config.chatModel,
        query: cleanQuery,
        hits: best,
      });
    }

    return {
      results,
      threshold: config.threshold,
      total: best.length,
      query: cleanQuery,
      rewrittenQuery: searchQuery,
      rewrittenQueryAlt: searchQueryAlt || undefined,
      answer: answer || undefined,
    };
  },
});
