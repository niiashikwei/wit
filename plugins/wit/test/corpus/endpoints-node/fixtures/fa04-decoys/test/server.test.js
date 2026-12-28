const tap = require('tap');
const build = require('../server');

tap.test('routes', async (t) => {
  const app = build();
  const res = await app.inject({ method: 'GET', url: '/users' });
  const res2 = await app.inject({ method: 'POST', url: '/users', payload: {} });
  const res3 = await app.inject().get('/users/1').end();
  t.equal(res.statusCode + res2.statusCode + res3.statusCode, 600);
});
