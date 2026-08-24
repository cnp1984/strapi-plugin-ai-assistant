import contentTypes from '../content-types';
import locales from '../locales';
import parsers from '../parsers';
import cryptoMod from '../crypto';
import providers from '../providers';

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

const DEFAULT_VOICE = `You are an editorial assistant.
Write in clear, professional language.
Do not use hype, buzzwords, or exclamation marks.
Do not invent specs, certifications, customers, partners, dates, or claims.
Use figures and proper names only if they appear in the source or editor notes.
Return JSON only.`;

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

function publicSettings(saved) {
  const keys = storedKeys(saved);
  const provider = resolveProvider(
    saved?.provider || envValue('AI_ASSISTANT_PROVIDER'),
    keys,
  );
  const model = provider ? resolveModel(provider, saved?.model) : '';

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
  };
}

export default ({ strapi }) => ({
  async raw() {
    return (await store(strapi).get({ key: 'settings' })) || {};
  },

  async read() {
    const saved = await this.raw();
    return {
      ...publicSettings(saved),
      contentTypes: catalog(strapi, saved),
      locales: await listLocales(strapi),
    };
  },

  async getApiKey(providerId) {
    const saved = await this.raw();
    return resolveApiKey(providerId, storedKeys(saved)[providerId]);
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
    const contentTypes =
      normalizeStoredTypes(input?.contentTypes, strapi) || saved.contentTypes || {};

    await store(strapi).set({
      key: 'settings',
      value: {
        provider,
        model: model || undefined,
        voice,
        contentTypes,
        keys: Object.fromEntries(
          PROVIDER_IDS.map((id) => [id, nextKeys[id] ? encrypt(nextKeys[id]) : '']),
        ),
      },
    });

    return this.read();
  },
});
