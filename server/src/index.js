import bootstrap from './bootstrap';
import assistant from './controllers/assistant';
import adminRoutes from './routes/admin';
import contentApiRoutes from './routes/content-api';
import create from './services/create';
import embed from './services/embed';
import generate from './services/generate';
import llm from './services/llm';
import search from './services/search';
import searchExtract from './services/search-extract';
import searchIndex from './services/search-index';
import settings from './services/settings';
import translate from './services/translate';
import searchContentTypes from './search-content-types';

export default {
  register() {},
  bootstrap,
  controllers: {
    assistant,
  },
  routes: {
    admin: adminRoutes,
    'content-api': contentApiRoutes,
  },
  services: {
    create,
    embed,
    generate,
    llm,
    search,
    'search-extract': searchExtract,
    'search-index': searchIndex,
    settings,
    translate,
  },
  contentTypes: searchContentTypes,
};
