import { Router } from 'express';

const admin = Router();

admin.get('/users', (_req, res) => res.json([]));
admin.post('/users/:id/ban', (_req, res) => res.sendStatus(204));
admin.get('/metrics', (_req, res) => res.type('text/plain').send(''));

export default admin;
