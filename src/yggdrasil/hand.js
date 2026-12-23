/* ---------- the hand ----------
   Point at someone and two fingers of ink leave the middle, meet that person's rim and close around it. Tear someone off and the hand opens:
   five fingers strain after them, take hold when they can, pull them home in two pulls and let go once the neck has grown back.

   Nothing here is simulated or random. A finger is a drawn path (straight out of the body, onto the rim where a tangent touches it, then along the rim)
   and one number, how much of that path is out. The number eases without overshoot, so a finger can only ever be growing, still or withdrawing. */
const FINGERS = {
  //       side of the neck, where it leaves the middle (in radii of whoever it wants), how squarely it meets the rim, how far it curls on, thickness, delay
  grip: [
    { side: -1, root: 0.9, meet: 1, curl: 1.15, girth: 1, late: 0 },
    { side: 1, root: 0.9, meet: 1, curl: 0.8, girth: 0.85, late: 0.05 },
  ],
  open: [
    { side: -1, root: 2.3, meet: 1, curl: 1.35, girth: 1, late: 0.05 },
    { side: 1, root: 2.3, meet: 1, curl: 1.05, girth: 0.9, late: 0.09 },
    { side: -1, root: 1.15, meet: 0.72, curl: 0.35, girth: 1.1, late: 0 },
    { side: 1, root: 1.25, meet: 0.72, curl: 0.3, girth: 1, late: 0.03 },
    { side: 1, root: 0.1, meet: 0.1, curl: 0, girth: 0.9, late: 0.07 },
  ],
};
const REACH = 9.5; // how fast a finger goes out: there in about 0.45 s
const LET_GO = 13; // and back in about 0.3 s
const HAUL = 1.05; // seconds from taking hold to being home

const gooey = () => Boolean(liquid?.goo) && state.mode === 'person';
const hands = new Map(); // person -> the fingers that are out for them
const severed = new Map(); // person -> where they were let go, and how far they have been pulled home
let handOf = -1;

/** Two pulls with a breath between them. */
const pulls = (t) => (t < 0.42 ? 0.55 * smooth(t / 0.42) : t < 0.54 ? 0.55 : 0.55 + 0.45 * smooth((t - 0.54) / 0.46));

/** Where someone the hand is busy with belongs right now. */
function hauled(i, slot) {
  const lost = severed.get(i);
  if (lost) {
    const near = pulls(lost.haul);
    tx[i] = mix(lost.x, tx[i], near);
    ty[i] = mix(lost.y, ty[i], near);
    return;
  }
  const hold = hands.get(i)?.hold ?? 0;
  if (!hold) return;
  const core = slots.get(state.person);
  const far = Math.hypot(slot.x - core.x, slot.y - core.y) || 1;
  tx[i] -= ((slot.x - core.x) / far) * 3 * hold;
  ty[i] -= ((slot.y - core.y) / far) * 3 * hold;
}

function moveHands(dt) {
  const core = state.person;
  if (!gooey() || calm || handOf !== core) {
    hands.clear();
    severed.clear();
    handOf = core;
    if (!gooey() || calm) return;
  }
  const settled = clock - state.laid > 1.3;
  const wanted = settled && state.hover !== core && slots.has(state.hover) ? state.hover : -1;
  for (const i of [wanted, ...severed.keys()]) if (i >= 0 && !hands.has(i)) hands.set(i, { fingers: [], hold: 0, linger: 0 });

  for (const [i, hand] of hands) {
    const slot = slots.get(i);
    if (!slot) {
      hands.delete(i);
      severed.delete(i);
      continue;
    }
    const lost = severed.get(i);
    const middle = slots.get(core);
    const rest = Math.hypot(slot.x - middle.x, slot.y - middle.y) - slot.r - middle.r;
    const gap = Math.hypot(x[i] - x[core], y[i] - y[core]) - r[i] - r[core];
    const pulled = pointer.pulling === i;
    hand.linger = Math.max(0, hand.linger - dt);

    // what the hand is doing: 'open' after someone lost, 'grip' on someone pointed at, or nothing
    const pose = lost || hand.linger ? 'open' : i === wanted ? 'grip' : null;
    const strains = lost && pulled && gap > rest + (hand.hold > 0.9 ? 230 : 120); // out of reach, it can only strain toward them
    const goal = !pose ? 0 : strains ? 'strain' : 1;

    const plan_ = pose ? FINGERS[pose] : [];
    plan_.forEach((spec, n) => { hand.fingers[n] ??= { ...spec, at: 0, speed: 0, wait: spec.late }; });
    hand.fingers.forEach((finger, n) => {
      const spec = plan_[n];
      if (spec) for (const key of ['root', 'meet', 'curl', 'girth']) finger[key] += (spec[key] - finger[key]) * (1 - Math.exp(-dt * 9)); // from a grip into an open hand without a jump
      finger.wait = spec ? Math.max(0, finger.wait - dt) : 0;
      const to = !spec || finger.wait ? 0 : goal === 'strain' ? 0.34 + 0.05 * finger.girth : goal;
      const pace = to > finger.at ? REACH : LET_GO;
      for (let k = 0; k < 2; k += 1) { // critically damped: it arrives and stops
        finger.speed += ((to - finger.at) * pace * pace - finger.speed * 2 * pace) * (dt / 2);
        finger.at += finger.speed * (dt / 2);
      }
      finger.line = fingerLine(core, i, finger, n);
    });
    const least = plan_.length && goal === 1 ? Math.min(...hand.fingers.slice(0, plan_.length).map((finger) => finger.at)) : 0;
    const holding = smooth(clamp((least - 0.8) / 0.16, 0, 1));
    hand.hold += (holding - hand.hold) * (1 - Math.exp(-dt * 14));

    if (lost) {
      if (pulled) Object.assign(lost, { x: x[i], y: y[i], haul: 0 });
      else if (hand.hold > 0.9 || lost.haul) lost.haul = Math.min(1, lost.haul + dt / HAUL);
      if (pulled ? hand.hold > 0.9 && gap < rest + 45 : lost.haul >= 1 && gap < rest + 14) {
        severed.delete(i);
        hand.linger = 0.7; // it holds on until the neck has grown back
        vr[core] += 18; // the middle takes them in
      }
    }
    if (!pose && hand.fingers.every((finger) => finger.at < 0.02)) hands.delete(i);
  }
}

/** The part of a finger's path that is out, as 15 points. Null while it is still inside the middle. */
function fingerLine(core, i, { side, root, meet, curl, at }, n) {
  const [ax, ay, ar, bx, by, br] = [x[core], y[core], r[core], x[i], y[i], r[i] * 1.03];
  const far = Math.hypot(bx - ax, by - ay) || 1;
  const turn = Math.atan2(by - ay, bx - ax);
  const start = turn + (side * root * r[i]) / ar;
  const out = [Math.cos(start), Math.sin(start)];
  const p0 = [ax + out[0] * ar * 0.965, ay + out[1] * ar * 0.965];
  const touch = Math.acos(Math.min(0.96, br / far)) * meet;
  const onRim = (phi, size = 1) => { const a = turn + Math.PI - side * phi; return [bx + Math.cos(a) * br * size, by + Math.sin(a) * br * size]; };
  const p3 = onRim(touch);
  const a = turn + Math.PI - side * touch;
  // it arrives along the rim, or straight at it when it goes for the middle of the face
  const along = [side * Math.sin(a) * meet - Math.cos(a) * (1 - meet), -side * Math.cos(a) * meet - Math.sin(a) * (1 - meet)];
  const span = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * 0.36;
  const p1 = [p0[0] + out[0] * span, p0[1] + out[1] * span];
  const p2 = [p3[0] - along[0] * span, p3[1] - along[1] * span];
  const path = [];
  for (let k = 0; k <= 18; k += 1) {
    const t = k / 18;
    const u = 1 - t;
    path.push([0, 1].map((c) => u * u * u * p0[c] + 3 * u * u * t * p1[c] + 3 * u * t * t * p2[c] + t * t * t * p3[c]));
  }
  for (let k = 1; k <= 12 && curl > 0.02; k += 1) path.push(onRim(touch + (curl * k) / 12, 1 - 0.17 * (k / 12) ** 2)); // the tip comes in over the rim
  const lengths = [0];
  for (let k = 1; k < path.length; k += 1) lengths.push(lengths[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
  const long = lengths.at(-1) * clamp(at, 0, 1);
  if (long < 5) return null;
  let k = 1;
  const line = [];
  const loose = 1 - smooth(clamp((at - 0.6) / 0.3, 0, 1)); // while it hasn't touched, the tip feels slowly from side to side
  const feel = Math.sin(clock * 1.7 + n * 1.3) * 5 * loose * Math.min(1, long / 60);
  for (let m = 0; m <= 14; m += 1) {
    const s = (long * m) / 14;
    while (k < lengths.length - 1 && lengths[k] < s) k += 1;
    const t = clamp((s - lengths[k - 1]) / (lengths[k] - lengths[k - 1] || 1), 0, 1);
    const swing = feel * (m / 14) ** 2;
    line.push([mix(path[k - 1][0], path[k][0], t) - Math.sin(turn) * swing, mix(path[k - 1][1], path[k][1], t) + Math.cos(turn) * swing]);
  }
  return line;
}

function drawHands() {
  const u = fine();
  for (const [i, { fingers }] of hands) {
    const over = (px, py) => 1 - smooth(clamp((Math.hypot(px - x[i], py - y[i]) / r[i] - 1.12) / 0.3, 0, 1)); // arms pass under everyone else
    fingers.forEach((finger) => {
      if (!finger.line) return;
      layRope(finger.line, (t, long) => {
        const s = t * long;
        const tip = t < 0.55 ? 1 : mix(1, 0.2, ((t - 0.55) / 0.45) ** 1.6);
        return u * finger.girth * (1.9 + 3.6 * Math.exp(-s / (10 * u)) + 1.1 * hump(t, 0.6, 0.12)) * tip * Math.min(1, long / 20);
      }, { claw: over, keep: finger });
    });
  }
}
