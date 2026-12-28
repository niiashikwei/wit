import type { ReactNode } from "react";

export const Table = (props: { name: string; children?: ReactNode }) => <table data-name={props.name}>{props.children}</table>;

export const Column = (_props: { field: string; title: string }) => null;
