import paths from './paths';
import locales from './locales';
import tiptap from './tiptap';

const {  assignPath, getByPath  } = paths;
const {  isLocalizedType  } = locales;
const { 
  markdownToBlocks,
  markdownToHtml,
  markdownToTiptap,
 } = tiptap;

const KIND_ALIASES = {
  news: 'api::new.new',
  post: 'api::post.post',
};

const TITLE_NAMES = new Set(['title', 'name', 'headline', 'heading', 'tittle']);
const TEASER_NAMES = new Set([
  'description',
  'teaser',
  'excerpt',
  'summary',
  'subtitle',
  'navigationtitle',
]);

function norm(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[\s_-]/g, '');
}

function humanize(name) {
  return String(name || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .trim();
}

function isUserType(contentType) {
  return Boolean(contentType?.uid?.startsWith('api::'));
}

function isTiptapField(field) {
  const custom = String(field?.customField || field?.attr?.customField || '');
  return /tiptap|richtext/i.test(custom);
}

function flattenAttributes(strapi, attributes, prefix = '', depth = 0) {
  const fields = [];
  for (const [name, attr] of Object.entries(attributes || {})) {
    if (!attr || attr.type === 'relation' || attr.type === 'dynamiczone') {
      continue;
    }
    const path = prefix ? `${prefix}.${name}` : name;
    if (attr.type === 'component') {
      if (attr.repeatable || depth >= 3) continue;
      fields.push({
        path,
        name,
        type: 'component',
        component: attr.component,
        required: Boolean(attr.required),
        default: attr.default,
        depth,
        attr,
      });
      const component = strapi.components[attr.component];
      if (component) {
        fields.push(
          ...flattenAttributes(strapi, component.attributes, path, depth + 1),
        );
      }
      continue;
    }

    fields.push({
      path,
      name,
      type: attr.type,
      customField: attr.customField,
      required: Boolean(attr.required),
      default: attr.default,
      enum: attr.enum,
      depth,
      attr,
    });
  }
  return fields;
}

function findField(fields, path) {
  return fields.find((field) => field.path === path) || null;
}

const COVER_NAMES = new Set([
  'image',
  'cover',
  'featured',
  'thumbnail',
  'photo',
  'picture',
  'metaimage',
  'heroimage',
  'featuredimage',
]);
const SKIP_MEDIA_NAMES = new Set([
  'logo',
  'favicon',
  'icon',
  'video',
  'file',
  'document',
  'attachment',
]);

function isImageMedia(field) {
  const attr = field?.attr || field;
  if ((field?.type || attr?.type) !== 'media') return false;
  if (attr?.multiple) return false;
  const allowed = attr?.allowedTypes;
  if (Array.isArray(allowed) && allowed.length && !allowed.includes('images')) {
    return false;
  }
  return true;
}

function fieldKind(field) {
  if (isImageMedia(field)) return 'media';
  if (isTiptapField(field) || field.type === 'richtext' || field.type === 'blocks') {
    return 'richtext';
  }
  if (field.type === 'date' || field.type === 'datetime') return 'date';
  const name = norm(field.name);
  const path = String(field.path || '').toLowerCase();
  if (
    path.includes('.seo.') ||
    path.startsWith('seo.') ||
    name.startsWith('meta') ||
    name === 'keywords'
  ) {
    return 'seo';
  }
  return 'text';
}

function isUnknownCustomField(field) {
  if (field.type !== 'customField' && !field.customField) return false;
  return !isTiptapField(field);
}

function isUrlish(field) {
  return /(url|canonicalurl|videourl|ctaurl)$/i.test(norm(field.name));
}

function isFillable(field) {
  if (isImageMedia(field)) return true;
  if (['component', 'media', 'uid', 'relation', 'dynamiczone'].includes(field.type)) {
    return false;
  }
  if (field.type === 'date' || field.type === 'datetime') return true;
  if (
    [
      'boolean',
      'enumeration',
      'time',
      'integer',
      'float',
      'decimal',
      'biginteger',
      'json',
      'password',
    ].includes(field.type)
  ) {
    return false;
  }
  if (isUnknownCustomField(field)) return false;
  return (
    ['string', 'text', 'email', 'richtext', 'blocks', 'customField'].includes(
      field.type,
    ) || isTiptapField(field)
  );
}

function defaultExcluded(field) {
  if (fieldKind(field) === 'media') {
    const name = norm(field.name);
    if (SKIP_MEDIA_NAMES.has(name)) return true;
    if (COVER_NAMES.has(name) || name.endsWith('image')) return false;
    return true;
  }
  if (isUrlish(field)) return true;
  if (['canonicalurl', 'metarobots', 'metaviewport', 'googleanalyticsid'].includes(
    norm(field.name),
  )) {
    return true;
  }
  if (/button/i.test(field.path)) return true;
  if (field.depth >= 2 && fieldKind(field) !== 'seo') return true;
  return false;
}

function toPublicField(field, excluded) {
  return {
    path: field.path,
    name: field.name,
    label: humanize(field.name),
    group: field.path.includes('.')
      ? field.path.split('.').slice(0, -1).join(' → ')
      : '',
    type: field.type,
    customField: field.customField || null,
    required: Boolean(field.required),
    maxLength: field.attr?.maxLength,
    minLength: field.attr?.minLength,
    kind: fieldKind(field),
    included: !excluded.has(field.path),
  };
}

function lockedReasons(strapi, contentType) {
  const reasons = [];
  for (const [name, attr] of Object.entries(contentType.attributes || {})) {
    if (attr.type === 'uid') reasons.push({ path: name, reason: 'generated from the title' });
    else if (attr.type === 'media' && !isImageMedia({ type: 'media', name, attr })) {
      reasons.push({ path: name, reason: 'media' });
    }
    else if (attr.type === 'relation') reasons.push({ path: name, reason: 'relation' });
    else if (attr.type === 'dynamiczone') reasons.push({ path: name, reason: 'dynamic zone' });
    else if (attr.type === 'boolean' || attr.type === 'enumeration') {
      reasons.push({ path: name, reason: attr.type });
    }
  }
  return reasons;
}

function hasMedia(fields) {
  return fields.some((field) => field.type === 'media');
}

function defaultEnabled(contentType, inventory, fields) {
  const included = inventory.filter((field) => field.included);
  if (included.some((field) => field.kind === 'richtext')) return true;
  if (included.some((field) => field.kind === 'seo')) return true;
  return contentType.kind === 'singleType' && hasMedia(fields);
}

function slugPath(contentType) {
  const entry = Object.entries(contentType.attributes || {}).find(
    ([, attr]) => attr.type === 'uid',
  );
  return entry ? entry[0] : '';
}

function createBlockers(strapi, contentType, inventory) {
  const included = new Set(
    inventory.filter((field) => field.included).map((field) => field.path),
  );
  const hasTitle = inventory.some(
    (field) => field.included && field.kind === 'text',
  );
  const blockers = [];

  const walk = (attributes, prefix) => {
    for (const [name, attr] of Object.entries(attributes || {})) {
      if (!attr?.required) continue;
      const path = prefix ? `${prefix}.${name}` : name;
      if (attr.default !== undefined) continue;
      if (included.has(path)) continue;
      if (attr.type === 'uid' && hasTitle) continue;
      if (attr.type === 'boolean') continue;
      if (isImageMedia({ type: 'media', name, attr })) continue;
      if (attr.type === 'enumeration' && attr.enum?.length) continue;
      if (attr.type === 'dynamiczone' && pickSeedComponent(strapi, attr)) continue;
      if (attr.type === 'component' && !attr.repeatable) {
        const component = strapi.components[attr.component];
        if (component) walk(component.attributes, path);
        continue;
      }
      blockers.push(path);
    }
  };

  walk(contentType.attributes, '');
  return blockers;
}

function capabilities(contentType, inventory, fields, blockers) {
  const included = inventory.filter((field) => field.included);
  const writing = included.some((field) => field.kind === 'richtext');
  const titles = included.some((field) => field.kind === 'text');
  const seo = included.some((field) => field.kind === 'seo');
  const images = included.some((field) => field.kind === 'media');
  const dates = included.some((field) => field.kind === 'date');
  return {
    writing,
    titles,
    seo,
    images,
    dates,
    alt: hasMedia(fields),
    create:
      contentType.kind === 'collectionType' &&
      blockers.length === 0 &&
      (titles || writing),
  };
}

function describeType(strapi, contentType, stored, options = {}) {
  const rawFields = flattenAttributes(strapi, contentType.attributes);
  const fillable = rawFields.filter(isFillable);
  const excluded = new Set(
    Array.isArray(stored?.excluded)
      ? stored.excluded
      : fillable.filter(defaultExcluded).map((field) => field.path),
  );
  const inventory = fillable.map((field) => toPublicField(field, excluded));
  const blockers = createBlockers(strapi, contentType, inventory);
  const enabled = stored ? Boolean(stored.enabled) : defaultEnabled(contentType, inventory, rawFields);

  const output = {
    uid: contentType.uid,
    label: contentType.info?.displayName || contentType.info?.singularName || contentType.uid,
    kind: contentType.kind,
    enabled,
    localized: isLocalizedType(strapi, contentType),
    fields: inventory,
    locked: lockedReasons(strapi, contentType),
    slugPath: slugPath(contentType),
    capabilities: capabilities(contentType, inventory, rawFields, blockers),
    createBlockers: blockers,
  };

  if (typeof options.buildSearchFields === 'function') {
    const search = options.buildSearchFields(strapi, contentType, stored);
    output.searchEnabled = stored
      ? Boolean(stored.searchEnabled)
      : false;
    output.searchFields = search.searchFields;
  }

  return output;
}

function catalog(strapi, saved = {}, options = {}) {
  const stored =
    saved.contentTypes && typeof saved.contentTypes === 'object'
      ? saved.contentTypes
      : {};

  return Object.values(strapi.contentTypes)
    .filter(isUserType)
    .map((contentType) =>
      describeType(strapi, contentType, stored[contentType.uid], options),
    )
    .sort((left, right) => left.label.localeCompare(right.label));
}

function resolveUid(input, catalogItems) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return '';
  const aliased = KIND_ALIASES[raw] || raw;
  const match = (catalogItems || []).find((item) => item.uid === aliased);
  return match?.uid || aliased;
}

function fitSeoDescription(value, fallback) {
  let text = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 50) {
    const extra = String(fallback || '')
      .replace(/\s+/g, ' ')
      .trim();
    text = [text, extra].filter(Boolean).join(' ').trim();
  }
  const filler = 'A short summary for search results and social sharing.';
  while (text.length < 50) {
    text = `${text} ${filler}`.trim();
  }
  if (text.length > 160) {
    return `${text.slice(0, 159).trimEnd()}…`;
  }
  return text;
}

function fitSeoTitle(value, fallback) {
  const text = String(value || fallback || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= 60) return text;
  return `${text.slice(0, 59).trimEnd()}…`;
}

function fitSeoKeywords(value) {
  return String(value || '')
    .replace(/,/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!max || text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function encodeBody(field, result) {
  const markdown = typeof result?.bodyMarkdown === 'string' ? result.bodyMarkdown : String(result || '');
  const doc =
    result?.body && typeof result.body === 'object' && result.body.type === 'doc'
      ? result.body
      : markdownToTiptap(markdown);

  if (!field) return markdown;
  if (isTiptapField(field)) return JSON.stringify(doc);
  if (field.type === 'richtext') return markdownToHtml(markdown);
  if (field.type === 'blocks') return markdownToBlocks(markdown);
  return markdown;
}

function encodeDateValue(field, raw) {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const iso = raw.toISOString();
    return field.type === 'date' ? iso.slice(0, 10) : iso;
  }
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const day = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) {
    if (!day) return '';
    return field.type === 'date' ? day[1] : `${day[1]}T00:00:00.000Z`;
  }
  const iso = new Date(parsed).toISOString();
  return field.type === 'date' ? iso.slice(0, 10) : iso;
}

function encodeFieldValue(field, raw, extras = {}) {
  if (field.kind === 'date') return encodeDateValue(field, raw);
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const name = norm(field.name);
  if (field.kind === 'seo' && name === 'metatitle') {
    return fitSeoTitle(text, extras.title);
  }
  if (field.kind === 'seo' && name === 'metadescription') {
    return fitSeoDescription(text, extras.teaser || extras.title);
  }
  if (field.kind === 'seo' && name === 'keywords') {
    return fitSeoKeywords(text);
  }
  if (field.kind === 'richtext') {
    return encodeBody(field, { bodyMarkdown: text });
  }
  if (field.minLength && text.length < field.minLength) {
    return fitSeoDescription(text, extras.title);
  }
  return clip(text, field.maxLength);
}

function primaryTitle(typeConfig, result, fallback) {
  const generated = result?.fields || {};
  const texts = (typeConfig.fields || []).filter(
    (field) => field.included && field.kind === 'text' && generated[field.path],
  );
  const named = texts.find((field) => TITLE_NAMES.has(norm(field.name)));
  const pick = named || texts[0];
  return String(pick ? generated[pick.path] : fallback || '').trim();
}

function primaryTeaser(typeConfig, result, fallback) {
  const generated = result?.fields || {};
  const texts = (typeConfig.fields || []).filter(
    (field) => field.included && field.kind === 'text' && generated[field.path],
  );
  const named = texts.find((field) => TEASER_NAMES.has(norm(field.name)));
  if (named) return String(generated[named.path]).trim();
  const title = texts.find((field) => TITLE_NAMES.has(norm(field.name)));
  const other = texts.find((field) => field.path !== title?.path);
  return String(other ? generated[other.path] : fallback || '').trim();
}

function primaryMarkdown(typeConfig, result) {
  if (typeof result?.bodyMarkdown === 'string' && result.bodyMarkdown.trim()) {
    return result.bodyMarkdown.trim();
  }
  const generated = result?.fields || {};
  const rich = (typeConfig.fields || []).find(
    (field) => field.included && field.kind === 'richtext' && generated[field.path],
  );
  return rich ? String(generated[rich.path]).trim() : '';
}

function applyComponentDefaults(strapi, attributes, data, prefix = '') {
  for (const [name, attr] of Object.entries(attributes || {})) {
    const path = prefix ? `${prefix}.${name}` : name;
    if (attr.type === 'component' && !attr.repeatable) {
      const existing = getByPath(data, path);
      if (existing || attr.required) {
        if (!existing) assignPath(data, path, {});
        const component = strapi.components[attr.component];
        if (component) {
          applyComponentDefaults(strapi, component.attributes, data, path);
        }
      }
      continue;
    }
    if (getByPath(data, path) !== undefined) continue;
    if (attr.default !== undefined) {
      assignPath(data, path, attr.default);
    } else if (attr.type === 'enumeration' && attr.required && attr.enum?.[0]) {
      assignPath(data, path, attr.enum[0]);
    }
  }
}

function canSeedComponent(strapi, componentUid, seen = new Set()) {
  if (!componentUid || seen.has(componentUid)) return false;
  seen.add(componentUid);
  const attrs = strapi.components[componentUid]?.attributes || {};
  for (const attr of Object.values(attrs)) {
    if (!attr?.required || attr.default !== undefined) continue;
    if (attr.type === 'boolean' || (attr.type === 'enumeration' && attr.enum?.length)) {
      continue;
    }
    if (['media', 'relation', 'dynamiczone'].includes(attr.type)) return false;
    if (attr.type === 'component') {
      if (!canSeedComponent(strapi, attr.component, seen)) return false;
      continue;
    }
    if (
      [
        'string',
        'text',
        'uid',
        'richtext',
        'blocks',
        'customField',
        'email',
        'date',
        'datetime',
        'integer',
        'float',
        'decimal',
        'biginteger',
      ].includes(attr.type)
    ) {
      continue;
    }
    return false;
  }
  return true;
}

function hasBodySlot(attributes) {
  return Object.values(attributes || {}).some((attr) => {
    if (['richtext', 'blocks'].includes(attr.type)) return true;
    return isTiptapField({ customField: attr.customField, attr });
  });
}

function scoreSeedComponent(strapi, componentUid) {
  const component = strapi.components[componentUid];
  const fields = flattenAttributes(strapi, component?.attributes);
  let score = 1;
  if (
    fields.some(
      (field) =>
        isTiptapField(field) || field.type === 'richtext' || field.type === 'blocks',
    )
  ) {
    score += 10;
  }
  if (fields.some((field) => field.type === 'media')) score -= 6;
  if (/rich-?text/.test(componentUid)) score += 8;
  return score;
}

function pickSeedComponent(strapi, dzAttr) {
  const seedable = (dzAttr.components || []).filter((uid) =>
    canSeedComponent(strapi, uid),
  );
  if (!seedable.length) return null;
  return [...seedable].sort(
    (left, right) => scoreSeedComponent(strapi, right) - scoreSeedComponent(strapi, left),
  )[0];
}

function fillWritableFields(strapi, attributes, target, extras, result) {
  const markdown = extras.bodyMarkdown || '';
  for (const [name, attr] of Object.entries(attributes || {})) {
    if (attr.type === 'component' && !attr.repeatable) {
      const nested = strapi.components[attr.component];
      if (!nested) continue;
      if (!target[name]) {
        if (!attr.required && !hasBodySlot(nested.attributes)) continue;
        target[name] = {};
        applyComponentDefaults(strapi, nested.attributes, target[name]);
      }
      fillWritableFields(strapi, nested.attributes, target[name], extras, result);
      continue;
    }

    const current = target[name];
    const empty = current === undefined || current === null || current === '';
    if (!empty) continue;

    const field = { type: attr.type, customField: attr.customField, attr };
    if (isTiptapField(field) || ['richtext', 'blocks'].includes(attr.type)) {
      if (markdown) target[name] = encodeBody(field, { bodyMarkdown: markdown });
      continue;
    }
    if (attr.required && ['string', 'text', 'email'].includes(attr.type)) {
      target[name] = extras.title || extras.teaser || 'Draft';
    }
  }
}

function fillComponent(strapi, componentUid, extras, result) {
  const component = strapi.components[componentUid];
  const data = {};
  const attrs = component?.attributes || {};

  for (const [name, attr] of Object.entries(attrs)) {
    if (attr.type === 'component' && !attr.repeatable && attr.required) {
      data[name] = fillComponent(strapi, attr.component, extras, result);
    }
  }

  applyComponentDefaults(strapi, attrs, data);
  fillWritableFields(strapi, attrs, data, extras, result);
  return data;
}

function seedRequiredDynamicZones(strapi, contentType, data, extras, result) {
  for (const [name, attr] of Object.entries(contentType.attributes || {})) {
    if (attr.type !== 'dynamiczone' || !attr.required) continue;
    if (Array.isArray(data[name]) && data[name].length) continue;
    const componentUid = pickSeedComponent(strapi, attr);
    if (!componentUid) continue;
    data[name] = [
      {
        __component: componentUid,
        ...fillComponent(strapi, componentUid, extras, result),
      },
    ];
  }
}

function buildCreateData(strapi, typeConfig, result, extras = {}, options = {}) {
  const contentType = strapi.contentTypes[typeConfig.uid];
  const data = {};
  const generated = result?.fields || {};

  for (const field of typeConfig.fields || []) {
    if (!field.included || field.kind === 'media') continue;
    const raw = generated[field.path];
    if (raw == null || raw === '') continue;
    assignPath(data, field.path, encodeFieldValue(field, raw, extras));
  }

  if (options.fillMissingDates !== false) {
    for (const field of typeConfig.fields || []) {
      if (!field.included || field.kind !== 'date') continue;
      if (getByPath(data, field.path)) continue;
      assignPath(data, field.path, encodeDateValue(field, new Date()));
    }
  }

  const slug = slugPath(contentType);
  if (slug && extras.slug) assignPath(data, slug, extras.slug);

  applyComponentDefaults(strapi, contentType.attributes, data);
  if (options.seedZones !== false) {
    seedRequiredDynamicZones(strapi, contentType, data, extras, result);
  }
  return data;
}

function normalizeStoredTypes(input, strapi, options = {}) {
  if (!input) return undefined;
  const items = Array.isArray(input)
    ? input
    : Object.entries(input).map(([uid, value]) => ({ uid, ...value }));
  const stored = {};
  const searchInventory = options.searchInventory;
  for (const item of items) {
    if (!item?.uid || !strapi.contentTypes[item.uid]) continue;
    const contentType = strapi.contentTypes[item.uid];
    const allowed = new Set(
      flattenAttributes(strapi, contentType.attributes)
        .filter(isFillable)
        .map((field) => field.path),
    );
    const entry = {
      enabled: Boolean(item.enabled),
      excluded: (Array.isArray(item.excluded) ? item.excluded : []).filter((path) =>
        allowed.has(path),
      ),
    };
    if (searchInventory) {
      const inventory = searchInventory(strapi, contentType) || [];
      const searchAllowed = new Set(inventory.map((field) => field.path));
      const rawSearch = Array.isArray(item.searchExcluded)
        ? item.searchExcluded
        : [];
      entry.searchEnabled = Boolean(item.searchEnabled);
      entry.searchExcluded = rawSearch.filter((path) => searchAllowed.has(path));
    }
    stored[item.uid] = entry;
  }
  return stored;
}

function fieldsForAction(fields, action) {
  const list = (fields || []).filter(
    (field) => field.included && field.kind !== 'media',
  );
  if (action === 'seo') return list.filter((field) => field.kind === 'seo');
  if (action === 'titles') return list.filter((field) => field.kind === 'text');
  if (action === 'translate') {
    return list.filter((field) =>
      ['text', 'richtext', 'seo'].includes(field.kind),
    );
  }
  if (action === 'improve' || action === 'shorten' || action === 'draft') {
    return list.filter((field) => field.kind === 'text' || field.kind === 'richtext');
  }
  return list;
}

export default {
  KIND_ALIASES,
  catalog,
  resolveUid,
  describeType,
  flattenAttributes,
  findField,
  encodeBody,
  encodeFieldValue,
  buildCreateData,
  normalizeStoredTypes,
  isTiptapField,
  primaryTitle,
  primaryTeaser,
  primaryMarkdown,
  slugPath,
  fieldsForAction,
  clip,
  isImageMedia,
};
