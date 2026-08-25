import request from '../request';
import sourceImage from '../source-image';

const {  parseAssistantBody  } = request;
const {  publicSource  } = sourceImage;

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;
const rateBuckets = new Map();

function rateLimit(key) {
  const now = Date.now();
  const bucket = rateBuckets.get(key) || [];
  const fresh = bucket.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (fresh.length >= RATE_MAX) return false;
  fresh.push(now);
  rateBuckets.set(key, fresh);
  return true;
}

function fail(ctx, error) {
  const status = error.status || 500;
  ctx.status = status;
  ctx.body = { error: { status, message: error.message || 'AI request failed' } };
}

export default ({ strapi }) => ({
  async getSettings(ctx) {
    ctx.body = await strapi.plugin('ai-assistant').service('settings').read();
  },

  async updateSettings(ctx) {
    try {
      ctx.body = await strapi
        .plugin('ai-assistant')
        .service('settings')
        .write(ctx.request.body || {});
    } catch (error) {
      fail(ctx, Object.assign(error, { status: 400 }));
    }
  },

  async create(ctx) {
    const { uid, kind, brief, sourceUrl, document, fidelity, provider, model, locale } =
      parseAssistantBody(ctx);
    try {
      ctx.body = await strapi.plugin('ai-assistant').service('create').run({
        uid,
        kind,
        brief,
        sourceUrl,
        document,
        fidelity,
        provider,
        model,
        locale,
      });
    } catch (error) {
      strapi.log.error('[ai-assistant] create failed', error);
      fail(ctx, error);
    }
  },

  async translate(ctx) {
    const { uid, documentId, sourceLocale, targets, values, provider, model } =
      ctx.request.body || {};
    try {
      ctx.body = await strapi.plugin('ai-assistant').service('translate').run({
        uid,
        documentId,
        sourceLocale,
        targets,
        values: values && typeof values === 'object' ? values : {},
        provider,
        model,
      });
    } catch (error) {
      strapi.log.error('[ai-assistant] translate failed', error);
      fail(ctx, error);
    }
  },

  async generate(ctx) {
    const {
      action,
      brief,
      values,
      sourceUrl,
      provider,
      model,
      uid,
      document,
      fidelity,
      locale,
    } = parseAssistantBody(ctx);
    try {
      const generated = await strapi.plugin('ai-assistant').service('generate').run({
        action,
        brief,
        sourceUrl,
        uid,
        document,
        fidelity,
        values: values && typeof values === 'object' ? values : {},
        provider,
        model,
        locale,
      });
      ctx.body = {
        ...generated,
        source: publicSource(generated.source),
      };
    } catch (error) {
      strapi.log.error('[ai-assistant] generate failed', error);
      fail(ctx, error);
    }
  },

  async search(ctx) {
    const clientKey = ctx.state?.auth?.credentials?.id
      ? `token:${ctx.state.auth.credentials.id}`
      : `ip:${ctx.request.ip || 'unknown'}`;
    if (!rateLimit(clientKey)) {
      ctx.status = 429;
      ctx.body = { error: { status: 429, message: 'Too many search requests' } };
      return;
    }
    const body = ctx.request.body || {};
    try {
      const result = await strapi.plugin('ai-assistant').service('search').search({
        query: body.query,
        uid: body.uid,
        from: body.from,
        to: body.to,
        locale: body.locale,
        limit: body.limit,
      });
      ctx.body = result;
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) strapi.log.error('[ai-assistant] search failed', error);
      fail(ctx, error);
    }
  },

  async searchStatus(ctx) {
    ctx.body = await strapi
      .plugin('ai-assistant')
      .service('search-index')
      .status();
  },

  async searchReindex(ctx) {
    const uid = ctx.request.body?.uid;
    const service = strapi.plugin('ai-assistant').service('search-index');
    if (uid) {
      service.reindexUid(uid);
    } else {
      service.reindexAll();
    }
    ctx.body = await service.status();
  },
});
