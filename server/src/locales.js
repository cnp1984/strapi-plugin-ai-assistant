async function listLocales(strapi) {
  const i18n = strapi.plugin('i18n');
  if (!i18n?.service('locales')) return [];
  const service = i18n.service('locales');
  let rows = await service.find();
  if (typeof service.setIsDefault === 'function') {
    rows = await service.setIsDefault(rows);
  }
  return (Array.isArray(rows) ? rows : []).map((item) => ({
    code: item.code,
    name: item.name || item.code,
    isDefault: Boolean(item.isDefault),
  }));
}

function isLocalizedType(strapi, contentType) {
  const i18n = strapi.plugin('i18n');
  const check = i18n?.service('content-types')?.isLocalizedContentType;
  if (typeof check === 'function' && check(contentType)) return true;
  if (contentType?.pluginOptions?.i18n?.localized) return true;
  return Boolean(contentType?.attributes?.locale);
}

function copySharedFields(strapi, contentType, entry) {
  const copy = strapi.plugin('i18n')?.service('content-types')?.copyNonLocalizedAttributes;
  if (typeof copy !== 'function' || !entry) return {};
  try {
    return copy(contentType, entry) || {};
  } catch {
    return {};
  }
}

function resolveLocale(locales, code) {
  const list = Array.isArray(locales) ? locales : [];
  const wanted = String(code || '').trim();
  if (wanted) {
    const match = list.find((item) => item.code === wanted);
    if (match) return match;
  }
  return list.find((item) => item.isDefault) || list[0] || null;
}

export default {
  listLocales,
  isLocalizedType,
  copySharedFields,
  resolveLocale,
};
