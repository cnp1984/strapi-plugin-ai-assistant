import extract from '../extract';
import extractDocument from '../extract-document';
import fetchUrl from '../fetch-url';
import contentTypes from '../content-types';
import pathsMod from '../paths';
import tiptap from '../tiptap';
import providers from '../providers';
import sourceImage from '../source-image';
import localesMod from '../locales';

const {  flattenContent, imagesFromValues, textAt  } = extract;
const {  extractUploaded  } = extractDocument;
const {  fetchPage  } = fetchUrl;
const { 
  clip,
  encodeFieldValue,
  fieldsForAction,
  resolveUid,
 } = contentTypes;
const {  getByPath  } = pathsMod;
const {  tiptapToText  } = tiptap;
const {  resolveModel  } = providers;
const {  attachSourceImages, includedImageFields  } = sourceImage;
const {  resolveLocale  } = localesMod;

const ACTIONS = [
  'all',
  'fromUrl',
  'seo',
  'draft',
  'improve',
  'shorten',
  'titles',
  'alt',
  'translate',
];

const DEFAULT_VOICE = `You are an editorial assistant.
Write in clear, professional language.
Do not use hype, buzzwords, or exclamation marks.
Do not invent specs, certifications, customers, or claims.
Return JSON only.`;

function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function languageRule(language) {
  if (!language?.name && !language?.code) {
    return 'Write in the language of the source text or the editor notes. Do not switch to English unless that is the source language.';
  }
  const label = language.name || language.code;
  const code = language.code ? ` (${language.code})` : '';
  return `Write ALL generated fields in ${label}${code}. Do not use English unless ${label} is English. This language rule overrides any language mentioned in the voice or style instructions.`;
}

function primaryGeneratedTitle(result, fields) {
  const generated = result?.fields || {};
  const text = (fields || []).find(
    (field) => field.kind === 'text' && generated[field.path],
  );
  return asString(text ? generated[text.path] : '');
}

function fieldSchemaPrompt(fields) {
  if (!fields.length) return '(no fields)';
  return fields
    .map((field) => {
      const bits = [
        field.kind === 'richtext'
          ? 'markdown'
          : field.kind === 'date'
            ? field.type === 'date'
              ? 'date YYYY-MM-DD'
              : 'datetime ISO 8601'
            : 'string',
      ];
      if (field.required) bits.push('required');
      if (field.maxLength) bits.push(`max ${field.maxLength} characters`);
      if (field.minLength) bits.push(`min ${field.minLength} characters`);
      const group = field.group ? ` — ${field.group}` : '';
      return `- "${field.path}" (${bits.join(', ')}): ${field.label}${group}`;
    })
    .join('\n');
}

function currentValuesBlock(values, fields) {
  return fields
    .map((field) => {
      const current = textAt(values, field.path);
      return `${field.path}: ${current || '(empty)'}`;
    })
    .join('\n');
}

function collectGeneratedFields(raw, fields) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const bag =
    raw.fields && typeof raw.fields === 'object' ? { ...raw, ...raw.fields } : raw;
  for (const field of fields) {
    let value = bag[field.path];
    if (value == null) value = getByPath(bag, field.path);
    if (typeof value === 'string') {
      out[field.path] = value.trim();
    } else if (field.kind === 'date' && (typeof value === 'number' || value instanceof Date)) {
      out[field.path] = value;
    } else if (value && typeof value === 'object' && field.kind === 'richtext') {
      const text = tiptapToText(value);
      if (text) out[field.path] = text;
    }
  }
  return out;
}

function buildPrompt(action, { brief, values, source, voice, fields, fidelity, sourceLocale, targetLocale, targetLanguage, language }) {
  const images = imagesFromValues(values);
  const imageJson = JSON.stringify(images, null, 2);
  const tone = voice || DEFAULT_VOICE;
  const schema = fieldSchemaPrompt(fields);
  const current = currentValuesBlock(values, fields);
  const content = flattenContent(values, 8000, fields);
  const mode = ['strict', 'proofread', 'rewrite'].includes(fidelity)
    ? fidelity
    : 'rewrite';
  const inLanguage = languageRule(language);

  const jsonRule = `Return a JSON object whose keys are exactly those field paths.
Richtext fields must be markdown (## / ###, paragraphs, lists).
Date fields: ISO 8601. Prefer the publication date stated in the source. If none, use today (UTC).
Do not invent URLs, phone numbers, customers, or claims.
Do not output fields that were not listed.`;

  if (action === 'alt') {
    const title =
      fields.find((field) => field.kind === 'text')?.path || '';
    return {
      system: `${tone}
${inLanguage}
Write concise image alt text.
JSON: { "items": [ { "id": number, "alternativeText": string } ] }
- one sentence, max 125 characters
- describe the image, no "image of"
- use the filename and page context`,
      user: `Page title: ${title ? textAt(values, title) || '(none)' : '(none)'}
Output language: ${language?.name || language?.code || 'match the source'}
Editor notes: ${brief || '(none)'}
Images:
${imageJson}`,
    };
  }

  if (action === 'seo') {
    return {
      system: `${tone}
${inLanguage}
Generate on-page SEO fields for this content type.
${jsonRule}
${schema}`,
      user: `Editor notes: ${brief || '(none)'}
Output language: ${language?.name || language?.code || 'match the source'}
Current values:
${current || '(empty)'}
Page content:
${content || '(empty)'}`,
    };
  }

  if (action === 'translate') {
    return {
      system: `${tone}

Translate the listed fields into ${targetLanguage || targetLocale || 'the target language'}.
Keep meaning, facts, numbers, units, and proper names.
Do not add claims, examples, or extra paragraphs.
Richtext stays markdown with the same headings and lists.
SEO fields must still satisfy min/max lengths in the target language.
${jsonRule}
${schema}`,
      user: `Source locale: ${sourceLocale || '(unknown)'}
Target locale: ${targetLocale || '(unknown)'}
Fields to translate:
${current || '(empty)'}`,
    };
  }

  const sourceBlock = source
    ? `Source: ${source.url || 'uploaded document'}
Source title: ${source.title || '(none)'}
Source text:
${source.text}`
    : '';

  let instruction = 'Draft complete copy for the listed fields.';
  if (source && mode === 'strict') {
    instruction = `Keep the source wording. Do not rewrite, summarise, or add claims.
Map the document into the listed fields.
- Title fields: use the document title or first heading, trimmed only.
- Body/richtext: keep the document structure and sentences. Convert to markdown. Light cleanup of broken line breaks is allowed.
- Teaser and SEO: shorten only by cutting existing sentences from the source. No new phrasing.`;
  } else if (source && mode === 'proofread') {
    instruction = `Keep the source wording and meaning. Do not paraphrase, summarise, or add claims.
Only fix typos, spelling, punctuation, and broken line breaks.
Do not replace words with synonyms. Do not change numbers, names, dates, or facts.
Map the document into the listed fields.
- Title fields: use the document title or first heading, with typos fixed.
- Body/richtext: keep the document structure and sentences. Convert to markdown.
- Teaser and SEO: shorten only by cutting existing sentences from the source. Fix typos in what you keep.`;
  } else if (action === 'fromUrl' || source) {
    instruction =
      'Rewrite the source into the listed fields. Keep facts. Do not copy it verbatim. Match the site voice.';
  } else if (action === 'improve') {
    instruction =
      'Rewrite the listed fields for clarity. Keep the same meaning and facts.';
  } else if (action === 'shorten') {
    instruction =
      'Shorten the listed fields. Keep the meaning. Aim for about 60% of the original length.';
  } else if (action === 'titles') {
    instruction = 'Write short listing titles and teasers for the listed fields.';
  }

  return {
    system: `${tone}
${inLanguage}
${instruction}
${jsonRule}
${schema}`,
    user: `Editor notes: ${brief || '(none)'}
Output language: ${language?.name || language?.code || 'match the source'}
Current values:
${current || '(empty)'}
Images:
${imageJson}
Today (UTC): ${new Date().toISOString()}
${sourceBlock}`,
  };
}

function altItems(raw, values) {
  const images = imagesFromValues(values);
  const items = Array.isArray(raw.items) ? raw.items : [];
  return items
    .map((item) => {
      const id = Number(item.id);
      const match = images.find(
        (image) =>
          Number(image.id) === id ||
          (item.documentId && image.documentId === item.documentId),
      );
      if (!match?.id) return null;
      return {
        id: match.id,
        name: match.name,
        alternativeText: clip(item.alternativeText, 125),
      };
    })
    .filter(Boolean);
}

function normalizeResult(action, raw, values, fields, extras = {}) {
  if (action === 'alt') {
    return { fields: {}, items: altItems(raw, values) };
  }

  const collected = collectGeneratedFields(raw, fields);
  const encoded = {};
  for (const field of fields) {
    const value = collected[field.path];
    if (!value) continue;
    if (field.kind === 'richtext') {
      encoded[field.path] = value;
    } else {
      encoded[field.path] = encodeFieldValue(field, value, extras);
    }
  }

  const result = { fields: encoded };
  if (action === 'all' || action === 'fromUrl') {
    result.items = altItems(raw, values);
  }
  return result;
}

function needsSource(action, brief, values, sourceUrl, fields, document) {
  if (action === 'translate' || action === 'alt') return false;
  if (document?.content || document?.data || document?.buffer) return false;
  if (action === 'fromUrl') return !asString(sourceUrl);
  if (asString(brief) || asString(sourceUrl)) return false;
  return !fields.some((field) => textAt(values, field.path));
}

export default ({ strapi }) => ({
  actions: ACTIONS,

  async run({
    action,
    brief,
    values,
    sourceUrl,
    uid,
    document,
    fidelity: requestedFidelity,
    provider: requestedProvider,
    model: requestedModel,
    sourceLocale,
    targetLocale,
    targetLanguage,
    locale: requestedLocale,
  }) {
    if (!ACTIONS.includes(action)) {
      const error = new Error(`Unknown action: ${action}`);
      error.status = 400;
      throw error;
    }

    const settings = await strapi.plugin('ai-assistant').service('settings').read();
    const resolvedUid = resolveUid(uid, settings.contentTypes);
    const typeConfig = settings.contentTypes.find((item) => item.uid === resolvedUid);
    if (resolvedUid && typeConfig && !typeConfig.enabled) {
      const error = new Error(
        'This content type is not enabled for AI Assistant.',
      );
      error.status = 400;
      throw error;
    }
    const fields = fieldsForAction(typeConfig?.fields || [], action);
    const fidelity = ['strict', 'proofread'].includes(requestedFidelity)
      ? requestedFidelity
      : 'rewrite';

    const provider =
      requestedProvider && settings.available.includes(requestedProvider)
        ? requestedProvider
        : settings.provider;
    if (!provider) {
      const error = new Error(
        'No AI provider configured. Add an API key in Settings → AI Assistant.',
      );
      error.status = 400;
      throw error;
    }

    const model = resolveModel(
      provider,
      requestedModel ||
        (provider === settings.provider ? settings.model : ''),
    );

    if (action === 'alt' && imagesFromValues(values).length === 0) {
      const error = new Error('This entry has no images to caption.');
      error.status = 400;
      throw error;
    }

    let source = null;
    if (document?.content || document?.data || document?.buffer) {
      source = await extractUploaded(document);
    } else if (asString(sourceUrl) || action === 'fromUrl') {
      source = await fetchPage(sourceUrl || brief);
    } else if (needsSource(action, brief, values, sourceUrl, fields, document)) {
      const error = new Error(
        'Add a brief, a URL, a document, or some existing text first.',
      );
      error.status = 400;
      throw error;
    }

    const language = resolveLocale(settings.locales, requestedLocale);

    const prompt = buildPrompt(action, {
      brief: asString(brief),
      values,
      source,
      voice: settings.voice,
      fields,
      fidelity,
      sourceLocale,
      targetLocale,
      targetLanguage,
      language,
    });
    const raw = await strapi
      .plugin('ai-assistant')
      .service('llm')
      .complete({ provider, model, ...prompt });

    const extras = {
      title: fields.find((field) => field.kind === 'text')
        ? textAt(values, fields.find((field) => field.kind === 'text').path)
        : '',
    };

    const result = normalizeResult(action, raw, values, fields, extras);
    const mediaFields = includedImageFields(typeConfig);
    if (
      source &&
      mediaFields.length &&
      (action === 'all' || action === 'fromUrl')
    ) {
      try {
        const alt =
          primaryGeneratedTitle(result, fields) ||
          asString(source.title) ||
          asString(brief) ||
          'Source image';
        const attached = await attachSourceImages(
          strapi,
          source,
          typeConfig,
          alt,
          values,
        );
        for (const item of attached) {
          if (item.file) result.fields[item.path] = item.file;
        }
        if (!attached.length) {
          result.imageNote =
            'No image could be imported from the source. Check that an image field is enabled and the URL or document contains a usable image.';
        }
      } catch (error) {
        strapi.log.warn('[ai-assistant] could not attach source image', error);
      }
    }

    return {
      action,
      provider,
      model,
      uid: typeConfig?.uid || resolvedUid || null,
      fields: [...fields, ...mediaFields],
      fidelity,
      locale: language?.code || null,
      language: language?.name || null,
      source,
      result,
    };
  },
});
