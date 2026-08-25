import contentTypesMod from './content-types';

const { isTiptapField, flattenAttributes } = contentTypesMod;

const TEXT_TYPES = new Set(['string', 'text', 'richtext', 'blocks', 'email']);
const SKIP_NAME = /(url|slug|canonicalurl|videourl|ctaurl|metarobots|metaviewport|googleanalyticsid|button|password|token|apikey|secret|hash)/i;

function humanize(name) {
  return String(name || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .trim();
}

function pathLabel(path) {
  return String(path || '')
    .split('.')
    .slice(0, -1)
    .join(' → ');
}

function kindForField(attr, customField) {
  if (attr.type === 'uid') return 'slug';
  if (isTiptapField({ customField, attr })) return 'richtext';
  if (attr.type === 'richtext' || attr.type === 'blocks') return 'richtext';
  return 'text';
}

function isPlainIndexable(attr, name) {
  if (!attr) return false;
  if (attr.type === 'uid') return true;
  if (attr.customField && !isTiptapField({ customField: attr.customField, attr })) {
    return false;
  }
  if (!TEXT_TYPES.has(attr.type) && !isTiptapField({ customField: attr.customField, attr })) {
    return false;
  }
  return true;
}

function defaultExcluded(field) {
  if (SKIP_NAME.test(String(field.name))) return true;
  if (SKIP_NAME.test(String(field.path))) return true;
  return false;
}

function componentHasText(strapi, componentUid, seen = new Set()) {
  if (!componentUid || seen.has(componentUid)) return false;
  seen.add(componentUid);
  const component = strapi.components[componentUid];
  const attrs = component?.attributes || {};
  for (const [, attr] of Object.entries(attrs)) {
    if (!attr) continue;
    if (
      TEXT_TYPES.has(attr.type) ||
      attr.type === 'uid' ||
      isTiptapField({ customField: attr.customField, attr })
    ) {
      return true;
    }
    if (attr.type === 'component') {
      if (componentHasText(strapi, attr.component, seen)) return true;
    }
  }
  return false;
}

function walkIndexable(strapi, attributes, prefix = '', depth = 0, out = []) {
  for (const [name, attr] of Object.entries(attributes || {})) {
    if (!attr) continue;
    if (attr.type === 'relation' || attr.type === 'media' || attr.type === 'password') {
      continue;
    }

    const path = prefix ? `${prefix}.${name}` : name;

    if (attr.type === 'dynamiczone') {
      const anyHasText = (attr.components || []).some((uid) =>
        componentHasText(strapi, uid),
      );
      if (!anyHasText) continue;
      out.push({
        path,
        name,
        type: 'dynamiczone',
        kind: 'zone',
        depth,
        components: attr.components || [],
      });
      continue;
    }

    if (attr.type === 'component') {
      if (!componentHasText(strapi, attr.component)) continue;
      if (attr.repeatable) {
        out.push({
          path,
          name,
          type: 'component',
          kind: 'repeatable',
          depth,
          component: attr.component,
        });
        continue;
      }
      if (depth >= 3) continue;
      const nested = strapi.components[attr.component];
      if (nested) {
        walkIndexable(strapi, nested.attributes, path, depth + 1, out);
      }
      continue;
    }

    if (!isPlainIndexable(attr, name)) continue;
    out.push({
      path,
      name,
      type: attr.type,
      kind: kindForField(attr, attr.customField),
      depth,
      customField: attr.customField || null,
      required: Boolean(attr.required),
    });
  }
  return out;
}

function indexableInventory(strapi, contentType) {
  return walkIndexable(strapi, contentType?.attributes || {});
}

function componentLabelList(strapi, components) {
  const names = (components || [])
    .map((uid) => {
      const info = strapi.components[uid]?.info;
      return info?.displayName || uid;
    })
    .filter(Boolean);
  return names.join(', ');
}

function toPublicSearchField(strapi, field, excluded) {
  const base = {
    path: field.path,
    name: field.name,
    label: humanize(field.name),
    group: pathLabel(field.path),
    kind: field.kind,
    depth: field.depth,
    included: !excluded.has(field.path),
  };
  if (field.kind === 'zone') {
    base.hint = `dynamic zone · text from ${componentLabelList(strapi, field.components) || 'blocks'}`;
  } else if (field.kind === 'repeatable') {
    base.hint = 'repeatable component · all text';
  } else if (field.kind === 'slug') {
    base.hint = 'slug';
  } else if (field.kind === 'richtext') {
    base.hint = 'rich text';
  }
  return base;
}

function buildSearchFields(strapi, contentType, stored) {
  const inventory = indexableInventory(strapi, contentType);
  const excluded = new Set(
    Array.isArray(stored?.searchExcluded)
      ? stored.searchExcluded
      : inventory.filter(defaultExcluded).map((field) => field.path),
  );
  return {
    inventory,
    searchFields: inventory.map((field) =>
      toPublicSearchField(strapi, field, excluded),
    ),
    searchExcluded: [...excluded].filter((path) =>
      inventory.some((field) => field.path === path),
    ),
  };
}

function normalizeStoredSearch(strapi, stored, incoming) {
  const contentType = strapi.contentTypes[stored?.uid || incoming?.uid];
  if (!contentType) return { searchEnabled: false, searchExcluded: [] };
  const inventory = indexableInventory(strapi, contentType);
  const allowed = new Set(inventory.map((field) => field.path));
  const rawExcluded = Array.isArray(incoming?.searchExcluded)
    ? incoming.searchExcluded
    : Array.isArray(stored?.searchExcluded)
      ? stored.searchExcluded
      : inventory.filter(defaultExcluded).map((field) => field.path);
  return {
    searchEnabled: Boolean(
      incoming?.searchEnabled ?? stored?.searchEnabled ?? false,
    ),
    searchExcluded: rawExcluded.filter((path) => allowed.has(path)),
  };
}

function populateFromAttributes(strapi, attributes, depth = 0) {
  const populate = {};
  if (!attributes || depth > 5) return populate;
  for (const [name, attr] of Object.entries(attributes)) {
    if (!attr) continue;
    if (attr.type === 'media' || attr.type === 'relation' || attr.type === 'password') {
      continue;
    }
    if (attr.type === 'component') {
      const nested = strapi.components[attr.component];
      const inner = populateFromAttributes(strapi, nested?.attributes, depth + 1);
      populate[name] = Object.keys(inner).length ? { populate: inner } : true;
    } else if (attr.type === 'dynamiczone') {
      const on = {};
      for (const uid of attr.components || []) {
        const nested = strapi.components[uid];
        const inner = populateFromAttributes(strapi, nested?.attributes, depth + 1);
        on[uid] = Object.keys(inner).length ? { populate: inner } : true;
      }
      populate[name] = { on };
    }
  }
  return populate;
}

function buildIndexPopulate(strapi, contentType) {
  const populate = populateFromAttributes(strapi, contentType?.attributes);
  return Object.keys(populate).length ? populate : undefined;
}

export default {
  indexableInventory,
  buildSearchFields,
  normalizeStoredSearch,
  defaultExcluded,
  buildIndexPopulate,
};
