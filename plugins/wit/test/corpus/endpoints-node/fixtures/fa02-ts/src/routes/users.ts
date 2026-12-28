import type { FastifyPluginAsync } from 'fastify';
import { Type } from '@sinclair/typebox';

const users: FastifyPluginAsync = async (fastify, opts) => {
  fastify.get('/', async () => fastify.repo.list());

  fastify.get<{ Params: { id: string } }>('/:id', async (req) => fastify.repo.find(req.params.id));

  fastify.post('/', { schema: { body: Type.Object({ name: Type.String() }) } }, async (req, reply) => {
    reply.code(201);
    return fastify.repo.create(req.body);
  });

  fastify.delete('/:id', async (req, reply) => {
    await fastify.repo.remove((req.params as { id: string }).id);
    reply.code(204);
  });
};

export default users;
