## Design Summary

Input: the task file of issue #173 ("Say when OpenCode picks up a new skill release"), which is the
design approval for this change.

`README.md`, section "### OpenCode (updates automatically)", says a new release "is picked up at the next
start or config reload". On 2026-12-09, after v1.5.0 was published (11:31:47Z), `opencode reload` ran
several times (CLI v2.4.6, reaching the background service, which runs v2.4.5 with no folder open: each
reload logged `location services reloaded count=0`) and the cached `task-run/.opencode-version` stayed at
`1.4.0`. This change finds out, on this machine's
OpenCode v2.4.6, what really refreshes the cached catalog, records the commands and the
`.opencode-version` before and after each one in the change's evidence, then corrects that one sentence
and adds one line on how to check the cached version.

What the reconcile found (filled-in facts, no scope change):

- The section is at `README.md` lines 64-74 on `origin/main` (7c44d43f); the sentence is line 74.
- OpenCode keeps the catalog under `<cache>/skills/<sha1 of the catalog URL>/<skill>/`, with a
  `.opencode-version` file per skill; `opencode debug paths` prints `cache` as `~/.cache/opencode` here.
  The repository already relies on that folder layout (`src/hook-runtime/lib/opencode-release.mts`,
  test "the runtime reads the stamp the build writes" in `scripts/skills/pages.test.mts`).
- Today the cache already holds `1.5.0`: every file is dated 2026-12-09 11:37, and
  `~/.local/share/opencode/log/opencode.log` shows that refresh in a newly started private server (run
  `ba0a25e4`, `serve --hostname=127.0.0.1 --port=35091`, started 11:37:33) as it opened a worktree
  folder, with eight `failed to refresh skill` rename errors while two folders loaded together; all 12
  skills still ended at `1.5.0`. The 2026-12-07 refresh was also in a `serve` process (run `fd9ee0fa`).
  So far a server start was never separated from a first folder open. That fits the task's note that opening a
  folder refreshed the cache on 2026-12-07. Since no newer release exists, the investigation must make
  a cache stale on purpose to observe a refresh.
- `opencode` v2.4.6 has `serve` (a server on a given host and port), `service start|restart|stop|status`
  (the shared background service), `api` and `reload` (both take `--server <url>`; without it they go to
  the background service) and `debug paths`.

## Alternatives Considered

### Alternative A: Rewrite the sentence from the task's two observations only
- **Approach**: Replace "next start or config reload" with "when OpenCode opens a project folder", based
  on the 2026-12-07 and 2026-12-09 observations, with no new experiment.
- **Pros**: Smallest change; no touching of OpenCode state.
- **Cons**: Unproven: a server start was never isolated from opening a folder, and the acceptance
  criterion "What refreshes the cache" needs before/after evidence for each trigger.
- **Why not chosen**: Fails an acceptance criterion and may repeat the same kind of wrong claim.

### Alternative B: Experiment on the shared background service and real cache
- **Approach**: Make the real `~/.cache/opencode` catalog stale, then run `opencode service restart`,
  config reload and open a folder on the running background service.
- **Pros**: Exactly the setup README readers have.
- **Cons**: Restarting the shared service and rewriting the shared cache disturbs other OpenCode sessions
  on this machine (the conductor's runs use it), and a failed refresh would leave every session on a stale
  or missing catalog.
- **Why not chosen**: The risk to concurrent runs is not needed to answer the question.

### Alternative C: Experiment on an isolated cache with a private OpenCode server (chosen)
- **Approach**: Point `XDG_CACHE_HOME` (and `XDG_STATE_HOME`/`XDG_DATA_HOME` as needed) at a scratch
  directory seeded with a stale copy of the catalog, keep the real config (so the catalog URL is the
  same), and drive a private `opencode serve --hostname=127.0.0.1 --port=<free>` server: start it, reload its
  config with and without a folder open, open folders, and restart it, reading `.opencode-version` before and after each step.
- **Pros**: Same OpenCode binary, config and catalog URL; each trigger isolated; nothing shared is touched.
- **Cons**: A private server may differ from the background service in when it loads skills; the evidence
  must say which server mode each observation came from.
- **Why chosen**: Gives before/after evidence per trigger without risk to other sessions.

## Agreed Approach

Alternative C. Implementation steps, in order:

1. Seed the isolated cache by copying the real catalog folder, then make it stale by writing `1.4.0`
   into each `.opencode-version` (and, if OpenCode ignores that file, by removing the catalog folder, so a
   refresh shows up as the folder reappearing with `1.5.0`). Record which staleness method was used.
2. Try, one at a time, reading every `.opencode-version` in the isolated catalog before and after each:
   (a) starting the private server with no folder open, (b) a config reload with no folder open, (c) the
   first open of a project folder, (d) a config reload with that folder open, (e) opening a second
   project folder on the running server, (f) a repeated open of the first folder, (g) restarting the
   server, read before and after its first folder open; each read polled for 30 seconds (design.md
   Decision 3). Record each command and its output in
   `evidence/opencode-refresh.md` in the change folder, with the OpenCode version and server mode.
3. Quote the existing background-service log lines of the 2026-12-09 reloads and the private server's
   11:37 refresh as read-only evidence; never restart the service or rewrite its cache.
4. Rewrite README line 74 to say what refreshes the catalog, matching the evidence, and add one line with
   a short check command (`cd ~/.cache/opencode/skills` then `grep . */task-run/.opencode-version`, with
   `opencode debug paths` for a cache folder elsewhere). Keep the section heading.
5. The iPhone check and the standard checks, by the task's acceptance criteria.

If no trigger refreshes the cache without changing OpenCode, stop and report what was found (task's "If
it does not fit").

## Key Decisions

- Experiments run on an isolated cache and a private `opencode serve` server, never on the shared
  background service or the real cache (Alternative C); every `opencode api` and `opencode reload` in them
  carries `--server`.
- Staleness is simulated, since no release newer than 1.5.0 exists.
- The README keeps the heading "OpenCode (updates automatically)"; the task allows the corrected
  sentence and one added check in that section. The check is read as one short sentence with its command
  in a code block (for the phone) and the `opencode debug paths` pointer in the same sentence.
- One capability, `skill-distribution-catalogs`, gains two README requirements; no shipped behaviour
  changes.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — one capability, `skill-distribution-catalogs`, gains README requirements
- No breaking spec change: holds — no requirement removed or renamed, no behaviour changes
- No migration: holds — documentation only
- Small work (8 or fewer checkboxes): holds — 6 checkboxes in tasks.md
- No sensitive area: holds — no security, money, data loss or irreversible action; the experiment works on a scratch cache, and no Ask or Stop row of the decision policy describes the work
Re-check: holds
Batched review: 5 rounds, clean

## Decided without you

- Review mode: batch (criteria).
- Re-check: holds
- Batched review: 5 rounds, clean
- Batched review low findings of the last round, all fixed: measured "first open after a reload" with its own re-stale; one order for a moving control (switch to removed-folder and repeat); a server-caused boot of the start folder counts as start behaviour; `/tmp/opencode` added to the shared-state check; iPhone screenshot listed in Impact; spec cites the evidence by change name, and sync adds a Purpose clause.
- Reviewer: claudeAgent/claude-fable-5-2#medium for planning reviews (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- "One line on how to check the cached version" is read as one sentence plus its command in a code block, so the command is not cut off on a phone.
- Experiments use an isolated cache and a private `opencode serve` server instead of the shared background service, so other OpenCode sessions on this machine are not disturbed.
- Staleness is simulated by rewriting the cached `.opencode-version` (fallback: removing the catalog folder), since the cache already holds the latest release 1.5.0.
- Reviewer: claudeAgent/claude-fable-5-2#medium for apply reviews and the head review (owner instruction: "Use claudeAgent/claude-fable-5-2#medium for review.")
- Whole-branch review: 2 rounds, clean. Round 1 (head d2a49fd) found 0 critical, 0 high, 8 low; all 8 were fixed. Round 2 (head cfd6810) found 0 critical, 0 high, 2 low; those two wording nits were then fixed in `evidence/opencode-refresh.md`, inside this change folder.
- Executor: the plan was implemented and checked directly in this session rather than with fresh per-task subagents, because the live OpenCode experiment needed tight control of the shared machine state and its real cache and service. Every plan step was run and verified by hand.
- Head review: 1 round, reviewer claudeAgent/claude-fable-5-2#medium, 0 critical, 0 high, 3 low. Fixed: `README.md` now says "the first time OpenCode opens each project folder since the server started" (was "on a running server"). Accepted without change: the "On OpenCode 2.4.6" version hedge is enough, so no server-mode note was added. Left as history: the archived `proposal.md` and `plan.md` still mention the waived iPhone screenshot, and `finalize.md`'s template "Next step" predates the archive; the waiver is recorded in `tasks.md` and in the question entry below.

## Questions to the owner

### 2026-12-09: Physical iPhone needed for the readability check

Resume in phase: implement.

Parked: the criterion needs a physical iPhone, and neither home device has one reachable (the PC lists two Android phones, and the Mac reports no iOS device).

Question: connect and trust a physical iPhone on the PC or Mac, or say how you want the iPhone readability check resolved. The evidence, README edit and checks are done at 5e12a5f on the branch, and I will take the screenshot and open the pull request once an iPhone is reachable.

Answer (2026-12-09, owner): drop the iPhone criterion. The physical-iPhone readability proof is waived; no screenshot is required and the pull request may open without it.

## Open Questions

- None for the owner. Whether OpenCode honours a rewritten `.opencode-version` is settled during apply by the fallback above.
