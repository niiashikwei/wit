import { request } from 'undici';
import got from 'got';

export async function getUser(id: string) {
  const { body } = await request(`http://localhost:3000/api/users/${id}`, { method: 'GET' });
  return body.json();
}

export const listUsers = () => got.get('http://localhost:3000/api/users', { responseType: 'json' });

export const createUser = (name: string) => got.post('http://localhost:3000/api/users', { json: { name } });
