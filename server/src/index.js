import bootstrap from './bootstrap';
import assistant from './controllers/assistant';
import adminRoutes from './routes/admin';
import create from './services/create';
import generate from './services/generate';
import llm from './services/llm';
import settings from './services/settings';
import translate from './services/translate';

export default {
  register() {},
  bootstrap,
  controllers: {
    assistant,
  },
  routes: {
    admin: adminRoutes,
  },
  services: {
    create,
    generate,
    llm,
    settings,
    translate,
  },
};
