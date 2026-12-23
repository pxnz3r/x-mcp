/* global createLiquid */
const $ = (id) => document.getElementById(id);
const map = JSON.parse($('data').textContent);
const { people, realms } = map;
const N = people.length;
const ME = N;
const canvas = $('liquid');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - (1 - t) ** 3;
const smooth = (t) => t * t * (3 - 2 * t);
const hash = (i, s = 0) => {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/* ties: who follows whom, both ways, strongest first */
const ties = people.map(() => []);
const tieOf = new Map();
for (const [a, b, strength, follows, talkAB, talkBA] of map.ties) {
  const row = { a, b, strength, follows, talkAB, talkBA };
  ties[a].push({ other: b, strength, out: Boolean(follows & 1), back: Boolean(follows & 2), said: talkAB, heard: talkBA });
  ties[b].push({ other: a, strength, out: Boolean(follows & 2), back: Boolean(follows & 1), said: talkBA, heard: talkAB });
  tieOf.set(Math.min(a, b) * (N + 1) + Math.max(a, b), row);
}
for (const rows of ties) rows.sort((p, q) => q.strength - p.strength);
const findTie = (a, b) => tieOf.get(Math.min(a, b) * (N + 1) + Math.max(a, b));

/* a phone gets its own tall tree, drawn from the same people */
const onPhone = () => innerWidth <= 760;
const phone = onPhone();
const plan = phone ? map.tall : map.wide;
people.forEach((p, i) => {
  const [px, py, pr, parent, rank] = plan.spots[i];
  Object.assign(p, { x: px, y: py, r: pr, parent, root: rank === 2, lead: rank > 0 });
  // signs no font here can draw would show as empty boxes
  p.name = p.name.replace(/[\p{Co}\p{Cn}\u{1400}-\u{167F}\u{1700}-\u{177F}\u{13000}-\u{143FF}\u{E0000}-\u{E0FFF}]/gu, '').replace(/\s+[.,:;]?$|\s+/g, (gap, at, all) => (at + gap.length === all.length ? '' : ' ')).trim() || p.user;
});
for (const [from, to, , wx, wy] of plan.necks) if (from < 0) people[to].stem = [wx, wy];

const { wood } = plan;
wood.bytes = Uint8Array.from(atob(wood.data), (c) => c.charCodeAt(0));
const liquid = createLiquid(canvas, { nodes: N * 2 + 80, necks: plan.necks.length + plan.bridges.length + 1900, cells: Math.ceil(Math.sqrt(N + 1)), wood, tendons: plan.tendons });
if (!liquid) {
  $('fallback').hidden = false;
  document.body.classList.add('no-gl');
}

/* ---------- the bodies ---------- */
const F = () => new Float32Array(N + 1);
const x = F(); const y = F(); const r = F();
const vx = F(); const vy = F(); const vr = F();
const tx = F(); const ty = F(); const tr = F();
const ink = F(); const inkTo = F(); const inkAt = F(); const inkFrom = F();
const photo = F(); const photoTo = F(); const colour = F(); const colourTo = F();
const veil = F().fill(1); const veilTo = F().fill(1);
const crop = F().fill(0.84); // how much of the body the photo takes; under .8 it also moves up to leave room for a name
const loaded = F();
const stiff = F().map((_, i) => 0.8 + hash(i) * 0.45);

const view = { w: 1, h: 1, scale: 1, fit: 1, narrow: false };
const cam = { x: 0, y: 0, z: 1, tx: 0, ty: 0, tz: 1 };
const state = {
  mode: 'tree', realm: -1, also: -1, person: -1, page: 0, query: '', matches: null,
  hover: -1, attention: -1, left: -1, grown: N, growTo: N, scroll: 0, scrollTo: 0, thin: 0, woodInk: 1, lens: 0, close: false, sprout: 1, laid: 0,
};
/* The tree gains size as it gains people: a sapling at the first follow, full height at the last. Z is world units to pixels right now. */
let Z = 1;
const opening = { on: false, t: 0, way: 1 }; // way: how fast it plays, and under 0 backwards
const growth = () => (state.grown / N) * 1.04 + 0.085 * state.sprout * Math.min(1, opening.on ? 1 : state.grown / 12); // the wood runs a little ahead of the people it carries
const resize = () => { Z = cam.z * (0.26 + 0.74 * (state.grown / N) ** 0.62); };
const pointer = { x: -999, y: -999, inside: false, down: false, pulling: -1, panning: false, sx: 0, sy: 0, moved: 0 };
let slots = new Map();
let satellites = [];
let sinceHover = 0;
let clock = 0;
let quiet = 0;

const mini = () => (state.mode === 'bucket' ? { z: (150 / 1700) * view.u, x: view.w - 100 * view.u, y: 184 * view.u - state.scroll } : { z: (128 / 1700) * view.u, x: 88 * view.u, y: view.h - 24 * view.u });

function sway(wx, wy) {
  const lift = Math.max(wy, 0) ** 1.4 / 15849;
  const t = calm ? 0 : clock;
  const [ax, ay] = shy(wx, wy);
  return [
    ax + lift * (Math.sin(t * 0.55 + wy * 0.0022) * 9 + Math.sin(t * 0.91 + wx * 0.004) * 3.5),
    ay + lift * Math.sin(t * 0.73 + wx * 0.0035) * 3.5,
  ];
}

function home(i) {
  if (i === ME) return [0, 0, mix(27, 6, state.mode === 'tree' ? state.sprout : 0)]; // the seed goes up into its tendons
  const p = people[i];
  return [p.x, p.y, p.r];
}

function measure() {
  view.w = innerWidth;
  view.h = innerHeight;
  view.narrow = view.w <= 760;
  view.u = view.narrow ? 1 : clamp(Math.min(view.w / 1440, view.h / 810), 1, 2.4);
  document.documentElement.style.setProperty('--u', view.u.toFixed(3));
  above = phone ? 64 : 82 * view.u;
  spare = above + (phone ? 324 : 82 * view.u);
  ceilingY = phone ? 226 : 246 * view.u;
  for (const bough of boughs) bough.w = 0; // its name has a new size
  view.dpr = Math.min(devicePixelRatio || 1, 2) * view.scale;
  canvas.width = Math.round(view.w * view.dpr);
  canvas.height = Math.round(view.h * view.dpr);
  const wide = phone ? (extent.right - extent.left) / (1 - 40 / view.w) : 2340;
  view.fit = Math.min(view.w / wide, (view.h - spare) / (extent.top - extent.low));
  if (state.mode === 'tree' && !cam.held) fitTree(true);
  drawCore();
}

/* the room the tree gets: under the top bar, above the timeline and, on a phone, the list of buckets */
let above;
let spare;
const extent = { left: 0, right: 0, top: 0, low: -160 };
for (const p of people) {
  extent.left = Math.min(extent.left, p.x - p.r);
  extent.right = Math.max(extent.right, p.x + p.r);
  extent.top = Math.max(extent.top, p.y + p.r + (phone ? 0 : 30));
  extent.low = Math.min(extent.low, p.y - p.r);
}

function fitTree(now = false) {
  cam.held = false;
  cam.tz = view.fit;
  cam.tx = view.w / 2 - (phone ? ((extent.left + extent.right) / 2) * view.fit : 0);
  cam.ty = above + extent.top * view.fit + (view.h - spare - (extent.top - extent.low) * view.fit) / 2;
  if (now) Object.assign(cam, { x: cam.tx, y: cam.ty, z: cam.tz });
}

/* ---------- necks ---------- */
const necks = new Map();
const neckKey = (a, b) => (a < b ? a * (N + 1) + b : b * (N + 1) + a);
const resting = [];
for (const [from, to, carry, wx, wy, wr] of plan.necks) resting.push({ a: from, b: to, carry, wood: from < 0 ? [wx, wy, wr] : null, strength: 1, key: from < 0 ? -1 - to : neckKey(from, to) });
for (const [a, b] of plan.bridges) resting.push({ a, b, wood: null, strength: (findTie(a, b)?.strength ?? 0.5) * 0.7, key: neckKey(a, b) });

function wantNecks(rows) {
  const keep = new Set();
  for (const row of rows) {
    keep.add(row.key);
    const neck = necks.get(row.key);
    if (neck) Object.assign(neck, row, { want: true });
    else necks.set(row.key, { ...row, want: true, open: 1 });
  }
  for (const [key, neck] of necks) if (!keep.has(key)) neck.want = false;
}

/* ---------- moving between the three distances ---------- */
function crumbs() {
  const items = []; // the crows are the way back to the tree
  const realm = state.mode === 'person' ? (state.realm >= 0 ? state.realm : people[state.person].realms[0][0]) : state.realm;
  if (state.mode !== 'tree') items.push([realms[realm].name, 'bucket', () => go({ mode: 'bucket', realm })]);
  if (state.mode === 'person') items.push([people[state.person].name, 'person', null]);
  $('path').replaceChildren(...items.map(([label, , act], i) => {
    const button = document.createElement('button');
    button.type = 'button';
    const text = document.createElement('span');
    text.textContent = label;
    button.append(text);
    if (i === items.length - 1) {
      button.className = 'on';
      button.setAttribute('aria-current', 'page');
    }
    if (act) button.addEventListener('click', act);
    return button;
  }));
}

function go(next, { silent = false } = {}) {
  finishOpening();
  const was = state.mode;
  state.left = was === 'person' && next.mode === 'person' && next.person !== state.person ? state.person : -1;
  Object.assign(state, { also: -1, page: 0 }, next);
  if (state.mode === 'tree') {
    state.realm = -1;
    state.person = -1;
    fitTree(was !== 'tree');
  }
  if (state.mode !== 'tree') setQuery('');
  if (state.mode === 'bucket' && (was !== 'bucket' || next.realm !== undefined)) {
    state.scroll = 0;
    state.scrollTo = 0;
  }
  state.hover = -1;
  state.overRealm = -1;
  $('boughs').classList.remove('hushed');
  attend(-1);
  document.body.dataset.mode = state.mode;
  $('mini').hidden = state.mode === 'tree';
  $('bucket').hidden = state.mode !== 'bucket';
  $('person').hidden = state.mode !== 'person';
  if (state.mode === 'bucket') layBucket();
  if (state.mode === 'person') layPerson();
  if (state.mode === 'tree') wantNecks(resting);
  $('face').classList.remove('on');
  if (state.mode === 'person') {
    const p = people[state.person];
    const face = $('face');
    face.removeAttribute('src');
    if (p.large) {
      face.onload = () => state.person >= 0 && people[state.person] === p && setTimeout(() => state.mode === 'person' && people[state.person] === p && face.classList.add('on'), calm ? 420 : Math.max(0, state.laid + 1.2 - clock) * 1000);
      face.src = `people/${p.id}-l.jpg`;
    }
    $('person').scrollTop = 0;
  }
  crumbs();
  quiet = 0;
  if (!silent) {
    const mark = state.mode === 'person' ? `#p=${people[state.person].user}` : state.mode === 'bucket' ? `#b=${realms[state.realm].id}` : '#';
    history.pushState(null, '', mark);
  }
}

function fromAddress() {
  const [key, value] = decodeURIComponent(location.hash.slice(1)).split('=');
  if (key === 'p') {
    const i = people.findIndex((p) => p.user.toLowerCase() === value?.toLowerCase());
    if (i >= 0) return go({ mode: 'person', person: i }, { silent: true });
  }
  if (key === 'b') {
    const i = realms.findIndex((realm) => realm.id === value);
    if (i >= 0) return go({ mode: 'bucket', realm: i }, { silent: true });
  }
  if (key === 't') state.growTo = clamp(Number(value) || N, 1, N);
  if (key === 'q') return setQuery(value, true);
  return go({ mode: 'tree' }, { silent: true });
}

/* ---------- one bucket: the wobbling rows ---------- */
const members = () => realms[state.realm].order.filter((i) => state.also < 0 || people[i].realms.some(([k]) => k === state.also));

function layBucket() {
  const list = members();
  const fromTree = !slots.size;
  slots = new Map();
  state.laid = clock;
  state.flight = fromTree ? 0.75 : 0.45;
  const left = view.narrow ? 8 : 28;
  const room = view.w - left * 2;
  const cell = view.narrow ? 116 : clamp(view.w / 11, 118, 160 * view.u);
  const cols = Math.max(2, Math.floor(room / cell));
  const wide = room / (cols + 0.4);
  const tall = wide * 0.98;
  const ceiling = view.narrow ? 226 : 258 * view.u;
  const first = ceiling + wide * 0.55;
  const grid = [];
  list.forEach((i, n) => {
    const row = Math.floor(n / cols);
    const step = n % cols;
    const col = row % 2 ? cols - 1 - step : step;
    const slot = {
      x: left + wide * (col + 0.5 + (row % 2 ? 0.4 : 0)) + (hash(i, 1) - 0.5) * wide * 0.08,
      y: first + row * tall + (hash(i, 2) - 0.5) * tall * 0.22,
      r: wide * (0.415 + 0.17 * (people[i].degree / topDegree) ** 0.8 + 0.06 * (hash(i, 3) - 0.5)),
    };
    // they let go of the tree one after another, the first rows first
    slot.wait = fromTree ? Math.min(0.3, n * 0.007) : 0;
    slots.set(i, slot);
    grid.push({ i, row, col, slot });
  });
  // people who are tied settle a short neck apart, everybody else keeps clear paper between them
  const next = [];
  for (let p = 0; p < grid.length; p += 1) {
    for (let q = p + 1; q < grid.length && grid[q].row <= grid[p].row + 1; q += 1) {
      const [a, b] = [grid[p].slot, grid[q].slot];
      if (Math.hypot(b.x - a.x, b.y - a.y) > wide * 1.7) continue;
      next.push([a, b, findTie(grid[p].i, grid[q].i) ? 7 : 11, findTie(grid[p].i, grid[q].i) ? 0.12 : 0]);
    }
  }
  const edge = view.narrow ? 8 : 24;
  for (let round = 0; round < 60; round += 1) {
    for (const [a, b, apart, pull] of next) {
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const off = a.r + b.r + apart - d;
      const push = off > 0 ? off / 2 : -off < wide * 0.3 ? (off * pull) / 2 : 0;
      if (!push) continue;
      const [ux, uy] = [((b.x - a.x) / d) * push, ((b.y - a.y) / d) * push];
      a.x -= ux; a.y -= uy; b.x += ux; b.y += uy;
    }
    for (const { slot } of grid) {
      slot.x = clamp(slot.x, slot.r + edge, view.w - slot.r - edge);
      slot.y = Math.max(slot.y, ceiling + slot.r);
    }
  }
  state.depth = Math.max(0, Math.max(...grid.map(({ slot }) => slot.y + slot.r)) - view.h + 24);
  const rows = [];
  for (let p = 0; p < grid.length; p += 1) {
    for (let q = p + 1; q < grid.length && grid[q].row <= grid[p].row + 1; q += 1) {
      const a = slots.get(grid[p].i);
      const b = slots.get(grid[q].i);
      const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
      const tie = gap < wide * 0.3 && findTie(grid[p].i, grid[q].i);
      if (tie) rows.push({ a: grid[p].i, b: grid[q].i, wood: null, strength: tie.strength, key: neckKey(grid[p].i, grid[q].i), follows: tie });
    }
  }
  // from a thread between acquaintances to two bodies run into one
  [...rows].sort((a, b) => a.strength - b.strength).forEach((one, n, all) => { one.rank = (n + 0.5) / all.length; });
  wantNecks(rows);

  const realm = realms[state.realm];
  const shared = new Map();
  for (const i of realm.order) for (const [k, weight] of people[i].realms) if (k !== state.realm && weight >= 0.35) shared.set(k, (shared.get(k) ?? 0) + 1);
  const box = $('bucket');
  box.replaceChildren();
  const h1 = document.createElement('h1');
  h1.textContent = realm.name;
  const p = document.createElement('p');
  p.textContent = state.also < 0
    ? `${realm.order.length} people. ${realm.note[0].toUpperCase()}${realm.note.slice(1)}.`
    : `${members().length} of ${realm.order.length} people, also in ${realms[state.also].name}.`;
  const words = make('div');
  words.append(h1, p);
  const ul = document.createElement('ul');
  ul.className = 'pills';
  for (const [n, [k, count]] of [...shared].sort((a, b) => b[1] - a[1]).slice(0, 5).entries()) {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(state.also === k));
    const text = document.createElement('span');
    button.setAttribute('aria-label', `Only those also in ${realms[k].name}, ${count}`);
    if (state.also === k) button.className = 'on';
    text.append(`${n ? '' : 'also '}${realms[k].name} `);
    text.append(make('i', '', count));
    button.append(text);
    button.addEventListener('click', () => {
      state.also = state.also === k ? -1 : k;
      state.scrollTo = 0;
      layBucket();
    });
    li.append(button);
    ul.append(li);
  }
  box.append(words, ul);
  if (fromTree && !calm) { // the heading waits until everybody has flown past it
    for (const [el, after] of [[h1, 340], [p, 420], [ul, 480]]) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: after + (view.narrow ? 260 : 0), easing: 'ease-out', fill: 'backwards' });
  }
}

/* ---------- one person ---------- */
const PER_PAGE = phone ? 10 : 22;
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const plain = new Intl.NumberFormat('en');
const count = (n) => (n == null ? 'not shown' : n < 10000 ? plain.format(n) : compact.format(n).toLowerCase());
const months = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });
const days = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric' });
const make = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
};
const link = (href, text, className = 'under') => {
  const a = make('a', className, text);
  a.href = /^https?:\/\//i.test(href) ? href : '#';
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
};

function tieWords(tie, them) {
  const first = them.name.split(/[\s|·•(]/)[0] || them.user;
  const bits = [];
  if (tie.out && tie.back) bits.push('they follow each other');
  else if (tie.out) bits.push(`follows ${first}`);
  else if (tie.back) bits.push(`followed by ${first}`);
  const talk = tie.said + tie.heard;
  if (talk) bits.push(talk > 2 ? 'they talk often' : 'they talk');
  return bits.join(', ');
}

/** Sets the closest people around someone. The stronger the tie, the bigger and nearer; those who belong to the same bucket sit side by side. */
function ringOf(shown, cx, cy, big) {
  const s = big / 160;
  const [least, most] = phone ? [17, 25] : [15, 43];
  const bodies = shown.map((tie, rank) => {
    const far = shown.length > 1 ? rank / (shown.length - 1) : 0;
    const own = mix(most, least, far ** 0.55) * (phone ? 1 : s) * (0.92 + 0.16 * hash(tie.other, 5));
    const out = rank < 3 ? 9 : mix(24, phone ? 46 : 150, far ** 0.8) + (hash(tie.other, 6) - 0.5) * (phone ? 14 : 54);
    return { tie, r: own, reach: big + own + out * (phone ? 1 : s) };
  });
  // one fan per bucket, the closest person in the middle of it and the furthest at its edges; loners join the smallest fan
  const fans = new Map();
  for (const body of bodies) {
    const k = people[body.tie.other].realms[0][0];
    if (!fans.has(k)) fans.set(k, []);
    fans.get(k).push(body);
  }
  const groups = [...fans].sort((a, b) => b[1].length - a[1].length).map(([, list]) => list);
  while (groups.length > 1 && (groups.length > 5 || groups.at(-1).length < 3)) {
    const few = groups.pop();
    groups.at(-1).push(...few);
    groups.sort((a, b) => b.length - a.length);
  }
  bodies.length = 0;
  for (const list of groups) {
    const fan = [];
    list.sort((a, b) => a.reach - a.r - b.reach + b.r).forEach((body, n) => (n % 2 ? fan.push(body) : fan.unshift(body)));
    fan.at(-1).last = groups.length > 1;
    bodies.push(...fan);
  }
  const breaks = groups.length > 1 ? groups.length * 0.44 : 0; // paper between the fans, in radians
  // how far apart neighbours must stand: past each other's bodies and past the arm of the one further out
  const apart = (a, b) => {
    const [near, wide] = a.reach < b.reach ? [a, b] : [b, a];
    const gap = a.r + b.r + 9 * s;
    const flat = Math.sqrt(Math.max(0, gap ** 2 - (wide.reach - near.reach) ** 2) / (near.reach * wide.reach));
    return Math.max(Math.asin(Math.min(1, (near.r + 8 * s) / near.reach)), 2 * Math.asin(Math.min(1, flat / 2)));
  };
  let steps = [];
  for (let shrink = 1; shrink > 0.5; shrink -= 0.06) {
    steps = bodies.map((body, n) => (bodies.length > 1 ? apart(body, bodies[(n + 1) % bodies.length]) : 0));
    if (steps.reduce((sum, step) => sum + step, 0) < Math.PI * 1.98 - breaks) break;
    for (const body of bodies) { body.reach -= body.r * 0.06; body.r *= 0.94; }
  }
  const spareTurn = Math.max(0, Math.PI * 2 - steps.reduce((sum, step) => sum + step, 0));
  const loose = bodies.map((body) => (groups.length > 1 ? (body.last ? 1 : phone ? 0.5 : 0.012) : 0.15 + hash(body.tie.other, 8) ** 2));
  const all = loose.reduce((sum, part) => sum + part, 0) || 1;
  let angle = -Math.PI / 2 + hash(state.person) * 6;
  bodies.forEach((body, n) => {
    Object.assign(body, { x: cx + Math.cos(angle) * body.reach, y: cy + Math.sin(angle) * body.reach });
    angle += steps[n] + (spareTurn * loose[n]) / all;
  });
  return bodies;
}

function layPerson() {
  const me = state.person;
  const p = people[me];
  const pages = Math.ceil(ties[me].length / PER_PAGE);
  const shown = ties[me].slice(state.page * PER_PAGE, (state.page + 1) * PER_PAGE);
  const big = view.narrow ? Math.min(view.w * 0.21, 84) : Math.min(view.h * 0.185, view.w * 0.115);
  const cx = view.narrow ? view.w / 2 : view.w * 0.292;
  const cy = view.narrow ? Math.max(view.h * 0.29, 236) : view.h * 0.505;
  slots = new Map([[me, { x: cx, y: cy, r: big }]]);
  satellites = [];
  state.laid = clock;
  state.flight = 0;
  const rows = [];
  ringOf(shown, cx, cy, big).forEach(({ tie, x: px, y: py, r: own }, n) => {
    slots.set(tie.other, { x: px, y: py, r: own, orbit: hash(tie.other, 7) * 6.28, after: tie.other === state.left ? 0 : 0.2 + n * 0.024 });
    satellites.push(tie.other);
    rows.push({ a: me, b: tie.other, wood: null, key: neckKey(me, tie.other), strength: tie.strength, follows: findTie(me, tie.other) });
  });
  wantNecks(rows);

  const box = make('div');
  const h1 = make('h1', [...p.name].length > 16 ? 'long' : '', p.name || p.user);
  const handle = make('p', 'handle');
  handle.append(link(`https://x.com/${p.user}`, `@${p.user}`));
  if (p.followsYou) handle.append(make('span', '', 'follows you back'));
  if (p.locked) handle.append(make('span', '', 'private account'));
  box.append(h1, handle);
  if (p.about) box.append(make('p', 'about', p.about));
  if (p.bio) box.append(make('p', p.about ? 'bio' : 'about', p.bio));
  const pills = make('div', 'pills');
  p.realms.forEach(([k], n) => {
    const button = make('button', n ? '' : 'on');
    button.type = 'button';
    button.append(make('span', '', realms[k].name));
    button.addEventListener('click', () => go({ mode: 'bucket', realm: k }));
    pills.append(button);
  });
  box.append(pills);
  const dl = make('dl');
  for (const [label, value] of [['followers', p.followers], ['following', p.following], ['posts', p.posts], ['likes given', p.likes]]) {
    const row = make('div');
    row.append(make('dt', '', label), make('dd', '', count(value)));
    dl.append(row);
  }
  box.append(dl);

  const facts = make('p', 'facts');
  const say = (...parts) => facts.append(...parts);
  if (p.place) say(`${p.place}. `);
  if (p.work) say(`Works with ${p.work}. `);
  if (p.site) say(link(p.site, p.siteLabel ?? 'website'), '. ');
  if (p.joined) say(`On X since ${months.format(new Date(p.joined))}. `);
  say(`Number ${plain.format(p.born + 1)} of the ${plain.format(N)} people you followed.`);
  box.append(facts);

  const known = ties[me].filter((tie) => tie.back).length;
  const knows = ties[me].filter((tie) => tie.out).length;
  const tied = make('p', 'facts');
  if (ties[me].length) {
    tied.append(`${plain.format(known)} of your people follow ${p.org ? 'it' : 'them'}, and ${p.org ? 'it follows' : 'they follow'} ${plain.format(knows)}. Closest to `);
    ties[me].slice(0, 3).forEach((tie, n, all) => {
      const b = make('button', 'under', people[tie.other].name);
      b.type = 'button';
      b.addEventListener('click', () => go({ mode: 'person', person: tie.other }));
      b.addEventListener('pointerenter', () => { state.hover = tie.other; pointer.inside = false; });
      b.addEventListener('pointerleave', () => { state.hover = -1; });
      const kept = make('span', 'kept'); // the name and the mark after it stay on one line
      kept.append(b, n === all.length - 1 ? '.' : n === all.length - 2 ? '' : ',');
      tied.append(kept, n === all.length - 2 ? ' and ' : ' ');
    });
    if (pages > 1) {
      const more = make('button', 'under', state.page + 1 < pages ? `See ${Math.min(PER_PAGE, ties[me].length - (state.page + 1) * PER_PAGE)} more ties` : 'Back to the closest');
      more.type = 'button';
      more.addEventListener('click', () => {
        state.page = (state.page + 1) % pages;
        const top = $('person').scrollTop;
        layPerson();
        $('person').scrollTop = top;
      });
      tied.append(more);
    }
  } else tied.append('Nobody else you follow is tied to them.');
  box.append(tied);

  if (p.recent.length) {
    const said = make('div', 'said');
    said.append(make('h2', '', 'Lately'));
    for (const post of p.recent) {
      const a = link(`https://x.com/${p.user}/status/${post.id}`, '', '');
      a.append(make('p', '', post.text || 'A post with only pictures'), make('time', '', days.format(new Date(post.at))));
      said.append(a);
    }
    box.append(said);
  }
  $('person').replaceChildren(box);
  $('person').setAttribute('aria-label', p.name);
  if (!state.page) [...box.children].forEach((el, n) => settle(el, 60 + n * 40));
}

/* text comes up out of the paper: a short rise, once the body it belongs to is in place */
function settle(el, after = 0) {
  if (calm) return;
  el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: after, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' });
}

/* ---------- finding ---------- */
const topDegree = Math.max(1, ...people.map((p) => p.degree));
const haystack = people.map((p) => [p.name, p.user, p.about, p.place, p.work, p.category, ...p.realms.map(([k]) => realms[k].name), p.bio].join('  ').toLowerCase());
const foundSize = (count) => clamp((view.narrow ? 120 : 190) / Math.sqrt(count + 6), 13, 44);

/** Finds stay near their place in the tree but move apart until each has room for its name, and tied ones hold on to each other. */
let places = new Map();
function spreadOut(list) {
  const size = foundSize(list.length);
  const named = list.length <= 16;
  const top = view.narrow ? 120 : 110 * view.u;
  const spots = list.map((i) => ({ i, x: people[i].x * cam.tz + cam.tx, y: -people[i].y * cam.tz + cam.ty, r: size * (i === list[0] ? 1.25 : 1) }));
  const wide = named ? (view.narrow ? 24 : 66) : 7;
  const tall = named ? 40 : 7;
  for (let round = 0; round < 90; round += 1) {
    for (let p = 0; p < spots.length; p += 1) {
      for (let q = p + 1; q < spots.length; q += 1) {
        const a = spots[p];
        const b = spots[q];
        const nx = (b.x - a.x || 0.1) / (a.r + b.r + wide);
        const ny = (b.y - a.y || 0.1) / (a.r + b.r + tall);
        const d = Math.hypot(nx, ny);
        if (d >= 1) continue;
        const push = ((1 - d) / d) * 0.25;
        a.x -= nx * push * (a.r + b.r + wide); b.x += nx * push * (a.r + b.r + wide);
        a.y -= ny * push * (a.r + b.r + tall); b.y += ny * push * (a.r + b.r + tall);
      }
    }
    for (const spot of spots) {
      spot.x = clamp(spot.x, spot.r + 40, view.w - spot.r - 40);
      spot.y = clamp(spot.y, top + spot.r, view.h - spot.r - 50);
    }
    if (list.length > 200 && round > 12) break;
  }
  places = new Map(spots.map((spot) => [spot.i, spot]));
  const rows = [];
  const held = new Map();
  for (let p = 0; p < Math.min(list.length, 120); p += 1) {
    for (let q = p + 1; q < Math.min(list.length, 120); q += 1) {
      const tie = findTie(list[p], list[q]);
      if (tie) rows.push({ a: list[p], b: list[q], wood: null, carry: 0, strength: tie.strength, key: neckKey(list[p], list[q]), follows: tie, long: Math.hypot(spots[p].x - spots[q].x, spots[p].y - spots[q].y) });
    }
  }
  rows.sort((p, q) => p.long - q.long);
  // a neck may not run through somebody else, their name, or another neck
  const drawn = [];
  const side = (p, q, s) => (q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x);
  const clear = (tie) => {
    const a = places.get(tie.a);
    const b = places.get(tie.b);
    for (const spot of spots) {
      if (spot === a || spot === b) continue;
      const t = clamp(((spot.x - a.x) * (b.x - a.x) + (spot.y - a.y) * (b.y - a.y)) / (tie.long ** 2 || 1), 0, 1);
      const dx = a.x + (b.x - a.x) * t - spot.x;
      const dy = a.y + (b.y - a.y) * t - spot.y;
      if (Math.abs(dx) < spot.r + 12 && dy > -spot.r - 12 && dy < spot.r + (named ? 34 : 8)) return false;
    }
    return drawn.every((row) => {
      const c = places.get(row.a);
      const d = places.get(row.b);
      if (c === a || c === b || d === a || d === b) return true;
      return side(a, b, c) * side(a, b, d) > 0 || side(c, d, a) * side(c, d, b) > 0;
    });
  };
  wantNecks(rows.filter((tie) => {
    const [a, b] = [held.get(tie.a) ?? 0, held.get(tie.b) ?? 0];
    if (a > 2 || b > 2 || tie.long > (named ? 420 : 160) || !clear(tie)) return false;
    drawn.push(tie);
    held.set(tie.a, a + 1);
    held.set(tie.b, b + 1);
    return true;
  }));
}

function setQuery(text, fromLink = false) {
  const input = $('find');
  if (input.value !== text) input.value = text;
  const query = text.trim().toLowerCase();
  if (query && state.mode !== 'tree') go({ mode: 'tree' }, { silent: true });
  state.query = query;
  document.body.classList.toggle('finding', Boolean(query));
  if (!query) {
    if (state.matches && state.mode === 'tree') wantNecks(resting);
    state.matches = null;
    $('found').textContent = '';
    return;
  }
  if (fromLink) finishOpening();
  if (!cam.held) fitTree();
  const words = query.split(/\s+/);
  const score = (i) => {
    const p = people[i];
    const name = p.name.toLowerCase();
    const user = p.user.toLowerCase();
    return (user === query || name === query ? 100 : 0) + (name.startsWith(query) || user.startsWith(query) ? 40 : 0) + (name.includes(query) || user.includes(query) ? 20 : 0) + p.degree / topDegree;
  };
  const fits = query.length === 1 // one letter is the start of a name, not a topic
    ? (i) => people[i].name.toLowerCase().startsWith(query) || people[i].user.toLowerCase().startsWith(query)
    : (i) => words.every((word) => haystack[i].includes(word));
  const list = people.map((_, i) => i).filter(fits).sort((a, b) => score(b) - score(a));
  state.matches = new Set(list);
  state.best = list[0] ?? -1;
  spreadOut(list);
  $('found').textContent = state.found = !list.length ? 'Nobody you follow matches that' : list.length === 1 ? 'One person. Enter opens them' : `${list.length} people. Enter opens ${people[list[0]].name}`;
}

/* ---------- attention: ink runs from one person into everyone they are tied to ---------- */
let threads = [];
const leaving = []; // ties of whoever was pointed at last, on their way back into them
function attend(i) {
  if (state.attention === i) return;
  if (state.mode === 'tree' && state.attention >= 0 && !calm) {
    const out = threads.filter((thread) => thread.line && thread.out > 0);
    if (out.length) leaving.push({ from: state.attention, out, left: 1 });
  }
  state.attention = i;
  threads = [];
  if (i < 0 || i === ME) return;
  const tree = state.mode === 'tree';
  const near = ties[i].filter((tie) => tree || slots.has(tie.other)).slice(0, tree ? 22 : 40);
  threads = near.map((tie, n) => ({ to: tie.other, at: clock + 0.05 + n * 0.012, strength: tie.strength }));
  for (const thread of threads) inkFrom[thread.to] = 9;
  // in a bucket everybody tied fills with ink, and the closest few get a thread, unless a neck already joins them
  const close = (j) => ty[j] > 60 && ty[j] < view.h - 30 && Math.hypot(tx[j] - tx[i], ty[j] - ty[i]) < Math.min(900, view.w * 0.62) && !necks.has(neckKey(i, j));
  if (!tree) {
    for (const thread of threads.filter((row) => close(row.to)).slice(0, view.narrow ? 4 : 6)) thread.line = true;
    // ink only gets where liquid runs: along those ties, and on through the necks between people who are tied too
    const rest = new Set(threads.filter((thread) => !thread.line));
    const reached = [i, ...threads.filter((thread) => thread.line).map((thread) => thread.to)];
    for (let n = 0; n < reached.length; n += 1) {
      for (const thread of rest) {
        if (!necks.has(neckKey(reached[n], thread.to))) continue;
        rest.delete(thread);
        thread.via = reached[n];
        reached.push(thread.to);
      }
    }
    for (const thread of rest) thread.dry = true;
    return;
  }
  // threads leave spread around the body, so close ones don't run together into a rope
  const fan = threads.filter((thread) => tree || thread.line).map((thread) => ({ thread, to: Math.atan2(ty[thread.to] - ty[i], tx[thread.to] - tx[i]) }));
  fan.sort((a, b) => a.to - b.to);
  for (const arm of fan) arm.at = arm.to;
  const least = Math.min(0.34, (Math.PI * 1.5) / Math.max(1, fan.length));
  for (let round = 0; round < 60; round += 1) {
    fan.forEach((arm, n) => {
      const next = fan[(n + 1) % fan.length];
      const short = least - (next.at - arm.at + (n + 1 === fan.length ? Math.PI * 2 : 0));
      if (short > 0 && next !== arm) { arm.at -= short / 2; next.at += short / 2; }
    });
  }
  const seen = [];
  for (let j = 0; j < N; j += 1) if (photoTo[j] && tr[j] > 6) seen.push(j);
  for (const arm of fan) {
    arm.thread.line = true;
    arm.thread.leave = arm.to + clamp(arm.at - arm.to, -0.6, 0.6);
    leanClear(i, arm.thread, seen);
  }
}

/** Which side ink enters and leaves a body by, with nobody pointed at: the twig that holds it, or on a page the little tree it flew in from. */
function inkGate(i, m) {
  if (i === ME) return Math.PI / 2;
  if (state.mode !== 'tree') return Math.atan2(m.y - y[i], m.x - x[i]);
  const { parent, stem } = people[i];
  if (stem) return Math.atan2(-stem[1] * Z + cam.y - y[i], stem[0] * Z + cam.x - x[i]);
  return parent >= 0 ? Math.atan2(y[parent] - y[i], x[parent] - x[i]) : Math.PI / 2;
}

/* ---------- where everything wants to be ---------- */
let ceilingY; // the bottom of a bucket's heading
/** An opened body stays on the page and below the heading. */
const openAt = (slot) => ({
  x: clamp(slot.x, slot.r * OPEN + 12, view.w - slot.r * OPEN - 12),
  y: Math.max(slot.y, ceilingY + slot.r * OPEN),
});
const youth = Math.max(7, N * 0.022); // how many follows it takes someone to grow up
const bornScale = (i) => (i === ME ? 1 : clamp((state.grown * (1 + youth / N) - people[i].born) / youth, 0, 1)); // runs ahead by one youth, so the last one is grown at the end too

function aim() {
  const tree = state.mode === 'tree';
  const m = mini();
  // from afar everything is ink; close up it is watered down to pale. One switch, so wood, necks and bodies turn together
  state.close = tree && !opening.on && cam.z / view.fit > (state.close ? 1.55 : 1.75);
  const dilute = tree && !state.close ? 1 : 0;
  const lit = state.attention >= 0 && tree ? new Set([state.attention, ...threads.filter((t) => t.done).map((t) => t.to)]) : null;
  const overRealm = tree ? state.overRealm ?? -1 : -1;
  const lens = state.lens;
  const loose = 1 - 0.34 * smooth(clamp((cam.z / view.fit - 2) / 2.5, 0, 1)); // close up the circles give way so names have room
  const reach = view.narrow ? 0 : 175;

  for (let i = 0; i <= N; i += 1) {
    const [hx, hy, hr] = home(i);
    let inkWant = 0;
    let faceWant = 1;
    let colourWant = 0;
    let veilWant = 1;
    if (tree) {
      const [sx, sy] = sway(hx, hy);
      let px = (hx + sx) * Z + cam.x;
      let py = -(hy + sy) * Z + cam.y;
      let pr = hr * Z * (hr < 9 ? 1 + 1.1 * (1 - loose) : loose); // and the small ones open up until their face shows
      const born = bornScale(i);
      if (born < 1 && i !== ME) {
        const { parent, stem } = people[i];
        const e = ease(born);
        if (stem) { // a bud swells out of the wood it hangs from
          px = mix((stem[0] + sx) * Z + cam.x, px, e);
          py = mix(-(stem[1] + sy) * Z + cam.y, py, e);
        } else if (parent >= 0) {
          px = mix(x[parent], px, 0.35 + 0.65 * e);
          py = mix(y[parent], py, 0.35 + 0.65 * e);
        }
        pr *= e;
      }
      inkWant = dilute;
      if (state.matches) {
        const hit = state.matches.has(i);
        inkWant = hit ? 1 : 0;
        const place = hit && places.get(i);
        if (place) {
          px = place.x + sx * 0.4;
          py = place.y - sy * 0.4;
          pr = place.r;
        } else pr = Math.min(pr * 0.3, 3);
        faceWant = hit ? 1 : 0;
        colourWant = i === state.best ? 1 : 0;
      } else if (overRealm >= 0) {
        const own = i === ME ? 0 : people[i].realms.find(([k]) => k === overRealm)?.[1] ?? 0;
        inkWant = own >= 0.35 || i === ME ? 1 : 0;
        pr *= own >= 0.35 ? 1.08 : 0.5;
        faceWant = own >= 0.35 && i !== ME && people[i].lead ? 1 : 0;
      } else {
        // at rest the tree is ink and only those who lead a bough have a face; the others surface under the lens
        faceWant = i === ME || people[i].lead ? 1 : 0;
        if (lit) {
          inkWant = lit.has(i) ? 1 : 0;
          if (lit.has(i)) {
            pr = Math.max(pr * 1.1, view.narrow ? 7 : 9.5);
            faceWant = 1;
          } else veilWant = 0.6;
          colourWant = i === state.attention ? 1 : 0;
        }
      }
      if (lens > 0.01 && !state.matches) {
        const dx = px - pointer.x;
        const dy = py - pointer.y;
        const d = Math.hypot(dx, dy);
        if (d < reach) {
          const power = clamp(27 / Math.max(3, 9 * cam.z) - 1, 0, 2.5) * lens;
          const u = d / reach;
          const swell = (power + 1) / (power * u + 1) ** 2;
          const out = d > 0.01 ? (reach * ((power + 1) * u) / (power * u + 1)) / d : 1;
          px = pointer.x + dx * out;
          py = pointer.y + dy * out;
          pr *= Math.max(swell, 0.72);
        }
      }
      if (pr > (state.close ? 5.5 : photoTo[i] ? 8.5 : 9.5) && !state.matches) faceWant = 1;
      // a face that isn't part of this makes way for the name written over it
      if (state.plate && i !== state.hover && !lit?.has(i) && px > state.plate[0] - pr && px < state.plate[2] + pr && py > state.plate[1] - pr && py < state.plate[3] + pr) faceWant = 0;
      if (i === state.hover && i !== ME) pr = Math.max(pr * 1.14, view.narrow ? 20 : 27);
      if (i === pointer.pulling) {
        px = pointer.x;
        py = pointer.y;
        pr = Math.max(pr, 26);
      }
      tx[i] = px;
      ty[i] = py;
      tr[i] = pr;
    } else {
      const slot = slots.get(i);
      if (slot) {
        const float = calm ? 0 : 1;
        const shift = state.mode === 'bucket' ? state.scroll : 0;
        const wander = slot.orbit ?? hash(i, 4) * 6.28;
        tx[i] = slot.x + Math.sin(clock * 0.6 + wander) * 2.4 * float;
        ty[i] = slot.y - shift + Math.cos(clock * 0.5 + wander) * 2.4 * float;
        tr[i] = slot.r;
        const focus = i === state.person;
        const aloft = clock - state.laid - (slot.wait ?? 0);
        if (aloft < 0 && !calm) [tx[i], ty[i], tr[i]] = [x[i], y[i], r[i]];
        if (slot.after && !calm && clock - state.laid < slot.after) {
          // drawn into the person first, then let out again as a bud on its own neck
          const core = slots.get(state.person);
          tx[i] = mix(core.x, slot.x, 0.22);
          ty[i] = mix(core.y, slot.y, 0.22);
          tr[i] = slot.r * 0.6;
        }
        if (state.mode === 'person' && !focus) hauled(i, slot);
        if (i === state.hover && !focus) {
          if (state.mode === 'person') tr[i] *= 1.07;
          else if (i !== pointer.pulling) {
            const room = openAt(slot);
            tr[i] = slot.r * OPEN;
            tx[i] += room.x - slot.x;
            ty[i] += room.y - slot.y;
          }
        }
        // still ink in the air, watered down once it has landed
        const wet = state.mode === 'bucket' && state.hover < 0 && !calm && aloft < state.flight && inkTo[i] > 0.5;
        inkWant = focus || state.mode === 'person' || wet ? 1 : 0;
        if (state.mode === 'bucket' && state.attention >= 0) {
          const near = i === state.attention || threads.some((t) => t.to === i && !t.dry);
          if (!near) veilWant = 0.4;
        }
        colourWant = focus || i === state.hover ? 1 : 0;
        if (state.hover >= 0 && i !== state.hover && state.mode === 'bucket') {
          const other = slots.get(state.hover);
          if (other) {
            const from = state.hover === pointer.pulling ? other : openAt(other);
            const dx = slot.x - from.x;
            const dy = slot.y - from.y;
            const d = Math.hypot(dx, dy) || 1;
            // the ones beside it make exactly enough room, and the shove fades slowly enough that nobody runs into the next one
            const pulled = state.hover === pointer.pulling;
            const most = pulled ? other.r * 0.5 : other.r * (OPEN - 1) + Math.hypot(from.x - other.x, from.y - other.y);
            const near = (pulled ? other.r : other.r * OPEN - most) + slot.r + 6;
            // and it dies out toward the page edge, where the last one has nowhere to go
            const edge = view.narrow ? 1 : clamp((dx > 0 ? view.w - 24 - slot.r - slot.x : slot.x - slot.r - 8) / Math.max(1, Math.abs(dx)) / 0.7, 0, 1);
            const push = Math.max(pulled ? 0 : other.r * OPEN + slot.r + 5 - d, most * edge * Math.exp(-Math.max(0, d - near) / (most * 7)));
            tx[i] += (dx / d) * push;
            ty[i] += (dy / d) * push;
            tx[i] = clamp(tx[i], slot.r + 8, view.w - slot.r - (view.narrow ? 8 : 24));
            if (slot.y - shift > ceilingY + slot.r - 8) ty[i] = Math.max(ty[i], ceilingY + slot.r); // not up into the heading
          }
        }
        if (i === pointer.pulling) {
          tx[i] = pointer.x;
          ty[i] = pointer.y;
        }
      } else {
        tx[i] = hx * m.z + m.x;
        ty[i] = -hy * m.z + m.y - 12;
        tr[i] = view.narrow ? 0 : i === ME ? 2.6 : 1.15;
        inkWant = 1;
        faceWant = 0;
        veilWant = 0.35;
      }
    }
    if (inkWant !== inkTo[i]) {
      inkTo[i] = inkWant;
      const source = state.attention >= 0 ? state.attention : state.hover >= 0 ? state.hover : -1;
      if (inkFrom[i] > 8 || source < 0) inkAt[i] = source >= 0 && source !== i ? Math.atan2(y[source] - y[i], x[source] - x[i]) : inkGate(i, m);
      inkFrom[i] = 0;
    }
    photoTo[i] = faceWant;
    colourTo[i] = colourWant;
    veilTo[i] = veilWant;
  }
  state.dilute = dilute;
}

function move(dt) {
  const still = calm ? 4 : 1;
  const busy = state.mode === 'tree' ? 1.25 : 1;
  // the way into a bucket is long: they set off gently and are caught at the end
  const aloft = state.mode === 'bucket' && state.flight ? clamp((clock - state.laid) / (state.flight + 0.3), 0, 1) : 1;
  const catching = 0.26 + 0.74 * aloft * aloft;
  for (let i = 0; i <= N; i += 1) {
    // whoever the last page was about gives way slowly, and is seen shrinking into a bud of the next one
    const yielding = i === state.left && clock - state.laid < 1.2 ? 0.36 : 1;
    const k = (i === pointer.pulling ? 420 : 135 * stiff[i] * busy * catching * yielding) * still;
    const c = 2 * Math.sqrt(k) * (calm ? 1 : i === pointer.pulling ? 0.8 : 0.74);
    vx[i] += ((tx[i] - x[i]) * k - vx[i] * c) * dt;
    vy[i] += ((ty[i] - y[i]) * k - vy[i] * c) * dt;
    vr[i] += ((tr[i] - r[i]) * k * 1.1 - vr[i] * c) * dt;
    x[i] += vx[i] * dt;
    y[i] += vy[i] * dt;
    r[i] = Math.max(0, r[i] + vr[i] * dt);
    const pace = inkTo[i] > ink[i] ? 3.4 : 2.6;
    ink[i] = inkTo[i] > ink[i] ? Math.min(inkTo[i], ink[i] + dt * pace) : Math.max(inkTo[i], ink[i] - dt * pace);
    const soft = 1 - Math.exp(-dt * 9);
    photo[i] += (photoTo[i] * loaded[i] - photo[i]) * soft;
    colour[i] += (colourTo[i] - colour[i]) * soft;
    veil[i] += (veilTo[i] - veil[i]) * soft;
    const fill = state.mode === 'bucket' && slots.has(i) ? (i === state.hover && i !== pointer.pulling ? 0.37 : twoLines.has(i) ? 0.48 : 0.58) : state.mode === 'person' && i === state.person ? 0.93 : 0.85;
    crop[i] += (fill - crop[i]) * soft;
  }
}

/* ---------- drawing ---------- */
const row = new Float32Array(20);
const TURN = Math.PI * 2;
/** For every body, how the liquid settles between one neck and the next around its rim. */
function shareRims(list) {
  const rims = new Map();
  for (const neck of list) {
    if (neck.open > 0) continue;
    const angle = Math.atan2(neck.by - neck.ay, neck.bx - neck.ax);
    for (const [i, turn, R, end] of [[neck.a, angle, neck.ar, 0], [neck.b, angle + Math.PI, neck.br, 1]]) {
      if (!rims.has(i)) rims.set(i, []);
      rims.get(i).push({ neck, end, R, turn: ((turn % TURN) + TURN) % TURN, half: 0, k: Math.min(neck.fillet, R * 0.55, Math.max(0.5, neck.gap) * 0.7 + 1), gap: neck.gap });
    }
  }
  for (const rim of rims.values()) rim.sort((p, q) => p.turn - q.turn);
  const between = (one, next) => (((next.turn - one.turn + TURN) % TURN) || TURN) / 2;
  for (const rim of rims.values()) { // a neck is never so wide that no curve fits between it and the next
    if (rim.length > 1) rim.forEach((one, n) => { one.neck.thick = Math.max(0.6, Math.min(one.neck.thick, one.R * Math.sin(Math.min(between(one, rim[(n + 1) % rim.length]), between(rim.at(n - 1), one), 1.57)) * 0.62)); });
  }
  for (const rim of rims.values()) {
    if (rim.length < 2) continue;
    for (const one of rim) one.half = Math.min(one.neck.thick, one.R * 0.48);
    rim.forEach((one, n) => {
      const next = rim[(n + 1) % rim.length];
      const half = between(one, next);
      if (half > 1.4) return;
      const sin = Math.sin(half);
      // the lower of the two, so both curves can reach it
      const stand = Math.min(...[one, next].map((s) => (s.half + s.k) / sin - s.k));
      const most = one.R + clamp(Math.min(one.gap, next.gap) * 0.5, 0, 16);
      const out = clamp(stand, one.R, most);
      one.neck.ends[one.end][0] = [out, half]; // on the side where the angle grows
      next.neck.ends[next.end][1] = [out, half];
    });
  }
}
/** Where ink is pulled long it also leaves threads: from the shoulder of one neck to the next body, slack, each hanging its own way. */
function drawWebs(list) {
  const d = view.dpr;
  const byTurn = [...list].filter((neck) => neck.open <= 0 && neck.gap > 26).sort((p, q) => Math.atan2(p.by - p.ay, p.bx - p.ax) - Math.atan2(q.by - q.ay, q.bx - q.ax));
  byTurn.forEach((neck, n) => {
    const next = byTurn[(n + 1) % byTurn.length];
    for (let k = 0; k < 3; k += 1) {
      const seed = hash(neck.b, 20 + k);
      const other = k === 2 ? next : neck;
      const turn = Math.atan2(neck.by - neck.ay, neck.bx - neck.ax);
      const apart = Math.atan2(Math.sin(Math.atan2(next.by - next.ay, next.bx - next.ax) - turn), Math.cos(Math.atan2(next.by - next.ay, next.bx - next.ax) - turn));
      if (k === 2 && (apart < 0.1 || apart > 0.62 || seed < 0.35)) continue;
      if (k < 2 && seed < (gooey() ? 0.7 : 0.48)) continue;
      // k 0 and 1 run beside their own neck, k 2 crosses to the next one
      const side = k ? 1 : -1;
      const from = k === 2 ? 0.45 + seed * 0.25 : 0;
      const start = turn + side * (0.09 + seed * 0.13);
      const hang = neck.bow * 4 * from * (1 - from); // the neck it starts from hangs too
      if (k === 2 && gooey() && !neck.neck.line) continue;
      const p = k === 2 && gooey() ? neck.neck.line[Math.round(from * 8)] : k === 2 ? [mix(neck.ax + Math.cos(turn) * neck.ar, neck.bx - Math.cos(turn) * neck.br, from) - Math.sin(turn) * hang, mix(neck.ay + Math.sin(turn) * neck.ar, neck.by - Math.sin(turn) * neck.br, from) + Math.cos(turn) * hang]
        : [neck.ax + Math.cos(start) * neck.ar * 0.98, neck.ay + Math.sin(start) * neck.ar * 0.98];
      const toward = Math.atan2(p[1] - other.by, p[0] - other.bx) + side * (k === 2 ? 0 : 0.35 + seed * 0.4);
      const q = [other.bx + Math.cos(toward) * other.br * 0.97, other.by + Math.sin(toward) * other.br * 0.97];
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (k === 2 && gooey() && Math.hypot(slots.get(neck.b).x - slots.get(next.b).x, slots.get(neck.b).y - slots.get(next.b).y) > slots.get(state.person).r * 0.8) continue; // only between real neighbours, judged by their places so it never blinks
      const slack = long * (0.06 + seed * 0.2) + Math.sin(clock * (0.7 + seed) + seed * 9) * (calm ? 0 : 1.6);
      let before = null;
      const line = [];
      for (let i = 0; i <= 12; i += 1) {
        const t = i / 12;
        const arch = 4 * t * (1 - t);
        const at = [mix(p[0], q[0], t), mix(p[1], q[1], t) + arch * slack, 0.55 + (k === 2 ? 1.5 : 4.2) * Math.exp(-t * long / 9) + 3 * Math.exp(-(1 - t) * long / 7)];
        if (gooey()) {
          line.push(at);
          if (i === 12) layRope(line, (u) => fine() * (0.7 + seed * 0.9 + (k === 2 ? 1.2 : 2.4) * Math.exp(-u * long / 8) + 1.9 * Math.exp(-(1 - u) * long / 6) + (0.8 + 1.5 * seed) * hump(u, 0.3 + 0.4 * seed, 5 / long)), { tipB: 0, cut: 12 });
        } else if (before) {
          strand.set([before[0] * d, before[1] * d, before[2] * d, -1, at[0] * d, at[1] * d, at[2] * d, 1, 0, 0, 0, 0]);
          liquid.push(liquid.necks, strand);
        }
        before = at;
      }
    }
  });
}
function drawNeck({ ax, ay, ar, ia, bx, by, br, ib, thick, fillet, open, beads, ends, bow }) {
  const d = view.dpr;
  const flip = ib > ia;
  const shared = state.mode !== 'person' && (state.attention >= 0 || (state.overRealm ?? -1) >= 0);
  const front = clamp(shared ? Math.min(ia, ib) : (ia + ib) / 2, 0, 0.999);
  const wet = Math.max(ia, ib) > 0.01 ? 1 : 0;
  const lane = flip ? ((beads & 1) << 1) | (beads >> 1) : beads;
  if (flip) row.set([bx * d, by * d, br * d, wet, ax * d, ay * d, ar * d, -bow * d]);
  else row.set([ax * d, ay * d, ar * d, wet, bx * d, by * d, br * d, bow * d]);
  row[8] = thick * d;
  row[9] = fillet * d;
  row[10] = open;
  row[11] = front + lane * 2;
  const [A, B] = flip ? [ends[1], ends[0]] : ends;
  const [ra, rb] = flip ? [br, ar] : [ar, br];
  // seen from b the angle grows the other way
  [[A[0], ra], [A[1], ra], [B[1], rb], [B[0], rb]].forEach(([side, r0], n) => {
    row[12 + n] = (side ? side[0] : r0) * d;
    row[16 + n] = side ? side[1] : 3;
  });
  liquid.push(liquid.necks, row);
}

function drawNode(i, px, py, pr, options = {}) {
  const d = view.dpr;
  const bare = gooey() && !options.flat && slots.has(i); // its rim is part of the liquid, so only the photo is left to draw
  if (bare) pr *= crop[i];
  const speed = bare ? 0 : Math.hypot(vx[i], vy[i]);
  const bend = options.flat || speed < 60 ? 0 : Math.min(0.08, (speed - 60) / 5200);
  row[0] = px * d; row[1] = py * d; row[2] = pr * d; row[3] = i;
  row[4] = options.ink ?? ink[i]; row[5] = inkAt[i]; row[6] = colour[i]; row[7] = options.flat ? 0 : photo[i];
  row[8] = bend ? (vx[i] / speed) * bend : 0; row[9] = bend ? (vy[i] / speed) * bend : 0;
  row[10] = options.veil ?? veil[i];
  row[11] = bare ? 1 : crop[i];
  row[12] = options.flat ? 0 : swallowed(i);
  row[13] = hash(i, 50) * 6.28;
  liquid.push(options.batch ?? liquid.nodes, row);
}

function flowNecks(dt) {
  const tree = state.mode === 'tree';
  const zoom = tree ? Z / 0.6 : 1;
  const found = tree && state.matches;
  const drawn = [];
  for (const [key, neck] of necks) {
    const { a, b } = neck;
    if (neck.wood && !tree) { // the tree lets go of everybody at once
      necks.delete(key);
      continue;
    }
    let ax; let ay; let ar; let ia;
    if (neck.wood) {
      const [wx, wy, wr] = neck.wood;
      const [sx, sy] = sway(wx, wy);
      ax = (wx + sx) * Z + cam.x;
      ay = -(wy + sy) * Z + cam.y;
      ar = wr * Z;
      ia = state.woodInk;
    } else {
      ax = x[a]; ay = y[a]; ar = r[a]; ia = ink[a];
    }
    const gap = Math.hypot(x[b] - ax, y[b] - ay) - ar - r[b];
    const base = neck.wood ? people[b].r * 3 : 34;
    const limit = tree && !found ? Math.max(base * Z * 1.9, 30 * view.u * Math.max(1, cam.z / view.fit)) + (pointer.pulling >= 0 ? 30 : 0) + state.lens * 90 : state.mode === 'bucket' ? (pointer.pulling >= 0 ? 170 : 74) : 1e4;
    const alive = r[b] > 1.2 && (neck.wood || r[a] > 1.2) && !(tree && !found && bornScale(b) < 0.05);
    const joined = neck.want && alive && gap < limit;
    if (state.mode === 'person' && neck.want) {
      if (tears(neck, gap)) neck.open = Math.min(1, neck.open + dt * 7);
      else neck.open = clock - state.laid < 0.16 && gap > 60 ? 1 : clock - state.laid < 1 ? 0 : Math.max(0, neck.open - dt * 2.6); // everybody leaves the core already attached
    }
    else neck.open = clamp(neck.open + (joined ? -dt * 4.5 : dt * 6.5), 0, 1);
    if (!neck.want && neck.open >= 1) {
      necks.delete(key);
      continue;
    }
    if (neck.open >= 1 || gap < -Math.min(ar, r[b]) || (!neck.want && gap > 90)) continue;
    const force = clamp(neck.strength, 0.3, 4);
    const alone = state.mode === 'person';
    let thick = tree ? (1 + force * 0.5) * zoom : state.mode === 'bucket' ? 1.6 + 26 * (neck.rank ?? 0.4) ** 2.4 : 3.4 + force * 2.4;
    if (tree && neck.carry) thick = (1.3 + 1.25 * Math.sqrt(neck.carry)) * Z;
    if (found) thick = 1.4 + force * 1.2;
    const stretch = clamp(gap / (tree ? 46 * zoom : alone ? 150 : 90), 0, 1);
    thick = Math.max(0.55, Math.min(thick * (alone ? 2.2 - stretch * 1.5 : 1.25 - stretch * 0.6), Math.min(neck.wood ? 99 : ar, r[b]) * (neck.carry > 6 ? 0.86 : alone ? 0.72 : 0.62)));
    const fillet = Math.min(found ? 15 : tree ? 8.5 * zoom : alone ? 34 : 14, Math.max(2, r[b] * (alone ? 1.1 : 0.8)));
    let beads = 0;
    if (neck.follows && (state.hover === a || state.hover === b)) beads = neck.follows.a === a ? neck.follows.follows : ((neck.follows.follows & 1) << 1) | (neck.follows.follows >> 1);
    if (calm || alone) beads = 0;
    // no two necks run quite straight, and long ones bow more
    // around one person they hang: slack ones more than tight ones
    const level = (x[b] - ax) / (Math.hypot(x[b] - ax, y[b] - ay) || 1);
    const bow = Math.max(0, gap) * (!alone ? (hash(b, 11) - 0.5) * (tree ? 0.62 : 0.3) : level * (0.07 + 0.2 * hash(b, 12)) + (hash(b, 11) - 0.5) * 0.16);
    drawn.push({ neck, bow, a, b, ax, ay, ar, ia, bx: x[b], by: y[b], br: r[b], ib: ink[b], thick, fillet, gap, open: smooth(neck.open), beads: neck.open > 0 ? 0 : beads, ends: [[], []] });
  }
  if (!tree) shareRims(drawn);
  if (gooey()) {
    for (const i of slots.keys()) if (r[i] > 1.2) layRim(x[i], y[i], r[i], r[i] * (1 - crop[i]) + 0.8);
    for (const one of drawn) hangNeck(one, dt);
    drawHands();
  } else drawn.forEach(drawNeck);
  if (state.mode === 'person') drawWebs(drawn);
  drawStrings();
  drawFeelers();
  drawVeins();
  for (let n = leaving.length - 1; n >= 0; n -= 1) {
    const { from, out } = leaving[n];
    leaving[n].left -= dt / 0.3;
    const { left } = leaving[n];
    if (left <= 0 || !tree) leaving.splice(n, 1);
    else for (const thread of out) if (r[thread.to] > 0.8) drawThread(from, thread, thread.out * smooth(left), clamp(0.6 + thread.strength * 0.36, 0.8, 2.4), Math.hypot(y[thread.to] - y[from], x[thread.to] - x[from]));
  }
  if (state.attention >= 0 && tree) {
    const a = state.attention;
    for (const thread of threads) {
      const b = thread.to;
      if (clock < thread.at || r[b] < 0.8 || bornScale(b) < 0.5) continue;
      const length = Math.hypot(x[b] - x[a], y[b] - y[a]);
      const progress = clamp((clock - thread.at) / (0.16 + length / 2600), 0, 1);
      if (progress >= 1) thread.done = true;
      thread.out = smooth(progress);
      if (thread.line) drawThread(a, thread, thread.out, clamp(0.6 + thread.strength * 0.36, 0.8, 2.4), length);
    }
  }
}

/* A strand of ink from one person to another: thick where it leaves, thin in the middle, and it leans toward the trunk like a branch. */
const PARTS = 24;
const strand = new Float32Array(12);
function threadPath(a, thread, xs = x, ys = y) {
  const b = thread.to;
  const { leave = 0, way } = thread;
  const ax = xs[a]; const ay = ys[a]; const bx = xs[b]; const by = ys[b];
  if (way) { // routed between the faces; its ends follow the two people wherever they float
    const from = way[0];
    const to = way.at(-1);
    return (t) => {
      const at = clamp(t, 0, 1) * (way.length - 1);
      const n = Math.min(way.length - 2, Math.floor(at));
      const u = at - n;
      const [o, p, q, s] = [way[Math.max(0, n - 1)], way[n], way[n + 1], way[Math.min(way.length - 1, n + 2)]];
      const on = (axis) => p[axis] + 0.5 * u * (q[axis] - o[axis] + u * (2 * o[axis] - 5 * p[axis] + 4 * q[axis] - s[axis] + u * (3 * (p[axis] - q[axis]) + s[axis] - o[axis])));
      return [on(0) + mix(ax - from[0], bx - to[0], t), on(1) + mix(ay - from[1], by - to[1], t)];
    };
  }
  const length = Math.hypot(bx - ax, by - ay);
  const lean = clamp(length / 900, 0.05, 0.42) * (thread.lean ?? 1);
  const out = r[a] + Math.min(length * 0.32, 190);
  const qx = mix(bx, mix((ax + bx) / 2, cam.x, lean), 0.62);
  const qy = mix(by, mix((ay + by) / 2, cam.y - 300 * Z, lean), 0.62);
  const px = ax + Math.cos(leave) * out;
  const py = ay + Math.sin(leave) * out;
  return (t) => {
    const u = 1 - t;
    const [k0, k1, k2, k3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [k0 * ax + k1 * px + k2 * qx + k3 * bx, k0 * ay + k1 * py + k2 * qy + k3 * by];
  };
}
/** The ties of one person in a bucket run through the clear paper between faces and names: the cheapest way over a grid, drawn tight and smooth. */
const STEP = 9;
function routeTies(a, wanted) {
  const top = ceilingY - 6;
  const cols = Math.ceil(view.w / STEP);
  const rows = Math.ceil((view.h + 40 - top) / STEP);
  const cost = new Float32Array(cols * rows).fill(1);
  const col = (px) => clamp(Math.round(px / STEP), 0, cols - 1);
  const line = (py) => clamp(Math.round((py - top) / STEP), 0, rows - 1);
  const blocks = []; // a face, and the name under it, as two circles and a bar
  for (const i of slots.keys()) {
    if (i === a || ty[i] < top - 80 || ty[i] > view.h + 120) continue;
    if (threads.some((thread) => thread.to === i && !thread.dry)) { // ink on ink would read as one more tie, so it stays clear of the whole body
      blocks.push({ i, x: tx[i], y: ty[i], r: tr[i] + 12 });
      continue;
    }
    blocks.push({ i, x: tx[i], y: ty[i] - tr[i] * 0.16, r: tr[i] * 0.6 + 7 });
    const wide = ((labels.get(i)?.w ?? tr[i]) / 2) - 6;
    for (const side of [-1, 0, 1]) blocks.push({ i, x: tx[i] + side * wide, y: ty[i] + tr[i] * 0.58, r: twoLines.has(i) ? 26 : 18 });
  }
  for (const block of blocks) {
    for (let n = line(block.y - block.r); n <= line(block.y + block.r); n += 1) {
      for (let m = col(block.x - block.r); m <= col(block.x + block.r); m += 1) {
        if (Math.hypot(m * STEP - block.x, n * STEP + top - block.y) < block.r) cost[n * cols + m] = 16;
      }
    }
  }
  // steps cost whole tenths, so the cells to visit next lie in a ring of buckets, one per tenth, and nothing has to be sorted
  const far = new Int32Array(cols * rows).fill(1e9);
  const back = new Int32Array(cols * rows).fill(-1);
  const RING_OF = 256; // more than the dearest step, 16 cells' worth on a diagonal
  const waiting = Array.from({ length: RING_OF }, () => []);
  const start = line(ty[a]) * cols + col(tx[a]);
  far[start] = 0;
  waiting[0].push(start);
  for (let d = 0, left = 1; left > 0; d += 1) {
    const cells = waiting[d % RING_OF];
    while (cells.length) {
      const at = cells.pop();
      left -= 1;
      if (far[at] !== d) continue;
      const m = at % cols;
      const n = (at - m) / cols;
      for (let v = -1; v <= 1; v += 1) {
        for (let u = -1; u <= 1; u += 1) {
          if ((!u && !v) || m + u < 0 || m + u >= cols || n + v < 0 || n + v >= rows) continue;
          const next = at + u + v * cols;
          const total = d + cost[next] * (u && v ? 14 : 10);
          if (total < far[next]) { far[next] = total; back[next] = at; waiting[total % RING_OF].push(next); left += 1; }
        }
      }
    }
  }
  for (const thread of wanted) {
    const b = thread.to;
    // whoever it goes to is no obstacle to it, so it comes in from the free cell around them that is nearest by the way it came
    const steps = [];
    const rim = tr[b] + 12;
    let gate = line(ty[b]) * cols + col(tx[b]);
    let least = far[gate];
    for (let n = line(ty[b] - rim - STEP * 2); n <= line(ty[b] + rim + STEP * 2); n += 1) {
      for (let m = col(tx[b] - rim - STEP * 2); m <= col(tx[b] + rim + STEP * 2); m += 1) {
        const at = n * cols + m;
        const total = far[at] + (Math.hypot(m * STEP - tx[b], n * STEP + top - ty[b]) / STEP) * 10;
        if (cost[at] === 1 && total < least) { least = total; gate = at; }
      }
    }
    if (gate !== line(ty[b]) * cols + col(tx[b])) steps.push([tx[b], ty[b]]);
    for (let at = gate; at >= 0; at = back[at]) steps.unshift([(at % cols) * STEP, Math.floor(at / cols) * STEP + top]);
    if (steps.length < 2) steps.unshift([tx[a], ty[a]]);
    steps[0] = [tx[a], ty[a]];
    steps[steps.length - 1] = [tx[b], ty[b]];
    const COUNT = 28;
    const way = Array.from({ length: COUNT + 1 }, (_, n) => [...steps[Math.round((n / COUNT) * (steps.length - 1))]]);
    // pulled tight like a string, but held off the faces and names it passes
    const [left, right, high, low] = [0, 0, 1, 1].map((axis, n) => (n % 2 ? Math.max(...way.map((p) => p[axis])) + 40 : Math.min(...way.map((p) => p[axis])) - 40));
    const beside = blocks.filter((block) => block.i !== b && block.x + block.r > left && block.x - block.r < right && block.y + block.r > high && block.y - block.r < low);
    for (let round = 0; round < 90; round += 1) {
      for (let n = 1; n < COUNT; n += 1) {
        const p = way[n];
        for (const axis of [0, 1]) p[axis] += ((way[n - 1][axis] + way[n + 1][axis]) / 2 - p[axis]) * 0.45;
        if (round > 86) continue; // and smooth at the end
        for (const block of beside) {
          const dx = p[0] - block.x;
          const dy = p[1] - block.y;
          const near = dx * dx + dy * dy;
          if (near < block.r * block.r && near > 0.0001) {
            const d = Math.sqrt(near); p[0] += (dx / d) * (block.r - d); p[1] += (dy / d) * (block.r - d); }
        }
      }
    }
    // rounded once more, whole: a strand of ink has no corners
    for (let round = 0; round < 7; round += 1) {
      const was = way.map((p) => [...p]);
      for (let n = 1; n < COUNT; n += 1) for (const axis of [0, 1]) way[n][axis] = (was[n - 1][axis] + 2 * was[n][axis] + was[n + 1][axis]) / 4;
    }
    thread.way = way;
  }
}
/** On the tree a tie leans toward the trunk; how far is up to it, as long as it covers few faces. */
function leanClear(a, thread, seen) {
  let least = 1e9;
  for (const lean of [1, 1.6, 0.4, 2.2, -0.2]) {
    const at = threadPath(a, { ...thread, lean }, tx, ty);
    let cost = Math.abs(lean - 1) * 1.4;
    for (let n = 3; n < 24; n += 1) {
      const [px, py] = at(n / 24);
      for (const i of seen) if (i !== a && i !== thread.to && Math.hypot(px - tx[i], py - ty[i]) < tr[i] + 5) cost += 1;
    }
    if (cost < least) { least = cost; thread.lean = lean; }
  }
}
function drawThread(a, thread, reach, thick, length) {
  const d = view.dpr;
  const b = thread.to;
  const at = threadPath(a, thread);
  // Where it meets a body it turns into the rim with a round fillet. Circles along the strand whose outline is that fillet
  // have this radius at a distance `near` from the rim, inside the body too.
  const girth = ([px, py]) => {
    let wide = 0;
    for (const end of [a, b]) {
      const near = Math.hypot(px - x[end], py - y[end]) - r[end];
      const slim = state.mode === 'tree' ? thick * (0.5 + 1.5 * Math.exp(-Math.max(near, 0) / 42)) : thick * (0.62 + 1.9 * Math.exp(-Math.max(near, 0) / 70));
      const fillet = Math.min(r[end] * 0.5, (state.mode === 'tree' ? 5 : 16) + thick * 3);
      wide = Math.max(wide, near < fillet ? Math.min(Math.hypot(fillet - near, slim + fillet) - fillet, r[end] * 0.6) : slim);
    }
    return wide;
  };
  // the pieces lie between the two bodies, short ones near both ends, where the girth changes
  const first = Math.min(0.4, (r[a] * 0.6) / length);
  const end = Math.max(0.6, 1 - (r[b] * 0.6) / length);
  const spread = (n) => first + (end - first) * (n / PARTS - Math.sin((n / PARTS) * Math.PI * 2) * 0.12) * reach;
  let from = at(first);
  let was = girth(from);
  for (let n = 1; n <= PARTS; n += 1) {
    const to = at(spread(n));
    const now = n === PARTS && reach < 1 ? thick * 2 : girth(to);
    strand.set([from[0] * d, from[1] * d, was * d, -1, to[0] * d, to[1] * d, now * d, 1, 0, 0, 0, 0]);
    liquid.push(liquid.threads, strand);
    from = to;
    was = now;
  }
}

function draw(dt) {
  liquid.nodes.count = 0;
  liquid.necks.count = 0;
  liquid.threads.count = 0;
  liquid.tops.count = 0;
  if (liquid.goo) liquid.goo.batch.count = 0;
  riseSap(dt);
  drawSap(false);
  flowNecks(dt);
  drawSap(true);
  const m = mini();
  const lift = state.mode === 'person' ? state.person : state.hover >= 0 ? state.hover : state.attention;
  const front = state.mode === 'tree' ? state.matches : slots;
  const tied = new Set(state.attention >= 0 && state.mode === 'tree' ?threads.map((thread) => thread.to) : []);
  for (let i = 0; i <= N; i += 1) if (i !== lift && r[i] > 0.25 && !front?.has(i) && !tied.has(i)) drawNode(i, x[i], y[i], r[i]);
  if (front) for (const i of front.keys()) if (i !== lift && r[i] > 0.25 && !tied.has(i)) drawNode(i, x[i], y[i], r[i]);
  for (const i of tied) if (i !== lift && r[i] > 0.25) drawNode(i, x[i], y[i], r[i], { batch: liquid.tops });
  if (state.mode !== 'tree' && !view.narrow) {
    for (const [i, slot] of slots) {
      const [hx, hy] = home(i);
      const arrive = clamp(1 - Math.hypot(x[i] - slot.x, y[i] - slot.y + (state.mode === 'bucket' ? state.scroll : 0)) / 300, 0, 1);
      drawNode(i, hx * m.z + m.x, -hy * m.z + m.y - 12, (i === state.person ? 3.4 : 1.7) * arrive, { flat: true, ink: 1, veil: 1 });
    }
  }
  if (lift >= 0 && r[lift] > 0.25) drawNode(lift, x[lift], y[lift], r[lift], { batch: state.mode === 'bucket' ? liquid.nodes : liquid.tops });
  liquid.draw({
    full, beats, poke: [poke.x, poke.y, poke.push, poke.reach],
    look: { melt: melting(), time: calm ? 0 : clock, dpr: view.dpr, claws: gooey() && hands.size > 0, over: state.mode === 'bucket' },
    round: state.mode === 'tree' && !state.matches ? 0 : 1,
    drawn: state.mode === 'person' ? 1 : 0,
    solid: state.mode === 'tree' ? 0 : 1,
    time: clock, sway: calm ? 0 : clock, grow: growth(), thin: state.thin, inkWood: state.woodInk, rise: state.sprout < 1 ? state.sprout * 420 - 20 : 1e5,
    cam: { x: cam.x * view.dpr, y: cam.y * view.dpr, z: Z * view.dpr },
    small: state.mode === 'tree' || view.narrow || state.thin < 2 ? null : { x: m.x * view.dpr, y: (m.y - 12) * view.dpr, z: m.z * view.dpr, thin: (1 - state.thin / 26) * 9 - 1.5 },
  });
}

/* Sap runs from the roots to the bough tips. Point at a bucket and its strand fills with ink from the ground up. */
const rise = new Float32Array(realms.length);
const full = new Float32Array(9); // how far each bucket's tendons have filled
const beats = new Float32Array(9).fill(-9); // where the drop of sap is in them
const sapBeat = (k) => (clock * 0.13 + hash(k, 9)) % 1.6;
function riseSap(dt) {
  const over = state.overRealm ?? -1;
  for (let k = 0; k < rise.length; k += 1) {
    rise[k] = clamp(rise[k] + (k === over ? dt * 1.9 : -dt * 3.2), 0, 1);
    full[k] = smooth(rise[k]) * 1.02;
    beats[k] = state.woodInk > 0.99 && !calm && state.mode === 'tree' ? sapBeat(k) : -9;
  }
}
function drawSap(filled) {
  if (state.thin > 3) return;
  const d = view.dpr * Z;
  const grown = growth() - 0.06;
  const ox = cam.x * view.dpr;
  const oy = cam.y * view.dpr;
  for (const sap of plan.sap) {
    const till = full[sap.realm];
    if (filled ? !till : !sap.main) continue;
    const beat = sapBeat(sap.realm);
    let before = null;
    for (const [wx, wy, wr, age] of sap.points) {
      if (age > grown) break;
      const [sx, sy] = sway(wx, wy);
      const at = [(wx + sx) * d + ox, -(wy + sy) * d + oy, wr * d, age];
      if (before) {
        if (filled) {
          if (age > till) break;
          strand.set([before[0], before[1], before[2], -1, at[0], at[1], at[2], 1]);
          liquid.push(liquid.necks, strand);
        } else if (state.woodInk > 0.99 && !calm) {
          // a drop travels up inside the strand and swells it as it passes
          const drop = (a) => Math.exp(-(((a - beat) / 0.035) ** 2)) * Math.min(2.6 * d, wr * d * 0.5);
          if (drop(age) > 0.25) {
            strand.set([before[0], before[1], before[2] + drop(before[3]), -1, at[0], at[1], at[2] + drop(age), 1]);
            liquid.push(liquid.necks, strand);
          }
        }
      }
      before = at;
    }
  }
}

/* ---------- names ---------- */
const labels = new Map();
let roomy = null;
/** The people whose name fits under them without touching a face or another name. A name already showing goes first, so they don't flicker. */
function withRoom(seen) {
  const near = [];
  for (let i = 0; i < N; i += 1) if (r[i] > 5 && seen(i, 80)) near.push(i);
  near.sort((a, b) => r[b] + (labels.has(b) ? 9 : 0) - r[a] - (labels.has(a) ? 9 : 0));
  const boxes = [];
  const out = [];
  for (const i of near) {
    if (r[i] < 13 || out.length >= 70) continue;
    const half = (labels.get(i)?.w ?? Math.min(150, people[i].name.length * 7)) / 2 + 2;
    const top = y[i] + r[i] + 7;
    const clear = !near.some((j) => j !== i && Math.hypot(Math.max(Math.abs(x[j] - x[i]) - half, 0), Math.max(top - y[j], y[j] - top - 15, 0)) < r[j] * 0.92)
      && !boxes.some((box) => Math.abs(box.x - x[i]) < box.half + half + 4 && Math.abs(box.top - top) < 17);
    if (!clear) continue;
    boxes.push({ x: x[i], half, top });
    out.push(i);
  }
  return out;
}
function wantLabels() {
  const want = new Map();
  const seen = (i, pad = 40) => x[i] > -pad && x[i] < view.w + pad && y[i] > 40 && y[i] < view.h + pad;
  if (state.mode === 'tree') {
    if (state.matches) {
      if (state.matches.size <= 16) for (const i of state.matches) if (seen(i)) want.set(i, i === state.best ? 'big' : '');
    } else if (cam.z / view.fit > 1.9) {
      if (state.beats % 6 === 0 || !roomy) roomy = withRoom(seen);
      for (const i of roomy) if (seen(i, 0)) want.set(i, '');
    } else roomy = null;
    // among search results there is no quiet place for a line of text: it goes under the field
    if (state.hover >= 0) want.set(state.hover, state.matches && !view.narrow ? 'big' : 'plate');
  } else if (state.mode === 'bucket') {
    for (const i of slots.keys()) if (seen(i) && r[i] > 18) want.set(i, i === state.hover && i !== pointer.pulling ? 'in open' : 'in');
  } else if (state.hover >= 0 && state.hover !== state.person) want.set(state.hover, 'plate');
  return want;
}

function short(p) {
  const text = (p.about ?? p.bio ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 92 ? `${text.slice(0, 90).replace(/\s+\S*$/, '')}…` : text;
}

const OPEN = 1.68; // how far a body in a bucket opens to tell who it is
const twoLines = new Set(); // people whose name takes two lines inside their body, so their photo is a little smaller
/** Which side of someone has the fewest arms crossing it: their name goes there. */
/** Where a name may sit around a person: straight below first, then the other sides, the corners, and a step further out. */
const SEATS = [0, 18, 40, 66].flatMap((out, ring) => [
  [0, 1, 0], [0, -1, 0.3], [1, 0, 0.6], [-1, 0, 0.6], [1, -1, 0.7], [-1, -1, 0.7], [1, 1, 0.7], [-1, 1, 0.7],
].map(([ux, uy, cost]) => ({ ux, uy, out, cost: cost + ring * 0.8 })));

function seatBox({ ux, uy, out }, reach, w, h) {
  const far = (reach + out) * (ux && uy ? 0.74 : 1);
  return [ux * (far + (uy ? 0 : 4) + w / 2) - w / 2, uy * (far + h / 2) - h / 2];
}

/** How far right a label may go: beside an open person the words start there. */
const pageEnd = () => (state.mode === 'person' && !view.narrow ? $('person').offsetLeft - 16 : view.w - 6);
function quietSide(i, w, h) {
  const px = tx[i];
  const py = ty[i];
  const reach = Math.max(tr[i], 20) + 6;
  const others = state.mode === 'person' ? satellites : threads.map((thread) => thread.to);
  const paths = state.mode === 'person' ? [] : threads.filter((thread) => thread.line).map((thread) => {
    const at = threadPath(i, thread, tx, ty);
    return Array.from({ length: 24 }, (_, n) => at((n + 1) / 25));
  });
  let best = SEATS[0];
  let least = 1e9;
  for (const seat of SEATS) {
    const [ox, oy] = seatBox(seat, reach, w, h);
    const bx = px + ox;
    const by = py + oy;
    let cost = seat.cost;
    if (bx < 6 || bx + w > pageEnd() || by < 60 || by + h > view.h - 6) cost += 50;
    if (state.mode === 'person') {
      const core = slots.get(state.person);
      if (Math.hypot(clamp(core.x, bx, bx + w) - core.x, clamp(core.y, by, by + h) - core.y) < core.r) cost += 30;
    }
    const inside = (qx, qy, pad) => qx > bx - pad && qx < bx + w + pad && qy > by - pad && qy < by + h + pad;
    for (const j of others) if (j !== i && inside(tx[j], ty[j], tr[j])) cost += 3;
    for (const path of paths) if (path.some(([qx, qy]) => inside(qx, qy, 3))) cost += 2.2;
    if (state.mode === 'tree') for (let j = 0; j < N; j += 1) if (j !== i && photoTo[j] && tr[j] > 6 && inside(tx[j], ty[j], tr[j] * 0.7)) cost += 1.1;
    if (state.mode === 'tree' && !view.narrow) {
      for (const bough of boughs) if (bough.shown && bx < bough.px + bough.w + 6 && bough.px < bx + w + 6 && by < bough.py + bough.h && bough.py < by + h) cost += 3;
    }
    if (cost < least) { least = cost; best = seat; }
  }
  return best;
}

function nameThings() {
  const want = wantLabels();
  if (state.matches && !view.narrow) {
    const line = state.hover >= 0 && state.hover !== ME ? short(people[state.hover]) || people[state.hover].name : state.found;
    if ($('found').textContent !== line) $('found').textContent = line;
  }
  let plate = null;
  for (const [i, kind] of want) {
    let label = labels.get(i);
    if (label && label.kind !== kind) {
      label.el.remove();
      labels.delete(i);
      label = null;
    }
    if (!label) {
      const el = make('div', `name ${kind}${kind === 'plate' ? ' big' : ''}`);
      el.append(make('b', '', i === ME ? 'you' : people[i].name || people[i].user));
      if (kind === 'plate' && i !== ME) {
        const tie = state.mode === 'person' ? ties[state.person].find((row) => row.other === i) : null;
        el.append(make('span', '', tie ? `${people[state.person].name.split(/[\s|·•(]/)[0]} ${tieWords(tie, people[i])}`.replace(/^(\S+) (they|followed by)/, (_, who, rest) => (rest === 'they' ? 'they' : `followed by`)) : short(people[i])));
      }
      $('labels').append(el);
      const room = state.mode === 'bucket' ? slots.get(i).r : 0;
      if (/\p{Extended_Pictographic}/u.test(people[i]?.name ?? '')) el.classList.add('emoji');
      if (kind === 'in') {
        const b = el.firstChild;
        b.style.maxWidth = `${(room * 1.4).toFixed(0)}px`;
        // a person goes by their first name when the whole one doesn't fit; an organisation takes two lines
        const full = () => b.scrollWidth > b.clientWidth;
        const first = people[i].name.split(/[\s|·•(]/)[0];
        if (full() && !people[i].org && first.length > 1) b.textContent = first;
        if (full()) {
          el.classList.add('two');
          b.style.maxWidth = `${(room * 1.3).toFixed(0)}px`;
          twoLines.add(i);
        }
      }
      if (kind === 'in open') {
        el.append(make('span', '', short(people[i])));
        el.style.width = `${(room * OPEN * 1.36).toFixed(0)}px`;
      }
      label = { el, kind, w: el.offsetWidth, h: el.offsetHeight };
      if (kind === 'plate') label.side = quietSide(i, label.w, label.h);
      labels.set(i, label);
      settle(el.firstChild, kind === 'plate' ? 70 : 160);
      if (el.children[1]) settle(el.children[1], 110);
    }
    if (kind === 'plate' && state.attention === i && label.around !== threads) { // the threads are out: step aside if one crosses the name
      label.around = threads;
      label.side = quietSide(i, label.w, label.h);
    }
    const off = r[i] + (kind === 'plate' ? 6 : 7);
    let lx = x[i] - label.w / 2;
    let ly = y[i] + off;
    const inside = kind.startsWith('in');
    if (kind === 'in open') ly = y[i] + r[i] * 0.05;
    else if (inside) ly = y[i] + r[i] * (twoLines.has(i) ? 0.56 : 0.58) - label.h / 2;
    else if (label.side) {
      const [ox, oy] = seatBox(label.side, off, label.w, label.h);
      [lx, ly] = [x[i] + ox, y[i] + oy];
    }
    if (!inside) {
      const seat = lx;
      lx = clamp(lx, 6, pageEnd() - label.w);
      if (state.mode === 'person' && (Math.abs(lx - seat) > 4 || i === pointer.pulling)) { // no room beside it, or on the move: it sits on the far side from the middle, clear of the arms
        const over = y[i] < y[state.person] ? y[i] - off - label.h > 56 : y[i] + off + label.h > view.h - 8;
        ly = over ? y[i] - off - label.h : y[i] + off;
        lx = clamp(x[i] - label.w / 2, 6, pageEnd() - label.w);
      }
    }
    label.el.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px)`;
    if (inside) {
      label.el.classList.toggle('dark', ink[i] > 0.6);
      label.el.style.opacity = veil[i] < 0.98 ? veil[i].toFixed(2) : '';
    }
    label.el.dataset.side = ['left', '', 'right'][(label.side?.ux ?? 0) + 1];
    label.el.style.zIndex = kind === 'plate' ? 2 : 1;
    if (kind === 'plate' && state.mode === 'tree') plate = [lx, ly, lx + label.w, ly + label.h];
  }
  state.plate = plate;
  for (const [i, label] of labels) {
    if (want.has(i)) continue;
    label.el.remove();
    labels.delete(i);
  }
}

const boughs = realms.map((realm, k) => {
  const button = make('button');
  button.type = 'button';
  button.append(realm.name, make('i', '', realm.count));
  button.addEventListener('click', () => go({ mode: 'bucket', realm: k }));
  const over = (on) => () => {
    state.overRealm = on ? k : -1;
    quiet = 0;
    $('boughs').classList.toggle('hushed', on);
    button.classList.toggle('lit', on);
  };
  button.addEventListener('pointerenter', over(true));
  button.addEventListener('pointerleave', over(false));
  button.addEventListener('focus', over(true));
  button.addEventListener('blur', over(false));
  if (realm.count) $('boughs').append(button);
  // the name comes in along its bough from outside and stops just short of the first person it would touch
  const [cx, cy] = plan.crown;
  const own = people.filter((p) => !p.root && p.realms[0][0] === k);
  const mid = own.reduce((sum, p) => [sum[0] + p.x / own.length, sum[1] + p.y / own.length], [0, 0]);
  const long = Math.hypot(mid[0] - cx, mid[1] - cy + 60) || 1;
  const [dx, dy] = [(mid[0] - cx) / long, (mid[1] - cy + 60) / long];
  const half = [128 + realm.name.length * 4, 26];
  const touches = (at) => {
    const bx = cx + dx * at + dx * half[0];
    const by = cy + dy * at + dy * half[1];
    return people.some((p) => Math.abs(p.x - bx) < half[0] + p.r && Math.abs(p.y - by) < half[1] + p.r);
  };
  let far = 1500;
  while (far > 200 && !touches(far - 6)) far -= 6;
  const born = own.map((p) => p.born).sort((a, b) => a - b);
  return { button, realm, w: 0, dx, dy, wx: cx + dx * far, wy: cy + dy * far, from: born[Math.floor(born.length * 0.6)] ?? 0 };
});

function placeBoughs() {
  if (state.mode !== 'tree') return;
  for (const bough of boughs) {
    if (!bough.realm.count) continue;
    if (!bough.w) {
      bough.w = bough.button.offsetWidth;
      bough.h = bough.button.offsetHeight;
    }
    const { dx, dy } = bough;
    bough.px = clamp(bough.wx * Z + cam.x + dx * 14 - bough.w * (0.5 - dx * 0.5), 4, view.w - bough.w - 4);
    bough.py = -bough.wy * Z + cam.y - dy * 8 - bough.h * (0.5 + Math.max(0, dy) * 0.4);
  }
  // which name stands above which is settled on the still tree, or two of them would trade places as it sways
  const rows = boughs.filter((bough) => bough.w).sort((p, q) => q.py - p.py);
  rows.forEach((bough, n) => {
    for (const other of rows.slice(0, n)) {
      if (bough.px < other.px + other.w && other.px < bough.px + bough.w) bough.py = Math.min(bough.py, other.py - 32 * view.u);
    }
  });
  for (const bough of rows) {
    const [sx, sy] = sway(bough.wx, bough.wy);
    bough.px += sx * Z;
    bough.py -= sy * Z;
    const visible = !state.matches && state.grown > bough.from; // a bucket gets its name once most of its people hang there
    bough.button.style.transform = view.narrow ? '' : `translate(${bough.px.toFixed(1)}px, ${bough.py.toFixed(1)}px)`; // on a phone they are a list under the tree
    if (bough.shown !== visible) {
      bough.shown = visible;
      bough.button.style.visibility = visible ? '' : 'hidden';
      if (visible && !calm) bough.button.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
    }
  }
}

/* ---------- rings ---------- */
const byBirth = [...people.keys()].sort((a, b) => people[a].born - people[b].born);
function drawCore() {
  const core = $('core');
  const w = core.clientWidth;
  const h = core.clientHeight;
  if (!w) return;
  const d = devicePixelRatio || 1;
  core.width = w * d;
  core.height = h * d;
  const c = core.getContext('2d');
  c.scale(d, d);
  const at = state.grown;
  const step = w / N;
  byBirth.forEach((i, n) => {
    const tall = 3 + 15 * Math.sqrt(people[i].degree / topDegree);
    c.fillStyle = n < at ? '#0b0b0c' : '#d6d6d2';
    c.fillRect(n * step, h / 2 - tall / 2, Math.max(step * 0.62, 0.5), tall);
  });
  const px = clamp(at * step, 7, w - 7);
  c.fillStyle = '#fcfcfb';
  c.beginPath();
  c.arc(px, h / 2, 10, 0, 7);
  c.fill();
  c.fillStyle = '#0b0b0c';
  c.beginPath();
  c.arc(px, h / 2, 7, 0, 7);
  c.fill();
  core.at = at;
}
let whenText = '';
function sayWhen() {
  const at = Math.round(state.grown);
  let html = `<b>${plain.format(N)}</b> people, first follow on the left`;
  if (at < N) {
    const from = Math.max(0, at - 60);
    const tally = new Map();
    for (const i of byBirth.slice(from, at)) tally.set(people[i].realms[0][0], (tally.get(people[i].realms[0][0]) ?? 0) + 1);
    const [first, second] = [...tally].sort((a, b) => b[1] - a[1]).map(([k]) => realms[k].name);
    html = `<b>${plain.format(at)}</b> ${at === 1 ? 'person' : 'people'} in${first ? `. Lately ${first}` : ''}${second ? ` and ${second}` : ''}`;
  }
  if (html !== whenText) {
    whenText = html;
    $('when').innerHTML = html;
  }
}
$('time').max = N;
$('time').value = N;
$('time').addEventListener('input', (event) => {
  finishOpening();
  state.growTo = Number(event.target.value);
  quiet = 0;
});

/* ---------- opening ---------- */
function open() {
  if (calm || location.hash.length > 1 || !liquid) return;
  Object.assign(opening, { on: true, t: 0, way: 1 });
  state.grown = 0;
  state.growTo = 0;
  state.sprout = 0;
  for (let i = 0; i <= N; i += 1) {
    x[i] = view.w / 2;
    y[i] = view.h * 0.62;
    r[i] = 0;
  }
  y[ME] = -60;
  r[ME] = 9;
  const z = view.fit * 2.7;
  Object.assign(cam, { z, x: view.w / 2, y: view.h * 0.74 });
}
function runOpening(dt) {
  opening.t += dt * opening.way;
  if (opening.way < 0) opening.t = Math.max(DROP, opening.t);
  // one drop falls, a stem pushes up out of it, then the people come: slowly, in a rush, slowly again
  state.sprout = smooth(clamp((opening.t - 0.62) / 1.1, 0, 1));
  const t = clamp((opening.t - 1.5) / 6.6, 0, 1);
  state.grown = N * smooth(t) ** 1.25;
  state.growTo = state.grown;
  const z = smooth(clamp((opening.t - 1.5) / 6.4, 0, 1));
  fitTree();
  const start = view.fit * 2.7;
  cam.z = start * (view.fit / start) ** z;
  const share = (start / cam.z - 1) / (start / view.fit - 1);
  cam.x = view.w / 2;
  cam.y = mix(view.h * 0.74, cam.ty, share);
  if (t >= 1 && opening.way > 0) {
    opening.on = false;
    state.grown = N;
    state.growTo = N;
    // the last one is in and the whole crown takes a breath
    for (let i = 0; i < N; i += 1) {
      const lift = clamp((cam.y - y[i]) / view.h, 0, 1);
      vx[i] += (x[i] - cam.x) * 0.55 * lift;
      vy[i] -= 150 * lift;
    }
  }
}
function finishOpening() {
  if (!opening.on) return;
  opening.on = false;
  drain.on = false;
  state.sprout = 1;
  state.growTo = N;
  fitTree();
}

/* ---------- hands ---------- */
function under(px, py) {
  let best = -1;
  let near = 1e9;
  for (let i = 0; i <= N; i += 1) {
    if (r[i] < 2.2 ||(state.mode !== 'tree' && !slots.has(i)) || (state.matches && !state.matches.has(i))) continue;
    if (i !== ME && bornScale(i) < 0.6) continue;
    const d = Math.hypot(x[i] - px, y[i] - py) - r[i];
    const held = state.mode === 'person' && i === state.hover ? 9 : 0; // the grip pulls them inward: that must not take them out from under the hand
    if (d < 5 + held && d - held < near) { near = d - held; best = i; }
  }
  return best;
}
/** Zooms about a point on screen; far enough out and the whole tree settles back into place. */
function zoomAt(px, py, by) {
  const z = clamp(cam.tz * by, view.fit * 0.92, view.fit * 7);
  if (z <= view.fit * 1.02) return fitTree();
  cam.held = true;
  cam.tx = px - ((px - cam.tx) * z) / cam.tz;
  cam.ty = py - ((py - cam.ty) * z) / cam.tz;
  cam.tz = z;
}
/** Frames the people closest to a tap, so the view never lands on bare paper. */
function comeClose(px, py) {
  const near = [...people.keys()].filter((i) => bornScale(i) > 0.6 && !people[i].root)
    .sort((a, b) => Math.hypot(x[a] - px, y[a] - py) - Math.hypot(x[b] - px, y[b] - py)).slice(0, 16);
  if (near.length < 2) return;
  const [xs, ys] = [near.map((i) => people[i].x), near.map((i) => people[i].y)];
  const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const top = 72;
  const z = clamp(Math.min((view.w * 0.72) / (right - left || 1), ((view.h - top) * 0.72) / (high - low || 1)), view.fit * 2, view.fit * 5);
  cam.held = true;
  cam.tz = z;
  cam.tx = view.w / 2 - ((left + right) / 2) * z;
  cam.ty = (view.h + top) / 2 + ((low + high) / 2) * z;
}
const fingers = new Map();
let pinch = null;
function pinched() {
  const [a, b] = [...fingers.values()];
  const now = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  if (pinch && state.mode === 'tree') {
    shift(now.x - pinch.x, now.y - pinch.y);
    zoomAt(now.x, now.y, now.d / pinch.d);
  }
  pinch = now;
  Object.assign(pointer, { x: now.x, y: now.y, moved: 99, pulling: -1, grab: -1 });
}
canvas.addEventListener('pointermove', (event) => {
  if (fingers.has(event.pointerId)) fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (fingers.size > 1) return pinched();
  const dx = event.clientX - pointer.x;
  const dy = event.clientY - pointer.y;
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.inside = event.pointerType !== 'touch' || pointer.down;
  quiet = 0;
  if (!pointer.down || drain.on) return;
  pointer.moved +=Math.abs(dx) + Math.abs(dy);
  if (pointer.moved < 6) return;
  if (pointer.grab >= 0 && pointer.grab !== ME && event.pointerType !== 'touch') pointer.pulling = pointer.grab;
  else if (state.mode === 'tree') {
    pointer.panning = true;
    cam.held = true;
    shift(dx, dy);
  } else if (state.mode === 'bucket') state.scrollTo = clamp(state.scrollTo - dy, 0, state.depth);
});
canvas.addEventListener('pointerdown', (event) => {
  finishOpening();
  canvas.setPointerCapture(event.pointerId);
  if (event.pointerType === 'touch') fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (fingers.size > 1) return pinched();
  Object.assign(pointer, { x: event.clientX, y: event.clientY, down: true, moved: 0, inside: true, touch: event.pointerType === 'touch' });
  pointer.grab = under(event.clientX, event.clientY);
  document.activeElement?.blur?.();
});
const release = (event) => {
  fingers.delete(event.pointerId);
  pinch = null;
  if (fingers.size) {
    Object.assign(pointer, [...fingers.values()][0]);
    return;
  }
  if (!pointer.down) return;
  pointer.down = false;
  if (pointer.touch) pointer.inside = false;
  if (drain.on) letGrow();
  else if (pointer.moved < 6) {
    // a face too small for a fingertip: the first tap brings that part of the tree close
    if (pointer.touch && state.mode === 'tree' && !state.matches && cam.tz < view.fit * 1.9) comeClose(pointer.x, pointer.y);
    else if (pointer.grab >= 0 && pointer.grab !== ME) {
      if (pointer.grab !== state.person) go({ mode: 'person', person: pointer.grab });
    } else if (state.mode === 'person') go(state.realm >= 0 ? { mode: 'bucket', realm: state.realm } : { mode: 'tree' });
    else if (state.matches) setQuery('');
  }
  pointer.pulling = -1;
  pointer.panning = false;
  pointer.grab = -1;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointerleave', () => { if (!pointer.down) pointer.inside = false; });
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  finishOpening();
  quiet = 0;
  const lines = event.deltaMode === 1 ? 32 : 1;
  if (state.mode === 'bucket') state.scrollTo = clamp(state.scrollTo + event.deltaY * lines, 0, state.depth);
  if (state.mode !== 'tree') return;
  zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * lines * 0.0016));
}, { passive: false });

/** Moves the camera and carries the bodies most of the way, so the rest arrives late like something thick. */
function shift(dx, dy) {
  cam.x += dx; cam.y += dy; cam.tx += dx; cam.ty += dy;
  for (let i = 0; i <= N; i += 1) { x[i] += dx * 0.82; y[i] += dy * 0.82; }
}
function moveCamera(dt) {
  const k = 1 - Math.exp(-dt * 10);
  const z = cam.z * (cam.tz / cam.z) ** k;
  const nx = mix(cam.x, cam.tx, k);
  const ny = mix(cam.y, cam.ty, k);
  if (Math.abs(z / cam.z - 1) > 1e-5 || Math.abs(nx - cam.x) + Math.abs(ny - cam.y) > 0.01) {
    const g = z / cam.z;
    if (state.mode === 'tree') {
      for (let i = 0; i <= N; i += 1) {
        x[i] = mix(x[i], (x[i] - cam.x) * g + nx, 0.86);
        y[i] = mix(y[i], (y[i] - cam.y) * g + ny, 0.86);
      }
    }
    Object.assign(cam, { x: nx, y: ny, z });
  }
}

$('home').addEventListener('click', () => go({ mode: 'tree' }));
$('find').addEventListener('input', (event) => setQuery(event.target.value));
$('mini').addEventListener('click', () => go({ mode: 'tree' }));
addEventListener('keydown', (event) => {
  const typing = document.activeElement === $('find');
  quiet = 0;
  if (event.key === 'Escape') {
    finishOpening();
    if (state.query) setQuery('');
    else if (state.mode === 'person') go(state.realm >= 0 ? { mode: 'bucket', realm: state.realm } : { mode: 'tree' });
    else if (state.mode === 'bucket') go({ mode: 'tree' });
    else fitTree();
    document.activeElement?.blur?.();
    return;
  }
  if (event.key === 'Enter' && (typing || document.activeElement === document.body)) {
    const pick = typing ? state.best : state.hover;
    if (pick >= 0 && pick !== ME && (typing ? state.matches?.size : true)) {
      event.preventDefault();
      $('find').blur();
      go({ mode: 'person', person: pick });
      $('person').focus({ preventScroll: true });
    }
    return;
  }
  if (event.key.startsWith('Arrow') && !typing && document.activeElement !== $('time')) {
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const from = state.hover >= 0 ? state.hover : state.mode === 'person' ? state.person : ME;
    let best = -1;
    let cost = 1e9;
    for (let i = 0; i < N; i += 1) {
      if (i === from || r[i] < 3 || i === state.person || (state.mode !== 'tree' && !slots.has(i))) continue;
      const ox = x[i] - x[from];
      const oy = y[i] - y[from];
      const along = ox * dx + oy * dy;
      if (along <= 2) continue;
      const c = along + Math.abs(ox * dy + oy * dx) * 2.2;
      if (c < cost) { cost = c; best = i; }
    }
    if (best >= 0) {
      pointer.inside = false;
      state.hover = best;
      state.keyed = true;
      if (state.mode === 'bucket') state.scrollTo = clamp(slots.get(best).y - view.h / 2, 0, state.depth);
      event.preventDefault();
    }
    return;
  }
  if (!typing && event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) $('find').focus();
});
addEventListener('popstate', fromAddress);
addEventListener('resize', () => {
  if (onPhone() !== phone) return location.reload();
  measure();
  if (state.mode === 'bucket') layBucket();
  if (state.mode === 'person') layPerson();
});

/* ---------- faces ---------- */
/** Every photo gets a grey print next to its colours, kept in the alpha channel and pulled to the same range from black to white, so flat ones don't look empty. */
function printed(pads) {
  const levels = pads.map((pad) => pad.getContext('2d').getImageData(0, 0, pad.width, pad.height));
  const grey = (d, at) => d[at] * 0.299 + d[at + 1] * 0.587 + d[at + 2] * 0.114;
  const small = levels[3].data;
  const seen = [];
  for (let at = 0; at < small.length; at += 4) seen.push(grey(small, at));
  seen.sort((a, b) => a - b);
  const low = seen[Math.floor(seen.length * 0.04)];
  const high = seen[Math.floor(seen.length * 0.96)];
  const gain = clamp(218 / Math.max(1, high - low), 1, 3.4);
  const middle = (low + high) / 2;
  const target = gain > 1.05 ? mix(middle, 128, clamp((gain - 1) / 2, 0, 0.7)) : middle;
  for (const { data } of levels) for (let at = 0; at < data.length; at += 4) data[at + 3] = clamp((grey(data, at) - middle) * gain + target, 6, 250);
  return levels;
}
window.FACES = async (list) => {
  const pads = Array.from({ length: 6 }, (_, level) => {
    const pad = document.createElement('canvas');
    pad.width = 128 >> level;
    pad.height = 128 >> level;
    return pad;
  });
  const load = (src) => new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
  for (let from = 0; from < list.length; from += 12) {
    const images = await Promise.all(list.slice(from, from + 12).map((src) => (src ? load(src) : null)));
    images.forEach((image, n) => {
      if (!image || !liquid) return;
      pads.forEach((pad, level) => {
        const c = pad.getContext('2d', { willReadFrequently: true });
        c.imageSmoothingQuality = 'high';
        c.fillStyle = '#fff';
        c.fillRect(0, 0, pad.width, pad.height);
        c.drawImage(level ? pads[level - 1] : image, 0, 0, pad.width, pad.height);
      });
      liquid.putFace(from + n, printed(pads));
      loaded[from + n] = 1;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (window.__cook) window.__cook.ready = true;
};

/* ---------- the beat ---------- */
let last = 0;
let slow = 0;
let smoothly = 0;
let regained = false;
let frames = 0;
function step(dt) {
  clock += dt;
  quiet += dt;
  holdTrunk(dt);
  if (opening.on) runOpening(dt);
  else {
    const d = state.growTo - state.grown;
    state.grown = Math.abs(d) < 0.4 ? state.growTo : state.grown + d * (1 - Math.exp(-dt * 6));
    if (state.mode === 'tree') moveCamera(dt);
  }
  resize();
  state.scroll += (state.scrollTo - state.scroll) * (1 - Math.exp(-dt * 11));
  if (pointer.inside && pointer.pulling < 0) {
    const found = under(pointer.x, pointer.y);
    if (found !== state.hover) state.keyed = false;
    if (!state.keyed) state.hover = found;
  } else if (!pointer.inside && !state.keyed && state.mode === 'tree') state.hover = -1;
  if (pointer.pulling >= 0) state.hover = pointer.pulling;
  if (state.hover !== state.lastHover) { sinceHover = 0; state.lastHover = state.hover; }
  sinceHover += dt;
  live(dt);
  const landing = state.mode === 'bucket' && !calm && clock - state.laid < 0.34; // people are still taking their places, so nobody's ties are known yet
  if (sinceHover > (state.hover >= 0 ? 0.11 : 0.2) && state.mode !== 'person' && !landing) attend(state.matches ? -1 : state.hover === ME ? -1 : state.hover);
  const wantLens = state.mode === 'tree' && pointer.inside && !pointer.panning && !opening.on && pointer.pulling < 0 && cam.z / view.fit < 2.4 ? 1 : 0;
  state.lens += (wantLens - state.lens) * (1 - Math.exp(-dt * 8));
  const gone = state.mode !== 'tree';
  state.thin += ((gone ? 26 : state.matches ? 1.1 : 0) - state.thin) * (1 - Math.exp(-dt * (gone ? 7 : 4)));
  aim();
  moveVeins(dt);
  const hushed = state.mode === 'tree' && (state.matches || state.attention >= 0 || state.overRealm >= 0);
  const woodWant = hushed ? 0 : state.dilute;
  state.woodInk = woodWant > state.woodInk ? Math.min(woodWant, state.woodInk + dt * 3.4) : Math.max(woodWant, state.woodInk - dt * 2.6); // the same pace as the bodies
  move(dt);
}

function paint(dt) {
  state.beats = (state.beats ?? 0) + 1;
  const near = state.mode === 'tree' && cam.z / view.fit > 1.35 && !opening.on;
  if (near !== state.near) {
    state.near = near;
    document.body.classList.toggle('near', near);
  }
  if (liquid) draw(dt);
  nameThings();
  placeBoughs();
  moveWild(dt);
  const slide = state.mode === 'bucket' ? `translateY(${(-state.scroll).toFixed(1)}px)` : '';
  if (slide) $('bucket').style.transform = slide;
  $('mini').style.transform = slide;
  if (state.mode === 'person') {
    const i = state.person;
    const size = (r[i] * 2 * 0.93) / 400;
    $('face').style.transform = `translate(${(x[i] - r[i] * 0.93).toFixed(2)}px, ${(y[i] - r[i] * 0.93).toFixed(2)}px) scale(${size.toFixed(4)})`;
  }
  if (!state.signed && !opening.on && state.mode === 'tree') { // once the tree stands, whoever made it signs it
    state.signed = true;
    document.body.classList.add('signed');
  }
  if (state.mode === 'person') {
    const text = $('person');
    text.classList.toggle('more', text.scrollHeight - text.clientHeight - text.scrollTop > 24);
  }
  if (state.mode === 'tree' && $('core').at !== state.grown) {
    drawCore();
    if (document.activeElement !== $('time')) $('time').value = Math.round(state.grown);
    sayWhen();
  }
  canvas.className = pointer.pulling >= 0 || pointer.panning ? 'pulling' : state.hover >= 0 && state.hover !== ME ? 'on-person' : '';
}

function beat(now) {
  requestAnimationFrame(beat);
  const gap = now - last;
  if (quiet > 12 && !opening.on && !wild.busy && gap < 30) return; // nobody is touching it: half the frames keep the sway going
  last = now;
  const dt = clamp(gap / 1000, 0.001, 0.05);
  const parts = dt > 0.02 ? 2 : 1;
  for (let i = 0; i < parts; i += 1) step(dt / parts);
  paint(dt);
  frames += 1;
  // a machine that can't keep up gets fewer pixels, and gets them back, once, when it can
  if (frames > 150 && quiet < 12 && gap < 200) {
    slow = slow * 0.98 + gap * 0.02;
    smoothly = slow < 19 ? smoothly + 1 : 0;
    if (slow > 27 && view.scale > 0.7) {
      view.scale -= 0.15;
      slow = 16;
      measure();
    } else if (smoothly > 360 && view.scale < 1 && !regained) {
      view.scale = 1;
      regained = true;
      measure();
    }
  }
}

window.__cook = {
  ready: false,
  state,
  async shot(shot) {
    finishOpening();
    view.scale = 1;
    measure();
    state.grown = state.growTo = N;
    if (shot.hash !== undefined) {
      location.hash = shot.hash;
      setQuery('');
      fromAddress();
    }
    if (shot.zoom) {
      cam.held = true;
      cam.tz = view.fit * shot.zoom;
      cam.tx = view.w / 2 - (shot.wx ?? 0) * cam.tz;
      cam.ty = view.h / 2 + (shot.wy ?? 500) * cam.tz;
    }
    if (shot.time) state.growTo = shot.time;
    if (shot.realm !== undefined) state.overRealm = shot.realm;
    if (shot.hover !== undefined) {
      const i = people.findIndex((p) => p.born === shot.hover);
      state.hover = i;
      state.keyed = true;
    }
    if (!shot.zoom && state.mode === 'tree') fitTree(true);
    if (shot.hover === undefined) state.hover = -1;
    this.settle(260);
    // a still shows the end of everything: the text in place and the sharp portrait loaded
    placeBoughs();
    sayWhen();
    paint(1 / 60);
    if (state.mode === 'person' && people[state.person].large) await $('face').decode().then(() => $('face').classList.add('on'), () => {});
    for (const animation of document.getAnimations()) if (animation.effect.getComputedTiming().endTime < Infinity) animation.finish();
  },
  settle(n = 200) {
    for (let k = 0; k < n; k += 1) {
      step(1 / 60);
      riseSap(1 / 60);
      liquid.necks.count = 0;
      if (liquid.goo) liquid.goo.batch.count = 0;
      flowNecks(1 / 60);
    }
  },
  people,
  replay: open,
  wild,
  alone(seconds) { quiet = seconds; wild.rest = 99; }, // as if nobody had touched it for that long
  at: (i) => [x[i], y[i], r[i]],
  camera: cam,
  view,
  around: () => (state.mode === 'tree' ? [...people.keys()] : [...slots.keys()]),
  ropes: () => [...[...necks.values()].filter((neck) => neck.line).map((neck) => neck.line), ...[...hands.values()].flatMap((hand) => hand.fingers.filter((finger) => finger.line).map((finger) => finger.line))],
};

if (phone) $('find').placeholder = 'Search';
measure();
resize();
wantNecks(resting);
crumbs();
sayWhen();
for (let i = 0; i <= N; i += 1) {
  const [hx, hy, hr] = home(i);
  x[i] = hx * Z + cam.x;
  y[i] = -hy * Z + cam.y;
  r[i] = hr * Z;
  ink[i] = 1;
  inkTo[i] = 1;
  inkAt[i] = Math.PI / 2;
}
if (location.hash.length > 1) fromAddress();
else open();
requestAnimationFrame((now) => { last = now; requestAnimationFrame(beat); });
