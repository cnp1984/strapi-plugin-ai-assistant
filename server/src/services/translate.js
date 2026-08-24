import contentTypes from '../content-types';
import pathsMod from '../paths';
import locales from '../locales';

const {
  buildCreateData,
  encodeFieldValue,
  fieldsForAction,
  primaryTitle,
  resolveUid,
  slugPath,
} = contentTypes;
const { assignPath, getByPath } = pathsMod;
const { copySharedFields, isLocalizedType, listLocales } = locales;

const META_KEYS = new Set([
  'id',
  'documentId',
  'locale',
  'localizations',
  'createdAt',
  'updatedAt',
  'publishedAt',
  'createdBy',
  'updatedBy',
  'status',
]);

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function asString(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function mediaId(value) {
  if (value == null) return undefined;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'object') return value.id;
  return undefined;
}

function hasTranslatableText(values, fields) {
  return fields.some((field) => {
    const current = getByPath(values, field.path);
    if (typeof current === 'string') return current.trim().length > 0;
    return Boolean(current);
  });
}

function sanitizeLocaleData(data) {
  const out = {};
  for (const [key, value] of Object.entries(data || {})) {
    if (META_KEYS.has(key)) continue;
    out[key] = value;
  }
  return out;
}

function editorPath(uid, documentId, locale) {
  const base = `/content-manager/collection-types/${uid}/${documentId}`;
  if (!locale) return base;
  return `${base}?plugins[i18n][locale]=${encodeURIComponent(locale)}`;
}

async function resolveDocumentId(strapi, uid, raw) {
  const value = asString(raw);
  if (!value) return '';

  const byDocumentId = await strapi.db.query(uid).findOne({
    where: { documentId: value },
    select: ['id', 'documentId'],
  });
  if (byDocumentId?.documentId) return byDocumentId.documentId;

  if (/^\d+$/.test(value)) {
    const byId = await strapi.db.query(uid).findOne({
      where: { id: Number(value) },
      select: ['id', 'documentId'],
    });
    if (byId?.documentId) return byId.documentId;
  }

  return '';
}

/**
 * Strapi 5 `documents().update()` creates a missing locale by inserting a row,
 * but `documentId` is non-writable so the validator strips it and the DB
 * default mints a new document. Pin the row back onto the source document.
 */
async function saveLinkedLocale(strapi, uid, documentId, locale, data) {
  const saved = await strapi.documents(uid).update({
    documentId,
    locale,
    status: 'draft',
    data: sanitizeLocaleData(data),
  });

  if (!saved?.id) {
    throw fail(
      'Could not save this locale against the original entry. Save the source entry first.',
      500,
    );
  }

  if (saved.locale && saved.locale !== locale) {
    throw fail(
      `Strapi saved the translation on locale "${saved.locale}" instead of "${locale}".`,
      500,
    );
  }

  if (saved.documentId === documentId) return saved;

  strapi.log.warn(
    `[ai-assistant] Relinking ${uid} locale ${locale} from ${saved.documentId} to ${documentId}`,
  );

  await strapi.db.query(uid).update({
    where: { id: saved.id },
    data: { documentId },
  });

  const linked = await strapi.db.query(uid).findOne({
    where: { id: saved.id },
    select: ['id', 'documentId', 'locale'],
  });

  if (linked?.documentId !== documentId) {
    throw fail(
      'The translation was saved as a new entry instead of a linked locale.',
      500,
    );
  }

  return { ...saved, documentId };
}

export default ({ strapi }) => ({
  async run({ uid, documentId: rawDocumentId, sourceLocale, targets, values, provider, model }) {
    const settings = await strapi.plugin('ai-assistant').service('settings').read();
    const resolved = resolveUid(uid, settings.contentTypes);
    const typeConfig = settings.contentTypes.find((item) => item.uid === resolved);
    if (!typeConfig?.enabled) {
      throw fail('This content type is not enabled for AI Assistant.');
    }

    const contentType = strapi.contentTypes[typeConfig.uid];
    if (!isLocalizedType(strapi, contentType)) {
      throw fail('This content type is not localized.');
    }

    const documentId = await resolveDocumentId(strapi, typeConfig.uid, rawDocumentId);
    if (!documentId) {
      throw fail('Save this entry first, then translate it.');
    }
    if (!settings.provider) {
      throw fail('No AI provider configured. Add an API key in Settings → AI Assistant.');
    }

    const locales = await listLocales(strapi);
    if (locales.length < 2) {
      throw fail('Add another locale in Settings → Internationalization.');
    }

    const source = asString(sourceLocale) || locales.find((item) => item.isDefault)?.code || '';
    const wanted = Array.isArray(targets) ? targets.map(asString).filter(Boolean) : [];
    const other = locales.filter((item) => item.code !== source);
    const selected =
      wanted.includes('*') || wanted.length === 0
        ? other
        : other.filter((item) => wanted.includes(item.code));

    if (!selected.length) {
      throw fail('Choose a locale that is not the one you are editing.');
    }

    const fields = fieldsForAction(typeConfig.fields || [], 'translate');
    const form = values && typeof values === 'object' ? values : {};
    if (!hasTranslatableText(form, fields)) {
      throw fail('Write or generate the current locale first, then translate.');
    }

    const create = strapi.plugin('ai-assistant').service('create');
    const generate = strapi.plugin('ai-assistant').service('generate');
    const done = [];

    for (const locale of selected) {
      const generated = await generate.run({
        action: 'translate',
        uid: typeConfig.uid,
        values: form,
        sourceLocale: source,
        targetLocale: locale.code,
        targetLanguage: locale.name,
        provider,
        model,
      });

      const result = generated.result || {};
      const title = primaryTitle(typeConfig, result) || typeConfig.label;
      const slugField = slugPath(contentType);
      const slug = slugField
        ? await create.uniqueSlug(typeConfig.uid, slugField, title, locale.code)
        : undefined;

      const data = {
        ...copySharedFields(strapi, contentType, form),
        ...buildCreateData(
          strapi,
          typeConfig,
          result,
          { title, slug },
          { fillMissingDates: false, seedZones: false },
        ),
      };

      for (const field of typeConfig.fields || []) {
        if (!field.included) continue;
        if (field.kind === 'date') {
          const raw = getByPath(form, field.path);
          if (raw) assignPath(data, field.path, encodeFieldValue(field, raw));
        }
        if (field.kind === 'media') {
          const id = mediaId(getByPath(form, field.path));
          if (id) assignPath(data, field.path, id);
        }
      }

      await saveLinkedLocale(strapi, typeConfig.uid, documentId, locale.code, data);

      done.push({
        code: locale.code,
        name: locale.name,
        title,
        path: editorPath(typeConfig.uid, documentId, locale.code),
      });
    }

    return {
      uid: typeConfig.uid,
      documentId,
      sourceLocale: source,
      locales: done,
    };
  },
});
