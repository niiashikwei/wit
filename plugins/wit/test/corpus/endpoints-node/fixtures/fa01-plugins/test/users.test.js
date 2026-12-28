const { test } = require('node:test');
const build = require('../server');

test('GET /users', async (t) => {
  const app = build();
  const res = await app.inject({ method: 'GET', url: '/users' });
  t.assert.equal(res.statusCode, 200);
  const res2 = await app.inject().get('/users/1').end();
  t.assert.equal(res2.statusCode, 200);
});
