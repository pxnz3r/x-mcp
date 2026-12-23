/* The liquid around one person is a single surface. Every rope and rim adds exp(-distance / melt) into a half-size field; the sum turns back into
   the distance to all of them melted together, so forks fill in, webs keep their holes and drops fuse without anyone drawing a joint.
   The field also carries which way the surface leans, and a second pass lights it as wet black under two studio lamps. */
const GOO_VS = `${COMMON}
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 a; // x y radius, 1 for a rim
layout(location = 2) in vec4 b; // x y radius, 1 for a claw
layout(location = 3) in vec4 c; // round at a, round at b, melt
out vec2 q; flat out float len; flat out vec2 along; flat out vec4 vA; flat out vec4 vB; flat out vec4 vC;
void main() {
  vA = a; vB = b; vC = c;
  float margin = c.z * 4.0;
  if (a.w > 0.5) {
    len = 0.0; along = vec2(1.0, 0.0);
    q = corner * (a.z + margin);
    gl_Position = place(a.xy + q);
    return;
  }
  vec2 ab = b.xy - a.xy;
  len = max(length(ab), 0.001);
  along = ab / len;
  float tall = max(a.z, b.z) + margin;
  float endA = c.x > 0.5 ? tall : 3.0;
  float endB = c.y > 0.5 ? tall : 3.0;
  q = vec2(mix(-endA, len + endB, corner.x * 0.5 + 0.5), corner.y * tall);
  gl_Position = place(a.xy + along * q.x + vec2(-along.y, along.x) * q.y);
}`;

const GOO_FS = `#version 300 es
precision highp float;
in vec2 q; flat in float len; flat in vec2 along; flat in vec4 vA; flat in vec4 vB; flat in vec4 vC;
out vec4 field;
void main() {
  float melt = vC.z;
  vec2 lean; float d; float share = 1.0;
  if (vA.w > 0.5) { // a rim: a round tube bent into a ring, filled inside
    float half_ = vB.z;
    float at = length(q) - (vA.z - half_);
    float n = max(at, 0.0) / half_;
    d = n < 1.0 ? (n * n - 1.0) * half_ * 0.5 : at - half_;
    lean = q / max(length(q), 0.001) * min(n, 1.0);
  } else { // one piece of a rope; each piece hands over to the next, so a chain adds up to exactly one rope
    float R = max(mix(vA.z, vB.z, clamp(q.x / len, 0.0, 1.0)), 0.3);
    float soft = min(3.0, len * 0.5);
    float past = 0.0;
    if (vC.x > 0.5) past = min(q.x, 0.0); else share *= clamp((q.x + soft) / (2.0 * soft), 0.0, 1.0);
    if (vC.y > 0.5) past += max(q.x - len, 0.0); else share *= clamp((len + soft - q.x) / (2.0 * soft), 0.0, 1.0);
    vec2 off = vec2(past, q.y);
    float n = length(off) / R;
    d = n < 1.0 ? (n * n - 1.0) * R * 0.5 : (n - 1.0) * R;
    off = off / R / max(n, 1.0);
    lean = along * off.x + vec2(-along.y, along.x) * off.y;
  }
  float w = share * exp(clamp(-d / melt, -8.0, 6.0));
  field = vec4(w, lean * w, w * vB.w);
}`;

const SHEEN_VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

const SHEEN_FS = `${FRAG}
uniform sampler2D uField; uniform vec2 uSize; uniform float uMelt; uniform float uTime; uniform float uClaws; uniform float uDpr;
void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec4 f = texture(uField, gl_FragCoord.xy / uSize);
  float sum = mix(f.r, f.a, uClaws);
  if (sum < 0.7) discard;
  float body = clamp(0.5 + uMelt * log(sum), 0.0, 1.0);
  if (body <= 0.0) discard;
  vec2 at = px / uDpr;
  vec2 n = f.gb / sum;
  // the skin is never quite smooth: slow swells that slide along it break the lamps into glints
  n += 0.1 * vec2(sin(at.x * 0.061 + at.y * 0.113 + uTime * 0.6) + 0.6 * sin(at.y * 0.21 - at.x * 0.093 - uTime * 0.35),
                   sin(at.y * 0.071 - at.x * 0.127 - uTime * 0.5) + 0.6 * sin(at.x * 0.187 + at.y * 0.083 + uTime * 0.4)) * smoothstep(0.02, 0.35, length(n));
  float flat_ = min(dot(n, n), 0.995);
  vec3 N = vec3(n * sqrt(flat_ / max(dot(n, n), 0.0001)), sqrt(1.0 - flat_));
  vec3 R = vec3(2.0 * N.z * N.xy, 2.0 * N.z * N.z - 1.0); // what the eye sees mirrored, looking straight down
  float toward = dot(R.xy, LIGHT);
  float beside = dot(R.xy, vec2(-LIGHT.y, LIGHT.x));
  // a hard window up on the left, a long dim strip low on the right, and the white room itself at the very edge
  float window = smoothstep(0.74, 0.82, toward) * smoothstep(-0.05, 0.1, R.z) * (1.0 - smoothstep(0.34, 0.46, abs(beside + 0.05)));
  float strip = smoothstep(0.6, 0.78, -toward) * smoothstep(-0.55, -0.2, R.z) * (1.0 - smoothstep(0.25, 0.7, abs(beside)));
  float sky = 0.5 + 0.5 * toward;
  float room = pow(1.0 - N.z, 3.0) * 0.16 + 0.055 * sky * sky;
  vec3 skin = INK * 0.7 + vec3(room) + vec3(0.72, 0.725, 0.735) * window + vec3(0.13, 0.13, 0.14) * strip;
  color = vec4(skin, body);
}`;

function createGoo(gl, quad, flush) {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const batch = instanced(gl, quad, 2600);
  const pour = program(gl, GOO_VS, GOO_FS);
  const sheen = program(gl, SHEEN_VS, SHEEN_FS);
  const texture = gl.createTexture();
  const target = gl.createFramebuffer();
  const empty = gl.createVertexArray();
  const size = [0, 0];
  const light = (w, h, claws, look) => {
    gl.useProgram(sheen.p);
    gl.uniform2f(sheen.uniforms.uSize, w, h);
    gl.uniform1i(sheen.uniforms.uField, 2);
    gl.uniform1f(sheen.uniforms.uMelt, look.melt);
    gl.uniform1f(sheen.uniforms.uTime, look.time);
    gl.uniform1f(sheen.uniforms.uDpr, look.dpr);
    gl.uniform1f(sheen.uniforms.uClaws, claws);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  return {
    batch,
    fill(w, h) {
      const [fw, fh] = [Math.ceil(w / 2), Math.ceil(h / 2)];
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (size[0] !== fw || size[1] !== fh) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.HALF_FLOAT, null);
        for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
        [size[0], size[1]] = [fw, fh];
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.viewport(0, 0, fw, fh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(pour.p);
      gl.uniform2f(pour.uniforms.uSize, w, h);
      flush(batch);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.clearColor(...PAPER, 1);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    },
    light,
  };
}

/* ---------- pouring ---------- */
const gooRow = new Float32Array(FLOATS);
/** Every strand is measured against the person in the middle, so a small window shows the same drawing and not a clogged one. */
const fine = () => clamp((slots.get(state.person)?.r ?? 150) / 150, 0.45, 1.8);
const melting = () => clamp(3.1 * fine(), 1.9, 5) * view.dpr;
function layRim(px, py, pr, band) {
  const d = view.dpr;
  gooRow.fill(0);
  gooRow.set([px * d, py * d, pr * d, 1, 0, 0, Math.max(1, band * d), 0, 0, 0, melting()]);
  liquid.push(liquid.goo.batch, gooRow);
}

/** Pours a rope into the field along a smooth line through its points. girth takes how far along it is, 0 to 1, and gives half its width.
    claw says how much of it lies over the photos instead of under them, for the whole rope or by place. */
function layRope(points, girth, { claw = 0, tipA = 0, tipB = 1, keep = null, cut = 0 } = {}) {
  const d = view.dpr;
  const last = points.length - 1;
  let long = 0;
  for (let n = 1; n <= last; n += 1) long += Math.hypot(points[n][0] - points[n - 1][0], points[n][1] - points[n - 1][1]);
  if (long < 2) return;
  // the number of pieces only changes when the length really has, or its lumps would hop back and forth between two cuts
  let parts = cut || clamp(Math.round(long / 8), 2, 36);
  if (keep) {
    if (keep.cut && Math.abs(long / 8 - keep.cut) < 0.9) parts = keep.cut;
    keep.cut = parts;
  }
  const at = (t) => {
    const f = Math.min(t * last, last - 1e-4);
    const n = Math.floor(f);
    const u = f - n;
    const [o, p, q, s] = [points[Math.max(0, n - 1)], points[n], points[n + 1], points[Math.min(last, n + 2)]];
    const on = (k) => p[k] + 0.5 * u * (q[k] - o[k] + u * (2 * o[k] - 5 * p[k] + 4 * q[k] - s[k] + u * (3 * (p[k] - q[k]) + s[k] - o[k])));
    return [on(0) * d, on(1) * d, Math.max(0.3, girth(t, long)) * d];
  };
  let before = at(0);
  for (let n = 1; n <= parts; n += 1) {
    const next = at(n / parts);
    gooRow.fill(0);
    const over = typeof claw === 'function' ? claw((before[0] + next[0]) / 2 / d, (before[1] + next[1]) / 2 / d) : claw;
    gooRow.set([before[0], before[1], before[2], 0, next[0], next[1], next[2], over, n === 1 ? tipA : 0, n === parts ? tipB : 0, melting()]);
    if (liquid.goo) liquid.push(liquid.goo.batch, gooRow);
    const paged = state.mode === 'bucket';
    if (paged || (over < 0.5 && Math.min(before[2], next[2]) < 2.2 * d)) { // too fine for the field: the same line, drawn sharp
      strand.set([before[0], before[1], before[2], -1, next[0], next[1], next[2], 1, 0, 0, 0, 0]);
      liquid.push(paged ? liquid.threads : liquid.necks, strand);
    }
    before = next;
  }
}
const hump = (t, at, wide) => Math.exp(-(((t - at) / wide) ** 2));
