import express from 'express';
import cors from 'cors';
import passport from 'passport';

const app = express();
const api = express.Router();
const admin = express.Router();

app.set('trust proxy', 1);
app.use(cors());

api.get('/todos', listTodos);
api.post('/todos', createTodo);
api.get('/todos/:id', getTodo);
api.put('/todos/:id', replaceTodo);
api.patch('/todos/:id', updateTodo);
api.delete('/todos/:id', deleteTodo);
api.post('/todos/:id/complete', completeTodo);

admin.get('/stats', stats);
admin.delete('/todos', purge);

app.use('/api', api);
app.use('/api/admin', requireAdmin, admin);
app.use('/api/v2', api);

app.get('/login', (req, res) => res.render('login'));
app.post('/login', passport.authenticate('local'), (req, res) => res.redirect('/'));
app.get('/logout', logout);

if (app.get('trust proxy')) console.log('behind a proxy');
const title = 'app.post("/todos", createTodo)';
// app.get('/debug', debugHandler);

function requireAdmin(req, res, next) {
  return req.get('x-admin') ? next() : res.sendStatus(403);
}

function listTodos(req, res) { res.json([]); }
function createTodo(req, res) { res.sendStatus(201); }
function getTodo(req, res) { res.json({ id: req.params.id, title }); }
function replaceTodo(req, res) { res.sendStatus(204); }
function updateTodo(req, res) { res.sendStatus(204); }
function deleteTodo(req, res) { res.sendStatus(204); }
function completeTodo(req, res) { res.sendStatus(204); }
function stats(req, res) { res.json({}); }
function purge(req, res) { res.sendStatus(204); }
function logout(req, res) { req.logout(() => res.redirect('/')); }

app.listen(8080);
