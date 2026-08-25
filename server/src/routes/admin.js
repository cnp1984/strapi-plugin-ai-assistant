function policies(actions) {
  return [
    'admin::isAuthenticatedAdmin',
    {
      name: 'admin::hasPermissions',
      config: { actions },
    },
  ];
}

export default {
  type: 'admin',
  routes: [
    {
      method: 'GET',
      path: '/settings',
      handler: 'assistant.getSettings',
      config: { policies: policies(['plugin::ai-assistant.use']) },
    },
    {
      method: 'PUT',
      path: '/settings',
      handler: 'assistant.updateSettings',
      config: { policies: policies(['plugin::ai-assistant.settings.update']) },
    },
    {
      method: 'POST',
      path: '/generate',
      handler: 'assistant.generate',
      config: { policies: policies(['plugin::ai-assistant.use']) },
    },
    {
      method: 'POST',
      path: '/translate',
      handler: 'assistant.translate',
      config: { policies: policies(['plugin::ai-assistant.use']) },
    },
    {
      method: 'POST',
      path: '/create',
      handler: 'assistant.create',
      config: { policies: policies(['plugin::ai-assistant.use']) },
    },
    {
      method: 'GET',
      path: '/search/status',
      handler: 'assistant.searchStatus',
      config: { policies: policies(['plugin::ai-assistant.use']) },
    },
    {
      method: 'POST',
      path: '/search/reindex',
      handler: 'assistant.searchReindex',
      config: { policies: policies(['plugin::ai-assistant.settings.update']) },
    },
  ],
};
