import { Entity } from "typeorm";

export const ENTITY_TEMPLATE = `
@Entity("generated")
export class Generated {
  @Column() field: string;
}
`;

export const snippet = '@Entity("quoted") class Quoted { @Column() inner: string }';

export const pattern = /@Entity\("regex"\)/;

export function makeEntity(name: string) {
  return Entity(name);
}
