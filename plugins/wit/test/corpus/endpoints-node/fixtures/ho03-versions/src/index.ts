import { Hono } from 'hono';
import { users } from './routes/users';
import { webhooks } from './routes/webhooks';

const app = new Hono();
const v1 = app.basePath('/v1');
const v2 = app.basePath('/v2');

v1.route('/users', users);
v2.route('/users', users);
v1.get('/status', (c) => c.json({ v: 1 }));
app.route('/hooks', webhooks);

app.get('/health', (c) => c.text('ok'));

// v2.get('/status', (c) => c.json({ v: 2 }))

export default {
  port: 3000,
  fetch: app.fetch,
};
