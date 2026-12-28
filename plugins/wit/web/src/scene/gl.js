// The WebGL2 3D city's core (ARCH-40, 2.15): boxes drawn as one instanced draw, picked by colour ID,
// and kept through context loss and restore. Pure apart from the `gl` it is given (a WebGL2 context, or a
// recording fake in the Node tests), and a leaf: it imports nothing. Names carry a gl prefix: the page
// bundle shares one scope.

/** The highest box ID a pick can tell apart: three bytes of colour. 0 is the background's. */
export const GL_PICK_MAX = 0xffffff;

/** A box ID as its pick colour, [r, g, b], low byte first. */
export function glIdColour(id) {
  if (!Number.isInteger(id) || id < 1 || id > GL_PICK_MAX) throw new RangeError(`scene/gl: box id ${id} is not 1 to ${GL_PICK_MAX}`);
  return [id & 255, (id >> 8) & 255, id >> 16];
}

/** The box ID a read pixel [r, g, b, a] shows (0: the background). */
export function glColourId(px) {
  return px[0] | (px[1] << 8) | (px[2] << 16);
}

// The unit cube's corners are i's three bits (x, y, z); each face is four corners and a shade, so the
// tilted city reads as solid with no lighting: the top brightest, the bottom darkest.
const GL_FACES = [
  [[2, 6, 7, 3], 1], // top (+y)
  [[1, 3, 7, 5], 0.8], // +x
  [[0, 4, 6, 2], 0.8], // −x
  [[4, 5, 7, 6], 0.65], // +z
  [[0, 2, 3, 1], 0.65], // −z
  [[0, 1, 5, 4], 0.5], // bottom (−y)
];

/** The unit cube as 36 vertices (two triangles a face), each x, y, z in 0..1 and its face's shade. */
export const GL_CUBE = new Float32Array(
  GL_FACES.flatMap(([[a, b, c, d], shade]) => [a, b, c, a, c, d].flatMap((i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1, shade])),
);

/**
 * Boxes [{ id, at: [x, y, z], size: [w, h, d], rgb: [r, g, b], top? }] (y up) as the per-instance arrays:
 * `geom` is at and size (6 floats a box), `bytes` is the colour and the pick ID (8 bytes a box). A `top` box
 * (ARCH-43: the selection) is drawn over the boxes in front of it; its colour's alpha byte (0, else 255)
 * says so to the vertex shader.
 */
export function glInstances(boxes) {
  const n = boxes.length;
  const geom = new Float32Array(n * 6);
  const bytes = new Uint8Array(n * 8);
  boxes.forEach((b, i) => {
    geom.set(b.at, i * 6);
    geom.set(b.size, i * 6 + 3);
    bytes.set([...b.rgb, b.top ? 0 : 255, ...glIdColour(b.id), 255], i * 8);
  });
  return { n, geom, bytes };
}

/**
 * The orthographic view of a tilted city, column-major: turned by `yaw` about the vertical through
 * `center`, then tipped by `pitch` (0 looks level, π/2 straight down); `span` world units fill the
 * screen's height and `aspect` (width / height) its width. Depth runs −1 (near) to 1 (far) within a span
 * of the centre.
 */
export function glViewMatrix({ center, span, yaw, pitch, aspect }) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const rows = [
    [cy, 0, sy].map((v) => (v * 2) / (span * aspect)),
    [sp * sy, cp, -sp * cy].map((v) => (v * 2) / span),
    [-cp * sy, sp, cp * cy].map((v) => -v / span),
  ];
  const m = new Float32Array(16);
  rows.forEach((r, i) => {
    for (let c = 0; c < 3; c++) m[c * 4 + i] = r[c];
    m[12 + i] = -(r[0] * center[0] + r[1] * center[1] + r[2] * center[2]);
  });
  m[15] = 1;
  return m;
}

/** Where a world point lands on a W × H screen under an orthographic matrix: [x, y] from the top left. */
export function glProject(m, p, W, H) {
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  return [((x + 1) / 2) * W, ((1 - y) / 2) * H];
}

const GL_VS = `#version 300 es
layout(location = 0) in vec4 a_pos;
layout(location = 1) in vec3 a_at;
layout(location = 2) in vec3 a_size;
layout(location = 3) in vec4 a_rgb;
layout(location = 4) in vec4 a_id;
uniform mat4 u_m;
uniform bool u_pick;
flat out vec4 v_c;
void main() {
  gl_Position = u_m * vec4(a_at + a_pos.xyz * a_size, 1.0);
  // A top box's depth, squeezed to the front, keeps its own faces in order (the matrix is orthographic: w = 1).
  if (a_rgb.a < 0.5) gl_Position.z = gl_Position.z * 0.001 - 0.999;
  v_c = u_pick ? a_id : vec4(a_rgb.rgb * a_pos.w, 1.0);
}`;
const GL_FS = `#version 300 es
precision highp float;
flat in vec4 v_c;
out vec4 o;
void main() { o = v_c; }`;

/**
 * A scene on `gl`: `setBoxes(boxes)` uploads them, `draw(matrix)` draws them on the canvas (false while
 * the context is lost), `pick(x, y)` gives the ID of the box drawn at that canvas pixel in the last
 * frame (0 for none, outside the canvas, or while lost), `lost()` says whether the context is gone, and
 * `dispose()` frees it all. A lost context is kept for restoring; on restore the scene rebuilds, uploads
 * its boxes again, redraws the last frame and calls `onRestore`.
 */
export function glScene(gl, { clear = [0, 0, 0, 0], onRestore = () => {} } = {}) {
  let data = glInstances([]);
  let last = null;
  let lost = false;
  let res = build();

  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`scene/gl: ${gl.getShaderInfoLog(s)}`);
    return s;
  }

  function build() {
    const vs = shader(gl.VERTEX_SHADER, GL_VS);
    const fs = shader(gl.FRAGMENT_SHADER, GL_FS);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`scene/gl: ${gl.getProgramInfoLog(prog)}`);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const cube = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cube);
    gl.bufferData(gl.ARRAY_BUFFER, GL_CUBE, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    const geom = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, geom);
    attrib(1, 3, gl.FLOAT, false, 24, 0);
    attrib(2, 3, gl.FLOAT, false, 24, 12);
    const bytes = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bytes);
    attrib(3, 4, gl.UNSIGNED_BYTE, true, 8, 0);
    attrib(4, 4, gl.UNSIGNED_BYTE, true, 8, 4);
    gl.bindVertexArray(null);
    return { prog, vao, cube, geom, bytes, uM: gl.getUniformLocation(prog, "u_m"), uPick: gl.getUniformLocation(prog, "u_pick"), pick: null };
  }

  /** A per-instance attribute: it advances once per box, not per vertex. */
  function attrib(loc, size, type, norm, stride, offset) {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, type, norm, stride, offset);
    gl.vertexAttribDivisor(loc, 1);
  }

  function upload() {
    gl.bindBuffer(gl.ARRAY_BUFFER, res.geom);
    gl.bufferData(gl.ARRAY_BUFFER, data.geom, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, res.bytes);
    gl.bufferData(gl.ARRAY_BUFFER, data.bytes, gl.STATIC_DRAW);
  }

  const gone = () => lost || gl.isContextLost();

  /** Draws every box into the bound target, in colour or (pick) in ID colours on a 0 background. */
  function pass(m, pick) {
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(...(pick ? [0, 0, 0, 0] : clear));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(res.prog);
    gl.uniformMatrix4fv(res.uM, false, m);
    gl.uniform1i(res.uPick, pick ? 1 : 0);
    gl.bindVertexArray(res.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, data.n);
    gl.bindVertexArray(null);
  }

  function freePick() {
    gl.deleteFramebuffer(res.pick.fbo);
    gl.deleteRenderbuffer(res.pick.colour);
    gl.deleteRenderbuffer(res.pick.depth);
  }

  /** The offscreen pick target, the canvas's size, made again when that changes. */
  function pickTarget(W, H) {
    if (res.pick && res.pick.W === W && res.pick.H === H) return res.pick.fbo;
    if (res.pick) freePick();
    const storage = (format) => {
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, format, W, H);
      return rb;
    };
    const fbo = gl.createFramebuffer();
    const colour = storage(gl.RGBA8);
    const depth = storage(gl.DEPTH_COMPONENT24);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    res.pick = { fbo, colour, depth, W, H };
    return fbo;
  }

  const onLost = (e) => {
    e.preventDefault();
    lost = true;
  };
  const onRestored = () => {
    lost = false;
    res = build();
    upload();
    if (last) draw(last);
    onRestore();
  };
  gl.canvas.addEventListener("webglcontextlost", onLost);
  gl.canvas.addEventListener("webglcontextrestored", onRestored);

  function draw(m) {
    last = m;
    if (gone()) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    pass(m, false);
    return true;
  }

  return {
    setBoxes(boxes) {
      data = glInstances(boxes);
      if (!gone()) upload();
    },
    draw,
    pick(x, y) {
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      if (!last || gone() || !(x >= 0 && x < W && y >= 0 && y < H)) return 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, pickTarget(W, H));
      pass(last, true);
      const px = new Uint8Array(4);
      gl.readPixels(Math.floor(x), H - 1 - Math.floor(y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return glColourId(px);
    },
    lost: gone,
    dispose() {
      gl.canvas.removeEventListener("webglcontextlost", onLost);
      gl.canvas.removeEventListener("webglcontextrestored", onRestored);
      if (!res || gone()) return void (res = null);
      if (res.pick) freePick();
      gl.deleteProgram(res.prog);
      gl.deleteVertexArray(res.vao);
      for (const b of [res.cube, res.geom, res.bytes]) gl.deleteBuffer(b);
      res = null;
    },
  };
}
