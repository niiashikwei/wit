const request = require('supertest');
const app = require('../app');

describe('users', () => {
  it('lists users', async () => {
    await request(app).get('/api/users').expect(200);
  });

  it('creates a user', async () => {
    await request(app).post('/api/users').send({ name: 'Ada' }).expect(201);
  });

  it('deletes a user', async () => {
    const agent = request.agent(app);
    await agent.delete('/api/users/1').set('Authorization', 'Bearer t').expect(204);
  });
});
