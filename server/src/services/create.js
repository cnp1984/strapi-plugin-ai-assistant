import contentTypes from '../content-types';
import pathsMod from '../paths';
import sourceImage from '../source-image';
import localesMod from '../locales';

const { 
  buildCreateData,
  primaryMarkdown,
  primaryTeaser,
  primaryTitle,
  resolveUid,
  slugPath,
 } = contentTypes;
const {  assignPath  } = pathsMod;
const {  publicSource  } = sourceImage;
const {  isLocalizedType, resolveLocale  } = localesMod;

function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function slugify(text) {
  const slug = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return slug || 'draft';
}

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function looksLikeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function editorPath(uid, documentId, locale) {
  const base = `/content-manager/collection-types/${uid}/${documentId}`;
  if (!locale) return base;
  return `${base}?plugins[i18n][locale]=${encodeURIComponent(locale)}`;
}

export default ({ strapi }) => ({
  async uniqueSlug(uid, field, title, locale) {
    const name = String(field || 'slug').split('.').pop();
    const base = slugify(title);
    for (let index = 0; index < 30; index += 1) {
      const slug = index === 0 ? base : `${base}-${index + 1}`;
      const query = {
        filters: { [name]: { $eq: slug } },
        fields: [name],
      };
      if (locale) query.locale = locale;
      const existing = await strapi.documents(uid).findFirst(query);
      if (!existing) return slug;
    }
    return `${base}-${Date.now()}`;
  },

  async run({ uid, kind, brief, sourceUrl, document, fidelity, provider, model, locale: requestedLocale }) {
    const settings = await strapi.plugin('ai-assistant').service('settings').read();
    const resolved = resolveUid(uid || kind, settings.contentTypes);
    const typeConfig = settings.contentTypes.find((item) => item.uid === resolved);
    if (!typeConfig?.enabled) {
      throw fail('Choose an enabled content type.');
    }
    if (!typeConfig.capabilities.create) {
      const reason = typeConfig.createBlockers.length
        ? ` Required fields the assistant cannot fill: ${typeConfig.createBlockers.join(', ')}.`
        : '';
      throw fail(`This content type cannot be created from AI.${reason}`);
    }

    const notes = asString(brief);
    const url = asString(sourceUrl) || (looksLikeUrl(notes) ? notes : '');
    const hasDocument = Boolean(
      document?.content || document?.data || document?.buffer,
    );
    if (!notes && !url && !hasDocument) {
      throw fail('Add a title, a short brief, a public URL, or a document.');
    }

    const contentType = strapi.contentTypes[typeConfig.uid];
    const language = resolveLocale(settings.locales, requestedLocale);
    const locale =
      isLocalizedType(strapi, contentType) && language?.code
        ? language.code
        : undefined;

    const seed = {};
    const titleField = (typeConfig.fields || []).find(
      (field) => field.included && field.kind === 'text',
    );
    if (notes && !url && !hasDocument && titleField) {
      assignPath(seed, titleField.path, notes);
    }

    const generated = await strapi.plugin('ai-assistant').service('generate').run({
      action: url || hasDocument ? 'fromUrl' : 'all',
      uid: typeConfig.uid,
      brief: notes,
      sourceUrl: url,
      document: hasDocument ? document : undefined,
      fidelity,
      values: seed,
      provider,
      model,
      locale: language?.code || requestedLocale,
    });

    const result = generated.result || {};
    const title = primaryTitle(typeConfig, result, notes) || typeConfig.label;
    const teaser = primaryTeaser(typeConfig, result, title);
    const slugField = slugPath(contentType || {});
    const slug = slugField
      ? await this.uniqueSlug(typeConfig.uid, slugField, title, locale)
      : undefined;

    const data = buildCreateData(strapi, typeConfig, result, {
      title: title.slice(0, 255),
      teaser,
      slug,
      bodyMarkdown: primaryMarkdown(typeConfig, result),
    });

    let imagePaths = [];
    for (const field of typeConfig.fields || []) {
      if (!field.included || field.kind !== 'media') continue;
      const file = result.fields?.[field.path];
      const id = file && typeof file === 'object' ? file.id : file;
      if (!id) continue;
      assignPath(data, field.path, id);
      imagePaths.push(field.path);
    }

    const created = await strapi.documents(typeConfig.uid).create({
      data,
      status: 'draft',
      ...(locale ? { locale } : {}),
    });

    if (!created?.documentId) {
      throw fail('The draft was generated but could not be saved.', 500);
    }

    return {
      uid: typeConfig.uid,
      documentId: created.documentId,
      locale: locale || created.locale || null,
      path: editorPath(typeConfig.uid, created.documentId, locale),
      title,
      imagePaths,
      source: publicSource(generated.source || null),
    };
  },
});
