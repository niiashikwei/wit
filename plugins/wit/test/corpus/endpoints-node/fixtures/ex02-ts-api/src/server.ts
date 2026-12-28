import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import { v1 } from './routes';
import adminRouter from './routes/admin';
import { requireAdmin } from './middleware/admin';

export const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

app.use('/v1', v1);
app.use('/admin', requireAdmin, adminRouter);

app.get('/status', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

export const docs = `
  Example:
    app.get('/v1/widgets', listWidgets)
`;

app.listen(Number(process.env.PORT ?? 8080));
