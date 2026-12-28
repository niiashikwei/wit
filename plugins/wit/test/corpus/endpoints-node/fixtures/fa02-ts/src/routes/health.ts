import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';

export default fp(async (fastify: FastifyInstance) => {
  fastify.get('/healthz', async () => ({ ok: true }));
  fastify.get('/readyz', async () => ({ ready: true }));
});
