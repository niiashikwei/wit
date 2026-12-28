import { FastifyInstance, FastifyRequest } from 'fastify';

export async function adminRoutes(app: FastifyInstance) {
  app.route({ method: 'GET', url: '/audit', handler: listAudit });
  app.route({ method: ['POST', 'PUT'], url: '/flags/:name', handler: setFlag });
  app.delete('/sessions/:sid', killSession);
}

async function listAudit() {
  return [];
}

async function setFlag(req: FastifyRequest) {
  return req.body;
}

async function killSession() {
  return { ok: true };
}
