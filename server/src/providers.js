const PROVIDERS = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    envKey: 'OPENAI_API_KEY',
    defaultModel: 'gpt-5.6-luna',
    models: [
      { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna (fast)' },
      { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra (balanced)' },
      { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol (flagship)' },
    ],
  },
  anthropic: {
    id: 'anthropic',
    label: 'Claude',
    envKey: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-sonnet-5',
    models: [
      { id: 'claude-sonnet-5', label: 'Claude Sonnet 5' },
      { id: 'claude-opus-5', label: 'Claude Opus 5' },
      { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5' },
      { id: 'claude-fable-5', label: 'Claude Fable 5 (highest)' },
    ],
  },
  gemini: {
    id: 'gemini',
    label: 'Gemini',
    envKey: 'GEMINI_API_KEY',
    defaultModel: 'gemini-3.7-flash',
    models: [
      { id: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash' },
      { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash' },
      { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (previous)' },
    ],
  },
};

const PROVIDER_IDS = Object.keys(PROVIDERS);

function publicModels(models) {
  return (models || []).map((item) =>
    typeof item === 'string'
      ? { id: item, label: item }
      : { id: item.id, label: item.label || item.id },
  );
}

function envValue(name) {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

function keyHint(value) {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key) return '';
  if (key.length <= 4) return '••••';
  return `••••${key.slice(-4)}`;
}

function configuredProviders(keys = {}) {
  return PROVIDER_IDS.filter((id) => {
    if (keys[id]) return true;
    return Boolean(envValue(PROVIDERS[id].envKey));
  });
}

function resolveProvider(preferred, keys = {}) {
  const available = configuredProviders(keys);
  if (preferred && available.includes(preferred)) return preferred;
  return available[0] || null;
}

function resolveModel(providerId, override) {
  const provider = PROVIDERS[providerId];
  if (!provider) return '';
  const custom = typeof override === 'string' ? override.trim() : '';
  if (custom) return custom;
  const fromEnv = envValue(`${provider.id.toUpperCase()}_MODEL`);
  return fromEnv || provider.defaultModel;
}

function resolveApiKey(providerId, storedKey) {
  const stored = typeof storedKey === 'string' ? storedKey.trim() : '';
  if (stored) return { key: stored, source: 'store' };
  const spec = PROVIDERS[providerId];
  const fromEnv = spec ? envValue(spec.envKey) : '';
  if (fromEnv) return { key: fromEnv, source: 'env' };
  return { key: '', source: null };
}

export default {
  PROVIDERS,
  PROVIDER_IDS,
  publicModels,
  envValue,
  keyHint,
  configuredProviders,
  resolveProvider,
  resolveModel,
  resolveApiKey,
};
