# CLI reference

```
node src/cli.js <command> [args] [--flags]
```

Every command accepts `--json` for machine-readable output and `--help` / `-h`.

| Command | Purpose |
| --- | --- |
| `doctor` | Read-only health checks |
| `whoami` | Show the logged-in account |
| `list` | One page of bookmarks, live from X or from a local folder |
| `sync` | Page bookmarks into the local cache, then expand new ones |
| `expand` | Fetch threads, author replies, top replies, and article text |
| `search` | Search the cache |
| `get` | One post as Markdown, from cache or X |
| `folders` | Folder tree with counts and tags |
| `assign` | Add or remove folder membership |
| `folder-create` | Create a folder (nested allowed) |
| `folder-delete` | Delete a local folder subtree |
| `tag` | Add or remove a tag |
| `tags` | List tags with counts |
| `links` | Fetch OG images and titles for external links |
| `view` | Generate and open the HTML viewer |
| `people` | Draw and open the map of the people you follow |
| `people sync` | Capture what the map is drawn from |
| `media` | Resolve or download post media |
| `export` | Markdown or JSON export |
| `safety` | Current write gate, cooldown, and budget |
| `cobalt-check` | Ping the cobalt instance |

## Reads

```powershell
node src/cli.js doctor [--json]
node src/cli.js whoami [--json]
node src/cli.js list [--folder PATH] [--limit 20] [--cursor CURSOR] [--json]
node src/cli.js sync [--pages 50] [--full] [--no-expand] [--json]
node src/cli.js expand [--limit 50] [--id POST] [--refresh] [--wait] [--json]
node src/cli.js search "terms" [--author NAME] [--folder PATH] [--tag TAG]
                            [--since 2025-01-01] [--until 2025-12-31]
                            [--type photo|video|gif|any] [--limit 50] [--json]
node src/cli.js get <post id> [--json]
node src/cli.js folders [--refresh] [--sync] [--json]
node src/cli.js tags [--json]
```

- `list --folder` on a local folder reads the cache and includes subfolders. On an X folder it fetches live.
- `sync --full` walks until it stops adding new posts; without it, sync stops at the first page with nothing new.
- `sync` expands the posts it added unless `--no-expand` is passed.
- `expand` works through unexpanded bookmarks newest first, one read per post, and saves every 10. `--wait` sleeps through X cooldowns and continues; without it the run stops and prints when to resume. `--id` expands one post, `--refresh` refetches.
- `get` prints the post as Markdown with the replied-to posts, the article, the thread, the author's replies, and top replies.
- `search` requires the cache. Run `sync` first.
- Every listed post prints a `local:` line with a `file://` link into `data/view.html#post=<id>`, which opens the viewer at that post.

## Local organization

```powershell
node src/cli.js assign "Design/Frontend" 1759123456789012345 1759123456789012346
node src/cli.js assign "Design/Frontend" 1759123456789012345 --remove
node src/cli.js folder-create "Design/Frontend/Glass"
node src/cli.js folder-delete "Design/Frontend/Glass"
node src/cli.js tag claude 1759123456789012345
node src/cli.js tag claude 1759123456789012345 --remove
```

Local operations never contact X. Missing folders are created on first assign. Only cached posts can be filed or tagged.

## X folders (Premium, gated writes)

```powershell
# .env: X_ALLOW_WRITES=true
node src/cli.js assign "Reading" 1759123456789012345 --x --yes
node src/cli.js folder-create "Reading" --x --yes
```

Without `--yes` the command prints a preview and changes nothing. `--dry-run` forces the preview. X allows one folder per bookmark, so filing moves the post. Maximum 25 writes per call.

## Link previews

```powershell
node src/cli.js links [--limit 400] [--refresh] [--json]
```

Fetches the page behind each cached external link and stores its `og:image`, title, description, and site in the cache. Results are cached for 14 days in `data/link-previews.json`; misses retry after 3 days. Fetches run six at a time with a 7 second timeout. X and Twitter links are skipped because they need auth. Run it after a sync if you want cards in the viewer; `view` itself fetches nothing.

## Viewer

```powershell
node src/cli.js view [--no-open] [--out FILE] [--json]
```

Writes `data/view.html` by default and opens it in the default browser. Clicking media opens a lightbox in place; `Esc` or a click outside closes it. External links render as cards when `links` has run. `data/view.html#post=<id>` opens the viewer scrolled to one post and highlights it.

## People map

```powershell
node src/cli.js people sync [--wait] [--refresh] [--json]
node src/cli.js people [--no-open] [--out FILE] [--json]
```

`people sync` runs four steps in order: following list, pictures, who follows whom, recent posts. Progress goes to stderr. The last two are rate limited to about 50 people per 15 minutes. `--wait` sleeps through the pauses; without it the run stops, exits 0, and says to rerun (`--json` then includes `"stopped": "rate-limited"`). Rows are saved every 10 people and kept for 30 days; `--refresh` refetches them.

`people` reads `data/people.json` and writes `data/yggdrasil.html` with `yggdrasil-faces.js` beside it, then opens the page. It makes no X requests. Page anchors: `#p=<handle>`, `#b=<bucket id>`, `#q=<text>`, `#t=<n>`.

## Media and export

```powershell
node src/cli.js media 1759123456789012345
node src/cli.js media 1759123456789012345 --index 1 --download --out D:\media
node src/cli.js export --format markdown [--out FILE]
node src/cli.js export --format json [--out FILE]
```

`--out` on `media` means a directory; on `export` it means a file. Media downloads default to `data/media/<post id>/`.

```powershell
node src/cli.js media --backfill --dry-run
node src/cli.js media --backfill --max-video-mb 20 [--id POST] [--json]
```

`--backfill` saves every cached post's media to `data/media/<post id>/` and records `localPath`, `localPreview`, `localFrames` (or `localError`) on each media entry. `--dry-run` prints the count, estimated size and a per-cap table and downloads nothing. A run over 4 GB (or within 1 GB of a full disk) refuses to start. Exits 1 when any item failed; rerun to retry. See the README's "Local media" section.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | `XAccessError`, unexpected failure, or a failed `doctor` run |

Errors print the message plus a hint on the next line.
