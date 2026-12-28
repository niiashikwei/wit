import { hc } from 'hono/client';
import type { AppType } from './index';

const client = hc<AppType>('http://localhost:8787/');

export async function load() {
  const res = await client.api.books.$get();
  const one = await client.api.books[':id'].$get({ param: { id: '1' } });
  const made = await fetch('http://localhost:8787/api/authors', { method: 'POST' });
  return [res, one, made];
}
