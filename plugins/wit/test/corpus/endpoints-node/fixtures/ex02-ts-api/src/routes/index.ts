import { Router } from 'express';
import { widgetsRouter } from './widgets';
import invoices from './invoices';

export const v1 = Router();

v1.use('/widgets', widgetsRouter);
v1.use('/invoices', invoices);
v1.get('/ping', (_req, res) => res.send('pong'));
