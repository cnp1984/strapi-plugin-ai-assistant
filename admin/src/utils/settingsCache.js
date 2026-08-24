let cached = null;

export function getSettingsCache() {
  return cached;
}

export function setSettingsCache(data) {
  cached = data || null;
  return cached;
}
