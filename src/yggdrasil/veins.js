/* On a section page ink never fills anybody. It leaves the photo you point at, opens into a thin wet ring at the edge of their circle, runs out along
   their ties and closes around the people it reaches. One clock drives the whole drawing, so when you leave it plays backwards:
   the rings unwrap to where they were touched, the strands pull back, the first ring closes on the photo it came from. */
const RING = 0.3; // seconds the first ring takes to open
const WRAP = 0.36; // and the others to close
const HOMEWARD = 1.9; // how much faster it all goes back
const veins = [];

/** Who the ink reaches from here, from whom, and when. */
function plantVein(from) {
  const lines = threads.filter((thread) => thread.line);
  routeTies(from, lines); // by now the neighbours have been told to move
  const arms = [];
  const ends = new Map([[from, RING * 0.7]]);
  const grow = (a, thread, wait) => {
    const long = Math.max(0, Math.hypot(tx[thread.to] - tx[a], ty[thread.to] - ty[a]) - tr[a] - tr[thread.to]);
    const start = ends.get(a) + wait;
    const time = 0.05 + long / 1900;
    arms.push({ a, to: thread.to, thread: thread.line ? thread : null, start, time, thick: clamp(0.85 + thread.strength * 0.24, 1.05, 1.9) });
    ends.set(thread.to, start + time);
  };
  lines.forEach((thread, n) => grow(from, thread, n * 0.03));
  for (const thread of threads) if (!thread.line && !thread.dry && ends.has(thread.via)) grow(thread.via, thread, 0.12);
  return { from, arms, t: 0, long: Math.max(...ends.values()) + WRAP };
}

function moveVeins(dt) {
  if (state.mode !== 'bucket') {
    veins.length = 0;
    return;
  }
  const on = state.attention;
  let here = veins.find((vein) => vein.from === on);
  if (on >= 0 && !here) veins.push(here = plantVein(on));
  for (const vein of veins) {
    if (vein === here) vein.t = calm ? vein.long : Math.min(vein.long, vein.t + dt);
    else vein.t = calm ? 0 : Math.min(vein.t, vein.long) - dt * HOMEWARD;
  }
  for (let n = veins.length - 1; n >= 0; n -= 1) if (veins[n] !== here && veins[n].t <= 0) veins.splice(n, 1);
}

/** A ring of ink, open by `share` of its way round, both arms leaving from `at`. Its thickness is a fixed drawing: a little heavier here and there. */
function layRing(i, px, py, pr, at, share, band) {
  if (share <= 0.01 || band < 0.2) return;
  const spread = Math.PI * share;
  const whole = share > 0.995;
  for (const side of [-1, 1]) {
    const points = Array.from({ length: 13 }, (_, n) => {
      const turn = at + side * spread * (n / 12);
      return [px + Math.cos(turn) * pr, py + Math.sin(turn) * pr];
    });
    const girth = (t) => {
      const turn = at + side * spread * t;
      const swell = 1 + 0.34 * Math.sin(turn * 2 + hash(i, 61) * 6.28) + 0.2 * Math.sin(turn * 3 - hash(i, 62) * 6.28);
      const tip = whole ? 1 : (1 - t) ** 0.45 * 0.75 + 0.25 + 0.9 * hump(t, 0.95, 0.05); // the running end is a drop
      return band * swell * tip;
    };
    layRope(points, girth, { claw: 1, tipA: whole ? 0 : 1, tipB: whole ? 0 : 1, cut: Math.max(3, Math.round((spread * pr) / 9)) });
  }
}

/** Where a path crosses the ring of the person at its near end, 0 or 1. */
function leaves(at, i, end) {
  const inside = (t) => { const [px, py] = at(t); return Math.hypot(px - x[i], py - y[i]) < r[i] - 1.5 * view.u; };
  let near = end;
  let away = end;
  for (let n = 1; n <= 40; n += 1) { // the last time it is inside, since a path can come back past the person it left
    const t = end ? 1 - n / 40 : n / 40;
    if (inside(t)) near = t;
    else if (end) { away = t; break; }
  }
  if (!end) away = Math.min(1, near + 1 / 40);
  for (let n = 0; n < 9; n += 1) {
    const mid = (near + away) / 2;
    if (inside(mid)) near = mid; else away = mid;
  }
  return near;
}

function drawVeins() {
  for (const vein of veins) {
    const { from, t } = vein;
    const open = smooth(clamp(t / RING, 0, 1));
    const photoUp = Math.max(0, 0.8 - crop[from]) * 0.75 * r[from]; // the photo sits above the middle of its circle
    const band = (i) => (i === from ? 2.5 : 1.9) * view.u;
    layRing(from, x[from], mix(y[from] - photoUp, y[from], open), mix(r[from] * crop[from], r[from] - band(from) * 0.8, open), 0.7, 1, band(from) * smooth(clamp(t / 0.1, 0, 1)));
    for (const { a, to, thread, start, time, thick } of vein.arms) {
      if (t <= start) continue;
      const gone = clamp((t - start) / time, 0, 1);
      const wrap = clamp((t - start - time) / WRAP, 0, 1);
      const at = thread ? threadPath(a, thread) : (u) => [mix(x[a], x[to], u), mix(y[a], y[to], u)];
      // from the edge of one circle to the edge of the other, wherever the two float
      const first = leaves(at, a, 0);
      const last = leaves(at, to, 1);
      const w = thick * view.u;
      if (last > first) {
        const reach = mix(first, last, ease(gone));
        const points = Array.from({ length: 21 }, (_, n) => at(mix(first, reach, n / 20)));
        const landed = smooth(clamp(wrap * 3, 0, 1));
        layRope(points, (u, long) => {
          const foot = Math.exp((-u * long) / (7 * view.u));
          const hand = Math.exp((-(1 - u) * long) / (7 * view.u));
          return w * (1 - 0.3 * Math.sin(Math.PI * u) + 1.9 * foot + mix(gone < 1 ? 0.9 : 0.5, 1.9, landed) * hand);
        }, { claw: 1, tipA: 1, tipB: 1, keep: thread ?? undefined });
      }
      if (wrap > 0) {
        const [px, py] = at(last);
        layRing(to, x[to], y[to], r[to] - band(to) * 0.8, Math.atan2(py - y[to], px - x[to]), ease(wrap), band(to) * smooth(clamp(wrap * 4, 0, 1)));
      }
    }
  }
}
