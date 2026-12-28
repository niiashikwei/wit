import { Hono } from 'hono';

export const authors = new Hono()
  .get('/', (c) => c.json([]))
  .get('/:id', (c) => c.json({ id: c.req.param('id') }))
  .post('/', async (c) => c.json(await c.req.json(), 201))
  .get('/:id/books', (c) => c.json([]));
