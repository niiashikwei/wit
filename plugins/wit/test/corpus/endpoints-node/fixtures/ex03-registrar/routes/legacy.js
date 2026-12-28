module.exports = (app) => {
  app.get('/v0/accounts', (req, res) => res.redirect(301, '/accounts'));
  app.get('/v0/accounts/:id', (req, res) => res.redirect(301, `/accounts/${req.params.id}`));
};
