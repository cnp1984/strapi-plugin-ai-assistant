import contentTypes from '../content-types';
import locales from '../locales';
import parsers from '../parsers';
import cryptoMod from '../crypto';
import providers from '../providers';
import searchInventoryMod from '../search-inventory';

const {  catalog, normalizeStoredTypes  } = contentTypes;
const {  listLocales  } = locales;
const {  parserStatus  } = parsers;
const {  decrypt, encrypt  } = cryptoMod;
const { 
  PROVIDERS,
  PROVIDER_IDS,
  configuredProviders,
  envValue,
  keyHint,
  publicModels,
  resolveApiKey,
  resolveModel,
  resolveProvider,
 } = providers;
const {  buildSearchFields, indexableInventory  } = searchInventoryMod;

const DEFAULT_VOICE = `You are an editorial assistant.
Write in clear, professional language.
Do not use hype, buzzwords, or exclamation marks.
Do not invent specs, certifications, customers, partners, dates, or claims.
Use figures and proper names only if they appear in the source or editor notes.
Return JSON only.`;

const EMBEDDING_PROVIDERS = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultModel: 'text-embedding-3-small',
    models: [
      { id: 'text-embedding-3-small', label: 'text-embedding-3-small (1536d)' },
      { id: 'text-embedding-3-large', label: 'text-embedding-3-large (3072d)' },
    ],
  },
  gemini: {
    id: 'gemini',
    label: 'Gemini',
    defaultModel: 'gemini-embedding-001',
    models: [
      { id: 'gemini-embedding-001', label: 'gemini-embedding-001 (3072d)' },
    ],
  },
};

const GEMINI_EMBEDDING_ALIASES = {
  'text-embedding-004': 'gemini-embedding-001',
  'embedding-001': 'gemini-embedding-001',
  'text-embedding-005': 'gemini-embedding-001',
};

const EMBEDDING_PROVIDER_IDS = Object.keys(EMBEDDING_PROVIDERS);
const TOLERANCE_LEVELS = ['strict', 'normal', 'loose'];
const TOLERANCE_THRESHOLDS = { strict: 0.75, normal: 0.6, loose: 0.45 };

function store(strapi) {
  return strapi.store({ type: 'plugin', name: 'ai-assistant' });
}

function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function storedKeys(saved) {
  const keys = {};
  for (const id of PROVIDER_IDS) {
    keys[id] = decrypt(saved?.keys?.[id]);
  }
  return keys;
}

function resolveEmbeddingProvider(preferred, keys) {
  const available = EMBEDDING_PROVIDER_IDS.filter((id) => {
    const spec = PROVIDERS[id];
    if (!spec) return false;
    if (keys[id]) return true;
    return Boolean(envValue(spec.envKey));
  });
  if (preferred && available.includes(preferred)) return preferred;
  return available[0] || null;
}

function resolveEmbeddingModel(providerId, override) {
  const provider = EMBEDDING_PROVIDERS[providerId];
  if (!provider) return '';
  const custom = asString(override);
  const envKey = `${provider.id.toUpperCase()}_EMBEDDING_MODEL`;
  const fromEnv = envValue(envKey);
  let model = custom || fromEnv || provider.defaultModel;
  if (providerId === 'gemini' && GEMINI_EMBEDDING_ALIASES[model]) {
    model = GEMINI_EMBEDDING_ALIASES[model];
  }
  return model;
}

function readSearch(saved, keys) {
  const source = saved?.search && typeof saved.search === 'object' ? saved.search : {};
  const provider = resolveEmbeddingProvider(source.embeddingProvider, keys);
  const model = provider ? resolveEmbeddingModel(provider, source.embeddingModel) : '';
  const tolerance = TOLERANCE_LEVELS.includes(source.tolerance)
    ? source.tolerance
    : 'normal';
  return {
    enabled: Boolean(source.enabled),
    embeddingProvider: provider,
    embeddingModel: model,
    tolerance,
    rewriteQuery: Boolean(source.rewriteQuery),
    answerQuery: Boolean(source.answerQuery),
  };
}

function normalizeSearchInput(input, currentSearch, keys) {
  const enabled = Boolean(input?.enabled ?? currentSearch.enabled);
  const providerInput = asString(input?.embeddingProvider) || currentSearch.embeddingProvider;
  const provider = resolveEmbeddingProvider(providerInput, keys);
  if (enabled && !provider) {
    throw new Error(
      'Search Assistant needs an embedding provider. Add an OpenAI or Gemini API key first (Claude does not support embeddings).',
    );
  }
  const model = provider
    ? resolveEmbeddingModel(provider, input?.embeddingModel || currentSearch.embeddingModel)
    : '';
  const toleranceInput = asString(input?.tolerance) || currentSearch.tolerance;
  const tolerance = TOLERANCE_LEVELS.includes(toleranceInput) ? toleranceInput : 'normal';
  const rewriteQuery = Boolean(input?.rewriteQuery ?? currentSearch.rewriteQuery);
  const answerQuery = Boolean(input?.answerQuery ?? currentSearch.answerQuery);
  if ((rewriteQuery || answerQuery) && !configuredProviders(keys).length) {
    throw new Error(
      'Rewrite query with AI and Answer with AI need a chat API key (OpenAI, Claude, or Gemini) in Settings → AI Assistant.',
    );
  }
  return {
    enabled,
    embeddingProvider: provider,
    embeddingModel: model,
    tolerance,
    rewriteQuery,
    answerQuery,
  };
}

function publicSettings(saved) {
  const keys = storedKeys(saved);
  const provider = resolveProvider(
    saved?.provider || envValue('AI_ASSISTANT_PROVIDER'),
    keys,
  );
  const model = provider ? resolveModel(provider, saved?.model) : '';
  const search = readSearch(saved, keys);
  const searchProvider = search.embeddingProvider;

  return {
    provider,
    model,
    voice: asString(saved?.voice) || DEFAULT_VOICE,
    available: configuredProviders(keys),
    parsers: parserStatus(),
    providers: Object.values(PROVIDERS).map((item) => {
      const resolved = resolveApiKey(item.id, keys[item.id]);
      return {
        id: item.id,
        label: item.label,
        configured: Boolean(resolved.key),
        source: resolved.source,
        hint: resolved.key ? keyHint(resolved.key) : '',
        defaultModel: item.defaultModel,
        models: publicModels(item.models),
      };
    }),
    search: {
      ...search,
      thresholds: TOLERANCE_THRESHOLDS,
      canRewrite: configuredProviders(keys).length > 0,
      canAnswer: configuredProviders(keys).length > 0,
      supportsEmbeddings: EMBEDDING_PROVIDER_IDS.filter((id) => {
        const spec = PROVIDERS[id];
        return Boolean(keys[id] || envValue(spec?.envKey || ''));
      }),
      providers: EMBEDDING_PROVIDER_IDS.map((id) => ({
        id,
        label: EMBEDDING_PROVIDERS[id].label,
        defaultModel: EMBEDDING_PROVIDERS[id].defaultModel,
        configured: Boolean(keys[id] || envValue(PROVIDERS[id]?.envKey || '')),
        models: EMBEDDING_PROVIDERS[id].models,
      })),
      selectedModels: searchProvider
        ? EMBEDDING_PROVIDERS[searchProvider].models
        : [],
    },
  };
}

export default ({ strapi }) => ({
  async raw() {
    return (await store(strapi).get({ key: 'settings' })) || {};
  },

  async read() {
    const saved = await this.raw();
    const catalogOptions = { buildSearchFields };
    const searchStatus = await strapi
      .plugin('ai-assistant')
      .service('search-index')
      .status();
    return {
      ...publicSettings(saved),
      contentTypes: catalog(strapi, saved, catalogOptions),
      locales: await listLocales(strapi),
      searchStatus,
    };
  },

  async getApiKey(providerId) {
    const saved = await this.raw();
    return resolveApiKey(providerId, storedKeys(saved)[providerId]);
  },

  async getSearchConfig() {
    const saved = await this.raw();
    const keys = storedKeys(saved);
    const search = readSearch(saved, keys);
    const enabledTypes = {};
    const stored =
      saved.contentTypes && typeof saved.contentTypes === 'object'
        ? saved.contentTypes
        : {};
    for (const [uid, value] of Object.entries(stored)) {
      if (value?.searchEnabled) {
        enabledTypes[uid] = {
          searchExcluded: Array.isArray(value.searchExcluded)
            ? value.searchExcluded
            : [],
        };
      }
    }
    const chatProvider = resolveProvider(
      saved?.provider || envValue('AI_ASSISTANT_PROVIDER'),
      keys,
    );
    const chatModel = chatProvider ? resolveModel(chatProvider, saved?.model) : '';
    return {
      ...search,
      threshold: TOLERANCE_THRESHOLDS[search.tolerance] ?? 0.6,
      contentTypes: enabledTypes,
      chatProvider: chatProvider || '',
      chatModel,
    };
  },

  async write(input) {
    const saved = await this.raw();
    const currentKeys = storedKeys(saved);
    const nextKeys = { ...currentKeys };
    const incoming = input?.keys && typeof input.keys === 'object' ? input.keys : {};
    const clear = Array.isArray(input?.clearKeys) ? input.clearKeys : [];

    for (const id of PROVIDER_IDS) {
      if (clear.includes(id)) {
        nextKeys[id] = '';
        continue;
      }
      const next = asString(incoming[id]);
      if (next) nextKeys[id] = next;
    }

    const provider = resolveProvider(input?.provider || saved.provider, nextKeys);
    if (input?.provider && !configuredProviders(nextKeys).includes(input.provider)) {
      throw new Error(
        `Add an API key for ${PROVIDERS[input.provider]?.label || input.provider} first`,
      );
    }

    const model = asString(input?.model);
    const voice = asString(input?.voice) || asString(saved.voice) || DEFAULT_VOICE;
    const contentTypesNext =
      normalizeStoredTypes(input?.contentTypes, strapi, {
        searchInventory: indexableInventory,
      }) ||
      saved.contentTypes ||
      {};

    const currentSearch = readSearch(saved, nextKeys);
    const nextSearch = input?.search
      ? normalizeSearchInput(input.search, currentSearch, nextKeys)
      : currentSearch;

    await store(strapi).set({
      key: 'settings',
      value: {
        provider,
        model: model || undefined,
        voice,
        contentTypes: contentTypesNext,
        search: nextSearch,
        keys: Object.fromEntries(
          PROVIDER_IDS.map((id) => [id, nextKeys[id] ? encrypt(nextKeys[id]) : '']),
        ),
      },
    });

    if (input?.contentTypes || input?.search) {
      await strapi
        .plugin('ai-assistant')
        .service('search-index')
        .reconcile({
          previous: {
            contentTypes: saved.contentTypes || {},
            search: currentSearch,
          },
          next: { contentTypes: contentTypesNext, search: nextSearch },
        })
        .catch((error) => {
          strapi.log.warn(`[ai-assistant] search reconcile failed: ${error.message}`);
        });
    }

    return this.read();
  },
});
