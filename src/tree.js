import { REALMS } from './realms.js';
import { WIDE, crownPoint, crownPolar, drawWood } from './wood.js';

/**
 * Turns who-follows-whom into ties, then grows the tree in the order people were followed.
 * World units: ground at y = 0, up is positive, the crown is about 1600 wide and 1000 tall.
 */

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Every pair with a follow or a conversation, scored so a niche follow says more than following someone famous. */
export function buildTies(store) {
  const inside = new Set(store.order);
  const pairs = new Map();
  const pair = (a, b) => {
    const key = pairKey(a, b);
    let row = pairs.get(key);
    if (!row) {
      const [low, high] = a < b ? [a, b] : [b, a];
      row = { a: low, b: high, ab: false, ba: false, talkAB: 0, talkBA: 0, strength: 0 };
      pairs.set(key, row);
    }
    return row;
  };
  const degree = {};
  for (const id of store.order) {
    const followers = (store.knownBy[id]?.ids ?? []).filter((other) => inside.has(other) && other !== id);
    degree[id] = followers.length;
    for (const other of followers) {
      const row = pair(other, id);
      if (row.a === other) row.ab = true;
      else row.ba = true;
    }
  }
  for (const id of store.order) {
    for (const [other, count] of Object.entries(store.talk[id]?.talk ?? {})) {
      if (!inside.has(other) || other === id) continue;
      const row = pair(id, other);
      if (row.a === id) row.talkAB = count;
      else row.talkBA = count;
    }
  }
  const size = Math.log(store.order.length + 1);
  const rarity = (id) => Math.log((store.order.length + 1) / (degree[id] + 1)) / size;
  for (const row of pairs.values()) {
    const follow = (row.ab ? 0.25 + rarity(row.b) : 0) + (row.ba ? 0.25 + rarity(row.a) : 0);
    row.strength = follow + (row.ab && row.ba ? 0.7 : 0) + 0.8 * Math.log2(1 + Math.min(row.talkAB + row.talkBA, 12));
  }
  const adjacent = Object.fromEntries(store.order.map((id) => [id, []]));
  for (const row of pairs.values()) {
    adjacent[row.a].push([row.b, row.strength, row]);
    adjacent[row.b].push([row.a, row.strength, row]);
  }
  for (const rows of Object.values(adjacent)) rows.sort((x, y) => y[1] - x[1]);
  return { pairs: [...pairs.values()], adjacent, degree };
}

function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Grid {
  constructor(cell) {
    this.cell = cell;
    this.map = new Map();
  }

  add(node) {
    const key = `${Math.floor(node.x / this.cell)},${Math.floor(node.y / this.cell)}`;
    if (!this.map.has(key)) this.map.set(key, []);
    this.map.get(key).push(node);
  }

  near(x, y, reach) {
    const out = [];
    const span = Math.ceil(reach / this.cell);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    for (let i = -span; i <= span; i += 1) {
      for (let j = -span; j <= span; j += 1) out.push(...(this.map.get(`${cx + i},${cy + j}`) ?? []));
    }
    return out;
  }
}

function distanceToSegment(px, py, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - a.x - dx * t, py - a.y - dy * t);
}

const GAP = 7;
const TWIG = 1.7; // the thinnest a bough gets: any less and the baked field breaks it into dashes

/** Three sizes: the few best connected of each bucket lead, some follow, the rest are drops. */
function sizePeople(store, realmOf, ties) {
  const max = Math.max(1, ...Object.values(ties.degree));
  const groups = {};
  for (const id of store.order) (groups[realmOf[id][0][0]] ??= []).push(id);
  const sizes = {};
  for (const ids of Object.values(groups)) {
    const ranked = [...ids].sort((a, b) => ties.degree[b] - ties.degree[a]);
    const leaders = Math.min(6, Math.max(1, Math.round(ranked.length / 14)));
    const middle = leaders + Math.round(ranked.length * 0.2);
    ranked.forEach((id, rank) => {
      const share = ties.degree[id] / max;
      if (rank < leaders && share > 0) sizes[id] = { lead: true, r: 18 + 14 * share ** 0.7 };
      else if (rank < middle && share > 0) sizes[id] = { r: 7.6 + 8 * share ** 0.6 };
      else sizes[id] = { r: 4.2 + 3.4 * share ** 0.5 };
    });
  }
  return sizes;
}

/** Oldest interests take the lowest boughs, alternating sides; the newest is the crown. */
function cutSectors(store, realmOf) {
  const age = {};
  store.order.forEach((id, place) => {
    const realm = realmOf[id][0][0];
    (age[realm] ??= []).push(store.order.length - 1 - place);
  });
  const rows = REALMS.filter((realm) => age[realm.id]?.length).map((realm) => {
    const ranks = age[realm.id].sort((a, b) => a - b);
    return { id: realm.id, count: ranks.length, median: ranks[ranks.length >> 1] };
  });
  rows.sort((a, b) => a.median - b.median);
  const left = [];
  const right = [];
  let weightLeft = 0;
  let weightRight = 0;
  const share = (row) => Math.max(row.count, 14);
  for (const row of rows) {
    if (weightLeft <= weightRight) {
      left.push(row);
      weightLeft += share(row);
    } else {
      right.push(row);
      weightRight += share(row);
    }
  }
  const from = Math.PI * 1.14;
  const to = -Math.PI * 0.14;
  const total = weightLeft + weightRight;
  let cursor = from;
  const sectors = {};
  for (const [index, row] of [...left, ...right.reverse()].entries()) {
    const width = ((from - to) * share(row)) / total;
    sectors[row.id] = { ...row, from: cursor, to: cursor - width, mid: cursor - width / 2, slot: index };
    cursor -= width;
  }
  rows.forEach((row, index) => {
    sectors[row.id].rank = index;
  });
  return sectors;
}

/**
 * Cuts each bough back to the last place it touches someone, so no bare twig pokes out of the crown.
 * Side limbs go first: one that carries nobody is dropped, and a bough always reaches the furthest limb it still has.
 */
function prune(strands, grid, stems) {
  const held = (point) => stems.some((stem) => Math.hypot(stem.x - point.x, stem.y - point.y) < 6)
    || grid.near(point.x, point.y, 40).some((node) => !node.wood && Math.hypot(node.x - point.x, node.y - point.y) < node.r + point.r + 9);
  const limbs = strands.filter((strand) => !strand.root && !strand.main);
  for (const limb of limbs) if (!limb.points.slice(3).some(held)) strands.splice(strands.indexOf(limb), 1);
  for (const strand of [...limbs.filter((limb) => strands.includes(limb)), ...strands.filter((row) => row.main)]) {
    const { points } = strand;
    let last = points.length - 1;
    const first = points.findIndex((point) => point.bough > 0);
    let least = first + 3;
    if (strand.main) {
      for (const limb of strands) {
        if (limb.main || limb.root || limb.realm !== strand.realm) continue;
        const [base] = limb.points;
        const far = (point) => Math.hypot(point.x - base.x, point.y - base.y);
        const joint = points.reduce((best, point, i) => (far(point) < far(points[best]) ? i : best), 0);
        least = Math.max(least, Math.min(points.length - 1, joint + 3)); // three points past the joint, so the taper starts after it
      }
    }
    while (last > least && !held(points[last])) last -= 1;
    if (last === points.length - 1) continue;
    points.length = last + 1;
    for (let i = first; i <= last; i += 1) points[i].r = TWIG + (points[i].r - TWIG) * Math.sqrt(1 - ((i - first) / (last - first)) ** 3);
  }
}

/** Bends the end of every branch into the nearest person ahead of it, so it stops in somebody instead of in the air. */
function reachPeople(strands, grid) {
  for (const { points, root } of strands) {
    if (root || points.length < 6) continue;
    for (let cut = 0; cut < 7 && points.length - cut > 5; cut += 1) {
      const tip = points[points.length - 1 - cut];
      const before = points[points.length - 4 - cut];
      const long = Math.hypot(tip.x - before.x, tip.y - before.y) || 1;
      const ahead = { x: (tip.x - before.x) / long, y: (tip.y - before.y) / long };
      const cost = (node) => {
        const away = Math.hypot(node.x - tip.x, node.y - tip.y) || 1;
        const facing = ((node.x - tip.x) * ahead.x + (node.y - tip.y) * ahead.y) / away;
        return facing < 0.35 && away > node.r + 3 ? 1e9 : away * (1.7 - facing);
      };
      const goal = grid.near(tip.x, tip.y, 60).filter((node) => !node.wood).reduce((best, node) => (!best || cost(node) < cost(best) ? node : best), null);
      if (!goal || cost(goal) > 70) continue;
      points.length -= cut;
      const away = Math.hypot(goal.x - tip.x, goal.y - tip.y);
      const bend = { x: tip.x + ahead.x * away * 0.45, y: tip.y + ahead.y * away * 0.45 };
      for (let n = 1; n <= 5; n += 1) {
        const t = n / 5;
        const u = 1 - t;
        points.push({ ...tip, x: u * u * tip.x + 2 * u * t * bend.x + t * t * goal.x, y: u * u * tip.y + 2 * u * t * bend.y + t * t * goal.y, r: Math.max(TWIG, tip.r * (1 - 0.3 * t)), born: n === 5 ? Math.min(goal.at ?? 1, tip.born ?? 1) : undefined });
      }
      break;
    }
  }
}

/** Dates the wood: each stretch of a bough grows just before the first person who hangs on it or beyond it. */
function ripen(strands) {
  const backwards = (points) => {
    let next = 1;
    for (let i = points.length - 1; i >= 0; i -= 1) {
      // out on the bough somebody may be waiting for this wood; the trunk stands early and thins to a point below a bough still to come
      if (points[i].bough) next = Math.max(0, Math.min(next - 0.0025, (points[i].born ?? 1) - 0.045));
      points[i].age = points[i].bough ? next : next * (i / 20) ** 2;
    }
  };
  for (const strand of strands) {
    if (strand.root || strand.main) continue;
    backwards(strand.points);
    const [base] = strand.points;
    const { points } = strands.find((row) => row.main && row.realm === strand.realm);
    const near = points.reduce((best, point) => (Math.hypot(point.x - base.x, point.y - base.y) < Math.hypot(best.x - base.x, best.y - base.y) ? point : best));
    near.born = Math.min(near.born ?? 1, base.age + 0.045);
  }
  for (const strand of strands) if (strand.main) backwards(strand.points);
}

export function growTree(store, realmOf, ties, shape = WIDE) {
  const random = randomFrom(684);
  const sectors = cutSectors(store, realmOf);
  const { strands, tips } = drawWood(sectors, shape);
  const sizes = sizePeople(store, realmOf, ties);
  const maxDegree = Math.max(1, ...Object.values(ties.degree));
  const crowding = Math.min(1.25, Math.sqrt(684 / Math.max(60, store.order.length)));
  const nodes = {};
  const grid = new Grid(48);
  const necks = [];

  const roots = store.order.filter((id) => store.people[id].followsYou);
  const rootSet = new Set(roots.slice(0, 40));

  for (const strand of strands) for (const point of strand.points) grid.add({ x: point.x, y: point.y, r: point.r, wood: true });

  const seen = {};
  const stems = [];
  const inRealm = {};
  for (const id of store.order) {
    const realm = realmOf[id][0][0];
    inRealm[realm] = (inRealm[realm] ?? 0) + (rootSet.has(id) ? 0 : 1);
  }

  // whoever is not tied keeps this much paper to the next one, or the crown clots
  const AIR = 6.4 * Math.min(1, crowding);
  const free = (x, y, r, from) => {
    for (const other of grid.near(x, y, r + 40)) if (Math.hypot(other.x - x, other.y - y) < other.r + r + (other === from ? 3.2 : other.wood ? 4.6 : AIR)) return false;
    return true;
  };
  const side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const clearNeck = (from, to) => {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const reach = Math.hypot(from.x - to.x, from.y - to.y) / 2 + 28;
    for (const other of grid.near(mid.x, mid.y, reach)) {
      if (other === from || other.wood) continue;
      if (distanceToSegment(other.x, other.y, from, to) < other.r + 4.5) return false;
      const base = other.from; // and no twig crosses another
      if (base && base !== from && side(from, to, other) * side(from, to, base) < 0 && side(other, base, from) * side(other, base, to) < 0) return false;
    }
    return true;
  };

  const bornFirst = [...store.order].reverse();
  bornFirst.forEach((id, born) => {
    if (rootSet.has(id)) return;
    const [realm, second] = realmOf[id];
    const sector = sectors[realm[0]];
    const r = sizes[id].r * crowding;
    const nth = seen[realm[0]] ?? 0;
    seen[realm[0]] = nth + 1;
    // early follows sit low on the bough; whoever has nobody to hang from may sit anywhere along it
    const alone = !ties.adjacent[id].some(([other]) => nodes[other] && !nodes[other].root);
    const ideal = alone ? 0.34 + 0.66 * random() : 0.24 + 0.76 * Math.sqrt((nth + 0.5) / inRealm[realm[0]]);

    let lean = sector.mid;
    const pull = second && sectors[second[0]] ? second[1] : 0;
    if (pull > 0.3) {
      const towards = sectors[second[0]].mid < sector.mid ? sector.to : sector.from;
      lean = sector.mid + (towards - sector.mid) * Math.min(1, 0.45 + pull * 0.6);
    }

    let parents = [];
    for (const [other, strength] of ties.adjacent[id]) {
      const node = nodes[other];
      if (!node || node.root) continue;
      const same = realmOf[other][0][0] === realm[0];
      parents.push({ node, other, score: (strength * (same ? 1 : 0.35)) / (1 + node.children * 0.34) });
    }
    const woodSpots = strands.filter((row) => row.realm === realm[0]).flatMap((row) => row.points.filter((point) => point.bough > 0.12));
    parents.sort((a, b) => b.score - a.score);
    parents = parents.slice(0, 9);

    // everybody's own idea of where the crown ends, or they pile up along its outline like against a wall
    const rag = 1 + 0.13 * Math.abs(Math.sin(born * 91.7));
    let best = null;
    const consider =(x, y, base, from) => {
      if (y < shape.y - shape.down * 1.2 || !free(x, y, r, from)) return;
      const at = crownPolar(shape, x, y);
      let cost = base + Math.abs(at.rho - ideal) * 150 + Math.abs(at.angle - lean) * 26 * (0.4 + at.rho);
      if (at.rho > rag) cost += (at.rho - rag) * 1400;
      const over = Math.max(0, at.angle - sector.from - (rag - 1) * 1.4, sector.to - at.angle - (rag - 1) * 1.4);
      cost += over * (pull > 0.5 ? 120 : 420) * at.rho;
      if (from?.from?.id) { // the third in a row turns away instead of stacking up like beads
        const back = Math.hypot(from.x - from.from.x, from.y - from.from.y) * Math.hypot(x - from.x, y - from.y) || 1;
        const straight = ((from.x - from.from.x) * (x - from.x) + (from.y - from.from.y) * (y - from.y)) / back;
        cost += Math.max(0, straight - 0.55) * 40;
      }
      if (best && cost >= best.cost) return;
      if (from && !clearNeck(from, { x, y })) return;
      best = { x, y, cost, from };
    };
    parents.forEach((parent, index) => {
      const p = parent.node;
      for (const stretch of [1, 1.9, 3.1]) {
        const reach = p.r + r + GAP * stretch * crowding * (0.5 + Math.min(1, Math.min(p.r, r) / 14) * 0.6);
        const offset = random() * Math.PI;
        for (let i = 0; i < 22; i += 1) {
          const angle = offset + (i / 22) * Math.PI * 2;
          consider(p.x + Math.cos(angle) * reach, p.y + Math.sin(angle) * reach, index * 11 + stretch * 7 - Math.min(18, parent.score * 7), p);
        }
      }
    });
    const tied = ties.adjacent[id].length > 0;
    const seedling = nth < 5 || nth % 13 === 0;
    for (const point of woodSpots) {
      // a bough carries clusters, not a row of single buds: a stem close to another one costs more
      const apart = stems.map((stem) => Math.hypot(stem.x - point.x, stem.y - point.y));
      const tuft = apart.filter((gap) => gap < 7).length; // up to five share one spot and fan out of it
      const crowd = tuft && tuft < 5 ? -26 : apart.reduce((sum, gap) => sum + Math.max(0, 1 - gap / 90), 0) * 44;
      const reach = point.r + r + GAP * (0.7 + random() * random() * 3 + (tuft ? random() * 3.8 : 0));
      for (let i = 0; i < 8; i += 1) {
        const angle = (i / 8) * Math.PI * 2 + random();
        consider(point.x + Math.cos(angle) * reach, point.y + Math.sin(angle) * reach, (seedling ? -60 : 24) + crowd, point);
      }
    }
    if (!best) {
      const aim = crownPoint(shape, lean, Math.min(1.02, ideal));
      for (let i = 0; i < 900 && !best; i += 1) {
        const reach = Math.sqrt(i) * 9;
        consider(aim.x + Math.cos(i * 2.4) * reach, aim.y + Math.sin(i * 2.4) * reach, 0, null);
      }
    }
    const node = { id, x: best?.x ?? 0, y: best?.y ?? 700, r, from: best?.from ?? null, children: 0, born, realm: realm[0], lead: Boolean(sizes[id].lead) };
    nodes[id] = node;
    grid.add(node);
    if (best?.from && (tied || best.from.bough)) {
      const from = best.from;
      if (from.id) from.children += 1;
      else stems.push(from);
      necks.push({ from: from.id ?? null, wood: from.id ? null : { x: from.x, y: from.y, r: from.r }, to: id });
      if (!from.id) from.born = Math.min(from.born ?? 1, born / store.order.length);
      node.parent = from.id ?? null;
    }
  });

  prune(strands, grid, stems);
  for (const node of Object.values(nodes)) node.at = node.born / store.order.length;
  reachPeople(strands, grid);
  for (const node of Object.values(nodes)) delete node.at;
  ripen(strands);

  // people who follow back hang from the roots, spread over the root tips
  const shown = [...rootSet];
  shown.forEach((id, place) => {
    const row = Math.floor(place / tips.length);
    const inRow = Math.min(tips.length, shown.length - row * tips.length);
    const tip = tips[Math.round(((place % tips.length) + 0.5) * (tips.length / inRow) - 0.5)];
    const r = (12 + 9 * Math.sqrt(ties.degree[id] / maxDegree)) * crowding;
    const out = Math.sign(tip.x || 1) * (0.45 + Math.abs(tip.x) / 900);
    nodes[id] = {
      id, r, root: true, lead: true, children: 0,
      x: tip.x + out * (r + 4),
      y: tip.y - (r + 6) * 0.85 - row * 46,
      born: bornFirst.indexOf(id), realm: realmOf[id][0][0],
    };
    if (!row) necks.push({ from: null, wood: { x: tip.x, y: tip.y, r: tip.r }, to: id });
  });

  // Leonardo's rule: a branch is as thick as everything it carries
  const carry = Object.fromEntries(store.order.map((id) => [id, 1]));
  for (const id of store.order) if (nodes[id]?.parent) carry[nodes[id].parent] += carry[id];
  for (const neck of necks) neck.carry = carry[neck.to];

  // ties strong enough to show at rest, between people who already sit close
  const drawn = new Set(necks.filter((neck) => neck.from).map((neck) => pairKey(neck.from, neck.to)));
  const load = {};
  const bridges = [];
  for (const row of [...ties.pairs].sort((a, b) => b.strength - a.strength)) {
    const a = nodes[row.a];
    const b = nodes[row.b];
    if (!a || !b || a.root || b.root || drawn.has(pairKey(row.a, row.b))) continue;
    const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
    if (gap > 18 || (load[row.a] ?? 0) >= 1 || (load[row.b] ?? 0) >= 1) continue;
    const blocked = grid.near((a.x + b.x) / 2, (a.y + b.y) / 2, gap / 2 + 40)
      .some((other) => other !== a && other !== b && distanceToSegment(other.x, other.y, a, b) < other.r + 1.5);
    if (blocked) continue;
    load[row.a] = (load[row.a] ?? 0) + 1;
    load[row.b] = (load[row.b] ?? 0) + 1;
    bridges.push({ from: row.a, to: row.b });
  }
  return { nodes, necks, bridges, strands, sectors, roots: shown };
}

/** A reading order in which neighbours tend to be tied, for the rows of one bucket. */
export function readingOrder(ids, ties) {
  const left = new Set(ids);
  const out = [];
  let current = [...ids].sort((a, b) => ties.degree[b] - ties.degree[a])[0];
  while (current) {
    out.push(current);
    left.delete(current);
    const next = ties.adjacent[current].find(([other]) => left.has(other));
    current = next?.[0] ?? [...left].sort((a, b) => ties.degree[b] - ties.degree[a])[0];
  }
  return out;
}
