const Router = require('@koa/router');
const users = require('./users');
const projects = require('./projects');

const router = new Router({ prefix: '/api' });

router.use('/users', users.routes(), users.allowedMethods());
router.use('/projects', projects.routes());
router.get('/', (ctx) => {
  ctx.body = { version: 1 };
});

module.exports = router;
