import { INestApplication } from '@nestjs/common';
import request from 'supertest';

describe('OrdersController', () => {
  let app: INestApplication;

  it('GET /orders', async () => {
    await request(app.getHttpServer()).get('/orders').expect(200);
    await request(app.getHttpServer()).post('/orders/1/cancel').expect(200);
  });
});
