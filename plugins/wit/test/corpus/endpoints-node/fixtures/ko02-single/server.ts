import Koa from 'koa';
import Router from '@koa/router';

const app = new Koa();
const router = new Router();
const admin = new Router({ prefix: '/admin' });

router.prefix('/v2');

router.get('/articles', listArticles);
router.get('/articles/:slug', getArticle);
router.post('/articles', createArticle);
router.put('/articles/:slug', updateArticle);
router.delete('/articles/:slug', deleteArticle);
router.get('/tags', listTags);

admin.get('/reports', reports);
admin.post('/reindex', reindex);

router.use(admin.routes());

app.use(router.routes());
app.use(router.allowedMethods());

app.use(async (ctx) => {
  ctx.set('Vary', 'Accept');
  const auth = ctx.get('Authorization');
  if (!auth) ctx.throw(404, 'GET /v2/missing');
  ctx.redirect('/v2/articles');
});

async function listArticles(ctx: Koa.Context) { ctx.body = []; }
async function getArticle(ctx: Koa.Context) { ctx.body = { slug: ctx.params.slug }; }
async function createArticle(ctx: Koa.Context) { ctx.status = 201; }
async function updateArticle(ctx: Koa.Context) { ctx.status = 204; }
async function deleteArticle(ctx: Koa.Context) { ctx.status = 204; }
async function listTags(ctx: Koa.Context) { ctx.body = []; }
async function reports(ctx: Koa.Context) { ctx.body = []; }
async function reindex(ctx: Koa.Context) { ctx.status = 202; }

app.listen(3000);
