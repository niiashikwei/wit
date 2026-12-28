const store = new Map();

exports.list = (req, res) => res.json([...store.values()]);

exports.get = (req, res) => {
  const acct = store.get(req.params.id);
  if (!acct) return res.sendStatus(404);
  res.json(acct);
};

exports.create = (req, res) => {
  store.set(String(store.size + 1), req.body);
  res.sendStatus(201);
};

exports.me = (req, res) => res.json(req.user);

exports.notAllowed = (req, res) => res.status(405).set('Allow', 'GET').end();

exports.help = "use app.get('/accounts', handler) to register a route";

// app.delete('/accounts/:id', remove);
