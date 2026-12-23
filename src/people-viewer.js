import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { paths } from './config.js';
import { XAccessError } from './errors.js';
import { loadLabels, loadPeople, peoplePaths } from './people.js';
import { REALMS, sortPeople } from './realms.js';
import { buildTies, growTree, readingOrder } from './tree.js';
import { TALL, WIDE, bakeWood, crownWood, drawTendons } from './wood.js';

const asset = (name) => new URL(`./yggdrasil/${name}`, import.meta.url);
const round = (value, places = 1) => Math.round(value * 10 ** places) / 10 ** places;

export function buildMap(store, labels) {
  const ties = buildTies(store);
  const realmOf = sortPeople(store, labels, (id) => ties.adjacent[id]);
  const index = Object.fromEntries(store.order.map((id, place) => [id, place]));
  const realmIndex = Object.fromEntries(REALMS.map((realm, place) => [realm.id, place]));
  const born = Object.fromEntries([...store.order].reverse().map((id, place) => [id, place]));

  /** One drawing of the tree: where everybody hangs, what holds them, and the wood itself. */
  const drawing = (shape) => {
    const tree = growTree(store, realmOf, ties, shape);
    return {
      crown: [shape.x, shape.y],
      top: shape.y + shape.up,
      spots: store.order.map((id) => {
        const node = tree.nodes[id];
        return [round(node.x), round(node.y), round(node.r, 2), node.parent ? index[node.parent] : -1, node.root ? 2 : node.lead ? 1 : 0];
      }),
      angles: REALMS.map((realm) => (tree.sectors[realm.id] ? round(tree.sectors[realm.id].mid, 3) : 0)),
      necks: tree.necks.map((neck) => [
        neck.from ? index[neck.from] : -1, index[neck.to], neck.carry,
        ...(neck.wood ? [round(neck.wood.x), round(neck.wood.y), round(neck.wood.r)] : []),
      ]),
      bridges: tree.bridges.map((row) => [index[row.from], index[row.to]]),
      wood: bakeWood(crownWood(tree.strands), shape),
      tendons: drawTendons(tree.strands, shape).map((tendon) => ({
        realm: realmIndex[tendon.realm],
        points: tendon.points.flatMap((point) => [round(point.x), round(point.y), round(point.r, 2), round(point.age, 3), round(point.z, 2)]),
      })),
      sap: crownWood(tree.strands).filter((strand) => strand.realm).map((strand) => ({
        realm: realmIndex[strand.realm],
        main: Boolean(strand.main),
        points: strand.points.map((point) => [round(point.x), round(point.y), round(point.r, 2), round(point.age, 3)]),
      })),
    };
  };

  const people = store.order.map((id) => {
    const person = store.people[id];
    return {
      id,
      name: person.name,
      user: person.username,
      bio: person.bio,
      about: labels[id]?.about ?? null,
      place: person.location,
      site: person.site,
      siteLabel: person.siteLabel,
      work: person.affiliate,
      category: person.category,
      org: person.kind === 'org',
      verified: person.verified,
      locked: person.protected,
      followsYou: person.followsYou,
      joined: person.joined,
      followers: person.followers,
      following: person.following,
      posts: person.posts,
      media: person.media,
      likes: person.likes,
      recent: store.talk[id]?.posts ?? [],
      realms: realmOf[id].map(([realm, weight]) => [realmIndex[realm], weight]),
      degree: ties.degree[id],
      born: born[id],
      large: existsSync(path.join(peoplePaths.images, `${id}-l.jpg`)),
    };
  });

  const realms = REALMS.map((realm, place) => {
    const members = store.order.filter((id) => realmOf[id].some(([name, weight]) => name === realm.id && weight >= 0.5));
    return {
      ...realm,
      count: members.length,
      order: readingOrder(members, ties).map((id) => index[id]),
      place,
    };
  });

  return {
    builtAt: new Date().toISOString(),
    capturedAt: store.updatedAt,
    me: store.me ? { name: store.me.name, user: store.me.username } : null,
    people,
    realms,
    ties: ties.pairs.map((row) => [
      index[row.a], index[row.b], round(row.strength, 2), (row.ab ? 1 : 0) + (row.ba ? 2 : 0), row.talkAB, row.talkBA,
    ]),
    wide: drawing(WIDE),
    tall: drawing(TALL),
  };
}

function faces(store) {
  const uri = (id) => {
    const file = path.join(peoplePaths.images, `${id}-s.jpg`);
    return existsSync(file) ? `data:image/jpeg;base64,${readFileSync(file).toString('base64')}` : null;
  };
  return [...store.order.map(uri), store.me ? uri(store.me.id) : null];
}

/** Every length in the stylesheet grows with the screen: page.js sets --u. Hairlines, media queries and lengths written as PX stay as they are. */
const growing = (css) => css.split('\n').map((line) => (line.startsWith('@media') ? line : line.replace(/(?<![\w.])(-?\d*\.?\d+)px/g, (all, n) => (Math.abs(n) <= 1 ? all : `calc(${n}px * var(--u))`)))).join('\n');

/** The hand-written letters: each is filled ink seen through a mask, and a line running along the letter opens that mask, so it writes itself. */
function signature(source) {
  const letters = [...source.matchAll(/"([Mm][^"]{40,})"/g)].map(([, d]) => d);
  const pen = letters.map((d, n) => `<path d="${d}" pathLength="1" style="--n:${n}"/>`).join('');
  return `<svg viewBox="0 0 209.051 84" aria-hidden="true"><mask id="pen" maskUnits="userSpaceOnUse" x="-12" y="-12" width="233" height="108">${pen}</mask><g mask="url(#pen)">${letters.map((d) => `<path d="${d}"/>`).join('')}</g></svg>`;
}

function pageHtml(map, facesFile) {
  const read = (name) => readFileSync(asset(name), 'utf8');
  const font = readFileSync(asset('host-grotesk.woff2')).toString('base64');
  const json = JSON.stringify(map).replace(/</g, '\\u003c');
  return read('page.html')
    .replace('/*FONT*/', () => `url(data:font/woff2;base64,${font})`)
    .replace('/*CSS*/', () => growing(read('page.css')))
    .replace('/*ICON*/', () => `data:image/svg+xml;base64,${Buffer.from(read('crows.svg').replace('<g ', '<style>@media (prefers-color-scheme: dark) { g { filter: invert(1) } }</style><g ')).toString('base64')}`)
    .replace('/*CROWS*/', () => read('crows.svg').replace('<svg ', '<svg aria-hidden="true" '))
    .replace('/*SIGNATURE*/', () => signature(read('signature-paths.ts')))
    .replace('/*DATA*/', () => json)
    .replace('/*JS*/', () => `(() => {\n${read('gl.js')}\n${read('goo.js')}\n${read('life.js')}\n${read('hand.js')}\n${read('veins.js')}\n${read('crow.js').replace(/^export /gm, '')}\n${read('wild.js')}\n${read('page.js')}\n})();`)
    .replace('/*FACES*/', () => facesFile);
}

export function viewPeople({ out = null } = {}) {
  const store = loadPeople();
  if (!store.order.length) {
    throw new XAccessError('No people saved yet.', { hint: 'Run "node src/cli.js people sync" first.' });
  }
  const target = out ?? path.join(paths.dataDir, 'yggdrasil.html');
  mkdirSync(path.dirname(target), { recursive: true });
  const map = buildMap(store, loadLabels());
  writeFileSync(path.join(path.dirname(target), 'yggdrasil-faces.js'), `window.FACES(${JSON.stringify(faces(store))});`);
  writeFileSync(target, pageHtml(map, 'yggdrasil-faces.js'));
  return { path: target, people: map.people.length, ties: map.ties.length, necks: map.wide.necks.length + map.wide.bridges.length };
}
