import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { test } from 'node:test';
import { peoplePaths } from '../src/people.js';
import { buildMap } from '../src/people-viewer.js';
import { REALMS, sortPeople } from '../src/realms.js';
import { buildTies, growTree } from '../src/tree.js';
import { drawWood } from '../src/wood.js';

// buildMap looks for pictures; point it away from the real data folder.
peoplePaths.images = path.join(os.tmpdir(), 'no-such-people-images');

const BIOS = [
  'Product designer', 'Design engineer', 'Shader artist, WebGL and 3D', 'A design studio', 'Open source software developer',
  'AI researcher', 'Futures trader', 'A layer 2 protocol', 'NFT collector and airdrop calls', '',
];

/** Made-up people with a fixed pattern of follows and talk. */
function crowd(count) {
  const store = { version: 1, updatedAt: '2026-01-05T00:00:00.000Z', order: [], people: {}, knownBy: {}, talk: {} };
  for (let i = 0; i < count; i += 1) {
    const id = `fake-${i}`;
    store.order.push(id);
    store.people[id] = {
      id, name: `Ada Example ${i}`, username: `ada_example_${i}`, bio: BIOS[i % BIOS.length], location: '',
      site: null, siteLabel: null, category: null, affiliate: null, kind: 'person', followsYou: i % 7 === 0,
    };
  }
  const other = (i, step) => `fake-${(i * step + 1) % count}`;
  store.order.forEach((id, i) => {
    store.knownBy[id] = { ids: [...new Set([other(i, 3), other(i, 7), other(i, 11)])] };
    store.talk[id] = { talk: { [other(i, 5)]: 1 + (i % 4) }, posts: [] };
  });
  return store;
}

const grow = (store, labels = {}) => {
  const ties = buildTies(store);
  const realmOf = sortPeople(store, labels, (id) => ties.adjacent[id]);
  return { ties, realmOf, tree: growTree(store, realmOf, ties) };
};

test('labels override the rules, with weights relative to the strongest', () => {
  const store = crowd(3);
  const labels = { 'fake-0': { realms: { trade: 2, ai: 1, nonsense: 9, degen: 0.1 } }, 'fake-1': { realms: { nonsense: 1 } } };
  const { realmOf } = grow(store, labels);
  assert.deepEqual(realmOf['fake-0'], [['trade', 1], ['ai', 0.5]]);
  assert.equal(realmOf['fake-1'][0][0], 'craft');
});

test('rules sort by words, and someone with nothing written still gets a bucket', () => {
  const store = crowd(1);
  store.people['fake-0'].bio = 'Futures and options trader';
  assert.deepEqual(sortPeople(store, {}, () => [])['fake-0'][0], ['trade', 1]);
  store.people['fake-0'].bio = '';
  assert.deepEqual(sortPeople(store, {}, () => [])['fake-0'], [['tools', 1]]);
  assert.deepEqual(sortPeople(store, { 'fake-0': { realms: { design: 0 } } }, () => [])['fake-0'], [['tools', 1]]);
});

for (const count of [1, 12, 300]) {
  test(`a tree of ${count} places everyone once, apart, the same way each time`, () => {
    const store = crowd(count);
    const { tree, ties, realmOf } = grow(store);
    assert.deepEqual(Object.keys(tree.nodes).sort(), [...store.order].sort());

    const nodes = Object.values(tree.nodes);
    for (const [i, a] of nodes.entries()) {
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && a.r > 0, a.id);
      for (const b of nodes.slice(i + 1)) {
        const apart = Math.hypot(a.x - b.x, a.y - b.y) / (a.r + b.r);
        assert.ok(apart >= 0.75, `${a.id} and ${b.id} overlap: centres at ${apart.toFixed(2)} of their radii`);
      }
    }
    for (const neck of tree.necks) {
      assert.ok(tree.nodes[neck.to]);
      if (neck.from) assert.ok(tree.nodes[neck.from]);
      else assert.ok(neck.wood);
    }
    assert.deepEqual(growTree(store, realmOf, ties).nodes, tree.nodes);

    for (const strand of tree.strands) {
      for (const point of strand.points) assert.ok(point.age >= 0 && point.age <= 1, `age ${point.age}`);
    }
  });
}

test('the wood has one main strand per bucket, more limbs for bigger ones, and nine roots', () => {
  const counts = [10, 30, 50, 100];
  const sectors = Object.fromEntries(counts.map((count, slot) => [
    REALMS[slot].id, { id: REALMS[slot].id, count, slot, rank: slot, from: 3 - slot * 0.5, to: 2.5 - slot * 0.5, mid: 2.75 - slot * 0.5 },
  ]));
  const { strands, tips } = drawWood(sectors);
  const per = (id) => strands.filter((strand) => strand.realm === id && !strand.root);
  assert.deepEqual(counts.map((_, slot) => per(REALMS[slot].id).length), [1, 2, 3, 5]);
  assert.deepEqual(counts.map((_, slot) => per(REALMS[slot].id).filter((strand) => strand.main).length), [1, 1, 1, 1]);
  assert.equal(strands.filter((strand) => strand.root).length, 9);
  assert.equal(tips.length, 9);
  for (const strand of strands) {
    for (const point of strand.points) assert.ok(point.age >= 0 && point.age <= 1, `age ${point.age}`);
  }
});

test('buildMap gives the page indexes into one list of people', () => {
  const store = crowd(12);
  store.me = { id: 'fake-me', name: 'Me Example', username: 'me_example' };
  const map = buildMap(store, { 'fake-2': { about: 'Makes examples.' } });
  assert.deepEqual(Object.keys(map), ['builtAt', 'capturedAt', 'me', 'people', 'realms', 'ties', 'wide', 'tall']);
  assert.deepEqual(map.me, { name: 'Me Example', user: 'me_example' });
  assert.equal(map.capturedAt, store.updatedAt);
  assert.equal(map.people.length, 12);
  assert.equal(map.people[2].about, 'Makes examples.');
  assert.equal(map.realms.length, REALMS.length);
  const index = (value) => Number.isInteger(value) && value >= 0 && value < 12;
  for (const [a, b] of map.ties) assert.ok(index(a) && index(b));
  for (const realm of map.realms) assert.ok(realm.order.every(index));
  for (const plan of [map.wide, map.tall]) {
    assert.equal(plan.spots.length, 12);
    for (const [a, b] of plan.bridges) assert.ok(index(a) && index(b));
    for (const [from, to] of plan.necks) assert.ok((from === -1 || index(from)) && index(to));
    assert.equal(Buffer.from(plan.wood.data, 'base64').length, plan.wood.width * plan.wood.height * 2);
  }
});
