/**
 * The wood of the tree: one strand per bucket, down into the roots, twisted through the trunk, out along a forked bough.
 * World units: ground at y = 0, up is positive. `age` runs 0 to 1 and says when a point grows.
 */

/** Two trees from the same people: a wide crown for a desk, a tall one for a phone. */
export const WIDE = { x: 0, y: 330, side: 960, up: 640, down: 175, fork: [158, 176], fan: 58, box: [-940, -210, 940, 860] };
export const TALL = { x: 0, y: 560, side: 560, up: 900, down: 270, fork: [200, 250], fan: 50, box: [-640, -210, 640, 1500] };

export function crownPoint(shape, angle, rho) {
  const y = Math.sin(angle);
  return { x: shape.x + Math.cos(angle) * shape.side * rho, y: shape.y + y * (y > 0 ? shape.up : shape.down) * rho };
}

export function crownPolar(shape, x, y) {
  const dx = (x - shape.x) / shape.side;
  const dy = (y - shape.y) / (y > shape.y ? shape.up : shape.down);
  return { angle: Math.atan2(dy, dx), rho: Math.hypot(dx, dy) };
}

function curve(a, b, c, d, t) {
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  };
}

const wave = (value) => {
  const v = Math.sin(value * 91.7) * 43758.5453;
  return v - Math.floor(v);
};
const axis = (y) => Math.sin(y / 118) * 13 - 4;
const girth = (y) => 25 + 26 * Math.exp(-Math.max(0, y + 6) / 34);

/** The strands stand as one body at the ground and come apart on the way up, so paper shows between them. */
function trunk(row, lane, width, fork, shape) {
  const points = [];
  for (let i = 0; i <= 20; i += 1) {
    const y = -8 + ((fork + 8) * i) / 20;
    const open = Math.max(0, (y - 62) / Math.max(1, fork - 62)) ** 1.35;
    const braid = 0.3 * Math.sin(y / 46 + row.slot * 2.2) * Math.exp(-(((y - 80) / 80) ** 2));
    points.push({ x: axis(y) + girth(y) * (lane + braid) + lane * open * shape.fan, y, r: width * (1.12 - 0.013 * i), age: 0.017 * i });
  }
  return points;
}

/** The line of a bough as a function of 0 to 1. Low boughs reach up before they reach out. */
function boughLine(row, lane, neck, shape) {
  const tip = crownPoint(shape, row.mid, 0.66);
  const dx = tip.x - neck.x;
  const dy = tip.y - neck.y;
  const length = Math.hypot(dx, dy);
  const lift = { x: neck.x + lane * 26, y: neck.y + 52 + length * 0.09 };
  const side = { x: neck.x + dx * 0.55, y: neck.y + Math.max(dy * 0.5, 30) + Math.max(0, 1 - Math.abs(dy) / length) * 26 };
  const at = (t) => {
    const point = curve(neck, lift, side, tip, t);
    const bend = Math.sin(t * Math.PI * 2.6 + row.slot * 1.9) * Math.sin(t * Math.PI) * 17;
    return { x: point.x - (dy / length) * bend, y: point.y + (dx / length) * bend };
  };
  return { at, length };
}

function limbs(row, width, line, shape) {
  const forks = row.count > 90 ? 4 : row.count > 45 ? 2 : row.count > 24 ? 1 : 0;
  return Array.from({ length: forks }, (_, n) => {
    const start = 0.3 + n * 0.17;
    const from = line(start);
    const ahead = line(start + 0.12);
    const angle = row.mid + (n % 2 ? 1 : -1) * (row.from - row.to) * (0.36 - n * 0.03);
    const end = crownPoint(shape, angle, 0.7 + 0.1 * wave(row.slot + n));
    const side = { x: from.x + (end.x - from.x) * 0.62, y: from.y + (end.y - from.y) * 0.5 + 16 };
    const base = width * 0.62 * (1 - start) ** 0.72;
    const long = Math.hypot(end.x - from.x, end.y - from.y);
    const steps = Math.max(6, Math.round(long / 20));
    const points = [];
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const point = curve(from, ahead, side, end, t);
      const bend = Math.sin(t * Math.PI * 1.9 + n * 2.1 + row.slot) * Math.sin(t * Math.PI) * 13;
      points.push({
        x: point.x - ((end.y - from.y) / long) * bend,
        y: point.y + ((end.x - from.x) / long) * bend,
        r: (base * (1 - t) ** 0.8 + 1.7) * (1 + 0.55 * Math.exp(-t * 9)), // swollen where it leaves the bough
        bough: 0.3 + start + t * 0.3,
        age: 0.34 + 0.6 * (start + (1 - start) * t),
      });
    }
    return points;
  });
}

function root(n, count) {
  const lane = (n / (count - 1)) * 2 - 1;
  const from = { x: axis(0) + lane * 40, y: 12 };
  const end = { x: lane * 372 * (0.8 + 0.3 * wave(n + 3)) + 6, y: -52 - (1 - Math.abs(lane)) * 84 - (n % 2) * 30 };
  const points = [];
  for (let i = 0; i <= 18; i += 1) {
    const t = i / 18;
    const point = curve(from, { x: lane * 74, y: -26 }, { x: end.x * 0.52, y: end.y * 0.42 - 6 + (n % 3) * 9 }, end, t);
    const bend = Math.sin(t * 9 + n * 2.3) * 5 * t;
    points.push({ x: point.x + bend * 0.4, y: point.y + bend, r: 9.5 * (1 - t) ** 1.25 + 0.9, age: 0.02 + 0.5 * t });
  }
  return points;
}

const ROOTS = 9;

export function drawWood(sectors, shape = WIDE) {
  const rows = Object.values(sectors).sort((a, b) => a.slot - b.slot);
  const total = rows.reduce((sum, row) => sum + Math.sqrt(row.count), 0);
  const strands = [];
  let across = -1;
  for (const row of rows) {
    const part = (2 * Math.sqrt(row.count)) / total;
    const lane = across + part / 2;
    across += part;
    const width = 3 + Math.sqrt(row.count) * 0.66;
    const points = trunk(row, lane, width, shape.fork[0] + (row.rank / Math.max(1, rows.length - 1)) * shape.fork[1], shape);
    const { at, length } = boughLine(row, lane, points.at(-1), shape);
    const steps = Math.max(8, Math.round(length / 20));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      points.push({ ...at(t), r: width * 0.88 * (1 - t) ** 0.72 + 1.7, bough: t, age: 0.34 + 0.6 * t });
    }
    strands.push({ realm: row.id, points, main: true });
    for (const limb of limbs(row, width, at, shape)) strands.push({ realm: row.id, points: limb });
  }
  const roots = Array.from({ length: ROOTS }, (_, n) => root(n, ROOTS));
  roots.forEach((points, n) => strands.push({ realm: rows[Math.floor((n * rows.length) / ROOTS)]?.id, points, root: true }));
  return { strands, tips: roots.map((points) => points.at(-1)) };
}

const between = (a, b, t) => a + (b - a) * t;
const step = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A point part way along a line of points, and which way is across. */
function along(points, at) {
  const n = Math.max(0, Math.min(points.length - 1.0001, at));
  const i = Math.floor(n);
  const [a, b] = [points[i], points[i + 1]];
  const t = n - i;
  const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: between(a.x, b.x, t), y: between(a.y, b.y, t), r: between(a.r, b.r, t), age: between(a.age, b.age, t), nx: -(b.y - a.y) / long, ny: (b.x - a.x) / long };
}

const FOOT = 21; // the points of a strand that stand in the trunk

/**
 * Trunk and roots as single tendons. Each is one line: in from a root tip, wound round the trunk, out along its bough until it sinks into it.
 * A few are thick and most are thin, and neighbours swerve together, as in the trunk of an old tree. `z` is depth, 1 is nearest to you.
 */
export function drawTendons(strands, shape = WIDE) {
  const mains = strands.filter((strand) => strand.main);
  const roots = strands.filter((strand) => strand.root);
  const total = mains.reduce((sum, strand) => sum + strand.points[4].r, 0);
  const taken = roots.map(() => 0);
  const tendons = [];
  let across = -1;
  mains.forEach((strand, k) => {
    const { points } = strand;
    const size = points[4].r;
    const lane = across + size / total;
    across += (2 * size) / total;
    const fork = points[FOOT - 1].y;
    const many = Math.round(3 + size * 0.24);
    for (let j = 0; j < many; j += 1) {
      const seed = k * 7.3 + j * 2.9;
      const thick = j === 0 ? size * 0.8 : size * (0.17 + 0.42 * wave(seed) ** 2);
      const leave = Math.asin(Math.max(-0.94, Math.min(0.94, lane + (wave(seed + 1) - 0.5) * 0.3)));
      const phase = (j / many) * Math.PI * 2 + wave(seed + 2);
      // strands gather in bundles as they wind, and between two bundles you see through
      const turn = (y) => {
        const angle = (j % 3 === 1 ? Math.PI - leave : leave) - 2.3 * (1 - y / shape.fork[0]) + 0.3 * Math.sin(y / 61 + 0.9 * lane);
        return angle - 0.3 * Math.sin(angle * 3 + y / 47) + 0.13 * Math.sin(y / 29 + seed);
      };
      // the foot spreads further on one side than on the other
      const spread = (y, side) => 33 + 5 * Math.sin(y / 37 + 1) + (side < 0 ? 58 : 40) * Math.exp(-y / 40);

      const trunkLine = [];
      for (let i = 0; i <= 26; i += 1) {
        const y = 14 + ((fork - 14) * i) / 26;
        const own = along(points, ((y + 8) / (fork + 8)) * (FOOT - 1));
        const free = step(shape.fork[0] * 0.42, fork * 0.98, y);
        const angle = turn(y);
        const curl = phase + y / 38;
        trunkLine.push({
          x: between(axis(y) + spread(y, Math.sin(angle)) * Math.sin(angle),own.x - Math.max(0, size * 0.92 - thick) * Math.sin(curl) * own.nx, free),
          y,
          r: thick * (1 + 0.3 * Math.sin(y / 33 + seed)) * between(1.08, 0.94, i / 26),
          age: own.age,
          z: between(Math.cos(angle), 0.5 * Math.cos(curl), free),
        });
      }

      // down into a root near where it stands, but not one that is full already
      const cost = (n) => Math.abs(roots[n].points[0].x - trunkLine[0].x) + taken[n] * 11;
      const foot = [...roots.keys()].reduce((best, n) => (cost(n) < cost(best) ? n : best));
      const first = taken[foot] === 0;
      taken[foot] += 1;
      const root = roots[foot].points;
      const shift = trunkLine[0].x - root[0].x;
      const reach = first ? 1 : 0.4 + 0.5 * wave(seed + 4);
      const stray = first ? 0 : (wave(seed + 5) - 0.5) * 2;
      const rootLine = [];
      for (let i = 0; i <= 20; i += 1) {
        const t = reach * (1 - i / 20);
        const on = along(root, t * (root.length - 1));
        const side = stray * (9 * step(0, 0.3, t) + 96 * (t * reach) ** 1.5) + (Math.sin(t * 8 + foot * 2.1) * 46 + Math.sin(t * 19 + seed) * 13) * t * (1 - t);
        rootLine.push({
          x: on.x + on.nx * side + shift * (1 - step(0, 0.4, t)), // each strand bends into its root from where it stands
          y: on.y + on.ny * side,
          r: Math.max(first ? 0.9 : 0.35, (first ? Math.max(thick, 5.5) * 1.2 : thick * 1.15) * Math.max(0, 1 - t / (reach * 1.02)) ** 1.15 * (1 + 0.16 * Math.sin(t * 17 + seed))),
          age: on.age,
          z: 0.35 - 0.6 * wave(seed + 6) + (first ? 0.3 : 0),
        });
      }

      const boughLine = [];
      const out = points.length - FOOT;
      const sinks = 0.34 + 0.5 * wave(seed + 3);
      const pieces = Math.max(8, Math.round(out * sinks * 1.3));
      for (let i = 1; i <= pieces; i += 1) {
        const t = (i / pieces) * sinks;
        const on = along(points, FOOT - 1 + t * out);
        const share = on.r / size;
        const curl = phase + fork / 38 + t * 9;
        const loose = Math.max(0, size * 0.92 - thick) * share * Math.sin(curl);
        boughLine.push({ x: on.x - on.nx * loose, y: on.y - on.ny * loose, r: Math.max(0.2, thick * share * (1 - (i / pieces) ** 3)), age: on.age, z: 0.5 * Math.cos(curl) });
      }

      const line = [...rootLine, ...trunkLine, ...boughLine];
      for (let round = 0; round < 14; round += 1) { // no corner where a root turns into the trunk
        const was = line.map((point) => ({ ...point }));
        for (let i = 1; i < line.length - 1; i += 1) for (const key of ['x', 'y', 'r', 'z']) line[i][key] = (was[i - 1][key] + 2 * was[i][key] + was[i + 1][key]) / 4;
      }
      tendons.push({ realm: strand.realm, points: line });
    }
  });
  return tendons;
}

/** What is left for the baked field: boughs and limbs. A bough starts as a point inside its tendons. */
export const crownWood = (strands) => strands.filter((strand) => !strand.root).map((strand) => (strand.main
  ? { ...strand, points: strand.points.slice(FOOT - 5).map((point, i) => ({ ...point, r: point.r * Math.min(1, 0.12 + i * 0.13) })) }
  : strand));

const CELL = 2.5;
const MELT = 4.8;
const FAR = 34;

/** Fills the narrow slits that wood encloses completely: they read as specks, not as air between two boughs. */
const SLIT = 190; // cells
function fillSlits(field, width, height) {
  const seen = new Uint8Array(field.length);
  for (let start = 0; start < field.length; start += 1) {
    if (seen[start] || field[start] <= 0) continue;
    const hole = [start];
    seen[start] = 1;
    for (let n = 0; n < hole.length; n += 1) {
      const at = hole[n];
      const i = at % width;
      for (const next of [i ? at - 1 : -1, i < width - 1 ? at + 1 : -1, at - width, at + width]) {
        if (next < 0 || next >= field.length || seen[next] || field[next] <= 0) continue;
        seen[next] = 1;
        hole.push(next);
      }
    }
    if (hole.length < SLIT && Math.max(...hole.map((at) => field[at])) < 6) {
      for (const at of hole) {
        field[at] = -2;
        for (const next of [at - 1, at + 1, at - width, at + width]) if (field[next] <= 0) field[next] = Math.min(field[next], -1.4); // its rim too, or it shows as dots
      }
    }
  }
}

/** Bakes the strands into a small distance field: red is distance, green is age. */
export function bakeWood(strands, shape = WIDE) {
  const [left, low, right, high] = shape.box;
  const width = Math.round((right - left) / CELL);
  const height = Math.round((high - low) / CELL);
  const sums = new Float32Array(width * height);
  const ages = new Float32Array(width * height).fill(1);
  const nearest = new Float32Array(width * height).fill(1e9);
  const own = new Float32Array(width * height);
  const when = new Float32Array(width * height);
  for (const { points } of strands) {
    own.fill(1e9);
    for (let s = 1; s < points.length; s += 1) {
      const a = points[s - 1];
      const b = points[s];
      const pad = Math.max(a.r, b.r) + FAR;
      const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - pad - left) / CELL));
      const x1 = Math.min(width - 1, Math.ceil((Math.max(a.x, b.x) + pad - left) / CELL));
      const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - pad - low) / CELL));
      const y1 = Math.min(height - 1, Math.ceil((Math.max(a.y, b.y) + pad - low) / CELL));
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const span = dx * dx + dy * dy || 1;
      for (let j = y0; j <= y1; j += 1) {
        const py = low + (j + 0.5) * CELL;
        for (let i = x0; i <= x1; i += 1) {
          const px = left + (i + 0.5) * CELL;
          const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / span));
          const d = Math.hypot(px - a.x - dx * t, py - a.y - dy * t) - (a.r + (b.r - a.r) * t);
          const at = j * width + i;
          if (d < own[at]) {
            own[at] = d;
            // a strand comes up as a thin shoot and swells, so its core is a little older than its bark
            const core = d + a.r + (b.r - a.r) * t;
            when[at] = a.age + (b.age - a.age) * t + core * 0.0014 + Math.max(0, d) * 0.012;
          }
        }
      }
    }
    for (let at = 0; at < own.length; at += 1) {
      if (own[at] >= FAR) continue;
      sums[at] += Math.exp(-own[at] / MELT);
      if (own[at] < nearest[at]) nearest[at] = own[at];
      if (when[at] < ages[at]) ages[at] = when[at]; // the first strand to reach a spot fills it, so no strand cuts another one open
    }
  }
  const field = new Float32Array(width * height);
  for (let at = 0; at < sums.length; at += 1) {
    const d = sums[at] > 0 ? -MELT * Math.log(sums[at]) : 40;
    // where two strands run side by side the slit between them closes, eased in so an open edge keeps its place
    const other = sums[at] - Math.exp(-nearest[at] / MELT);
    field[at] = d - 2.6 * Math.max(0, Math.min(1, (other - 0.34) / 0.3));
  }
  fillSlits(field, width, height);
  const bytes = Buffer.alloc(width * height * 2);
  for (let at = 0; at < sums.length; at += 1) {
    bytes[at * 2] = Math.max(0, Math.min(255, Math.round(field[at] * 4 + 128)));
    bytes[at * 2 + 1] = Math.round(ages[at] * 255);
  }
  return { width, height, box: shape.box, data: bytes.toString('base64') };
}
