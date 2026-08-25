import searchTextMod from '../search-text';
import searchInventoryMod from '../search-inventory';
import searchCT, { SEARCH_CHUNK_UID } from '../search-content-types';

const { chunkText } = searchTextMod;
const { buildIndexPopulate } = searchInventoryMod;

const CHUNK_UID = SEARCH_CHUNK_UID;
const PAGE_SIZE = 50;

function state() {
  return {
    running: false,
    total: 0,
    done: 0,
    currentUid: '',
    lastError: '',
    lastRunAt: null,
    queue: [],
    seen: new Set(),
    active: null,
  };
}

let queueState = state();
let processing = null;

async function listSupportedLocales(strapi, contentType) {
  const localized = Boolean(contentType?.pluginOptions?.i18n?.localized);
  if (!localized) return [''];
  try {
    const rows = await strapi.plugin('i18n')?.service('locales')?.find();
    const codes = (Array.isArray(rows) ? rows : [])
      .map((row) => row?.code)
      .filter((value) => typeof value === 'string' && value);
    return codes.length ? codes : [''];
  } catch {
    return [''];
  }
}

async function fetchEntry(strapi, uid, documentId, locale) {
  try {
    const params = { documentId, status: 'published' };
    if (locale) params.locale = locale;
    const populate = buildIndexPopulate(strapi, strapi.contentTypes[uid]);
    if (populate) params.populate = populate;
    return await strapi.documents(uid).findOne(params);
  } catch (error) {
    strapi.log.warn(
      `[ai-assistant] search: could not read ${uid}/${documentId}/${locale || ''}: ${error.message}`,
    );
    return null;
  }
}

function prefixChunksWithTitle(title, chunks) {
  const label = String(title || '').trim();
  if (!label) return chunks;
  const needle = label.toLowerCase();
  return chunks.map((chunk) =>
    String(chunk).toLowerCase().includes(needle) ? chunk : `${label}\n\n${chunk}`,
  );
}

async function deleteChunksBy(strapi, filters) {
  try {
    await strapi.db.query(CHUNK_UID).deleteMany({ where: filters });
  } catch (error) {
    strapi.log.warn(`[ai-assistant] search: delete chunks failed: ${error.message}`);
  }
}

async function indexOneEntry({
  strapi,
  contentType,
  documentId,
  locale,
  searchExcluded,
  provider,
  model,
}) {
  const uid = contentType.uid;
  const entry = await fetchEntry(strapi, uid, documentId, locale);
  if (!entry) {
    await deleteChunksBy(strapi, {
      entryUid: uid,
      entryDocumentId: documentId,
      entryLocale: locale || '',
    });
    return { indexed: 0, skipped: true };
  }

  const extractor = strapi.plugin('ai-assistant').service('search-extract');
  const embedder = strapi.plugin('ai-assistant').service('embed');
  const text = extractor.extractEntryText({
    strapi,
    contentType,
    entry,
    searchExcluded,
  });

  await deleteChunksBy(strapi, {
    entryUid: uid,
    entryDocumentId: documentId,
    entryLocale: locale || '',
  });

  if (!text.trim()) {
    return { indexed: 0, skipped: true };
  }

  const title = extractor.pickTitle(entry);
  const chunks = prefixChunksWithTitle(
    title,
    chunkText(text, { size: 1800, overlap: 200 }),
  );
  if (!chunks.length) return { indexed: 0, skipped: true };

  const vectors = await embedder.embed({ provider, model, texts: chunks });
  const slug = extractor.pickSlug(strapi, contentType, entry);
  const publishedAt = entry.publishedAt || entry.updatedAt || entry.createdAt || null;

  for (let index = 0; index < chunks.length; index += 1) {
    const embedding = vectors[index] || [];
    if (!embedding.length) continue;
    await strapi.db.query(CHUNK_UID).create({
      data: {
        entryDocumentId: documentId,
        entryUid: uid,
        entryLocale: locale || '',
        entrySlug: slug,
        entryTitle: title,
        entryPublishedAt: publishedAt,
        chunkIndex: index,
        text: chunks[index],
        embedding,
        embeddingModel: `${provider}:${model}`,
      },
    });
  }
  return { indexed: chunks.length, skipped: false };
}

async function listPublishedEntries(strapi, uid, locale) {
  const contentType = strapi.contentTypes[uid];
  if (!contentType) return [];
  const localized = Boolean(contentType?.pluginOptions?.i18n?.localized);
  const rows = [];
  let start = 0;
  while (true) {
    const params = {
      status: 'published',
      fields: ['documentId'],
      start,
      limit: PAGE_SIZE,
    };
    if (localized && locale) params.locale = locale;
    let page;
    try {
      page = await strapi.documents(uid).findMany(params);
    } catch (error) {
      strapi.log.warn(
        `[ai-assistant] search: findMany ${uid} failed: ${error.message}`,
      );
      break;
    }
    if (!Array.isArray(page) || !page.length) break;
    for (const row of page) {
      rows.push({ documentId: row.documentId, locale: row.locale || locale || '' });
    }
    if (page.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }
  return rows;
}

async function processQueue(strapi) {
  if (processing) return processing;
  processing = (async () => {
    try {
      while (queueState.queue.length) {
        const job = queueState.queue.shift();
        queueState.seen.delete(jobKey(job));
        queueState.active = job;
        queueState.running = true;
        queueState.currentUid = job.uid || '';
        try {
          await runJob(strapi, job);
        } catch (error) {
          queueState.lastError = error.message || String(error);
          strapi.log.error(`[ai-assistant] search job failed: ${queueState.lastError}`);
        }
      }
    } finally {
      queueState.active = null;
      queueState.running = false;
      queueState.currentUid = '';
      queueState.lastRunAt = new Date().toISOString();
      processing = null;
    }
  })();
  return processing;
}

function jobKey(job) {
  return `${job.type}:${job.uid || ''}:${job.documentId || ''}:${job.locale || ''}`;
}

function enqueue(strapi, job) {
  const key = jobKey(job);
  if (queueState.seen.has(key)) return;
  queueState.seen.add(key);
  queueState.queue.push(job);
  processQueue(strapi).catch(() => {});
}

async function loadContext(strapi) {
  const settingsService = strapi.plugin('ai-assistant').service('settings');
  const config = await settingsService.getSearchConfig();
  return config;
}

async function runJob(strapi, job) {
  const config = await loadContext(strapi);
  if (!config.enabled || !config.embeddingProvider || !config.embeddingModel) {
    return;
  }
  const provider = config.embeddingProvider;
  const model = config.embeddingModel;

  if (job.type === 'delete-uid') {
    await deleteChunksBy(strapi, { entryUid: job.uid });
    return;
  }
  if (job.type === 'delete-entry') {
    const filters = { entryUid: job.uid, entryDocumentId: job.documentId };
    if (job.locale) filters.entryLocale = job.locale;
    await deleteChunksBy(strapi, filters);
    return;
  }
  if (job.type === 'reindex-all') {
    await deleteChunksBy(strapi, {});
    for (const uid of Object.keys(config.contentTypes)) {
      enqueue(strapi, { type: 'reindex-uid', uid });
    }
    return;
  }

  const contentType = strapi.contentTypes[job.uid];
  if (!contentType) return;
  const typeConfig = config.contentTypes[job.uid];
  if (!typeConfig) {
    await deleteChunksBy(strapi, { entryUid: job.uid });
    return;
  }
  const searchExcluded = typeConfig.searchExcluded || [];

  if (job.type === 'reindex-uid') {
    await deleteChunksBy(strapi, { entryUid: job.uid });
    const localeCodes = await listSupportedLocales(strapi, contentType);
    const items = [];
    for (const localeCode of localeCodes) {
      const rows = await listPublishedEntries(strapi, job.uid, localeCode);
      for (const row of rows) items.push(row);
    }
    queueState.total = items.length;
    queueState.done = 0;
    for (const item of items) {
      try {
        await indexOneEntry({
          strapi,
          contentType,
          documentId: item.documentId,
          locale: item.locale || '',
          searchExcluded,
          provider,
          model,
        });
      } catch (error) {
        queueState.lastError = error.message || String(error);
        strapi.log.warn(
          `[ai-assistant] search: index failed for ${job.uid}/${item.documentId}: ${error.message}`,
        );
      }
      queueState.done += 1;
    }
    queueState.total = 0;
    queueState.done = 0;
    return;
  }

  if (job.type === 'index-entry') {
    queueState.total = 1;
    queueState.done = 0;
    const locales = job.locale
      ? [job.locale]
      : await listSupportedLocales(strapi, contentType);
    for (const locale of locales) {
      await indexOneEntry({
        strapi,
        contentType,
        documentId: job.documentId,
        locale,
        searchExcluded,
        provider,
        model,
      });
    }
    queueState.done = 1;
    queueState.total = 0;
    queueState.done = 0;
  }
}

export default ({ strapi }) => ({
  chunkUid() {
    return CHUNK_UID;
  },

  async status() {
    let total = 0;
    try {
      total = await strapi.db.query(CHUNK_UID).count();
    } catch {
      total = 0;
    }
    return {
      running: queueState.running,
      total: queueState.total,
      done: queueState.done,
      currentUid: queueState.currentUid,
      pending: queueState.queue.length,
      lastError: queueState.lastError,
      lastRunAt: queueState.lastRunAt,
      chunks: total,
    };
  },

  indexEntry({ uid, documentId, locale }) {
    if (!uid || !documentId) return;
    enqueue(strapi, { type: 'index-entry', uid, documentId, locale: locale || '' });
  },

  deleteEntry({ uid, documentId, locale }) {
    if (!uid || !documentId) return;
    enqueue(strapi, { type: 'delete-entry', uid, documentId, locale: locale || '' });
  },

  deleteUid(uid) {
    if (!uid) return;
    enqueue(strapi, { type: 'delete-uid', uid });
  },

  reindexUid(uid) {
    if (!uid) return;
    enqueue(strapi, { type: 'reindex-uid', uid });
  },

  reindexAll() {
    enqueue(strapi, { type: 'reindex-all' });
  },

  async reconcile({ previous, next }) {
    const prevSearch = previous?.search || {};
    const nextSearch = next?.search || {};
    const modelChanged =
      prevSearch.embeddingProvider !== nextSearch.embeddingProvider ||
      prevSearch.embeddingModel !== nextSearch.embeddingModel;
    const globalDisabled = prevSearch.enabled && !nextSearch.enabled;
    const globalEnabled = !prevSearch.enabled && nextSearch.enabled;

    if (globalDisabled) {
      await deleteChunksBy(strapi, {});
      return;
    }

    if ((modelChanged || globalEnabled) && nextSearch.enabled) {
      this.reindexAll();
      return;
    }

    const previousTypes = previous?.contentTypes || {};
    const nextTypes = next?.contentTypes || {};
    const uids = new Set([
      ...Object.keys(previousTypes),
      ...Object.keys(nextTypes),
    ]);
    for (const uid of uids) {
      const before = previousTypes[uid];
      const after = nextTypes[uid];
      const wasOn = Boolean(before?.searchEnabled);
      const isOn = Boolean(after?.searchEnabled);
      if (!wasOn && !isOn) continue;
      if (wasOn && !isOn) {
        this.deleteUid(uid);
        continue;
      }
      if (!wasOn && isOn && nextSearch.enabled) {
        this.reindexUid(uid);
        continue;
      }
      const beforeExcluded = JSON.stringify(before?.searchExcluded || []);
      const afterExcluded = JSON.stringify(after?.searchExcluded || []);
      if (beforeExcluded !== afterExcluded && nextSearch.enabled) {
        this.reindexUid(uid);
      }
    }
  },
});
