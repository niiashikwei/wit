const Router = require('@koa/router');

const router = new Router();

router.get('/', list);
router.get('user', '/:id', show);
router.post('/', create);
router.put('/:id', update);
router.del('/:id', remove);
router.patch('/:id/password', changePassword);

async function list(ctx) {
  ctx.body = await ctx.db.all('users');
}

async function show(ctx) {
  const user = await ctx.db.get('users', ctx.params.id);
  ctx.assert(user, 404);
  ctx.body = user;
}

async function create(ctx) {
  ctx.status = 201;
}

async function update(ctx) {
  ctx.status = 204;
}

async function remove(ctx) {
  ctx.status = 204;
}

async function changePassword(ctx) {
  ctx.status = 204;
}

module.exports = router;
