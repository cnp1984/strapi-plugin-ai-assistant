import { Pencil } from '@strapi/icons';

import { AssistantPanel } from './components/AssistantPanel';
import { PLUGIN_ID } from './pluginId';

export default {
  register(app) {
    app.registerPlugin({
      id: PLUGIN_ID,
      name: 'AI Assistant',
    });

    app.addMenuLink({
      to: `/plugins/${PLUGIN_ID}`,
      icon: Pencil,
      intlLabel: {
        id: `${PLUGIN_ID}.menu`,
        defaultMessage: 'Create with AI',
      },
      permissions: [{ action: 'plugin::ai-assistant.use' }],
      // Home is 0, Content Manager is 1 — sit immediately above it.
      position: 0.5,
      Component: () => import('./pages/Create'),
    });

    if (typeof app.widgets?.register === 'function') {
      app.widgets.register({
        id: 'create',
        pluginId: PLUGIN_ID,
        icon: Pencil,
        title: {
          id: `${PLUGIN_ID}.widget.title`,
          defaultMessage: 'Create with AI',
        },
        component: async () => {
          const mod = await import('./components/CreateWidget');
          return mod.default;
        },
      });
    }

    app.createSettingSection(
      {
        id: PLUGIN_ID,
        intlLabel: {
          id: `${PLUGIN_ID}.settings.section`,
          defaultMessage: 'AI Assistant',
        },
      },
      [
        {
          id: 'configuration',
          intlLabel: {
            id: `${PLUGIN_ID}.settings.link`,
            defaultMessage: 'Configuration',
          },
          to: `/settings/${PLUGIN_ID}`,
          permissions: [{ action: 'plugin::ai-assistant.settings.update' }],
          Component: () => import('./pages/Settings'),
        },
        {
          id: 'search',
          intlLabel: {
            id: `${PLUGIN_ID}.settings.search`,
            defaultMessage: 'Search',
          },
          to: `/settings/${PLUGIN_ID}/search`,
          permissions: [{ action: 'plugin::ai-assistant.settings.update' }],
          Component: () => import('./pages/SearchSettings'),
        },
      ],
    );
  },

  bootstrap(app) {
    const contentManager = app.getPlugin('content-manager');
    const apis = contentManager?.apis;
    if (typeof apis?.addEditViewSidePanel === 'function') {
      apis.addEditViewSidePanel([AssistantPanel]);
      return;
    }

    contentManager?.injectComponent('editView', 'right-links', {
      name: `${PLUGIN_ID}-panel`,
      Component: () => null,
    });
  },

  async registerTrads({ locales }) {
    return Promise.resolve(
      locales.map((locale) => ({ data: {}, locale })),
    );
  },
};
