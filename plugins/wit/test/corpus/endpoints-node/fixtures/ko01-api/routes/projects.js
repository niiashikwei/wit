const Router = require('koa-router');

const router = new Router();

router
  .get('/', listProjects)
  .post('/', createProject)
  .get('/:pid', getProject)
  .delete('/:pid', archiveProject);

router.all('/:pid/hooks', hooks);

async function listProjects(ctx) { ctx.body = []; }
async function createProject(ctx) { ctx.status = 201; }
async function getProject(ctx) { ctx.body = { id: ctx.params.pid }; }
async function archiveProject(ctx) { ctx.status = 204; }
async function hooks(ctx) { ctx.status = 202; }

module.exports = router;
