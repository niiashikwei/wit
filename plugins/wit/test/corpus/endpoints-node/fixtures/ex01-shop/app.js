'use strict';
const express = require('express');
const morgan = require('morgan');
const usersRouter = require('./routes/users');
const productsRouter = require('./routes/products');
const { ordersRouter } = require('./routes/orders');

const app = express();

app.set('view engine', 'pug');
app.use(morgan('dev'));
app.use(express.json());
app.use(express.static('public'));

// Old mount, kept for reference:
// app.use('/api/legacy', legacyRouter);

app.get('/', (req, res) => res.render('index'));
app.get('/health', healthCheck);

app.use('/api/users', usersRouter);
app.use('/api/products', productsRouter);
app.use('/api/orders', ordersRouter);

if (app.get('env') === 'development') {
  app.locals.pretty = true;
}

const port = app.get('port') || 3000;

function healthCheck(req, res) {
  res.json({ ok: true, host: req.get('host'), port });
}

module.exports = app;
