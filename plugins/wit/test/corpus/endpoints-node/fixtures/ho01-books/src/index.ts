import { Hono } from 'hono';
import { logger } from 'hono/logger';
import books from './books';
import { authors } from './authors';

const app = new Hono();

app.use('*', logger());
app.use('/api/*', async (c, next) => {
  await next();
  c.header('x-api', '1');
});

app.get('/', (c) => c.text('Hello Hono!'));
app.route('/api/books', books);
app.route('/api/authors', authors);

app.notFound((c) => c.json({ message: 'not found' }, 404));
app.onError((err, c) => c.json({ message: err.message }, 500));

export type AppType = typeof app;
export default app;
