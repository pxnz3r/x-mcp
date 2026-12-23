/* What makes the ink a living thing: it reaches for a hand that rests, flinches from one that rushes, tears into strings and whips back,
   and crawls over whoever comes next. Calm until touched, and still for people who ask for less motion. */
const poke = { x: 0, y: 0, push: 0, speed: 0, kick: 0, px: 0, py: 0, reach: 150, rest: 0 };
const feelers = Array.from({ length: 6 }, (_, k) => ({ k, out: 0, from: null, x: 0, y: 0 }));
const strings = [];
let skins = null; // places on the trunk and boughs a feeler can grow from

/** How far the ink moves aside at a place on the tree, in tree units. Boughs, people and tendons all ask this, so they move as one. */
function shy(wx, wy) {
  if (Math.abs(poke.push) < 0.02) return [0, 0];
  const [dx, dy] = [wx - poke.x, wy - poke.y];
  const d = Math.hypot(dx, dy);
  const far = (poke.push * Math.exp(-((d / poke.reach) ** 2))) / Math.max(d, 1);
  return [dx * far, dy * far];
}

const undisturbed = () => state.hover < 0 && state.attention < 0 && !((state.overRealm ?? -1) >= 0) && !state.matches && !opening.on;

function anchorOf(feeler) {
  const { from } = feeler;
  if (from.angle !== undefined) {
    const i = state.person;
    return [x[i] + Math.cos(from.angle) * r[i] * 0.97, y[i] + Math.sin(from.angle) * r[i] * 0.97];
  }
  const [sx, sy] = sway(from.x, from.y);
  return [(from.x + sx) * Z + cam.x, -(from.y + sy) * Z + cam.y];
}

/** The nearest places to the hand, each on another tendon. */
function chooseSkin(feeler) {
  if (state.mode === 'person') {
    const i = state.person;
    const turn = Math.atan2(pointer.y - y[i], pointer.x - x[i]);
    return { angle: turn + (feeler.k - 2.5) * 0.17 + (hash(feeler.k, 31) - 0.5) * 0.1 };
  }
  skins ??= plan.tendons.map(({ points }) => {
    const spots = [];
    for (let n = 0; n < points.length; n += 5) if (points[n + 2] > 1.5 && points[n + 4] > -0.3) spots.push({ x: points[n], y: points[n + 1] });
    return spots;
  });
  const [wx, wy] = [(pointer.x - cam.x) / Z, -(pointer.y - cam.y) / Z];
  const taken = new Set(feelers.filter((other) => other !== feeler && other.from).map((other) => other.from.tendon));
  let best = null;
  let near = 175 / Z;
  skins.forEach((spots, tendon) => {
    if (taken.has(tendon)) return;
    for (const spot of spots) {
      const d = Math.hypot(spot.x - wx, spot.y - wy);
      if (d < near) { near = d; best = { ...spot, tendon }; }
    }
  });
  return best;
}

function live(dt) {
  moveHands(dt);
  if (calm) return;
  const moved = Math.hypot(pointer.x - poke.px, pointer.y - poke.py) / Math.max(dt, 0.004);
  poke.px = pointer.x;
  poke.py = pointer.y;
  poke.speed += ((pointer.inside ? Math.min(moved, 6000) : 0) - poke.speed) * (1 - Math.exp(-dt * 16));
  poke.rest = pointer.inside && !pointer.down && poke.speed < 90 ? poke.rest + dt : 0;

  // the whole tree leans toward a hand that rests and starts back from one that rushes
  const tree = state.mode === 'tree' && !opening.on;
  if (tree && pointer.inside) {
    const follow = 1 - Math.exp(-dt * 14);
    poke.x += ((pointer.x - cam.x) / Z - poke.x) * follow;
    poke.y += (-(pointer.y - cam.y) / Z - poke.y) * follow;
  }
  const want = !tree || !pointer.inside || pointer.down ? 0 : poke.speed > 700 ? Math.min(26, poke.speed / 110) : poke.rest > 0.3 && undisturbed() ? -6 : 0;
  poke.kick += ((want - poke.push) * 210 - poke.kick * 17) * dt;
  poke.push += poke.kick * dt;

  const core = state.person;
  const away = state.mode === 'person' ? Math.hypot(pointer.x - x[core], pointer.y - y[core]) - r[core] : 0;
  const curious = poke.rest > 0.32 && undisturbed() && (tree ? state.woodInk > 0.95 : state.mode === 'person' && !view.narrow && away > 16 && away < 200 && pointer.x < pageEnd());
  for (const feeler of feelers) {
    if (feeler.out <= 0 && curious && poke.rest > 0.32 + feeler.k * 0.07) {
      feeler.from = chooseSkin(feeler);
      if (feeler.from) [feeler.x, feeler.y] = anchorOf(feeler);
    }
    if (!feeler.from) continue;
    const [ax, ay] = anchorOf(feeler);
    const d = Math.hypot(pointer.x - ax, pointer.y - ay);
    const going = curious && d < (tree ? 200 : 230) && d > 14;
    feeler.out = clamp(feeler.out + (going ? dt * 1.5 : -dt * (poke.speed > 500 ? 9 : 3.2)), 0, 1);
    // each tip feels its way to its own side of the hand
    const side = Math.atan2(ay - pointer.y, ax - pointer.x) + (feeler.k - 2.5) * 0.42 + Math.sin(clock * 1.3 + feeler.k * 2) * 0.16;
    const gap = 13 + 5 * Math.sin(clock * 2.1 + feeler.k * 1.7);
    const pull = 1 - Math.exp(-dt * (4 + feeler.k));
    if (going) {
      feeler.x += (pointer.x + Math.cos(side) * gap - feeler.x) * pull;
      feeler.y += (pointer.y + Math.sin(side) * gap - feeler.y) * pull;
    }
    if (feeler.out <= 0) feeler.from = null;
  }

  for (let n = strings.length - 1; n >= 0; n -= 1) if (clock > strings[n].snaps + 0.5) strings.splice(n, 1);
}

/** One soft line of ink through a function of 0 to 1 that gives x, y and half its width. */
function drawLine(at, parts, batch = liquid.necks) {
  if (gooey()) {
    const points = Array.from({ length: parts + 1 }, (_, n) => at(n / parts));
    return layRope(points, (t) => {
      const n = Math.min(parts - 1, Math.floor(t * parts));
      return mix(points[n][2], points[n + 1][2], t * parts - n) * 1.25;
    }, { cut: parts });
  }
  const d = view.dpr;
  let before = at(0);
  for (let n = 1; n <= parts; n += 1) {
    const next = at(n / parts);
    strand.set([before[0] * d, before[1] * d, before[2] * d, -1, next[0] * d, next[1] * d, next[2] * d, 1, 0, 0, 0, 0]);
    liquid.push(batch, strand);
    before = next;
  }
}

function drawFeelers() {
  const size = state.mode === 'tree' ? clamp(Z / 0.6, 0.8, 1.6) : 1.35;
  for (const feeler of feelers) {
    if (!feeler.from || feeler.out <= 0) continue;
    const [ax, ay] = anchorOf(feeler);
    const out = ease(feeler.out);
    const [dx, dy] = [feeler.x - ax, feeler.y - ay];
    const curl = (hash(feeler.k, 33) - 0.5) * 0.7;
    drawLine((t) => {
      const u = t * out;
      const swing = Math.sin(u * Math.PI) * curl + Math.sin(u * 6 - clock * 2.4 + feeler.k) * 0.05 * u;
      return [ax + dx * u - dy * swing, ay + dy * u + dx * swing, size * (0.55 + 3.1 * Math.exp(-u * 7) * Math.min(1, out * 2) + (t > 0.97 ? 0.7 : 0))];
    }, 14);
  }
}

/** A neck around one person gives way when they are pulled too far from where they float. */
function tears(neck, gap) {
  const [a, b] = [slots.get(neck.a), slots.get(neck.b)];
  if (!a || !b) return false;
  const rest = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
  if (neck.torn) neck.torn = gooey() && !calm ? severed.has(neck.b) : gap > rest + 80;
  else if (pointer.pulling >= 0 && gap > rest + 125) {
    neck.torn = true;
    neck.belly = null;
    severed.set(neck.b, { x: x[neck.b], y: y[neck.b], haul: 0 });
    const turn = Math.atan2(y[neck.b] - y[neck.a], x[neck.b] - x[neck.a]);
    vx[neck.a] -= Math.cos(turn) * 150;
    vy[neck.a] -= Math.sin(turn) * 150;
    if (!calm) for (let k = 0; k < 7; k += 1) strings.push({ a: neck.a, b: neck.b, k, snaps: clock + 0.06 + 0.62 * hash(neck.b, 40 + k) ** 1.4 });
  }
  return neck.torn;
}

function drawStrings() {
  for (const { a, b, k, snaps } of strings) {
    const turn = Math.atan2(y[b] - y[a], x[b] - x[a]);
    const lean = (k - 3) * 0.13;
    const [px, py] = [x[a] + Math.cos(turn + lean) * r[a] * 0.97, y[a] + Math.sin(turn + lean) * r[a] * 0.97];
    const [qx, qy] = [x[b] - Math.cos(turn - lean * 2) * r[b] * 0.96, y[b] - Math.sin(turn - lean * 2) * r[b] * 0.96];
    const long = Math.hypot(qx - px, qy - py);
    const sag = long * 0.05 * (k % 3);
    const broken = clock - snaps;
    if (broken < 0) {
      drawLine((t) => [mix(px, qx, t), mix(py, qy, t) + 4 * t * (1 - t) * sag, 0.6 + 3 * Math.exp((-t * long) / 12) + 2.4 * Math.exp((-(1 - t) * long) / 10)], 12);
      continue;
    }
    // each half whips back into the body it hangs from
    const left = 1 - ease(clamp(broken / 0.42, 0, 1));
    if (left <= 0.01) continue;
    const at = 0.3 + 0.4 * hash(k, 44);
    for (const [ox, oy, ex, ey, share] of [[px, py, qx, qy, at], [qx, qy, px, py, 1 - at]]) {
      drawLine((t) => {
        const u = t * share * left;
        const lash = Math.sin(t * 7 - broken * 34 + k) * 13 * t * left;
        return [mix(ox, ex, u) - Math.sin(turn) * lash, mix(oy, ey, u) + Math.cos(turn) * lash + 4 * u * (1 - u) * sag, 0.6 + 2.8 * Math.exp(-t * 5) * left + (t === 1 ? 1.3 : 0)];
      }, 10);
    }
  }
}

/** A neck that hangs: heavy shoulders at both bodies, thin and lumpy between, slack until someone pulls. */
function hangNeck(one, dt) {
  const { neck, ax, ay, ar, bx, by, br, gap, open } = one;
  const turn = Math.atan2(by - ay, bx - ax);
  const p = [ax + Math.cos(turn) * ar * 0.96, ay + Math.sin(turn) * ar * 0.96];
  const q = [bx - Math.cos(turn) * br * 0.95, by - Math.sin(turn) * br * 0.95];
  const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (gap < -br) return;
  // its belly is one weight on a spring: it sags, lags behind whoever is moved and swings out, and at rest it is still
  const slack = clamp(1 - (gap - 60) / 260, 0, 1);
  const sag = long * (0.05 + 0.13 * hash(one.b, 12)) * slack;
  const level = Math.abs(Math.cos(turn));
  const lean = (hash(one.b, 11) - 0.5) * 0.14 * long * slack;
  const goal = [(p[0] + q[0]) / 2 - Math.sin(turn) * lean, (p[1] + q[1]) / 2 + Math.cos(turn) * lean + sag * level];
  const belly = neck.belly ??= { x: goal[0], y: goal[1], vx: 0, vy: 0 };
  if (calm) Object.assign(belly, { x: goal[0], y: goal[1] });
  for (let n = 0, h = Math.min(dt, 0.05) / 3; n < 3; n += 1) {
    belly.vx += ((goal[0] - belly.x) * 190 - belly.vx * 11) * h;
    belly.vy += ((goal[1] - belly.y) * 190 - belly.vy * 11) * h;
    belly.x += belly.vx * h;
    belly.y += belly.vy * h;
  }
  const off = [belly.x - (p[0] + q[0]) / 2, belly.y - (p[1] + q[1]) / 2];
  const most = Math.min(1, (long * 0.45) / (Math.hypot(...off) || 1));
  neck.line = Array.from({ length: 9 }, (_, n) => {
    const t = n / 8;
    const deep = 4 * t * (1 - t) * most;
    return [mix(p[0], q[0], t) + off[0] * deep, mix(p[1], q[1], t) + off[1] * deep];
  });
  const seed = hash(one.b, 14);
  one.thick *= 0.6 * fine();
  const thin = one.thick * (0.24 + 0.16 * seed) * clamp(1.25 - gap / 320, 0.4, 1.2);
  layRope(neck.line, (t, whole) => {
    const s = t * whole;
    const torn = open ? smooth(clamp((1 - open) * 1.5 - 1.1 * (0.5 - Math.abs(t - 0.5)), 0, 1)) : 1;
    return Math.max(1, thin + one.thick * (0.95 * Math.exp(-s / (one.thick * 1.15 + 2)) + 0.72 * Math.exp(-(whole - s) / (one.thick * 0.9 + 2)))
      + one.thick * (0.16 + 0.26 * seed) * hump(t, 0.36 + 0.3 * seed + 0.03 * Math.sin(clock * 0.5 + seed * 9), 7 / Math.max(whole, 20))) * torn;
  }, { tipB: 0, keep: neck });
}

/** Whoever opens is crawled over by the ink, then let go: 0 is free, 1 is covered. */
function swallowed(i) {
  if (calm || state.mode !== 'person' || i !== state.person) return 0;
  const t = clock - state.laid;
  return t < 0.4 ? smooth(clamp(t / 0.36, 0, 1)) : 1 - smooth(clamp((t - 0.42) / 0.68, 0, 1));
}
