const express = require('express');
const axios = require('axios');

const ordersRouter = express.Router({ mergeParams: true });

ordersRouter.get('/', async (req, res) => {
  const { data } = await axios.get('https://payments.example.com/v1/charges', { params: { limit: 10 } });
  res.json(data);
});

ordersRouter.post('/:id/refund', async (req, res) => {
  await axios.post(`https://payments.example.com/v1/refunds`, { order: req.params.id });
  res.sendStatus(202);
});

ordersRouter.options('/', (req, res) => res.set('Allow', 'GET, POST').end());

exports.ordersRouter = ordersRouter;
