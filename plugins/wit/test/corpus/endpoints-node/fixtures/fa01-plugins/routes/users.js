module.exports = async function (fastify, opts) {
  fastify.get('/', async (request, reply) => {
    return fastify.db.get('users');
  });

  fastify.get('/:id', { schema: { params: { type: 'object' } } }, getUser);

  fastify.post('/', { schema: createSchema }, createUser);

  fastify.route({
    method: 'PUT',
    url: '/:id',
    handler: updateUser,
  });

  fastify.route({
    method: ['DELETE'],
    url: '/:id',
    preHandler: [fastify.authenticate],
    handler: async (request, reply) => reply.code(204).send(),
  });

  async function getUser(request, reply) {
    return fastify.db.get(request.params.id);
  }

  async function createUser(request, reply) {
    reply.code(201);
    return request.body;
  }

  async function updateUser(request) {
    return request.body;
  }
};

const createSchema = { body: { type: 'object', required: ['name'] } };
