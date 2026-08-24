const actions = [
  {
    section: 'plugins',
    displayName: 'Use AI Assistant',
    uid: 'use',
    pluginName: 'ai-assistant',
  },
  {
    section: 'plugins',
    displayName: 'Configure AI Assistant',
    uid: 'settings.update',
    pluginName: 'ai-assistant',
  },
];

export default async ({ strapi }) => {
  await strapi.admin.services.permission.actionProvider.registerMany(actions);
};
