import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePerson, parsePosts, parseUserList } from '../src/people.js';

const user = (id, extra = {}) => ({
  result: { rest_id: id, core: { name: `Ada Example ${id}`, screen_name: `ada_example_${id}` }, ...extra },
});

const timeline = (entries) => ({ data: { user: { result: { timeline: { timeline: { instructions: [{ entries }] } } } } } });

test('normalizePerson reads the typed groups and expands links', () => {
  const person = normalizePerson(user('1', {
    profile_bio: {
      description: 'Draws things https://t.co/a ',
      entities: {
        description: { urls: [{ url: 'https://t.co/a', display_url: 'example.com' }] },
        url: { urls: [{ expanded_url: 'https://example.org/ada', display_url: 'example.org/ada' }] },
      },
    },
    avatar: { image_url: 'https://img.example/a_normal.jpg' },
    profile_image_shape: 'Square',
    relationship_perspectives: { followed_by: true },
    relationship_counts: { followers: 12, following: 3 },
  }));
  assert.equal(person.username, 'ada_example_1');
  assert.equal(person.bio, 'Draws things example.com');
  assert.equal(person.site, 'https://example.org/ada');
  assert.equal(person.avatar, 'https://img.example/a_normal.jpg');
  assert.equal(person.kind, 'org');
  assert.equal(person.followsYou, true);
  assert.equal(person.followers, 12);
});

test('normalizePerson falls back to legacy and refuses a row without an id', () => {
  const person = normalizePerson({
    rest_id: 2,
    legacy: { name: 'Bo Example', screen_name: 'bo_example', followers_count: 5, protected: true, profile_image_url_https: 'x.jpg' },
  });
  assert.deepEqual(
    [person.id, person.name, person.followers, person.protected, person.avatar, person.joined],
    ['2', 'Bo Example', 5, true, 'x.jpg', null],
  );
  assert.equal(normalizePerson({ result: {} }), null);
  assert.equal(normalizePerson(undefined), null);
});

test('parseUserList returns people and only a cursor that leads somewhere', () => {
  const rows = (cursor) => timeline([
    { content: { itemContent: { user_results: user('1') } } },
    { content: { itemContent: { user_results: {} } } },
    { content: { cursorType: 'Bottom', value: cursor } },
  ]);
  assert.deepEqual(parseUserList(rows('next')).people.map((p) => p.id), ['1']);
  assert.equal(parseUserList(rows('next')).cursor, 'next');
  assert.equal(parseUserList(rows('0|123')).cursor, null);
  assert.deepEqual(parseUserList({}), { people: [], cursor: null });
});

test('parsePosts counts who they talk to and keeps three own posts', () => {
  const tweet = (id, author, legacy = {}, extra = {}) => ({
    result: {
      rest_id: id,
      core: { user_results: { result: { rest_id: author } } },
      legacy: { created_at: 'Mon Jan 05 10:00:00 +0000 2026', full_text: `post ${id}`, ...legacy },
      ...extra,
    },
  });
  const rows = [
    tweet('10', '1', { retweeted_status_result: tweet('90', '2') }),
    tweet('11', '1', {}, { quoted_status_result: tweet('91', '3') }),
    tweet('12', '1', { in_reply_to_user_id_str: '4', in_reply_to_status_id_str: '92', entities: { user_mentions: [{ id_str: '4' }, { id_str: '1' }] } }),
    tweet('13', '5'),
    tweet('14', '1', { full_text: 'look https://t.co/m', entities: { media: [{ url: 'https://t.co/m' }] } }),
    tweet('15', '1'),
    tweet('16', '1'),
  ];
  const { talk, posts } = parsePosts(timeline(rows.map((row) => ({ content: { itemContent: { tweet_results: row } } }))), '1');
  assert.deepEqual(talk, { 2: 1, 3: 2, 4: 3 });
  assert.deepEqual(posts.map((post) => post.id), ['11', '14', '15']);
  assert.equal(posts[1].text, 'look');
});
