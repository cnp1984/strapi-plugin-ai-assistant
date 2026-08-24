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
const {  assignPath, getByPath  } = pathsMod;
const {  copySharedFields, isLocalizedType, listLocales  } = locales;

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function asString(value) {
  return typeof value === 'string' ? value.trim() : '';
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

export default ({ strapi }) => ({
  async run({ uid, documentId, sourceLocale, targets, values, provider, model }) {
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
    if (!asString(documentId)) {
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

      await strapi.documents(typeConfig.uid).update({
        documentId,
        locale: locale.code,
        status: 'draft',
        data,
      });

      done.push({
        code: locale.code,
        name: locale.name,
        title,
        path: `/content-manager/collection-types/${typeConfig.uid}/${documentId}?locale=${encodeURIComponent(locale.code)}`,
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
