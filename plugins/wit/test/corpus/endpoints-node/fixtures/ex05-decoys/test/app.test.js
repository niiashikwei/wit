const request = require('supertest');
const { app } = require('../lookalikes');

test('the api answers', async () => {
  await request(app).get('/users').expect(200);
  await request(app).put('/users/1').send({}).expect(200);
  await request(app).delete('/users/1').expect(204);
  await request(app).options('/users');
});
