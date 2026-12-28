const express = require('express');

const app = express();
const cache = new Map();
const settings = new Map([['env', 'prod']]);
const router = { get: (path, handler) => handler };

app.set('json spaces', 2);
app.enable('trust proxy');
const env = app.get('env');
const spaces = app.get('json spaces');
const hit = cache.get('/users/:id');
settings.set('/admin', true);
app.locals.title = "app.get('/title', h)";
const snippet = `router.post('/users', create)`;
// app.post('/users', create);
/* app.delete('/users/:id', remove); */
app.param('id', loadUser);
router.get('/fake', () => null);
const looksLikeRoute = /app\.get\('\/regex'/;
const fakeReq = { get: (h) => h };
fakeReq.get('host');

function loadUser(req, res, next, id) {
  req.userId = id;
  next();
}

module.exports = { app, env, spaces, hit, snippet, looksLikeRoute };
