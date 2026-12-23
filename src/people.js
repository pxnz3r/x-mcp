import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { paths, userAgent } from './config.js';
import { XAccessError } from './errors.js';
import { BASE_FEATURES } from './features.js';
import { cooldownRemainingMs } from './safety.js';
import { getClient } from './x.js';

export const peoplePaths = {
  store: path.join(paths.dataDir, 'people.json'),
  labels: path.join(paths.dataDir, 'people-labels.json'),
  images: path.join(paths.dataDir, 'people'),
};

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_KNOWN_PAGES = 8;
const POSTS_KEPT = 3;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function loadPeople() {
  const empty = { version: 1, updatedAt: null, order: [], people: {}, knownBy: {}, talk: {} };
  if (!existsSync(peoplePaths.store)) return empty;
  try {
    return { ...empty, ...JSON.parse(readFileSync(peoplePaths.store, 'utf8')) };
  } catch (error) {
    throw new XAccessError(`Could not read ${peoplePaths.store}: ${error.message}`, {
      hint: 'Move the file away and run "node src/cli.js people sync" again.',
    });
  }
}

export function savePeople(store) {
  store.updatedAt = new Date().toISOString();
  const tmp = `${peoplePaths.store}.tmp`;
  writeFileSync(tmp, JSON.stringify(store));
  renameSync(tmp, peoplePaths.store);
}

/** Local, hand-written or model-written notes: { "<id>": { realms: { "<realm>": weight }, about, kind } } */
export function loadLabels() {
  if (!existsSync(peoplePaths.labels)) return {};
  try {
    return JSON.parse(readFileSync(peoplePaths.labels, 'utf8'));
  } catch (error) {
    throw new XAccessError(`Could not read ${peoplePaths.labels}: ${error.message}`);
  }
}

function expandLinks(text, urls = []) {
  let out = text ?? '';
  for (const link of urls) if (link?.url) out = out.replaceAll(link.url, link.display_url ?? link.expanded_url ?? link.url);
  return out;
}

/** X moves user fields between `legacy` and typed groups; read both. */
export function normalizePerson(result) {
  const user = result?.result ?? result;
  if (!user?.rest_id) return null;
  const legacy = user.legacy ?? {};
  const bio = user.profile_bio ?? {};
  const entities = bio.entities ?? legacy.entities ?? {};
  const site = entities.url?.urls?.[0];
  const created = user.core?.created_at ?? legacy.created_at;
  const affiliate = user.affiliates_highlighted_label?.label;
  const avatar = user.avatar?.image_url ?? legacy.profile_image_url_https ?? null;
  return {
    id: String(user.rest_id),
    name: user.core?.name ?? legacy.name ?? '',
    username: user.core?.screen_name ?? legacy.screen_name ?? '',
    bio: expandLinks(bio.description ?? legacy.description ?? '', entities.description?.urls).trim(),
    location: user.location?.location ?? legacy.location ?? '',
    site: site?.expanded_url ?? null,
    siteLabel: site?.display_url ?? null,
    category: user.professional?.category?.[0]?.name ?? null,
    affiliate: affiliate?.description ?? null,
    kind: user.profile_image_shape === 'Square' || user.verification?.verified_type === 'Business' ? 'org' : 'person',
    verified: Boolean(user.is_blue_verified ?? legacy.verified),
    protected: Boolean(user.privacy?.protected ?? legacy.protected),
    followsYou: Boolean(user.relationship_perspectives?.followed_by ?? legacy.followed_by),
    joined: created && !Number.isNaN(Date.parse(created)) ? new Date(created).toISOString() : null,
    followers: user.relationship_counts?.followers ?? legacy.followers_count ?? null,
    following: user.relationship_counts?.following ?? legacy.friends_count ?? null,
    posts: user.tweet_counts?.tweets ?? legacy.statuses_count ?? null,
    media: user.tweet_counts?.media_tweets ?? legacy.media_count ?? null,
    likes: user.action_counts?.favorites_count ?? legacy.favourites_count ?? null,
    avatar,
    banner: user.banner?.image_url ?? legacy.profile_banner_url ?? null,
  };
}

function timelineEntries(payload) {
  const root = payload?.data?.user?.result;
  const instructions = root?.timeline?.timeline?.instructions ?? root?.timeline_v2?.timeline?.instructions ?? [];
  return instructions.flatMap((step) => step.entries ?? (step.entry ? [step.entry] : []));
}

export function parseUserList(payload) {
  const entries = timelineEntries(payload);
  const people = entries
    .map((entry) => normalizePerson(entry.content?.itemContent?.user_results))
    .filter(Boolean);
  const bottom = entries.find((entry) => entry.content?.cursorType === 'Bottom')?.content?.value ?? null;
  return { people, cursor: bottom && !bottom.startsWith('0|') ? bottom : null };
}

function tweetOf(node) {
  const tweet = node?.result?.tweet ?? node?.result;
  return tweet?.legacy ? tweet : null;
}

const authorId = (tweet) => String(tweet?.core?.user_results?.result?.rest_id ?? tweet?.legacy?.user_id_str ?? '');

/** Who this person reposts, quotes, answers and names, plus their latest own posts. */
export function parsePosts(payload, id) {
  const talk = {};
  const posts = [];
  const bump = (target, weight) => {
    if (target && target !== id) talk[target] = (talk[target] ?? 0) + weight;
  };
  const items = timelineEntries(payload).flatMap((entry) =>
    entry.content?.items ? entry.content.items.map((row) => row.item?.itemContent) : [entry.content?.itemContent],
  );
  for (const item of items) {
    const tweet = tweetOf(item?.tweet_results);
    if (!tweet || authorId(tweet) !== id) continue;
    const reposted = tweetOf(tweet.legacy.retweeted_status_result);
    if (reposted) {
      bump(authorId(reposted), 1);
      continue;
    }
    bump(authorId(tweetOf(tweet.quoted_status_result)), 2);
    bump(tweet.legacy.in_reply_to_user_id_str, 2);
    for (const mention of tweet.legacy.entities?.user_mentions ?? []) bump(mention.id_str, 1);
    if (tweet.legacy.in_reply_to_status_id_str || posts.length >= POSTS_KEPT) continue;
    const note = tweet.note_tweet?.note_tweet_results?.result;
    let text = expandLinks(note?.text ?? tweet.legacy.full_text, note?.entity_set?.urls ?? tweet.legacy.entities?.urls);
    for (const media of tweet.legacy.entities?.media ?? []) text = text.replaceAll(media.url, '');
    posts.push({
      id: tweet.rest_id,
      text: text.trim().slice(0, 400),
      at: new Date(tweet.legacy.created_at).toISOString(),
      likes: tweet.legacy.favorite_count ?? 0,
      views: Number(tweet.views?.count) || null,
    });
  }
  return { talk, posts };
}

async function read(operation, variables, wait, onProgress) {
  for (;;) {
    const paused = cooldownRemainingMs();
    if (paused > 0) {
      if (!wait) throw new XAccessError(`X asked for a pause of ${Math.ceil(paused / 1000)}s.`, { status: 429, hint: 'Run the same command later, or add --wait. Progress is saved.' });
      onProgress?.({ stage: 'pause', seconds: Math.ceil(paused / 1000) });
      await sleep(paused + 1500);
    }
    try {
      return await getClient().request(operation, { variables, features: BASE_FEATURES });
    } catch (error) {
      if (wait && (error.status === 429 || cooldownRemainingMs() > 0)) continue;
      throw error;
    }
  }
}

export async function syncFollowing({ wait = false, onProgress = null } = {}) {
  const store = loadPeople();
  // getViewer() drops the avatar, so read the whole row and shape it like everyone else.
  const viewer = await read('Viewer', {}, wait, onProgress);
  const me = normalizePerson(viewer?.data?.viewer?.user_results);
  if (!me) throw new XAccessError('X answered the account lookup but returned no account.', { hint: 'Run "node src/cli.js doctor".' });
  const order = [];
  const people = {};
  let cursor = null;
  do {
    const payload = await read('Following', { userId: me.id, count: 100, includePromotedContent: false, ...(cursor ? { cursor } : {}) }, wait, onProgress);
    const page = parseUserList(payload);
    const fresh = page.people.filter((person) => !people[person.id]);
    for (const person of fresh) {
      people[person.id] = person;
      order.push(person.id);
    }
    onProgress?.({ stage: 'following', done: order.length });
    cursor = fresh.length ? page.cursor : null;
  } while (cursor);
  if (!order.length) throw new XAccessError('X returned an empty following list, so the saved one was kept.');
  store.me = me;
  store.order = order;
  store.people = people;
  savePeople(store);
  return { people: order.length };
}

const isStale = (row, refresh) => refresh || !row || Date.now() - Date.parse(row.at) > 30 * DAY_MS;

/** For each person: which of the people you follow also follow them. One or two reads each. */
export async function syncKnownBy({ wait = false, refresh = false, onProgress = null } = {}) {
  const store = loadPeople();
  const todo = store.order.filter((id) => isStale(store.knownBy[id], refresh));
  let done = 0;
  for (const id of todo) {
    const ids = new Set();
    let cursor = null;
    let failed = null;
    try {
      for (let page = 0; page < MAX_KNOWN_PAGES; page += 1) {
        const payload = await read('FollowersYouKnow', { userId: id, count: 100, includePromotedContent: false, ...(cursor ? { cursor } : {}) }, wait, onProgress);
        const result = parseUserList(payload);
        const before = ids.size;
        for (const person of result.people) ids.add(person.id);
        cursor = result.cursor;
        if (!cursor || ids.size === before) break;
      }
    } catch (error) {
      if ([401, 403, 429].includes(error.status) || error.code === 'NETWORK') {
        savePeople(store); // the last few people are not on disk yet
        throw error;
      }
      failed = error.message;
    }
    store.knownBy[id] = { at: new Date().toISOString(), ids: [...ids], ...(failed ? { failed } : {}) };
    done += 1;
    if (done % 10 === 0 || done === todo.length) savePeople(store);
    onProgress?.({ stage: 'known', done, total: todo.length });
  }
  return { checked: done };
}

/** One page of recent posts per person: who they talk to, and what they posted last. */
export async function syncTalk({ wait = false, refresh = false, onProgress = null } = {}) {
  const store = loadPeople();
  const todo = store.order.filter((id) => !store.people[id].protected && isStale(store.talk[id], refresh));
  let done = 0;
  for (const id of todo) {
    let row = { talk: {}, posts: [] };
    try {
      const payload = await read('UserTweets', { userId: id, count: 20, includePromotedContent: false, withQuickPromoteEligibilityTweetFields: false, withVoice: false }, wait, onProgress);
      row = parsePosts(payload, id);
    } catch (error) {
      if ([401, 403, 429].includes(error.status) || error.code === 'NETWORK') {
        savePeople(store);
        throw error;
      }
      row.failed = error.message;
    }
    store.talk[id] = { at: new Date().toISOString(), ...row };
    done += 1;
    if (done % 10 === 0 || done === todo.length) savePeople(store);
    onProgress?.({ stage: 'posts', done, total: todo.length });
  }
  return { checked: done };
}

const imageFile = (id, kind) => path.join(peoplePaths.images, `${id}-${kind}.jpg`);

/** Avatars (200px for the map, 400px for the profile) and banners, saved next to the store. */
export async function syncImages({ onProgress = null } = {}) {
  const store = loadPeople();
  mkdirSync(peoplePaths.images, { recursive: true });
  const jobs = [];
  for (const person of [...store.order.map((id) => store.people[id]), store.me].filter(Boolean)) {
    if (person.avatar) {
      jobs.push([person.avatar.replace(/_normal(\.\w+)$/, '_200x200$1'), imageFile(person.id, 's')]);
      jobs.push([person.avatar.replace(/_normal(\.\w+)$/, '_400x400$1'), imageFile(person.id, 'l')]);
    }
    if (person.banner) jobs.push([`${person.banner}/600x200`, imageFile(person.id, 'b')]);
  }
  const todo = jobs.filter(([, file]) => !existsSync(file));
  let done = 0;
  let failed = 0;
  const worker = async () => {
    for (let job = todo.shift(); job; job = todo.shift()) {
      const [url, file] = job;
      try {
        const res = await fetch(url, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(String(res.status));
        writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      } catch {
        failed += 1;
      }
      done += 1;
      if (done % 50 === 0) onProgress?.({ stage: 'images', done, total: jobs.length });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { saved: done - failed, failed };
}
