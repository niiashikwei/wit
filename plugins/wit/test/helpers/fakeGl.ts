// A recording WebGL2 context for the Node tests of scene/gl.js and scene/city.js (ARCH-40, ARCH-43).
type Call = [string, ...unknown[]];
type Listener = (e: { preventDefault(): void }) => void;

/**
 * A recording WebGL2 context: every method call is kept in `calls` (a create* call returns a
 * numbered handle), every constant reads as its own name (the two clear bits as GL's numbers), the canvas keeps its listeners so a
 * test can fire context loss and restore, and WEBGL_lose_context's loseContext is recorded as ["loseContext"] (lose: false, a browser without the extension).
 */
export function fakeGl(opts: { compiles?: boolean; links?: boolean; pixel?: number[]; w?: number; h?: number; lose?: boolean } = {}) {
  const calls: Call[] = [];
  const listeners = new Map<string, Listener>();
  const state = { lost: false, w: opts.w ?? 200, h: opts.h ?? 100, pixel: opts.pixel ?? [0, 0, 0, 0] };
  let handle = 0;
  const canvas = {
    addEventListener: (t: string, f: Listener) => listeners.set(t, f),
    removeEventListener: (t: string, f: Listener) => { if (listeners.get(t) === f) listeners.delete(t); },
  };
  const special: Record<string, unknown> = {
    canvas,
    get drawingBufferWidth() { return state.w; },
    get drawingBufferHeight() { return state.h; },
    isContextLost: () => state.lost,
    getShaderParameter: () => opts.compiles ?? true,
    getProgramParameter: () => opts.links ?? true,
    getShaderInfoLog: () => "ERROR: 0:1: bad shader",
    getProgramInfoLog: () => "link failed",
    getUniformLocation: (_p: unknown, name: string) => `loc:${name}`,
    getExtension: (name: string) => (name === "WEBGL_lose_context" && opts.lose !== false ? { loseContext: () => calls.push(["loseContext"]) } : null),
  };
  const gl = new Proxy({}, {
    get(_t, k: string) {
      if (k in special) return special[k];
      if (k === "COLOR_BUFFER_BIT") return 0x4000;
      if (k === "DEPTH_BUFFER_BIT") return 0x100;
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...args: unknown[]) => {
        if (k === "readPixels") (args[6] as Uint8Array).set(state.pixel);
        calls.push([k, ...args]);
        return k.startsWith("create") ? `${k.slice(6)}#${++handle}` : undefined;
      };
    },
  });
  const fire = (type: string) => {
    let prevented = false;
    listeners.get(type)?.({ preventDefault: () => { prevented = true; } });
    return prevented;
  };
  const names = () => calls.map((c) => c[0]);
  return { gl, calls, names, state, listeners, fire };
}
