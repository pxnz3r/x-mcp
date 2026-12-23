/* A crow as one black shape. It is posed in three dimensions, in lengths of its own body (beak to tail tip = 1), and flattened to an outline,
   so a wing that sweeps toward you really foreshortens. x runs forward along the bird, y up, z away from you. */
const lerp = (a, b, t) => a + (b - a) * t;

/** Where a feather points inside the wing: 0 straight out to the side, + forward, - back. `lift` raises that whole part of the wing. */
const wingward = (side, turn, lift) => [Math.sin(turn), Math.cos(turn) * Math.sin(lift), Math.cos(turn) * Math.cos(lift) * side];
const along = (p, d, long) => [p[0] + d[0] * long, p[1] + d[1] * long, p[2] + d[2] * long];
const PRIMARIES = [0.4, 0.465, 0.48, 0.455, 0.41, 0.36, 0.32];

/** One wing as a list of small shapes: the arm, the short feathers behind it, seven long ones fanned from the hand.
    beat 0..1 is one stroke: down from 0 to .5, up again to 1. */
function wing(side, { beat, depth, fold, brake, glide }) {
  const turn = beat * Math.PI * 2;
  const flap = depth * (1 - glide);
  // the hand follows the arm by a sixth of a beat; on the way up it folds in and hangs back, so the air slips past it
  const arm = lerp(lerp(0.24 + Math.cos(turn) * 0.72 * flap, 0.16, glide), -0.62, fold);
  const hand = lerp(lerp(0.12 + Math.cos(turn - 0.95) * 0.98 * flap, 0.26, glide), -0.62, fold);
  const up = Math.max(0, -Math.sin(turn - 0.35)) * flap;
  const reach = brake * 0.35;
  const shoulder = [0.15, 0.04, 0.055 * side];
  const elbow = along(shoulder, wingward(side, lerp(-0.12 - up * 0.45 + reach, -1.44, fold), arm), 0.17);
  const wrist = along(elbow, wingward(side, lerp(0.3 + up * 0.5 + reach, 1.2, fold), lerp(arm, hand, 0.4)), 0.2);
  const lead = lerp(-0.1 - up * 0.72 + reach, -1.5, fold);
  const fan = lerp(0.215 * (1 - 0.4 * up), 0.014, fold) + brake * 0.05;
  const shapes = [];
  const back = wingward(side, lerp(-1.42, -1.55, fold), lerp(arm, hand, 0.3));
  const deep = lerp(0.29, 0.25, fold);
  const rump = [-0.13, 0.015, 0.045 * side];
  const [elbowLead, wristLead] = [along(elbow, [1, 0, 0], 0.03 * (1 - fold)), along(wrist, [1, 0, 0], 0.018)];
  const middle = [0, 1, 2].map((k) => (wrist[k] + elbow[k]) / 2);
  const [elbowBack, middleBack, wristBack] = [along(elbow, back, deep - 0.02), along(middle, back, deep + 0.012), along(wrist, back, deep + 0.015)];
  shapes.push([shoulder, elbowLead, elbowBack], [shoulder, elbowBack, rump], [elbowLead, middle, middleBack], [elbowLead, middleBack, elbowBack], [elbowLead, wristLead, middle], [middle, wristLead, wristBack], [middle, wristBack, middleBack]);
  let before = null;
  PRIMARIES.forEach((long, n) => {
    const at = lead - n * fan;
    const twist = hand + (0.3 - n * 0.075) * (1 - fold); // each feather bends up a little less than the one before, so the hand is never a flat sheet
    const dir = wingward(side, at, twist);
    const across = wingward(side, at - Math.PI / 2, twist + 0.25 * (1 - fold));
    const wide = lerp(0.031, 0.024, fold);
    const on = (t, w) => along(along(wrist, dir, long * t), across, w);
    shapes.push([on(0, -0.012), on(0.45, -wide), on(0.84, -wide * 0.86), on(0.965, -wide * 0.36), on(1, wide * 0.3), on(0.93, wide * 0.92), on(0.6, wide * 1.1), on(0, 0.012)]);
    const web = on(lerp(0.62, 0.9, Math.max(n / 7, fold)), 0); // the feathers part only near their tips
    if (before) shapes.push([wrist, before, web]);
    before = web;
  });
  shapes.push([wrist, before, wristBack]);
  return { shapes, bone: [[shoulder, 0.034], [elbow, 0.026], [wrist, 0.021], [along(wrist, wingward(side, lead, hand + 0.3 * (1 - fold)), 0.3), 0.008]] };
}

/** One closed outline for a string of discs: head, neck, breast, belly, rump. */
function ribbon(discs) {
  const left = [];
  const right = [];
  discs.forEach(([px, py, pr], n) => {
    const [ax, ay] = discs[Math.max(0, n - 1)];
    const [bx, by] = discs[Math.min(discs.length - 1, n + 1)];
    const long = Math.hypot(bx - ax, by - ay) || 1;
    const [nx, ny] = [-(by - ay) / long, (bx - ax) / long];
    left.push([px + nx * pr, py + ny * pr]);
    right.unshift([px - nx * pr, py - ny * pr]);
  });
  return [...left, ...right];
}

/** Every shape is wound the same way round, so where two lie over each other they add up instead of cutting a hole. */
const wound = (points) => {
  let area = 0;
  points.forEach(([ax, ay], n) => { const [bx, by] = points[(n + 1) % points.length]; area += ax * by - bx * ay; });
  return area < 0 ? points.toReversed() : points;
};
const straight = (points) => `M${wound(points).map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('L')}Z`;
const rounded = (outline) => {
  const points = wound(outline);
  const n = points.length;
  let d = `M${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)}`;
  for (let k = 0; k < n; k += 1) {
    const [o, p, q, s] = [points[(k + n - 1) % n], points[k], points[(k + 1) % n], points[(k + 2) % n]];
    d += `C${(p[0] + (q[0] - o[0]) / 6).toFixed(2)} ${(p[1] + (q[1] - o[1]) / 6).toFixed(2)} ${(q[0] - (s[0] - p[0]) / 6).toFixed(2)} ${(q[1] - (s[1] - p[1]) / 6).toFixed(2)} ${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
  }
  return `${d}Z`;
};

/** The whole bird as an SVG path around (0, 0), its breast.
    size px per body length, heading 1 right or -1 left, yaw turns it toward you, pitch lifts the breast, roll banks,
    look turns the head up (+) or down, turned 0..1 how far it looks at you, fold 0 wings out to 1 put away, tail 0..1 how far it fans,
    legs 0 tucked to 1 standing, stand under 1 bends them. */
export function crowPath({ size, heading = 1, yaw = 0.4, pitch = 0, roll = 0, look = 0, turned = 0, tail = 0.2, legs = 0, stand = 1, fold = 0, beat = 0, depth = 1, brake = 0, glide = 0 }) {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  const flatten = ([px, py, pz]) => {
    const [y1, z1] = [py * cr - pz * sr, py * sr + pz * cr];
    const [x2, y2] = [px * cp - y1 * sp, px * sp + y1 * cp];
    return [(x2 * cy + z1 * sy) * size * heading, -(y2 - (z1 * cy - x2 * sy) * 0.26) * size]; // seen from a little below
  };
  // the neck takes up most of the body's pitch, so the bill stays about level
  const level = -pitch * lerp(0.35, 0.9, fold) + look;
  const [cl, sl] = [Math.cos(level), Math.sin(level)];
  const crane = (px, py) => [0.215 + px * cl - py * sl, 0.035 + px * sl + py * cl, 0];
  const nod = 1 - 0.75 * Math.abs(turned); // looking at you or away, the bill shortens
  const plump = lerp(0.86, 1, fold); // sleek in the air, loose when it sits
  const spine = [
    [[-0.34, 0.014, 0], 0.026], [[-0.22, 0.002, 0], 0.052 * plump], [[-0.09, -0.008, 0], 0.094 * plump], [[0.04, -0.01, 0], 0.116 * plump], [[0.14, 0.0, 0], 0.108 * plump],
    [crane(0, 0), 0.085], [crane(0.065, 0.022), 0.075], [crane(0.11, 0.022), 0.066], [crane(0.11 + 0.05 * nod, 0.012), 0.044],
    [crane(0.11 + 0.07 * nod, 0.004), 0.029], [crane(0.11 + 0.125 * nod, -0.006), 0.021], [crane(0.11 + 0.17 * nod, -0.026), 0.003],
  ].map(([p, pr]) => { const [px, py] = flatten(p); return [px, py, pr * size]; });
  let d = rounded(ribbon(spine));
  const fanned = lerp(0.03, 0.17, tail);
  for (let n = -3; n <= 3; n += 1) { // the tail: seven square-ended feathers over each other
    const [fx, fz] = [-Math.cos(n * fanned), Math.sin(n * fanned)];
    const long = 0.335 - 0.008 * n * n;
    const at = (t, w, h) => flatten([-0.24 + fx * long * t - fz * w, 0.008 - 0.02 * tail * t + h, fz * long * t + fx * w]);
    d += straight([at(0, -0.02, 0), at(0.9, -0.03, 0), at(1, -0.012, 0), at(1, 0.012, 0), at(0.9, 0.03, 0), at(0, 0.02, 0)]);
    d += straight([at(0, 0, 0.026), at(1, 0, 0.011), at(1, 0, -0.011), at(0, 0, -0.026)]); // and as thick as a closed tail is, seen from its side
  }
  for (const side of [1, -1]) {
    const { shapes, bone } = wing(side, { beat, depth, fold, brake, glide });
    for (const shape of shapes) d += straight(shape.map(flatten));
    const flat = bone.map(([p, wide]) => [...flatten(p), wide * size * (1 - 0.4 * fold)]);
    for (let n = 0; n < 3; n += 1) d += straight(ribbon([flat[n], flat[n + 1]])); // the flesh on the front edge keeps its thickness from any side
  }
  if (legs > 0.02) {
    const w = 0.011 * size;
    for (const side of [-1, 1]) {
      const [hx, hy] = flatten([-0.03 + side * 0.02, -0.085, 0.03 * side]);
      const [kx, ky] = [hx - heading * 0.02 * size, hy + 0.07 * size * legs];
      const [fx, fy] = [hx + heading * (0.015 + side * 0.012) * size, FEET * size * stand * lerp(0.75, 1, legs)];
      for (const [ax, ay, bx, by, wide] of [[hx, hy, kx, ky, w * 2.2], [kx, ky, fx, fy, w], [fx - heading * 0.03 * size, fy, fx + heading * 0.045 * size, fy, w * 0.9]]) {
        const long = Math.hypot(bx - ax, by - ay) || 1;
        const [nx, ny] = [(-(by - ay) / long) * wide, ((bx - ax) / long) * wide];
        d += straight([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]);
      }
    }
  }
  return d;
}
export const FEET = 0.235; // how far under its breast a standing crow's feet are
