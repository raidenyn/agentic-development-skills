## Context

`README.md` (lines 64-74 on `origin/main` 7c44d43f) tells OpenCode users to add the catalog URL
`https://raidenyn.github.io/agentic-development-skills/opencode/` to `opencode.jsonc` and says "a new
release is picked up at the next start or config reload". OpenCode v2.4.6 caches the catalog under
`<cache>/skills/<sha1 of the catalog URL>/<skill>/`, one `.opencode-version` file per skill;
`opencode debug paths` prints the cache folder (`~/.cache/opencode` on this machine). The build writes
`opencode/index.json` with a `version` per skill (`scripts/skills/pages.mts`).

Observed so far (`~/.local/share/opencode/log/opencode.log`): v1.5.0 was published at 2026-12-09
11:31:47Z. The `opencode reload` runs from 11:32 to 11:35 (CLI v2.4.6) reached the background service,
run `e677621c` (`serve --service`, v2.4.5 per `~/.local/state/opencode/service.json`), with no folder open:
each logged `location services reloaded count=0`, and `task-run/.opencode-version` stayed `1.4.0`. The
refresh to `1.5.0` came at 11:37 in a newly started private server, run `ba0a25e4`
(`serve --hostname=127.0.0.1 --port=35091`, started 11:37:33), as it opened a worktree folder; it logged
eight `failed to refresh skill` rename errors while two folders loaded together, yet all 12 skills ended
at `1.5.0`; `.opencode-version` was written about three seconds after the folder booted. Every private
`serve` run also logged `location services booted directory=/home/dev/repos` about a second after start
(its working directory or the client's first request), before the worktree folder. The server watches
each cached skill folder, so rewriting the cache under a running server is itself an event. The
2026-12-07 refresh was also in a `serve` process (run `fd9ee0fa`). A server start has never
been separated from a first folder open, and a reload with a folder open has never been tried. No release newer than 1.5.0 exists, so a refresh can only be observed on a cache made stale on
purpose.

Constraints: no change to OpenCode or the catalog build (`scripts/`, `.github/workflows/`); only the
OpenCode README section; no new dependencies. Other OpenCode sessions on this machine, including the
conductor's runs, use the shared background service and the real cache.

## Goals / Non-Goals

**Goals:**
- Evidence of what refreshes the cached catalog: each trigger tried, with `.opencode-version` before and
  after.
- A README sentence that matches the evidence, and one line on how to check the cached release.

**Non-Goals:**
- Changing OpenCode, the catalog build or how releases are published.
- Other README sections, other hosts, or forcing a refresh in OpenCode.

## Decisions

1. **Isolated experiment.** Run each trigger against a scratch cache (`XDG_CACHE_HOME`, and
   `XDG_STATE_HOME`/`XDG_DATA_HOME` when OpenCode keeps catalog state there) with the real config, driving
   a private `opencode serve --hostname=127.0.0.1 --port=<free>` server, so the catalog URL and binary are the real ones and the shared service and
   cache are untouched. Rejected: experimenting on the shared background service (disturbs other
   sessions) and rewriting the sentence from the two old observations alone (no per-trigger evidence).
   Every `opencode api` and `opencode reload` in the experiment carries `--server http://127.0.0.1:<port>`;
   without it they reach the background service.
2. **Simulated staleness.** Seed the scratch cache with a copy of the real catalog and set every
   `.opencode-version` to `1.4.0`. If OpenCode does not refetch on that (its check may use other state),
   remove the catalog folder instead, so a refresh shows as the folder coming back with `1.5.0`. The
   evidence records which method was used, since a "missing" cache and a "stale" cache may refresh on
   different triggers; the README claims only what was shown for a stale cache, or says so when only the
   missing-cache case could be shown.
3. **Triggers, in order, each with a before and after read:** start the server from a scratch folder that
   is neither `p1` nor `p2`, and probe readiness only by a port check, which carries no location. The
   v2.4.6 server takes a request's folder from `location[directory]`, else the `x-opencode-directory`
   header, else its own working directory, and the CLI sends its working directory in that header: so run
   every client command from that start folder, name the folder by `location[directory]`, and fetch the
   OpenAPI document in a throwaway server run before the measured one.
   (a) start the private server, read once the port answers and before any request with a folder; (b) `opencode reload --server <url>` with no folder
   open; (c) the first request for `p1`; (d) `opencode reload --server <url>` with `p1` open;
   (e) the first request for `p2`; (f) a repeated request for `p1` while `p1` is
   already booted, the common case of a long-lived service; (g) stop and start the server, read after the
   port answers and again after its first request for `p1`. Open one folder at a time. Re-stale the
   cache before each trigger so each result stands alone. A refresh is not instant: after each trigger,
   read every second for 30 seconds and record when the version changed; after each re-stale, wait the
   same window and read again as a control, and if the control moves, record "re-stale alone refreshes"
   and mark the trigger inconclusive. Record the `location services booted` lines for each trigger: a
   first open must show exactly one, for the intended folder; a reload with `p1` open may re-boot `p1`
   only, which is part of its result; every other trigger must show none; else the trigger is
   inconclusive. Before (f), re-stale, make one `p1` request and poll: a re-boot of `p1` after the
   reload is its own result, "first open after a reload"; then confirm a second `p1` request boots nothing.
   A boot of the start folder that no request caused is the server's own start behaviour and part of
   (a) and (g). On the first moving control with a rewritten marker, switch to the removed-folder method
   and repeat the triggers already measured. In (g), re-stale between the two reads when the first moved. The README uses no inconclusive result. For each, record the `location services reloaded count=N`
   lines and grep the private server's log for `failed to refresh skill`, so a failed refresh is not
   mistaken for no refresh. The request with a `directory` is an operation picked from the server's
   OpenAPI document; record it as run.
4. **Background service, read-only.** Quote the existing log lines of the 2026-12-09 reloads (run
   `e677621c`) and of the 11:37 refresh (run `ba0a25e4`), and record the service's version
   (`opencode service status`, the `version` of `service.json`, never its password); never restart it or
   rewrite its cache. The README says which case each claim was shown for (for example, reload with a
   folder open).
5. **README wording.** Keep the heading. Replace the sentence with what the evidence shows (for example
   "a new release is picked up the first time OpenCode opens a project folder after the release; a config
   reload does not refetch it" — final words follow the evidence; "the first time since the server
   started" unless a repeated open refreshes) and add one check: one sentence that also says
   `opencode debug paths` prints the cache folder when it is not `~/.cache/opencode`, followed by a short
   two-line code block, `cd ~/.cache/opencode/skills` then `grep . */task-run/.opencode-version`
   (`grep` ends the line, since the file has no trailing newline, and prefixes each file when there are
   several catalogs). If the iPhone screenshot shows any new text cut off, shorten it and take it again;
   the existing JSON block above is not new text.
6. **Evidence file.** `openspec/changes/readme-opencode-catalog-refresh/evidence/opencode-refresh.md`:
   OpenCode version, server mode, staleness method, and per trigger the commands with their output.

## Risks / Trade-offs

- [The private server refreshes on different triggers than the background service] → Record the server
  mode with each result; confirm on the background service read-only (Decision 4); word the README for
  what was shown.
- [OpenCode ignores a rewritten `.opencode-version`] → Fall back to removing the catalog folder
  (Decision 2) and record it.
- [No trigger refreshes the catalog without changing OpenCode] → Stop and report what was found, per the
  task's "If it does not fit".
- [The scratch environment leaks into the real one, e.g. a wrong `XDG_*` variable or a missing
  `--server`] → Compare every real `~/.cache/opencode/skills/*/*/.opencode-version` with its mtime, and
  `ls -la ~/.config/opencode`, before and after the experiments; they must not change.
- [A refresh fails part-way, as the 11:37 rename errors did] → Grep for `failed to refresh skill` after
  each trigger and record it with the result.

## Migration Plan

None: documentation only. Rollback is reverting the README commit.

## Open Questions

None for the owner; which staleness method OpenCode honours is settled during apply by Decision 2.
