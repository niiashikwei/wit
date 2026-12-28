async function postRoutes(fastify) {
  fastify.get('/', listPosts);
  fastify.get('/:slug', getPost);
  fastify.post('/', { preHandler: fastify.auth }, createPost);
  fastify.route({ method: ['GET', 'HEAD'], url: '/:slug/comments', handler: listComments });
  fastify.patch('/:slug', updatePost);
}

async function listPosts() { return []; }
async function getPost(request) { return { slug: request.params.slug }; }
async function createPost(request, reply) { reply.code(201); return request.body; }
async function listComments() { return []; }
async function updatePost(request) { return request.body; }

module.exports = postRoutes;
