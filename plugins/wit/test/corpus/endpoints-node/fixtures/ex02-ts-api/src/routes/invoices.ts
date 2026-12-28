import express from 'express';
import { renderPdf } from '../pdf';

const router = express.Router();

router.get('/', async (req, res) => {
  res.json([]);
});

router.get('/:invoiceId/pdf', async (req, res) => {
  res.type('application/pdf').send(await renderPdf(req.params.invoiceId));
});

router.post('/:invoiceId/send', async (_req, res) => {
  res.sendStatus(202);
});

export default router;
