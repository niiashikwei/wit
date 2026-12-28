import { request } from 'undici';
import got from 'got';

await request('http://localhost:3000/users', { method: 'GET' });
await got.post('http://localhost:3000/users', { json: { name: 'x' } });
await got.delete('http://localhost:3000/users/1');
const reply = { header: () => reply };
reply.header('x-a', 'b');
