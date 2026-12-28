import axios from 'axios';

const api = axios.create({ baseURL: 'https://billing.example.com' });

export async function fetchInvoices(customerId: string) {
  const res = await api.get('/invoices', { params: { customerId } });
  return res.data;
}

export async function sendInvoice(id: string) {
  return api.post(`/invoices/${id}/send`, {});
}

export async function ping() {
  const r = await fetch('/v1/ping', { method: 'GET' });
  return r.ok;
}

export function lookup(map: Map<string, string>, k: string) {
  return map.get(k);
}
