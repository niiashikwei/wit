import { Hono } from 'hono';

type Env = { Variables: { userId: string } };

export const users = new Hono<Env>();

users.get('/', (c) => c.json([]));
users.get('/:id', (c) => c.json({ id: c.req.param('id') }));
users.post('/', async (c) => c.json({}, 201));
users.delete('/:id', (c) => c.body(null, 204));
