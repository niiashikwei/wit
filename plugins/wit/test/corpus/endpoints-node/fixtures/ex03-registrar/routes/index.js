const accounts = require('../handlers/accounts');

module.exports = function routes(app) {
  app.get('/accounts', accounts.list);
  app.post('/accounts', accounts.create);
  app.get('/accounts/:id', accounts.get);
  app.get(['/me', '/accounts/me'], accounts.me);
  app.all('/accounts/:id/*', accounts.notAllowed);
};
