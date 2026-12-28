import { Hono } from 'hono';
import { hc } from 'hono/client';
import { basicAuth } from 'hono/basic-auth';
import { legacyApp } from './legacy';

const app = new Hono();

app.use('*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  const q = c.req.query('q');
  const auth = c.req.header('authorization');
  await next();
  return q ?? auth;
});
app.use('/admin/*', basicAuth({ username: 'admin', password: process.env.ADMIN_PASSWORD ?? '' }));
app.notFound((c) => c.text('nope', 404));
app.onError((e, c) => c.text('err', 500));
app.mount('/legacy', legacyApp.fetch);

const client = hc('http://localhost');
await client.posts.$post({ json: {} });
await client.posts[':id'].$get({ param: { id: '1' } });
const res = await app.request('/posts', { method: 'POST' });
const res2 = await app.request('/posts/1');
const text = "app.get('/hidden', (c) => c.text('x'))";
// app.get('/commented', (c) => c.text('x'))
const headers = new Headers();
headers.get('content-type');
headers.set('x-trace', '1');
const url = new URL('http://localhost/?q=1');
url.searchParams.get('q');

export default { app, res, res2, text };
