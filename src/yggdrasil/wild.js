/* What comes when the tree is left alone: crows to its top, and after a while a pair of eyes in the trunk. Nothing here runs on forces:
   a crow flies a drawn course, and every beat, flare and turn of the head hangs on where it is along that course or how long it has sat. */
const FLOCK = 3;
const ALONE = 14; // seconds without a hand before they come
const AWAKE = 60; // and before the tree itself looks up
const wild = { layer: null, crows: [], visit: 0, rest: ALONE, busy: false, eyes: null, open: 0, awake: false, glance: [0, 0] };

const inkOf = (tag, parent, fill) => {
  const el = parent.appendChild(document.createElementNS('http://www.w3.org/2000/svg', tag));
  if (fill) el.setAttribute('fill', fill);
  return el;
};
const crowSize = () => (view.narrow ? 34 : 46 * view.u);

/* ---------- where to sit ---------- */
/** Is there wood at this point of the screen? */
function inWood(px, py) {
  const [left, low, right, high] = wood.box;
  const col = Math.round((((px - cam.x) / Z - left) / (right - left)) * wood.width);
  const line = Math.round((((cam.y - py) / Z - low) / (high - low)) * wood.height);
  return col >= 0 && line >= 0 && col < wood.width && line < wood.height && wood.bytes[(line * wood.width + col) * 2] < 134; // under 128 is wood, and a little over is right beside it
}
/** People at the very edge of the crown, with nothing but paper above them. */
function perches() {
  const size = crowSize();
  const [half, tall] = [size * 0.42, size * 0.8];
  const signs = view.narrow ? [] : boughs.filter((bough) => bough.shown && bough.w);
  const seen = [...people.keys()].filter((i) => r[i] > 1.5);
  return seen.filter((i) => {
    const foot = y[i] - r[i];
    if (foot < above * 0.8 + tall || x[i] < size * 2 || x[i] > view.w - size * 2 || Math.hypot(x[i] - pointer.x, foot - pointer.y) < 220 * view.u) return false;
    if (people[i].root) return false;
    for (const up of [0.2, 0.4, 0.6, 0.8]) for (const across of [-0.4, -0.2, 0, 0.2, 0.4]) if (inWood(x[i] + across * size, foot - up * size)) return false;
    if (signs.some((sign) => x[i] + half > sign.px && x[i] - half < sign.px + sign.w && foot > sign.py - 4 && foot - tall < sign.py + sign.h)) return false;
    return !seen.some((j) => j !== i && Math.abs(x[j] - x[i]) < half + r[j] && y[j] - r[j] < foot - 2 && y[j] + r[j] > foot - tall);
  });
}

/** A smooth course with its length measured, so a crow can be asked for by how far it has flown. */
function course(a, b, c, d) {
  const at = (t) => {
    const s = 1 - t;
    return [0, 1].map((k) => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]);
  };
  const marks = [[0, ...at(0)]];
  for (let n = 1; n <= 60; n += 1) {
    const p = at(n / 60);
    const before = marks[n - 1];
    marks.push([before[0] + Math.hypot(p[0] - before[1], p[1] - before[2]), ...p]);
  }
  const long = marks[60][0];
  const point = (s) => {
    let n = 1;
    while (n < 60 && marks[n][0] < s) n += 1;
    const t = clamp((s - marks[n - 1][0]) / (marks[n][0] - marks[n - 1][0] || 1), 0, 1);
    return [mix(marks[n - 1][1], marks[n][1], t), mix(marks[n - 1][2], marks[n][2], t)];
  };
  return { long, where(s) {
    const p = point(s);
    const [ax, ay] = point(Math.max(0, s - 9));
    const [bx, by] = point(Math.min(long, s + 9));
    return [...p, Math.atan2(ay - by, Math.abs(bx - ax))]; // the last is how steeply it climbs
  } };
}

/* ---------- coming, sitting, going ---------- */
/** The breast of a crow standing on someone. */
const breastOver = (i) => [x[i], y[i] - r[i] - FEET * crowSize() + 1];

function callCrows() {
  const free = perches();
  if (free.length < 2) return;
  wild.visit += 1;
  const from = wild.visit % 2 ? 1 : -1; // which way they fly in, by turns
  const size = crowSize();
  const spots = [];
  for (const i of free.sort((a, b) => hash(a, wild.visit) - hash(b, wild.visit))) {
    if (spots.length < FLOCK && spots.every((j) => Math.abs(x[i] - x[j]) > size * 2.4)) spots.push(i);
  }
  spots.forEach((node, n) => {
    const dir = n === 2 ? -from : from;
    const [px, py] = breastOver(node);
    const sx = dir > 0 ? -size * 2 : view.w + size * 2;
    const sy = clamp(py - (30 + 90 * hash(node, 5)) * view.u, size, view.h);
    wild.crows.push({
      n, node, dir, phase: 'in', t: -[0, 0.55, 2.6][n], s: 0, beat: hash(node, 6), v: 0, to: [px, py],
      way: course([sx, sy], [mix(sx, px, 0.5), sy - 14 * view.u], [px - dir * 105 * view.u, py + 62 * view.u], [px, py]),
      el: inkOf('path', wild.layer, '#0a0a0a'),
    });
  });
}

/** Up and away from whoever came too near; the others take fright from the first, each a little later. */
function scatter(px = pointer.x, py = pointer.y) {
  const sitting = wild.crows.filter((crow) => crow.phase !== 'out' && !(crow.fright >= 0));
  sitting.sort((a, b) => Math.hypot(a.px - px, a.py - py) - Math.hypot(b.px - px, b.py - py));
  sitting.forEach((crow, k) => { crow.fright = k ? 0.05 + k * 0.13 : 0; crow.from = px; });
}
function takeOff(crow) {
  const flying = crow.phase === 'in';
  if (flying && crow.t < 0) { crow.phase = 'gone'; return; }
  if (!flying) crow.dir = crow.px < crow.from ? -1 : 1;
  const edge = crow.dir > 0 ? view.w + crowSize() * 2.2 : -crowSize() * 2.2;
  const far = Math.abs(edge - crow.px);
  const a = [crow.px, crow.py];
  const climb = (150 + 60 * crow.n) * view.u;
  crow.way = course(a, [a[0] + crow.dir * (flying ? 90 : 34) * view.u, a[1] - (flying ? 20 : 66) * view.u], [a[0] + crow.dir * far * 0.45, a[1] - climb * 0.8], [edge, a[1] - climb * 1.5]);
  Object.assign(crow, { phase: 'out', t: flying ? 0.14 : 0, s: 0, v: flying ? crow.v : 0, crouch: !flying, beat: flying ? crow.beat : 0.86, facing: crow.yaw });
}

/* What a sitting crow does, by the second: [when, look up or down, look at you, which way it faces, bow]. A bird's head jumps and then holds still. */
const HABITS = [
  [0, 0, 0, 1, 0], [1.5, 0.12, 0.6, 1, 0], [2.4, 0, 0, 1, 0], [3.8, -0.55, 0, 1, 0], [4.5, 0.05, 0.3, 1, 0], [6.1, 0, 0, -1, 0],
  [7.3, 0.18, 0.5, -1, 0], [8.2, 0, 0, -1, 0], [9, 0.2, 0, -1, 1], [9.24, 0, 0, -1, 0], [9.52, 0.2, 0, -1, 1], [9.76, 0, 0, -1, 0], [11.2, -0.4, 0, -1, 0], [11.9, 0, 0.2, -1, 0], [12.8, 0.1, 0, 1, 0],
];
const HABIT_LONG = 14.5;
function habit(t) {
  const at = t % HABIT_LONG;
  let n = HABITS.length - 1;
  while (HABITS[n][0] > at) n -= 1;
  const row = HABITS[n];
  const before = HABITS[(n + HABITS.length - 1) % HABITS.length];
  const jump = smooth(clamp((at - row[0]) / 0.09, 0, 1));
  const turn = smooth(clamp((at - row[0]) / 0.24, 0, 1));
  return { look: mix(before[1], row[1], jump), turned: mix(before[2], row[2], jump), side: mix(before[3], row[3], turn), bow: mix(before[4], row[4], jump), hop: row[3] !== before[3] ? Math.sin(Math.PI * turn) : 0 };
}
/** Flying left is the same bird turned most of the way round. */
const facing = (side, yaw) => mix(Math.PI - yaw, yaw, (side + 1) / 2);

function flyCrow(crow, dt) {
  const size = crowSize();
  const u = view.u;
  crow.t += dt;
  if (crow.fright >= 0 && (crow.fright -= dt) < 0 && crow.phase !== 'out') takeOff(crow);
  if (crow.phase === 'gone') return null;
  const pose = { size };
  if (crow.phase === 'in') {
    if (crow.t < 0) return null;
    const left = crow.way.long - crow.s;
    crow.v = Math.sqrt(64 ** 2 + (430 ** 2 - 64 ** 2) * clamp(left / (270 * u), 0, 1)) * u;
    crow.s += crow.v * dt;
    const flare = smooth(clamp(1 - left / (105 * u), 0, 1));
    crow.beat = (crow.beat + dt * mix(3.7, 5.4, flare)) % 1;
    const [px, py, climb] = crow.way.where(crow.s);
    const [nx, ny] = breastOver(crow.node); // the tree has moved since it set out
    const near = smooth(clamp(crow.s / crow.way.long, 0, 1));
    const glide = smooth(clamp((left / u - 130) / 60, 0, 1)) * smooth(clamp((330 - left / u) / 70, 0, 1));
    crow.px = px + (nx - crow.to[0]) * near;
    crow.py = py + (ny - crow.to[1]) * near - Math.cos(crow.beat * TURN) * -0.024 * size * (1 - glide) * (1 - flare);
    crow.yaw = facing(crow.dir, mix(0.46, 0.2, flare));
    Object.assign(pose, { yaw: crow.yaw, pitch: climb * 0.6 + 0.06 + flare * 0.5, beat: crow.beat, glide, brake: flare, tail: 0.15 + 0.85 * flare, legs: smooth(clamp(1 - left / (75 * u), 0, 1)), depth: mix(0.95, 0.85, flare) });
    crow.pitch = pose.pitch;
    if (crow.s >= crow.way.long) Object.assign(crow, { phase: 'sit', t: 0, landed: crow.pitch });
  } else if (crow.phase === 'sit') {
    const { t } = crow;
    const down = smooth(clamp(t / 0.3, 0, 1));
    const flick = Math.max(0, Math.sin(clamp((t - 0.62) / 0.17, 0, 1) * Math.PI), Math.sin(clamp((t - 0.92) / 0.17, 0, 1) * Math.PI)); // crows shuffle their wings away twice
    const act = habit(Math.max(0, t - 1.6) + crow.n * 4.7 * smooth(clamp((t - 1.6) / 0.01, 0, 1)));
    const sink = Math.sin(clamp(t / 0.42, 0, 1) * Math.PI) * 0.055; // the landing goes into its legs
    crow.beat = (crow.beat + dt * 5 * (1 - down)) % 1;
    const [px, py] = breastOver(crow.node);
    crow.px = px;
    crow.py = py + (sink - act.hop * 0.1) * size;
    const side = t < 1.6 ? crow.dir : crow.dir * act.side;
    crow.yaw = facing(side, mix(0.2, 0.13, down));
    Object.assign(pose, {
      yaw: crow.yaw, pitch: mix(crow.landed, 0.62, smooth(clamp(t / 0.45, 0, 1))) - act.bow * 0.42, beat: crow.beat, fold: down * (1 - 0.2 * flick) - act.bow * 0.05 - act.hop * 0.16,
      depth: 0.85, brake: 1 - down, tail: Math.max(1 - smooth(clamp(t / 0.5, 0, 1)), flick * 0.3, act.bow * 0.5), legs: 1, stand: 1 - sink / FEET, look: t < 1.6 ? 0 : act.look, turned: t < 1.6 ? 0 : act.turned,
    });
    crow.pitch = pose.pitch;
  } else {
    const CROUCH = 0.13;
    const air = crow.crouch ? crow.t - CROUCH : crow.t;
    const ready = clamp(crow.t / CROUCH, 0, 1);
    const side = crow.dir;
    const yaw = facing(side, crow.n % 2 ? -0.5 : 0.44);
    if (air < 0) {
      const [px, py] = breastOver(crow.node);
      crow.px = px;
      crow.py = py + smooth(ready) * 0.075 * size;
      crow.yaw = mix(crow.facing, facing(side, 0.2), smooth(ready));
      crow.way.from = [crow.px, crow.py];
      Object.assign(pose, { yaw: crow.yaw, pitch: mix(0.62, 0.42, ready), fold: 1 - 0.45 * smooth(ready), beat: 0.86, depth: 1, legs: 1, stand: 1 - (0.075 * smooth(ready)) / FEET, tail: 0.3 * ready });
    } else {
      crow.v = Math.min(500 * u, Math.max(crow.v, 150 * u) + 640 * u * dt);
      crow.s += crow.v * dt;
      crow.beat = (crow.beat + dt * mix(5.6, 3.9, clamp(air / 1.1, 0, 1))) % 1;
      const [px, py, climb] = crow.way.where(crow.s);
      const settled = smooth(clamp(air / 0.35, 0, 1));
      const [ox, oy] = crow.way.from ? [crow.way.from[0] - crow.way.where(0)[0], crow.way.from[1] - crow.way.where(0)[1]] : [0, 0];
      crow.px = px + ox * (1 - settled);
      crow.py = py + oy * (1 - settled) + Math.cos(crow.beat * TURN) * 0.03 * size * settled;
      crow.yaw = mix(facing(side, crow.crouch ? 0.2 : 0.46), yaw, settled);
      Object.assign(pose, {
        yaw: crow.yaw, pitch: climb * 0.62 + 0.08, beat: crow.beat, fold: crow.crouch ? 0.55 * (1 - smooth(clamp(air / 0.09, 0, 1))) : 0, depth: mix(1.16, 0.96, clamp(air / 1.1, 0, 1)),
        legs: crow.crouch ? 1 - smooth(clamp((air - 0.06) / 0.3, 0, 1)) : 0, tail: mix(0.6, 0.15, clamp(air / 0.6, 0, 1)), roll: 0.16 * Math.sin(clamp(air / 1.2, 0, 1) * Math.PI) * (crow.n % 2 ? -1 : 1),
      });
      if (crow.s >= crow.way.long || crow.py < -size * 1.5) crow.phase = 'gone';
    }
  }
  return pose;
}

/* ---------- the eyes ---------- */
const EYES = { x: 14, y: 108, mid: 2, wide: 10, tall: 5.6 }; // where the trunk is twisted tightest, in the tree's own lengths
const BLINKS = [3.1, 7.4, 7.72, 13.2, 18.6];
/** Two lids over a pale almond, its inner corner a touch lower. */
const almond = (cx, cy, w, up, down, side) => {
  const f = (n) => n.toFixed(2);
  const [ix, ox, iy] = [cx - side * w, cx + side * w, cy + w * 0.12];
  return `M${f(ix)} ${f(iy)}C${f(cx - side * w * 0.45)} ${f(cy - up * 1.25)} ${f(cx + side * w * 0.5)} ${f(cy - up * 1.35)} ${f(ox)} ${f(cy - w * 0.04)}C${f(cx + side * w * 0.5)} ${f(cy + down * 1.3)} ${f(cx - side * w * 0.45)} ${f(cy + down * 1.35)} ${f(ix)} ${f(iy)}Z`;
};
function moveEyes(dt) {
  const still = state.mode === 'tree' && !state.matches && !opening.on && !cam.held && state.grown > N * 0.9;
  if (quiet > AWAKE && still && !wild.crows.length) wild.awake = true;
  const [sx, sy] = sway(EYES.mid, EYES.y);
  const [cx, cy] = [(EYES.mid + sx) * Z + cam.x, cam.y - (EYES.y + sy) * Z];
  const close = pointer.inside && Math.hypot(pointer.x - cx, pointer.y - cy) < 92 * view.u;
  if (!still || close || pointer.down) wild.awake = false; // seen: it shuts them, and is a tree again
  const want = wild.awake && state.woodInk > 0.8 ? 1 : 0;
  wild.open = clamp(wild.open + (want ? dt / 1.7 : -dt / 0.13), 0, 1);
  if (wild.open <= 0) { if (wild.eyes) { wild.eyes.remove(); wild.eyes = null; } wild.since = 0; return; }
  wild.since = (wild.since ?? 0) + dt;
  if (!wild.eyes) {
    wild.eyes = inkOf('g', wild.layer);
    wild.eyes.lids = [-1, 1].map((side) => {
      const clip = inkOf('clipPath', wild.eyes);
      clip.id = `lid${side}`;
      const hole = inkOf('path', clip);
      const white = inkOf('path', wild.eyes, '#fcfcfa');
      const pupil = inkOf('circle', wild.eyes, '#0a0a0a');
      pupil.setAttribute('clip-path', `url(#lid${side})`);
      return { side, hole, white, pupil };
    });
  }
  // it looks at the hand if there is one, otherwise slowly from one side of the page to the other
  const idle = [[0, 0], [-0.8, -0.3], [-0.8, -0.3], [0.7, -0.5], [0, 0.1]][Math.floor(wild.since / 2.6) % 5];
  const long = Math.hypot(pointer.x - cx, pointer.y - cy) || 1;
  const reach = clamp(long / (260 * view.u), 0.35, 1);
  const goal = pointer.inside ? [((pointer.x - cx) / long) * reach, ((pointer.y - cy) / long) * reach] : idle;
  for (const k of [0, 1]) wild.glance[k] += (goal[k] - wild.glance[k]) * (1 - Math.exp(-dt * 11));
  let lid = wild.open < 0.45 ? smooth(wild.open / 0.45) * 0.42 : mix(0.42, 1, smooth((wild.open - 0.45) / 0.55)); // half open, sleepy, then awake
  if (!want) lid = wild.open;
  const beatAt = wild.since % 21;
  for (const at of BLINKS) lid *= 1 - Math.sin(clamp((beatAt - at) / 0.19, 0, 1) * Math.PI) ** 1.5;
  for (const { side, hole, white, pupil } of wild.eyes.lids) {
    const [ex, w, h] = [cx + side * EYES.x * Z, EYES.wide * Z, EYES.tall * Z];
    const d = almond(ex, cy, w, Math.max(0.01, h * lid * (1 - 0.18 * Math.max(0, wild.glance[1]))), Math.max(0.01, h * 0.8 * lid), side);
    white.setAttribute('d', d);
    hole.setAttribute('d', d);
    pupil.setAttribute('cx', (ex + wild.glance[0] * w * 0.46).toFixed(2));
    pupil.setAttribute('cy', (cy + wild.glance[1] * h * 0.42).toFixed(2));
    pupil.setAttribute('r', (h * 0.72).toFixed(2));
  }
}

/* ---------- each beat ---------- */
function moveWild(dt) {
  if (calm || !liquid) return;
  wild.layer ??= $('wild');
  const still = state.mode === 'tree' && !state.matches && !opening.on && !cam.held && state.growTo === N && state.grown === N && state.overRealm < 0;
  wild.rest += dt;
  if (!wild.crows.length && still && quiet > ALONE && quiet < AWAKE - 24 && wild.rest > 10 && !wild.awake) { wild.rest = 0; callCrows(); }
  if (wild.crows.length) {
    const scared = pointer.inside && quiet < 0.4 && wild.crows.find((crow) => crow.px !== undefined && crow.phase !== 'out' && Math.hypot(crow.px - pointer.x, crow.py - pointer.y) < 115 * view.u);
    if (scared || !still || pointer.down) scatter();
    else if (quiet > AWAKE - 4) scatter(view.w / 2, view.h); // something in the trunk is about to wake: they know before you do
    for (const crow of wild.crows) {
      const pose = flyCrow(crow, dt);
      if (!pose) { crow.el.setAttribute('d', ''); continue; }
      crow.el.setAttribute('d', crowPath(pose));
      crow.el.setAttribute('transform', `translate(${crow.px.toFixed(2)} ${crow.py.toFixed(2)})`);
    }
    for (const crow of wild.crows) if (crow.phase === 'gone') crow.el.remove();
    wild.crows = wild.crows.filter((crow) => crow.phase !== 'gone');
    if (!wild.crows.length) wild.rest = 0;
  }
  moveEyes(dt);
  wild.busy = wild.crows.some((crow) => (crow.phase === 'in' && crow.t > 0) || crow.phase === 'out' || crow.t < 1.4) || (wild.open > 0 && wild.open < 1);
}

/* ---------- hold the trunk and the tree goes back into the drop it grew from ---------- */
const HELD = 0.35;
const DROP = 0.62; // the moment of the opening when there is one drop and nothing else
const drain = { on: false, held: 0 };
const onTrunk = () => {
  const [wx, wy] = [(pointer.x - cam.x) / Z, (cam.y - pointer.y) / Z];
  return wy > -30 && wy < 300 && Math.abs(wx) < 48 + Math.max(0, 60 - wy) * 0.7;
};
function holdTrunk(dt) {
  if (calm) return;
  const may = pointer.down && fingers.size < 2 && pointer.moved < 6 && !drain.on && state.mode === 'tree' && !state.matches && !opening.on && !cam.held && state.growTo === N && (pointer.grab < 0 || pointer.grab === ME) && onTrunk();
  drain.held = may ? drain.held + dt : 0;
  if (drain.held < HELD) return;
  drain.on = true;
  drain.held = 0;
  Object.assign(opening, { on: true, t: 8.1, way: -3.4 });
}
/** Lets go: whatever is left grows again. */
function letGrow() {
  drain.on = false;
  opening.way = 1.5;
}
