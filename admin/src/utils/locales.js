export function defaultLocaleCode(locales = []) {
  return locales.find((item) => item.isDefault)?.code || locales[0]?.code || '';
}

export function localeByCode(locales = [], code) {
  const wanted = String(code || '');
  return locales.find((item) => item.code === wanted) || null;
}

export function pickLocaleCode(locales = [], preferred) {
  if (localeByCode(locales, preferred)) return preferred;
  return defaultLocaleCode(locales);
}

export function localePayload(locales = [], preferred) {
  const code = pickLocaleCode(locales, preferred);
  const item = localeByCode(locales, code);
  return {
    locale: code,
    language: item?.name || code,
  };
}
