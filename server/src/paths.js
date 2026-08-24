function getByPath(value, path) {
  if (!path || value == null) return undefined;
  return String(path)
    .split('.')
    .reduce((current, key) => {
      if (current == null || typeof current !== 'object') return undefined;
      return current[key];
    }, value);
}

function assignPath(target, path, value) {
  const parts = String(path).split('.');
  let node = target;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const key = parts[index];
    if (!node[key] || typeof node[key] !== 'object' || Array.isArray(node[key])) {
      node[key] = {};
    }
    node = node[key];
  }
  node[parts[parts.length - 1]] = value;
  return target;
}

function setAtPath(values, path, value) {
  const parts = String(path).split('.');
  const root = parts[0];
  if (parts.length === 1) {
    return { root, next: value };
  }

  const current =
    values?.[root] && typeof values[root] === 'object' && !Array.isArray(values[root])
      ? values[root]
      : {};
  const clone = { ...current };
  assignPath(clone, parts.slice(1).join('.'), value);
  return { root, next: clone };
}

export default {
  getByPath,
  assignPath,
  setAtPath,
};
