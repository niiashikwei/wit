export function Entity(_name?: string): ClassDecorator {
  return () => undefined;
}

export function Column(_options?: object): PropertyDecorator {
  return () => undefined;
}
