const fastify = require('fastify')({ logger: true });

fastify.register(require('@fastify/cors'), { origin: '*' });
fastify.register(require('./plugins/db'));
fastify.register(require('./routes/users'), { prefix: '/users' });
fastify.register(require('./routes/posts'), { prefix: '/posts' });

fastify.get('/', async () => ({ hello: 'world' }));

fastify.decorate('config', { env: 'dev' });
fastify.addHook('onRequest', async (request, reply) => {
  reply.header('x-request-id', request.id);
});

fastify.listen({ port: 3000 });
