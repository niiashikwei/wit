const Koa = require('koa');
const bodyParser = require('koa-bodyparser');
const api = require('./routes');
const health = require('./routes/health');

const app = new Koa();

app.use(bodyParser());
app.use(health.routes());
app.use(api.routes()).use(api.allowedMethods());

app.use(async (ctx, next) => {
  ctx.set('X-Response-Time', '1ms');
  if (ctx.get('x-debug')) ctx.state.debug = true;
  await next();
});

module.exports = app;
