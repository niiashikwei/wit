const Koa = require('koa');
const { request } = require('undici');

const app = new Koa();

app.use(async (ctx, next) => {
  const token = ctx.get('Authorization');
  ctx.set('X-Powered-By', 'koa');
  ctx.cookies.get('sid');
  ctx.cookies.set('sid', 'x', { httpOnly: true });
  if (ctx.path === '/admin' && ctx.method === 'DELETE') ctx.throw(403);
  if (ctx.request.get('x-forwarded-for')) ctx.state.proxied = true;
  if (!token) ctx.redirect('/login');
  await next();
});

app.on('error', (err, ctx) => console.error(err, ctx.path));

const router = { get: (path, handler) => handler };
router.get('/fake', () => null);
const routesByPath = new Map();
routesByPath.get('/x');
// router.post('/commented', create);
const doc = 'router.get("/in-string", handler)';

async function upstream() {
  return request('http://localhost:4000/api', { method: 'GET' });
}

module.exports = { app, doc, upstream };
