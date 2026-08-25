const searchChunk = {
  kind: 'collectionType',
  collectionName: 'ai_assistant_search_chunks',
  info: {
    singularName: 'search-chunk',
    pluralName: 'search-chunks',
    displayName: 'AI Search Chunk',
    description: 'Vector index for the AI Assistant search endpoint.',
  },
  options: {
    draftAndPublish: false,
  },
  pluginOptions: {
    'content-manager': { visible: false },
    'content-type-builder': { visible: false },
  },
  attributes: {
    entryDocumentId: { type: 'string', required: true },
    entryUid: { type: 'string', required: true },
    entryLocale: { type: 'string' },
    entrySlug: { type: 'string' },
    entryTitle: { type: 'text' },
    entryPublishedAt: { type: 'datetime' },
    chunkIndex: { type: 'integer', required: true },
    text: { type: 'text', required: true },
    embedding: { type: 'json', required: true },
    embeddingModel: { type: 'string', required: true },
  },
};

export default {
  'search-chunk': { schema: searchChunk },
};

export const SEARCH_CHUNK_UID = 'plugin::ai-assistant.search-chunk';
