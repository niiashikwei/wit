import { Router, type Request, type Response } from 'express';
import * as widgets from '../services/widgets';

export const widgetsRouter: Router = Router();

widgetsRouter.get('/', listWidgets);
widgetsRouter.post('/', createWidget);
widgetsRouter.get('/:widgetId', getWidget);
widgetsRouter.patch('/:widgetId', updateWidget);
widgetsRouter.delete('/:widgetId', deleteWidget);
widgetsRouter.post('/:widgetId/duplicate', duplicateWidget);

async function listWidgets(req: Request, res: Response) {
  res.json(await widgets.list(req.query));
}

async function getWidget(req: Request<{ widgetId: string }>, res: Response) {
  const widget = await widgets.get(req.params.widgetId);
  return widget ? res.json(widget) : res.sendStatus(404);
}

async function createWidget(req: Request, res: Response) {
  res.status(201).json(await widgets.create(req.body));
}

async function updateWidget(req: Request<{ widgetId: string }>, res: Response) {
  res.json(await widgets.update(req.params.widgetId, req.body));
}

async function deleteWidget(req: Request<{ widgetId: string }>, res: Response) {
  await widgets.remove(req.params.widgetId);
  res.sendStatus(204);
}

async function duplicateWidget(req: Request<{ widgetId: string }>, res: Response) {
  res.status(201).json(await widgets.duplicate(req.params.widgetId));
}
