const Router = require('@koa/router');

const health = new Router();

health.get('/healthz', (ctx) => {
  ctx.body = 'ok';
});
health.head('/healthz', (ctx) => {
  ctx.status = 200;
});

module.exports = health;
