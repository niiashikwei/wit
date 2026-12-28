import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';

const bookSchema = z.object({ title: z.string() });
const shelf = new Map<string, { title: string }>();

const app = new Hono();

app.get('/', (c) => c.json([...shelf.values()]));
app.get('/:id', (c) => {
  const id = c.req.param('id');
  return c.json(shelf.get(id) ?? null);
});
app.post('/', zValidator('json', bookSchema), (c) => {
  const book = c.req.valid('json');
  shelf.set(String(shelf.size + 1), book);
  return c.json(book, 201);
});
app.put('/:id', zValidator('json', bookSchema), (c) => c.json(c.req.valid('json')));
app.delete('/:id', (c) => {
  shelf.delete(c.req.param('id'));
  return c.body(null, 204);
});

export default app;
