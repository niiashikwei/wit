const fastify = require('fastify')();

fastify.decorate('get', (k) => k);
fastify.decorateRequest('user', null);
fastify.addHook('preHandler', async (req) => req);
fastify.addContentTypeParser('text/csv', { parseAs: 'string' }, parseCsv);
fastify.setNotFoundHandler((req, reply) => reply.code(404).send());
fastify.register(require('@fastify/static'), { root: __dirname, prefix: '/public/' });
const docs = "fastify.get('/docs', handler)";
// fastify.post('/disabled', handler);
/* fastify.route({ method: 'GET', url: '/hidden', handler }) */
const routeTable = { method: 'GET', url: '/table', handler: parseCsv };

function parseCsv(req, body, done) {
  done(null, body.split(','));
}

module.exports = () => fastify;
module.exports.meta = { docs, routeTable };
