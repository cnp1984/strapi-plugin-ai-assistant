import providers from '../providers';

const {  PROVIDERS  } = providers;

class LlmError extends Error {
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

function extractJson(text) {
  const value = String(text || '').trim();
  if (!value) {
    throw new LlmError('The model returned an empty response');
  }

  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const payload = fenced ? fenced[1].trim() : value;
  try {
    return JSON.parse(payload);
  } catch {
    const start = payload.indexOf('{');
    const end = payload.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(payload.slice(start, end + 1));
    }
    throw new LlmError('The model did not return valid JSON');
  }
}

function isOpenAiReasoningModel(model) {
  return /^(gpt-5|o[0-9])/i.test(String(model || ''));
}

async function completeOpenAi({ apiKey, model, system, user }) {
  const payload = {
    model,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };

  if (isOpenAiReasoningModel(model)) {
    payload.reasoning_effort = 'low';
  } else {
    payload.temperature = 0.4;
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await readJson(response);
  if (!response.ok) {
    throw new LlmError(data.error?.message || `OpenAI error (${response.status})`);
  }

  return extractJson(data.choices?.[0]?.message?.content);
}

async function completeAnthropic({ apiKey, model, system, user }) {
  const payload = {
    model,
    max_tokens: 16384,
    system,
    messages: [{ role: 'user', content: user }],
  };
  if (/haiku/i.test(model)) {
    payload.temperature = 0.4;
  }

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await readJson(response);
  if (!response.ok) {
    throw new LlmError(data.error?.message || `Claude error (${response.status})`);
  }

  const text = Array.isArray(data.content)
    ? data.content.map((part) => part.text || '').join('')
    : '';
  return extractJson(text);
}

async function completeGemini({ apiKey, model, system, user }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: String(model || '').startsWith('gemini-3')
        ? { responseMimeType: 'application/json' }
        : {
            temperature: 0.4,
            responseMimeType: 'application/json',
          },
    }),
  });

  const data = await readJson(response);
  if (!response.ok) {
    throw new LlmError(
      data.error?.message || `Gemini error (${response.status})`,
    );
  }

  const text = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('');
  return extractJson(text);
}

export default ({ strapi }) => ({
  async complete({ provider, model, system, user }) {
    const spec = PROVIDERS[provider];
    if (!spec) {
      throw new LlmError(`Unknown provider: ${provider}`, 400);
    }

    const { key: apiKey } = await strapi
      .plugin('ai-assistant')
      .service('settings')
      .getApiKey(provider);
    if (!apiKey) {
      throw new LlmError(
        `${spec.label} is not configured. Add the API key in Settings → AI Assistant.`,
        400,
      );
    }

    strapi.log.info(`[ai-assistant] ${provider}/${model}`);

    if (provider === 'openai') {
      return completeOpenAi({ apiKey, model, system, user });
    }
    if (provider === 'anthropic') {
      return completeAnthropic({ apiKey, model, system, user });
    }
    return completeGemini({ apiKey, model, system, user });
  },
});
