import Fastify from 'fastify';

const server = Fastify();
const items = new Map();
const itemSchema = { type: 'object', properties: { name: { type: 'string' } } };
const searchSchema = { querystring: { q: { type: 'string' } } };

server.get('/items', async () => [...items.values()]);
server.get('/items/:id', { schema: { response: { 200: itemSchema } } }, async (req) => items.get(req.params.id));
server.post('/items', { schema: { body: itemSchema } }, createItem);
server.put('/items/:id', replaceItem);
server.patch('/items/:id', patchItem);
server.delete('/items/:id', removeItem);
server.options('/items', (req, reply) => reply.header('Allow', 'GET, POST').send());
server.all('/echo', echo);
server.route({ method: 'GET', url: '/legacy/items', handler: listLegacy });
server.get('/search', { handler: searchItems, schema: searchSchema });

server.decorateRequest('user', null);
const doc = "server.get('/secret', handler)";
// server.post('/import', importItems);

async function createItem(req, reply) { items.set(req.body.name, req.body); reply.code(201); return req.body; }
async function replaceItem(req) { items.set(req.params.id, req.body); return req.body; }
async function patchItem(req) { return { ...items.get(req.params.id), ...req.body }; }
async function removeItem(req, reply) { items.delete(req.params.id); reply.code(204); }
async function echo(req) { return { method: req.method, headers: req.headers['x-echo'] }; }
async function listLegacy() { return []; }
async function searchItems(req) { return [...items.keys()].filter((k) => k.includes(req.query.q)); }

const res = await server.inject({ method: 'GET', url: '/items' });
console.log(res.statusCode, doc);
await server.listen({ port: 3000 });
