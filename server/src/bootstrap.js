import { SEARCH_CHUNK_UID } from './search-content-types';

const SEARCH_TABLE = 'ai_assistant_search_chunks';

const actions = [
  {
    section: 'plugins',
    displayName: 'Use AI Assistant',
    uid: 'use',
    pluginName: 'ai-assistant',
  },
  {
    section: 'plugins',
    displayName: 'Configure AI Assistant',
    uid: 'settings.update',
    pluginName: 'ai-assistant',
  },
];

function isUserContentType(uid) {
  return typeof uid === 'string' && uid.startsWith('api::');
}

function extractDocumentId(context, result) {
  if (context?.params?.documentId) return context.params.documentId;
  if (result?.documentId) return result.documentId;
  if (Array.isArray(result?.entries) && result.entries[0]?.documentId) {
    return result.entries[0].documentId;
  }
  return null;
}

function extractLocale(context, result) {
  if (context?.params?.locale) return context.params.locale;
  if (result?.locale) return result.locale;
  if (Array.isArray(result?.entries) && result.entries[0]?.locale) {
    return result.entries[0].locale;
  }
  return '';
}

function isDraftAndPublish(strapi, uid) {
  const contentType = strapi.contentTypes[uid];
  return Boolean(contentType?.options?.draftAndPublish);
}

function registerSearchHooks(strapi) {
  if (typeof strapi.documents?.use !== 'function') return;
  strapi.documents.use(async (context, next) => {
    const result = await next();
    try {
      const { uid, action } = context;
      if (!isUserContentType(uid)) return result;
      if (uid === SEARCH_CHUNK_UID) return result;
      if (!['create', 'update', 'delete', 'publish', 'unpublish'].includes(action)) {
        return result;
      }

      const settingsService = strapi.plugin('ai-assistant').service('settings');
      const config = await settingsService.getSearchConfig();
      if (!config.enabled) return result;
      const typeConfig = config.contentTypes[uid];
      if (!typeConfig) return result;

      const indexService = strapi.plugin('ai-assistant').service('search-index');
      const documentId = extractDocumentId(context, result);
      if (!documentId) return result;
      const locale = extractLocale(context, result);
      const dp = isDraftAndPublish(strapi, uid);

      if (action === 'delete') {
        indexService.deleteEntry({ uid, documentId });
        return result;
      }
      if (action === 'unpublish') {
        indexService.deleteEntry({ uid, documentId, locale });
        return result;
      }
      if (action === 'publish') {
        indexService.indexEntry({ uid, documentId, locale });
        return result;
      }
      if (!dp && (action === 'create' || action === 'update')) {
        indexService.indexEntry({ uid, documentId, locale });
      }
    } catch (error) {
      strapi.log.warn(`[ai-assistant] search hook failed: ${error.message}`);
    }
    return result;
  });
}

async function ensureSearchTable(strapi) {
  const knex = strapi.db?.connection;
  if (!knex?.schema) return;

  const exists = await knex.schema.hasTable(SEARCH_TABLE);
  if (exists) return;

  strapi.log.info('[ai-assistant] creating missing search index table');
  try {
    if (typeof strapi.db.schema?.syncSchema === 'function') {
      await strapi.db.schema.syncSchema();
      if (await knex.schema.hasTable(SEARCH_TABLE)) return;
    }
  } catch (error) {
    strapi.log.warn(`[ai-assistant] schema sync did not create search table: ${error.message}`);
  }

  await knex.schema.createTable(SEARCH_TABLE, (table) => {
    table.increments('id');
    table.string('document_id');
    table.integer('chunk_index').notNullable();
    table.timestamp('created_at');
    table.timestamp('updated_at');
    table.timestamp('published_at');
    table.json('embedding');
    table.string('embedding_model').notNullable();
    table.string('entry_document_id').notNullable();
    table.string('entry_locale');
    table.timestamp('entry_published_at');
    table.string('entry_slug');
    table.text('entry_title');
    table.string('entry_uid').notNullable();
    table.text('text').notNullable();
    table.index(['entry_uid', 'entry_locale'], 'ai_search_chunks_uid_locale');
    table.index(['entry_document_id'], 'ai_search_chunks_entry');
    table.index(['entry_published_at'], 'ai_search_chunks_published');
  });
}

export default async ({ strapi }) => {
  await strapi.admin.services.permission.actionProvider.registerMany(actions);
  await ensureSearchTable(strapi);
  registerSearchHooks(strapi);
};
