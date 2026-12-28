import Fastify, { FastifyInstance } from 'fastify';
import usersRoutes from './routes/users';
import healthRoutes from './routes/health';
import { adminRoutes } from './routes/admin';

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: true });

  app.register(healthRoutes);
  app.register(usersRoutes, { prefix: '/api/users' });
  app.register(adminRoutes, { prefix: 'api/admin' });

  app.register(
    async (v1) => {
      v1.get('/ping', async () => 'pong');
      v1.get('/time', async () => ({ now: Date.now() }));
    },
    { prefix: '/v1' },
  );

  app.setErrorHandler((err, _req, reply) => {
    reply.status(500).send({ error: 'internal' });
  });

  return app;
}
