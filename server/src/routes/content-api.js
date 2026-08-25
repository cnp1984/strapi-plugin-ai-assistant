export default {
  type: 'content-api',
  routes: [
    {
      method: 'POST',
      path: '/search',
      handler: 'assistant.search',
      config: {
        auth: false,
      },
    },
  ],
};
