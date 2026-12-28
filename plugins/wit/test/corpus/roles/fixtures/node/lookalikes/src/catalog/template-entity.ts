import { Entity } from '@backstage/catalog-model';

export interface TemplateEntityV1beta3 extends Entity {
  apiVersion: 'scaffolder.backstage.io/v1beta3';
  kind: 'Template';
  spec: { type: string; steps: unknown[] };
}
