/* Draws the liquid: circles with faces, necks between tied circles, and the wood of the tree.
   Every shape is an exact signed distance in screen pixels, so edges stay sharp at any zoom without a blur pass. */
const PAPER = [0.988, 0.988, 0.986];
const PALE = 'vec3(0.936, 0.937, 0.932)';
const INK = 'vec3(0.043, 0.043, 0.047)';

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec4 uPoke; // where the hand is on the tree, how hard the ink moves away from it (below 0: toward it), and how far that carries
vec2 shy(vec2 p) {
  vec2 off = p - uPoke.xy;
  return off / max(length(off), 1.0) * uPoke.z * exp(-dot(off, off) / max(uPoke.w * uPoke.w, 1.0));
}
vec4 place(vec2 p) { return vec4(p / uSize * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0); }
`;

const FRAG = `#version 300 es
precision highp float;
const vec3 PALE = ${PALE};
const vec3 INK = ${INK};
const vec2 LIGHT = vec2(-0.6, -0.8); // it falls from the upper left; y runs down
out vec4 color;
/* Wet ink: one thin broken line of light just inside the edge that faces the light. d is the distance in pixels, below 0 inside; at is any place that moves with the shape. */
float wet(float d, vec2 slope, vec2 at, float deep) {
  float facing = dot(slope / max(length(slope), 0.001), LIGHT);
  float broken = smoothstep(-0.35, 0.75, sin(at.x * 0.031 + at.y * 0.023) + 0.5 * sin(at.x * 0.083 - at.y * 0.061));
  return exp(-pow((-d - deep) / (0.55 + deep * 0.13), 2.0)) * smoothstep(0.1, 0.95, facing) * broken;
}
`;

const NODE_VS = `${COMMON}
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 a;
layout(location = 2) in vec4 b;
layout(location = 3) in vec4 c;
layout(location = 4) in vec4 e;
out vec2 q; flat out vec4 vA; flat out vec4 vB; flat out vec4 vC; flat out vec2 vCrawl;
void main() {
  vCrawl = e.xy;
  float r = a.z;
  float speed = length(c.xy);
  vec2 dir = speed > 0.001 ? c.xy / speed : vec2(1.0, 0.0);
  float squash = min(speed, 0.22);
  vec2 local = corner * (r + 1.5);
  float along = dot(local, dir);
  vec2 bent = local + dir * along * squash - (local - dir * along) * squash * 0.5;
  q = local; vA = a; vB = b; vC = c;
  gl_Position = place(a.xy + bent);
}`;

const NODE_FS = `${FRAG}
precision highp sampler2D;
uniform sampler2D uFaces;
uniform float uCells; uniform float uSolid;
in vec2 q; flat in vec4 vA; flat in vec4 vB; flat in vec4 vC; flat in vec2 vCrawl;
void main() {
  float r = vA.z;
  float d = length(q);
  float body = clamp(r - d + 0.5, 0.0, 1.0);
  if (body <= 0.0) discard;
  vec2 mouth = vec2(cos(vB.y), sin(vB.y)) * r;
  float front = vB.x * (2.0 * r + 3.0) - 1.5;
  float ink = vB.x >= 0.999 ? 1.0 : clamp(front - length(q - mouth) + 0.5, 0.0, 1.0) * step(0.001, vB.x);
  vec3 skin = mix(PALE, INK, ink);
  float inner = r * vC.w;
  // the band of ink around the photo catches the light on two short arcs
  float band = r - (vB.w > 0.5 ? inner : r * 0.62);
  float aim = dot(q / max(d, 0.001), normalize(LIGHT));
  float arc = smoothstep(0.86, 0.97, aim) + 0.45 * smoothstep(0.985, 0.998, dot(q / max(d, 0.001), normalize(vec2(-0.93, -0.12))));
  skin += vec3(0.78) * ink * arc * exp(-pow((r - d - band * 0.42) / (0.5 + band * 0.07), 2.0)) * smoothstep(3.0, 7.0, band);
  vec2 p = q + vec2(0.0, max(0.0, 0.8 - vC.w) * 0.75 * r); // a small photo moves up and leaves room for the name
  float face = clamp(inner - length(p) + 0.5, 0.0, 1.0) * vB.w;
  if (face > 0.0 && vA.w >= 0.0) {
    vec2 cell = vec2(mod(vA.w, uCells), floor(vA.w / uCells));
    vec2 uv = clamp(p / inner * 0.5 + 0.5, 0.004, 0.996);
    float lod = log2(max(1.0, 128.0 / (2.0 * inner))) - 0.35;
    vec4 tex = textureLod(uFaces, (cell + uv) / uCells, max(0.0, lod));
    skin = mix(skin, mix(vec3(tex.a), tex.rgb, vB.z), face); // alpha holds the grey print
  }
  if (vCrawl.x > 0.001) { // ink crawls in from the rim, in fingers that run ahead of the rest
    // waves of different lengths around the rim, so no two fingers are alike and none has a corner
    float turn = atan(q.y, q.x) + 0.16 * sin(d / r * 6.0 + vCrawl.y) * (1.0 - d / r);
    float swell = 0.5 + 0.26 * sin(turn * 3.0 + vCrawl.y) + 0.24 * sin(turn * 5.0 - vCrawl.y * 2.1) + 0.2 * sin(turn * 11.0 + vCrawl.y * 3.7);
    float finger = 0.9 * swell * swell * step(0.0, swell);
    float edge = r * (1.0 - vCrawl.x * 1.15 - finger * 2.6 * vCrawl.x * (1.0 - vCrawl.x));
    float over = clamp(d - edge + 0.5, 0.0, 1.0);
    float lip = exp(-pow((d - edge - r * 0.03) / (r * 0.012 + 0.6), 2.0)) * smoothstep(0.2, 0.9, aim);
    skin = mix(skin, INK + vec3(0.7) * lip, over);
  }
  // on the tree a faded body lets the wood through; elsewhere it stays solid and pales, so the necks under it don't show
  color = vec4(mix(PALE, skin, mix(1.0, vC.z, uSolid)), body * mix(vC.z, 1.0, uSolid));
}`;

const NECK_VS = `${COMMON}
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 a;
layout(location = 2) in vec4 b;
layout(location = 3) in vec4 c;
layout(location = 4) in vec4 e;
layout(location = 5) in vec4 h;
out vec2 q; flat out float len; flat out vec4 vA; flat out vec4 vB; flat out vec4 vC; flat out vec4 vE; flat out vec4 vH;
void main() {
  vE = e; vH = h;
  vec2 ab = b.xy - a.xy;
  len = max(length(ab), 0.001);
  vec2 u = ab / len;
  bool strand = a.w < 0.0;
  float tall = strand ? max(a.z, b.z) + 1.5 : c.x * 2.2 + c.y + abs(b.w) + 3.0;
  if (!strand) { // where the liquid stands out from a rim, the quad has to reach the next neck
    vec4 rims = vec4(a.z, a.z, b.z, b.z);
    vec4 up = e * sin(min(h * 1.12, 1.57)) * step(rims + 0.01, e);
    tall = max(tall, max(max(up.x, up.y), max(up.z, up.w)) + 2.0);
  }
  float over = strand ? tall : 0.0;
  vec2 local = vec2(mix(-over, len + over, corner.x * 0.5 + 0.5), corner.y * tall);
  q = local; vA = a; vB = b; vC = c;
  gl_Position = place(a.xy + u * local.x + vec2(-u.y, u.x) * local.y);
}`;

/* a: x y r ink, b: x y r bow, c: thickness fillet snap front.beads (front in thousandths + bead phase)
   e: how far out the liquid stands between this neck and the next one: at a on its two sides, then at b
   h: half the angle to that next neck, in the same order */
const NECK_FS = `${FRAG}
in vec2 q; flat in float len; flat in vec4 vA; flat in vec4 vB; flat in vec4 vC; flat in vec4 vE; flat in vec4 vH;
uniform float uTime; uniform float uRound; uniform float uDrawn;
float melt(float a, float b, float k) {
  vec2 u = max(vec2(k - a, k - b), 0.0);
  return max(k, min(a, b)) - length(u);
}
void main() {
  float x = q.x, y = abs(q.y);
  float ra = vA.z, rb = vB.z;
  if (vA.w < 0.0) { // one piece of a long strand of ink
    float along = clamp(x / len, 0.0, 1.0);
    float ink = clamp(mix(ra, rb, along) - length(vec2(x - along * len, y)) + 0.5, 0.0, 1.0);
    if (ink <= 0.0) discard;
    color = vec4(INK, ink);
    return;
  }
  float open = max(len - ra - rb, 0.5);
  float s = clamp((x - ra) / open, 0.0, 1.0);
  float lean = q.y - vB.w * 4.0 * s * (1.0 - s); // the neck bows to one side between the two rims
  float off = abs(lean);
  float up = lean > 0.0 ? q.y : -q.y;
  float code = vC.w;
  float beads = floor(code / 2.0);
  float front = code - beads * 2.0;
  // a neck is never wide enough to pull a small body out of round; the tree's twigs carry weight and keep their width
  float wide = mix(vC.x, mix(min(vC.x, ra * 0.48), min(vC.x, rb * 0.48), smoothstep(0.0, 1.0, s)), uRound);
  // it holds on to both bodies and is drawn out thin between them, thinnest a little off the middle
  float drawn = 4.0 * s * (1.0 - s);
  float t = wide * mix(1.0 - 0.42 * drawn * clamp(open / 40.0, 0.25, 1.0), 1.0 - 0.8 * smoothstep(0.0, 0.9, drawn) * clamp(open / 110.0, 0.3, 1.0), uDrawn);
  t = max(t, uDrawn * min(wide, 0.95));
  float beat = uTime * 0.42 + fract(vA.x * 0.013 + vB.y * 0.017);
  float bead = wide * 0.95 * clamp(open / 30.0 - 0.3, 0.0, 1.0);
  if (mod(beads, 2.0) > 0.5) t += bead * exp(-pow((s - (fract(beat) * 1.3 - 0.15)) * open / (wide * 2.6), 2.0));
  if (beads > 1.5) t += bead * exp(-pow((s - (1.15 - fract(beat + 0.5) * 1.3)) * open / (wide * 2.6), 2.0));
  float mid = ra + open * 0.5;
  float cut = vC.z * (open * 0.5 + vC.x * 2.0);
  float taper = 1.0 - 0.35 * vC.z;
  float left = length(vec2(max(x - (mid - cut), 0.0), off)) - t * taper;
  float right = length(vec2(max(mid + cut - x, 0.0), off)) - t * taper;
  float k = min(vC.y, open * 0.7 + 1.0);
  float kA = mix(k, min(k, ra * 0.55), uRound);
  float kB = mix(k, min(k, rb * 0.55), uRound);
  // two necks side by side share the space between them: each curve lands on the rim exactly halfway, so they meet without a corner
  vec2 shareA = lean > 0.0 ? vec2(vE.x, vH.x) : vec2(vE.y, vH.y);
  vec2 shareB = lean > 0.0 ? vec2(vE.z, vH.z) : vec2(vE.w, vH.w);
  float outA = atan(up, x) < shareA.y * 1.12 ? shareA.x : ra;
  float outB = atan(up, len - x) < shareB.y * 1.12 ? shareB.x : rb;
  if (shareA.y < 1.4) kA = clamp((shareA.x * sin(shareA.y) - t) / (1.0 - sin(shareA.y)), 0.01, kA);
  if (shareB.y < 1.4) kB = clamp((shareB.x * sin(shareB.y) - t) / (1.0 - sin(shareB.y)), 0.01, kB);
  float dA = length(q) - outA;
  float dB = length(vec2(x - len, y)) - outB;
  // the fillet dies out before the middle of each body, where this quad ends
  kA = max(0.01, kA * smoothstep(0.0, 0.7, x / ra));
  kB = max(0.01, kB * smoothstep(0.0, 0.7, (len - x) / rb));
  float whole = melt(melt(off - t, dA, kA), dB, kB); // body, neck and body as one surface
  float torn = min(melt(left, dA, kA), melt(right, dB, kB));
  float d = mix(whole, torn, smoothstep(0.0, 0.25, vC.z));
  float shine = wet(d, vec2(dFdx(d), -dFdy(d)), q + vA.xy * 0.2,clamp(t * 0.34, 1.4, 7.0)) * smoothstep(1.8, 4.5, t);
  float body = clamp(0.5 - d, 0.0, 1.0);
  if (body <= 0.0) discard;
  float reach = front * (len + 6.0) - y * y * 0.2 * front * (0.999 - front); // the front bulges on its way, and is flat once it has arrived
  float ink = vA.w * clamp(reach - x + 0.5, 0.0, 1.0);
  color = vec4(mix(PALE, INK + vec3(0.8) * shine, ink), body);
}`;

/* The trunk: tendons that run from the root tips into the boughs. Everything that moves them happens here, so their buffer never changes. */
const TENDON_VS = `${COMMON}
layout(location = 0) in vec4 a; // x y, and the way across
layout(location = 1) in vec4 b; // radius side age depth
layout(location = 2) in vec2 c; // realm, length so far
uniform vec3 uCam; uniform float uSway; uniform float uGrow; uniform float uThin; uniform float uRise; uniform float uInk;
uniform float uFull[9]; uniform float uBeat[9];
out float side; out float wide; out float depth; out float ink; out float run; out vec2 across;
void main() {
  int k = int(c.x);
  float r = b.x * clamp((uGrow - b.z) * 24.0, 0.0, 1.0);
  r *= 1.0 + 0.05 * sin(uSway * 1.1 - c.y * 0.012 + c.x); // it breathes
  r += min(2.4, b.x * 0.45) * exp(-pow((b.z - uBeat[k]) / 0.03, 2.0)); // a drop of sap on its way up
  r = max(0.0, r - uThin - max(0.0, a.y - uRise + 130.0) * 0.24);
  float lift = pow(max(a.y, 0.0) / 1000.0, 1.4);
  vec2 p = a.xy + shy(a.xy) + lift * vec2(sin(uSway * 0.55 + a.y * 0.0022) * 9.0 + sin(uSway * 0.91 + a.x * 0.004) * 3.5, sin(uSway * 0.73 + a.x * 0.0035) * 3.5);
  wide = r * uCam.z;
  side = b.y * (wide + 1.0);
  across = vec2(a.z, -a.w);
  depth = b.w;
  run = c.y;
  ink = max(uInk, step(b.z, uFull[k]) * step(0.001, uFull[k]));
  gl_Position = place(vec2(p.x * uCam.z + uCam.x, -p.y * uCam.z + uCam.y) + across * side);
}`;

const TENDON_FS = `${FRAG}
in float side; in float wide; in float depth; in float ink; in float run; in vec2 across;
void main() {
  float body = clamp(wide - abs(side) + 0.5, 0.0, 1.0) * clamp(wide * 2.0, 0.0, 1.0);
  if (body <= 0.0) discard;
  float lit = side / max(wide, 0.5) * dot(normalize(across), LIGHT); // 1 at the edge that faces the light
  float broken = smoothstep(-0.25, 0.8, sin(run * 0.043 + depth * 5.0) + 0.55 * sin(run * 0.117 + depth * 11.0));
  float glint = exp(-pow((lit - 0.42) * wide / max(0.62, wide * 0.13), 2.0)) * broken * smoothstep(1.3, 3.6, wide) * (0.62 + 0.3 * depth);
  float rim = smoothstep(wide - 1.6, wide, abs(side)) * smoothstep(-0.1, 0.8, lit) * smoothstep(0.8, 2.0, wide);
  vec3 wet = INK + vec3(0.74) * glint + vec3(0.36) * rim * (0.6 + 0.4 * depth);
  color = vec4(mix(PALE - vec3(0.13) * rim + vec3(0.05) * glint, wet, ink), body);
}`;

const WOOD_VS =`${COMMON}
layout(location = 0) in vec2 corner;
uniform vec3 uCam; uniform vec4 uBox; uniform float uSway;
out vec2 uv; out vec2 world;
void main() {
  uv = corner;
  world = vec2(mix(uBox.x, uBox.z, corner.x), mix(uBox.y, uBox.w, corner.y));
  float lift = pow(max(world.y, 0.0) / 1000.0, 1.4);
  vec2 p = world + shy(world);
  p.x += lift * (sin(uSway * 0.55 + world.y * 0.0022) * 9.0 + sin(uSway * 0.91 + world.x * 0.004) * 3.5);
  p.y += lift * sin(uSway * 0.73 + world.x * 0.0035) * 3.5;
  gl_Position = place(vec2(p.x * uCam.z + uCam.x, -p.y * uCam.z + uCam.y));
}`;

const WOOD_FS = `${FRAG}
uniform sampler2D uWood; uniform vec3 uCam; uniform float uGrow; uniform float uThin; uniform float uInk; uniform float uRealm;
uniform float uRise;
in vec2 uv; in vec2 world;
void main() {
  vec4 field = texture(uWood, uv);
  float d = (field.r * 255.0 - 128.0) / 4.0;
  float age = field.g;
  float young = clamp((uGrow - age) * 24.0, -1.0, 1.0);
  d += (1.0 - young) * 9.0 + uThin + max(0.0, world.y - uRise + 130.0) * 0.24; // the first stem comes up as a point
  // in a tight fork the field runs flat, so its edge is found by its own slope: one pixel wide everywhere
  float slope = clamp(length(vec2(dFdx(d), dFdy(d))), 0.25 / uCam.z, 1.0 / uCam.z);
  float edge = clamp(0.5 - d / slope, 0.0, 1.0);
  if (edge <= 0.0) discard;
  // the field is coarse, so its direction is read over two cells
  vec2 cell = 1.6 / vec2(textureSize(uWood, 0));
  float east = texture(uWood, uv + vec2(cell.x, 0.0)).r - texture(uWood, uv - vec2(cell.x, 0.0)).r;
  float north = texture(uWood, uv + vec2(0.0, cell.y)).r - texture(uWood, uv - vec2(0.0, cell.y)).r;
  float shine = wet(d * uCam.z, vec2(east, -north), world * 1.6, 2.6) * smoothstep(0.02, 0.1, abs(east) + abs(north)) * 0.6;
  color = vec4(mix(PALE - vec3(0.1) * shine, INK + vec3(0.62) * shine, uInk), edge);
}`;

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(p)}`);
  const uniforms = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i += 1) {
    const { name } = gl.getActiveUniform(p, i);
    uniforms[name] = gl.getUniformLocation(p, name);
  }
  return { p, uniforms };
}

const FLOATS = 20;

function instanced(gl, quad, capacity) {
  const vao = gl.createVertexArray();
  const data = new Float32Array(capacity * FLOATS);
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  for (let i = 0; i < FLOATS / 4; i += 1) {
    gl.enableVertexAttribArray(i + 1);
    gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
    gl.vertexAttribDivisor(i + 1, 1);
  }
  gl.bindVertexArray(null);
  return { vao, data, buffer, capacity, count: 0 };
}

// eslint-disable-next-line no-unused-vars
function createLiquid(canvas, { nodes: nodeCap, necks: neckCap, cells, wood, tendons }) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const mesh = [];
  const across = 48;
  const up = 32;
  for (let j = 0; j < up; j += 1) {
    for (let i = 0; i < across; i += 1) {
      const [x0, y0, x1, y1] = [i / across, j / up, (i + 1) / across, (j + 1) / up];
      mesh.push(x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1);
    }
  }
  const woodVao = gl.createVertexArray();
  gl.bindVertexArray(woodVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  // every piece of every tendon, the far ones first
  const verts = [];
  const pieces = [];
  for (const { realm, points } of tendons) {
    const count = points.length / 5;
    const at = (n, k) => points[Math.max(0, Math.min(count - 1, n)) * 5 + k];
    let run = 0;
    for (let i = 0; i < count; i += 1) {
      const dx = at(i + 1, 0) - at(i - 1, 0);
      const dy = at(i + 1, 1) - at(i - 1, 1);
      const long = Math.hypot(dx, dy) || 1;
      if (i) {
        run += Math.hypot(at(i, 0) - at(i - 1, 0), at(i, 1) - at(i - 1, 1));
        const v = verts.length / 10;
        pieces.push([at(i, 4) + at(i - 1, 4), v - 2, v - 1, v, v, v - 1, v + 1]);
      }
      for (const side of [-1, 1]) verts.push(at(i, 0), at(i, 1), -dy / long, dx / long, at(i, 2), side, at(i, 3), at(i, 4), realm, run);
    }
  }
  pieces.sort((p, q) => p[0] - q[0]);
  const order = new Uint16Array(pieces.flatMap((piece) => piece.slice(1)));
  const tendonVao = gl.createVertexArray();
  gl.bindVertexArray(tendonVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  [[4, 0], [4, 16], [2, 32]].forEach(([size, from], n) => {
    gl.enableVertexAttribArray(n);
    gl.vertexAttribPointer(n, size, gl.FLOAT, false, 40, from);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  const programs = { tendon: program(gl, TENDON_VS, TENDON_FS), node: program(gl, NODE_VS, NODE_FS), neck: program(gl, NECK_VS, NECK_FS), wood: program(gl, WOOD_VS, WOOD_FS) };
  const nodes = instanced(gl, quad, nodeCap);
  const necks = instanced(gl, quad, neckCap);
  // drawn over the rest: threads of ink, then the people they lead to
  const threads = instanced(gl, quad, 2600);
  const tops = instanced(gl, quad, 900);

  const CELL = 128;
  const side = cells * CELL;
  const faces = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, faces);
  gl.texStorage2D(gl.TEXTURE_2D, 6, gl.RGBA8, side, side);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const bark = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, bark);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, wood.width, wood.height, 0, gl.RG, gl.UNSIGNED_BYTE, wood.bytes);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(...PAPER, 1);

  const flush = (batch) => {
    if (!batch.count) return;
    gl.bindVertexArray(batch.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.data, 0, batch.count * FLOATS);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
  };

  const goo = createGoo(gl, quad, flush);

  return {
    gl,
    goo,
    nodes,
    necks,
    threads,
    tops,
    /** Draws a decoded picture into one cell. Every mip level is made here, so cells can arrive in any order. */
    putFace(index, levels) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, faces);
      levels.forEach((canvasLevel, level) => {
        const size = CELL >> level;
        gl.texSubImage2D(gl.TEXTURE_2D, level, (index % cells) * size, Math.floor(index / cells) * size, gl.RGBA, gl.UNSIGNED_BYTE, canvasLevel);
      });
    },
    push(batch, values) {
      if (batch.count >= batch.capacity) return;
      batch.data.set(values, batch.count * FLOATS);
      batch.count += 1;
    },
    draw({ time, sway, cam, grow, thin, inkWood, rise, small, round, drawn, solid, full, beats, poke, look }) {
      const w = canvas.width;
      const h = canvas.height;
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const { p, uniforms } = programs.wood;
      gl.useProgram(p);
      gl.uniform2f(uniforms.uSize, w, h);
      gl.uniform1i(uniforms.uWood, 1);
      gl.uniform4f(uniforms.uBox, ...wood.box);
      gl.uniform1f(uniforms.uSway, sway);
      gl.uniform4f(uniforms.uPoke, ...poke);
      gl.uniform1f(uniforms.uGrow, grow);
      gl.uniform1f(uniforms.uRise, rise);
      gl.bindVertexArray(woodVao);
      const trees = [];
      if (thin < 24) trees.push([cam, thin, inkWood]);
      if (small) trees.push([small, small.thin, 0.32]);
      for (const [at, cut, tone] of trees) {
        gl.uniform3f(uniforms.uCam, at.x, at.y, at.z);
        gl.uniform1f(uniforms.uThin, cut);
        gl.uniform1f(uniforms.uInk, tone);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 2);
      }
      const trunk = programs.tendon;
      gl.useProgram(trunk.p);
      gl.uniform2f(trunk.uniforms.uSize, w, h);
      gl.uniform1f(trunk.uniforms.uSway, sway);
      gl.uniform4f(trunk.uniforms.uPoke, ...poke);
      gl.uniform1f(trunk.uniforms.uGrow, grow);
      gl.uniform1f(trunk.uniforms.uRise, rise);
      gl.uniform1fv(trunk.uniforms['uFull[0]'], full);
      gl.uniform1fv(trunk.uniforms['uBeat[0]'], beats);
      gl.bindVertexArray(tendonVao);
      for (const [at, cut, tone] of trees) {
        gl.uniform3f(trunk.uniforms.uCam, at.x, at.y, at.z);
        gl.uniform1f(trunk.uniforms.uThin, cut);
        gl.uniform1f(trunk.uniforms.uInk, tone);
        gl.drawElements(gl.TRIANGLES, order.length, gl.UNSIGNED_SHORT, 0);
      }
      gl.useProgram(programs.neck.p);
      gl.uniform2f(programs.neck.uniforms.uSize, w, h);
      gl.uniform1f(programs.neck.uniforms.uTime, time);
      gl.uniform1f(programs.neck.uniforms.uRound, round);
      gl.uniform1f(programs.neck.uniforms.uDrawn, drawn);
      flush(necks);
      if (goo?.batch.count) {
        goo.fill(w, h);
        if (!look.over) goo.light(w, h, 0, look);
      }
      gl.useProgram(programs.node.p);
      gl.uniform2f(programs.node.uniforms.uSize, w, h);
      gl.uniform1i(programs.node.uniforms.uFaces, 0);
      gl.uniform1f(programs.node.uniforms.uCells, cells);
      gl.uniform1f(programs.node.uniforms.uSolid, solid);
      flush(nodes);
      if (goo?.batch.count && look.claws) goo.light(w, h, 1, look); // claws close over the photo
      gl.useProgram(programs.neck.p);
      flush(threads);
      if (goo?.batch.count && look.over) goo.light(w, h, 1, look); // on a section page the ink lies on everybody's circle, and the wet skin on the ink
      gl.useProgram(programs.node.p);
      flush(tops);
      gl.bindVertexArray(null);
    },
  };
}
