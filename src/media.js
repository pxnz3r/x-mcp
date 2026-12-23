import { execFile, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, statfsSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { paths, userAgent } from './config.js';
import { XAccessError } from './errors.js';
import { loadStore, saveStore } from './store.js';

/** Local copies of bookmark media under data/media/<post id>/, so agents can open references as plain files. */

const run = promisify(execFile);
const CONCURRENCY = 3;
const SAVE_EVERY = 20;
const MAX_RETRIES = 3;
const MAX_WAIT_MS = 5 * 60 * 1000;
const FRAME_POINTS = [0.1, 0.35, 0.6, 0.85];
const BUDGET_BYTES = 4e9;
const KEEP_FREE_BYTES = 1e9;
/** Default for sync: new bookmarks get every photo and GIF, and videos up to this size (bigger ones keep preview and frames). */
export const SYNC_MAX_VIDEO_MB = 100;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pad = (i) => String(i).padStart(2, '0');
const rel = (...parts) => path.posix.join('media', ...parts);
const abs = (relPath) => path.join(paths.dataDir, relPath);
const onDisk = (relPath) => Boolean(relPath) && existsSync(abs(relPath));

let ffmpegChecked = null;
export function hasFfmpeg() {
  if (ffmpegChecked === null) {
    const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true });
    ffmpegChecked = probe.status === 0;
  }
  return ffmpegChecked;
}

/** Bytes this entry's main file will take, from X's own numbers (bitrate x duration, pixel count). */
function estimateBytes(entry) {
  if (entry.type === 'photo') return entry.width && entry.height ? Math.round(entry.width * entry.height * 0.3) : 400e3;
  if (entry.bitrate && entry.durationMs) return Math.round((entry.bitrate * entry.durationMs) / 8000);
  return 5e6;
}

function photoExt(url) {
  try {
    return path.extname(new URL(url).pathname) || '.jpg';
  } catch {
    return '.jpg';
  }
}

/** pbs.twimg.com serves a resized copy unless asked for the original. */
function fullSize(url) {
  return /^https:\/\/pbs\.twimg\.com\/media\/[^?]+$/.test(url) ? `${url}?name=orig` : url;
}

const ARTICLE_IMAGE = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g;

/** Article cover and inline images as photo entries in `article.images`, keeping what earlier runs recorded. */
function articleImages(article) {
  const urls = [...new Set([article.cover, ...[...(article.markdown ?? '').matchAll(ARTICLE_IMAGE)].map((m) => m[1])].filter(Boolean))];
  const known = new Map((article.images ?? []).map((entry) => [entry.url, entry]));
  article.images = urls.map((url) => known.get(url) ?? { type: 'photo', url });
  return article.images;
}

/**
 * Every media list that belongs to a bookmark, with the file name prefix it saves under:
 * the post (`00.jpg`), its quoted post and article (`a-00.jpg`), and the posts `expand` stored around it
 * (parents, the author's thread and the author's replies, as `<post id>-00.jpg`). Other people's replies are left out.
 */
function mediaSources(item) {
  const sources = [{ prefix: '', media: item.media ?? [] }];
  if (item.quoted?.media?.length) sources.push({ prefix: `${item.quoted.id}-`, media: item.quoted.media });
  const article = item.article ?? item.quoted?.article;
  if (article) sources.push({ prefix: 'a-', media: articleImages(article) });
  const convo = item.expanded?.conversation;
  for (const post of [...(convo?.above ?? []), ...(convo?.thread ?? []), ...(convo?.authorReplies ?? [])]) {
    if (post.media?.length) sources.push({ prefix: `${post.id}-`, media: post.media });
  }
  return sources;
}

/** The files a complete local copy of this entry has, given the video cap. */
function plan(postId, name, entry, maxVideoBytes) {
  if (entry.type === 'photo') return { main: entry.url ? rel(postId, `${name}${photoExt(entry.url)}`) : null };
  const overCap = entry.type === 'video' && maxVideoBytes != null && estimateBytes(entry) > maxVideoBytes;
  return {
    main: overCap || !entry.url ? null : rel(postId, `${name}.mp4`),
    preview: entry.preview ? rel(postId, `${name}-preview.jpg`) : null,
    frames: entry.type === 'video' && entry.url && hasFfmpeg()
      ? FRAME_POINTS.map((_, n) => rel(postId, 'frames', `${name}-${n + 1}.jpg`))
      : [],
    overCap,
  };
}

function isComplete(entry, want) {
  if (want.main && !(entry.localPath === want.main && onDisk(want.main))) return false;
  if (want.preview && !(entry.localPreview === want.preview && onDisk(want.preview))) return false;
  if (want.frames?.length && !(entry.localFrames?.length === want.frames.length && want.frames.every(onDisk))) return false;
  return true;
}

/** Shared pause so every worker backs off together when the CDN rate limits. */
const gate = { until: 0, limited: 0 };

/** Stream to <file>.part, then rename, so a crash never leaves a truncated file under the real name. */
async function fetchToFile(url, relPath) {
  const dest = abs(relPath);
  for (let attempt = 0; ; attempt += 1) {
    const wait = gate.until - Date.now();
    if (wait > 0) await sleep(wait);
    const res = await fetch(url, {
      headers: { 'user-agent': userAgent, accept: '*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10 * 60 * 1000),
    });
    if (res.status === 429 || res.status === 503) {
      gate.limited += 1;
      await res.body?.cancel();
      if (attempt >= MAX_RETRIES) throw Object.assign(new Error(`HTTP ${res.status} after ${MAX_RETRIES} retries`), { cause: `http-${res.status}` });
      const retryAfter = Number(res.headers.get('retry-after'));
      gate.until = Date.now() + Math.min(MAX_WAIT_MS, retryAfter > 0 ? retryAfter * 1000 : 30000 * 2 ** attempt);
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      throw Object.assign(new Error(`HTTP ${res.status}`), { cause: `http-${res.status}` });
    }
    mkdirSync(path.dirname(dest), { recursive: true });
    const part = `${dest}.part`;
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
    renameSync(part, dest);
    gate.limited = 0;
    return statSync(dest).size;
  }
}

/** Still frames across the clip; reads the local mp4 when there is one, else seeks the remote file (range requests). */
async function extractFrames(input, durationMs, frames) {
  const seconds = (durationMs ?? 10000) / 1000;
  let bytes = 0;
  for (const [n, relPath] of frames.entries()) {
    const dest = abs(relPath);
    mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = dest.replace(/\.jpg$/, '.part.jpg');
    try {
      await run('ffmpeg', [
        '-v', 'error', '-y', '-ss', (seconds * FRAME_POINTS[n]).toFixed(2), '-i', input,
        '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', tmp,
      ], { timeout: 120000, windowsHide: true });
    } catch (error) {
      throw Object.assign(new Error(`ffmpeg: ${String(error.stderr || error.message).trim().slice(0, 140)}`), { cause: 'ffmpeg' });
    }
    renameSync(tmp, dest);
    bytes += statSync(dest).size;
  }
  return bytes;
}

function causeOf(error) {
  if (typeof error?.cause === 'string') return error.cause;
  if (error?.name === 'TimeoutError') return 'timeout';
  if (error?.code === 'ENOSPC') return 'disk-full';
  return error?.code ?? 'network';
}

/** Download one entry's missing pieces; records localError (retried next run) instead of throwing. */
async function saveEntry(entry, want) {
  let bytes = 0;
  try {
    if (want.main && !onDisk(want.main)) bytes += await fetchToFile(fullSize(entry.url), want.main);
    if (want.main) entry.localPath = want.main;
    if (want.preview && !onDisk(want.preview)) bytes += await fetchToFile(entry.preview, want.preview);
    if (want.preview) entry.localPreview = want.preview;
    if (want.frames?.length && !want.frames.every(onDisk)) {
      bytes += await extractFrames(want.main ? abs(want.main) : entry.url, entry.durationMs, want.frames);
    }
    if (want.frames?.length) entry.localFrames = want.frames;
    delete entry.localError;
    return { ok: true, bytes };
  } catch (error) {
    const cause = causeOf(error);
    entry.localError = `${cause}: ${String(error?.message ?? error).slice(0, 160)}`;
    return { ok: false, bytes, cause };
  }
}

function freeBytes() {
  mkdirSync(paths.mediaDir, { recursive: true });
  const stats = statfsSync(paths.mediaDir);
  return stats.bavail * stats.bsize;
}

/** Estimated totals for a few video caps, so the user can pick one that fits. */
function capTable(entries) {
  const fixed = entries.filter((e) => e.type !== 'video').reduce((sum, e) => sum + estimateBytes(e), 0);
  const videos = entries.filter((e) => e.type === 'video').map(estimateBytes);
  return [10, 20, 30, 50, 100, null].map((cap) => {
    const kept = cap == null ? videos : videos.filter((bytes) => bytes <= cap * 1e6);
    return { maxVideoMb: cap, videos: kept.length, of: videos.length, estimateBytes: fixed + kept.reduce((a, b) => a + b, 0) };
  });
}

/**
 * Save media for cached bookmarks (all of them, or `ids`), newest first. Resumable: entries already on disk are
 * skipped, failed ones are retried. Refuses to start when the estimate passes the 4 GB budget or the free space.
 */
export async function downloadStoredMedia({ ids = null, maxVideoMb = null, dryRun = false, onProgress = null } = {}) {
  const store = loadStore();
  const maxVideoBytes = maxVideoMb == null ? null : maxVideoMb * 1e6;
  const items = (ids ? ids.map((id) => store.items[String(id)]).filter(Boolean) : Object.values(store.items))
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));

  const queue = [];
  const entries = [];
  let overCap = 0;
  let estimate = 0;
  for (const item of items) {
    for (const { prefix, media } of mediaSources(item)) {
      media.forEach((entry, index) => {
        entries.push(entry);
        const want = plan(item.id, `${prefix}${pad(index)}`, entry, maxVideoBytes);
        if (want.overCap) overCap += 1;
        if (isComplete(entry, want)) return;
        queue.push({ entry, want, postId: item.id });
        if (want.main && !onDisk(want.main)) estimate += estimateBytes(entry);
        if (want.preview && !onDisk(want.preview)) estimate += 120e3;
        if (want.frames?.length) estimate += want.frames.length * 150e3;
      });
    }
  }

  const free = freeBytes();
  const limit = Math.min(BUDGET_BYTES, free - KEEP_FREE_BYTES);
  const summary = {
    posts: new Set(queue.map((job) => job.postId)).size,
    entries: queue.length,
    estimateBytes: estimate,
    freeBytes: free,
    limitBytes: limit,
    maxVideoMb,
    videosOverCap: overCap,
    ffmpeg: hasFfmpeg(),
  };
  if (dryRun) return { dryRun: true, ...summary, overBudget: estimate > limit, capTable: capTable(entries) };
  if (estimate > limit) {
    throw new XAccessError(
      `Media would take about ${(estimate / 1e9).toFixed(1)} GB; the limit is ${(limit / 1e9).toFixed(1)} GB (4 GB budget, 1 GB kept free).`,
      { hint: 'Run with --dry-run to see sizes per cap, then pass --max-video-mb N to skip larger videos (their preview and frames are still saved).' },
    );
  }

  gate.until = 0;
  gate.limited = 0;
  const result = { ...summary, saved: 0, failed: 0, bytes: 0, causes: {}, stoppedReason: null };
  let done = 0;
  let next = 0;

  async function worker() {
    while (next < queue.length && !result.stoppedReason) {
      const job = queue[next++];
      const outcome = await saveEntry(job.entry, job.want);
      result.bytes += outcome.bytes;
      if (outcome.ok) result.saved += 1;
      else {
        result.failed += 1;
        result.causes[outcome.cause] = (result.causes[outcome.cause] ?? 0) + 1;
        if (outcome.cause === 'disk-full') result.stoppedReason = 'disk-full';
        if (outcome.cause === 'http-429' && gate.limited >= MAX_RETRIES * CONCURRENCY) result.stoppedReason = 'rate-limited';
      }
      done += 1;
      if (done % SAVE_EVERY === 0) saveStore(store);
      onProgress?.({ done, total: queue.length, bytes: result.bytes });
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  saveStore(store);
  return result;
}
