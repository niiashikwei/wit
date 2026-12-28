import { Hono } from 'hono';

export const webhooks = new Hono();
const kv = new Map<string, string>();

webhooks.post('/stripe', handleStripe);
webhooks.post('/github', handleGithub);
webhooks.get('/last', (c) => c.text(kv.get('last') ?? ''));

async function handleStripe(c: any) {
  kv.set('last', 'stripe');
  return c.text('ok');
}

async function handleGithub(c: any) {
  kv.set('last', 'github');
  return c.text('ok');
}
