import axios from 'axios';
import ky from 'ky';

const http = axios.create({ baseURL: '/api' });

export async function loadAll() {
  await axios.get('/api/users');
  await axios.post('/api/users', { name: 'Ada' });
  await axios.delete('/api/users/1', { headers: {} });
  await http.put('/users/1', { name: 'Grace' });
  await http.patch('/users/1', { active: false });
  await fetch('/api/orders', { method: 'POST', body: '{}' });
  await ky.get('api/products', { searchParams: { q: 'x' } }).json();
  const $ = window.jQuery;
  $.get('/api/legacy', (d) => d);
  navigator.sendBeacon('/api/events', 'x');
}
