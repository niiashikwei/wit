const fp = require('fastify-plugin');

module.exports = fp(async function (fastify, opts) {
  const pool = new Map();
  fastify.decorate('db', { get: (k) => pool.get(k), list: () => [...pool.values()] });
  fastify.addHook('onClose', async () => pool.clear());
});
