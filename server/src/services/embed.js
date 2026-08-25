class EmbedError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function embedOpenAi({ apiKey, model, inputs }) {
  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, input: inputs }),
  });
  const data = await readJson(response);
  if (!response.ok) {
    throw new EmbedError(
      data.error?.message || `OpenAI embeddings error (${response.status})`,
    );
  }
  const rows = Array.isArray(data.data) ? data.data : [];
  return rows.map((row) => row.embedding || []);
}

const GEMINI_EMBEDDING_ALIASES = {
  'text-embedding-004': 'gemini-embedding-001',
  'embedding-001': 'gemini-embedding-001',
  'text-embedding-005': 'gemini-embedding-001',
};

async function embedGemini({ apiKey, model, inputs, taskType }) {
  const resolved = GEMINI_EMBEDDING_ALIASES[model] || model;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    resolved,
  )}:batchEmbedContents?key=${encodeURIComponent(apiKey)}`;
  const requests = inputs.map((text) => ({
    model: `models/${resolved}`,
    content: { parts: [{ text }] },
    taskType: taskType || 'RETRIEVAL_DOCUMENT',
  }));
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests }),
  });
  const data = await readJson(response);
  if (!response.ok) {
    throw new EmbedError(
      data.error?.message || `Gemini embeddings error (${response.status})`,
    );
  }
  const rows = Array.isArray(data.embeddings) ? data.embeddings : [];
  return rows.map((row) => (Array.isArray(row.values) ? row.values : []));
}

export default ({ strapi }) => ({
  async embed({ provider, model, texts, taskType }) {
    const clean = (Array.isArray(texts) ? texts : [texts])
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
    if (!clean.length) return [];
    if (!provider) throw new EmbedError('Embedding provider is not configured', 400);
    const spec = provider === 'openai' || provider === 'gemini' ? provider : null;
    if (!spec) throw new EmbedError(`Unsupported embedding provider: ${provider}`, 400);

    const { key: apiKey } = await strapi
      .plugin('ai-assistant')
      .service('settings')
      .getApiKey(provider);
    if (!apiKey) {
      throw new EmbedError(
        `${provider} embeddings need an API key. Add it in Settings → AI Assistant.`,
        400,
      );
    }

    const batchSize = provider === 'openai' ? 96 : 32;
    const out = [];
    for (let start = 0; start < clean.length; start += batchSize) {
      const slice = clean.slice(start, start + batchSize);
      const rows =
        provider === 'openai'
          ? await embedOpenAi({ apiKey, model, inputs: slice })
          : await embedGemini({
              apiKey,
              model,
              inputs: slice,
              taskType: taskType || 'RETRIEVAL_DOCUMENT',
            });
      if (rows.length !== slice.length) {
        throw new EmbedError('Embedding response length mismatch');
      }
      out.push(...rows);
    }
    return out;
  },

  async embedOne({ provider, model, text, taskType }) {
    const [vector] = await this.embed({ provider, model, texts: [text], taskType });
    return vector || [];
  },
});
