const db = require('../db');

exports.list = async (req, res) => {
  res.json(await db.all('SELECT id, name FROM users'));
};

exports.show = async (req, res) => {
  const user = await db.get('SELECT id, name FROM users WHERE id = ?', req.params.id);
  if (!user) return res.status(404).end();
  res.json(user);
};

exports.create = async (req, res) => {
  const { lastID } = await db.run('INSERT INTO users (name) VALUES (?)', req.body.name);
  res.status(201).location(`/api/users/${lastID}`).end();
};
