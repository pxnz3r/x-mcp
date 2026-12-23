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
