import { Hono } from 'hono';
import { cors } from 'hono/cors';

type Post = { id: number; title: string };
const posts: Post[] = [];

const app = new Hono().basePath('/api');

app.use('/*', cors());

const routes = app
  .get('/posts', (c) => c.json(posts))
  .post('/posts', async (c) => {
    const body = await c.req.json<Post>();
    posts.push(body);
    return c.json(body, 201);
  })
  .get('/posts/:id{[0-9]+}', (c) => c.json(posts[Number(c.req.param('id'))]))
  .patch('/posts/:id', (c) => c.json({}))
  .delete('/posts/:id', (c) => c.body(null, 204));

app.on('PURGE', '/cache', (c) => c.text('purged'));
app.on(['GET', 'POST'], '/form', handleForm);
app.all('/proxy/*', proxy);

app.get('/me', (c) => {
  const user = c.get('user');
  c.set('seen', true);
  c.header('Cache-Control', 'private');
  return c.json(user);
});

async function handleForm(c: any) {
  return c.text(c.req.method);
}

async function proxy(c: any) {
  return fetch(c.req.raw);
}

export type AppType = typeof routes;
export default app;
