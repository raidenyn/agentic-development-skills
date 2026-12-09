# OpenCode Catalog Refresh README Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** Find, with recorded evidence, what makes OpenCode v2.4.6 refresh its cached skill catalog, then
correct the README's OpenCode install section and add a line on checking the cached release.

**Architecture:** An experiment on a scratch cache and a private OpenCode server, written up in the change's
`evidence/opencode-refresh.md`; then a two-line README edit that matches that evidence. No code changes.

**Tech Stack:** OpenCode v2.4.6 CLI (`opencode serve`, `opencode api`, `opencode debug paths`), bash, jq,
Markdown.

**Spec:** `specs/skill-distribution-catalogs/spec.md` and `design.md` in this change folder; the task file is
issue #173.

## Global Constraints

- Folder selection: the v2.4.6 server takes a request's folder from the query parameter
  `location[directory]`, else the header `x-opencode-directory`, else its own working directory, and the
  CLI client sends its own working directory in that header. So every `env_oc` client command runs from
  `<scratchpad>/oc/start` and names its folder with `--param 'location[directory]=<folder>'` (or
  `-H 'x-opencode-directory:<folder>'`), confirmed against the OpenAPI document.
- Do not change OpenCode, `scripts/` or `.github/workflows/`; edit only the "### OpenCode (updates
  automatically)" section of `README.md`; add no dependencies.
- Never restart the shared background service (`opencode service ...`) and never write under the real
  `~/.cache/opencode`, `~/.local/state/opencode`, `~/.local/share/opencode` or `~/.config/opencode`;
  other sessions use them. Exempt: the `cli starting` log lines that read-only CLI calls made without
  `env_oc` (Step 1) append to the real log.
- Every `opencode api` and `opencode reload` in the experiment carries
  `--server http://127.0.0.1:<port>` of the private server; without it they reach the background service.
- Never print the password in `~/.local/state/opencode/service.json`; read only its `version`.
- Scratch folders live in the session's scratchpad, not the worktree.
- Catalog URL: `https://raidenyn.github.io/agentic-development-skills/opencode/`; latest release `1.5.0`;
  stale value used `1.4.0`.
- Conventional Commits; `docs:` for the README and the evidence.

## Review Focus

- A scratch variable or a missing `--server` that reaches shared state: every real `.opencode-version`
  with its mtime, and `ls -la ~/.config/opencode`, must equal the baseline (Task 1 Step 6).
- A rewritten `.opencode-version` that OpenCode never compares: without the fallback (removed catalog
  folder) every trigger would look like "no refresh" (Task 1 Step 3).
- A refresh that fails part-way (the 11:37 rename errors): grep `failed to refresh skill` after each
  trigger (Task 1 Step 4).
- A request that opens a different folder than intended (the client sends its own working directory):
  run clients from the start folder, name the folder by `location[directory]`, and check each trigger's
  `location services booted` lines (Task 1 Step 4 validity rule).
- A refresh read too early, or caused by the re-stale itself: poll for 30 s after each trigger and take a
  control read after each re-stale (Task 1 Steps 3-4).
- A README that promises a refresh on every folder open when only the first one per server start
  refreshes: trigger (f) and its wording rule (Task 1 Step 4, Task 2 Step 1).
- New README text cut off on a phone: a short two-line command, and a retake after shortening
  (Task 2 Step 2, Task 3 Step 3).

---

## Task 1: Record what refreshes the cached catalog (tasks 1.1-1.3)

**Files:**
- Create: `openspec/changes/readme-opencode-catalog-refresh/evidence/opencode-refresh.md`

**Interfaces:**
- Produces: the evidence file's top section `## Finding`, one line per trigger in the form
  `- <trigger>: refreshes | does not refresh | refresh failed | inconclusive (<reason>) (<before> -> <after>, private serve, <staleness method>)`;
  Task 2 words the README from it and never uses an `inconclusive` line.

- [ ] **Step 1: Baseline.** Run and paste with output under `## Baseline`: `opencode --version`,
  `opencode service status`, `jq -r .version ~/.local/state/opencode/service.json`, `opencode debug paths`,
  `for f in ~/.cache/opencode/skills/*/*/.opencode-version; do echo "$(cat "$f") $(stat -c %y "$f") $f"; done`,
  `ls -la ~/.config/opencode`, `ls -la /tmp/opencode` (shared; `XDG_*` does not move it), and
  `curl -s https://raidenyn.github.io/agentic-development-skills/opencode/index.json | jq -r '.skills[] | select(.name=="task-run") | .version'`.
  Expected: `2.4.6`, a service URL, `2.4.5` (or the current service version), cache `~/.cache/opencode`,
  `1.5.0` for all 12 skills, `1.5.0`.
- [ ] **Step 2: Scratch setup.** In `<scratchpad>/oc/` create `cache`, `state`, `data`; copy
  `~/.cache/opencode/skills`, `~/.cache/opencode/npm` and `~/.cache/opencode/bin` into
  `<scratchpad>/oc/cache/opencode/`, so plugins need no reinstall (allow a long start timeout anyway, and
  note the loaded plugins in the evidence). Config is read from the real
  `~/.config/opencode` (read only), so the catalog URL is the same; copy auth into the scratch `data` only
  if the server refuses to start without it. Define `env_oc` as
  `XDG_CACHE_HOME=<scratchpad>/oc/cache XDG_STATE_HOME=<scratchpad>/oc/state XDG_DATA_HOME=<scratchpad>/oc/data`
  and `ver()` printing every scratch `.opencode-version` with its file; `settle()` runs `ver()` every
  second for 30 seconds and prints the time of any change. Make two project folders `<scratchpad>/oc/p1`
  and `<scratchpad>/oc/p2`, each `git init`, and a start folder `<scratchpad>/oc/start` that is neither.
- [ ] **Step 3: Staleness method.** Define `restale()` writing `1.4.0` into every scratch
  `.opencode-version`, then running `settle()` as a control: if the control moves, record "re-stale alone
  refreshes". On the first moving control with a rewritten marker, mark the trigger that follows
  `inconclusive (re-stale refreshed)`, switch `restale()` to the removed-folder method and repeat every
  trigger already measured with it. If a control moves under the removed-folder method too, stop and ask
  the owner by `task-run`. Fallback rule: if no trigger of Step 4 ever moves a rewritten marker, switch
  `restale()` to removing the scratch catalog folder and run Step 4 again; record which method each result
  used.
- [ ] **Step 4: Each trigger, `restale()` before it, one folder at a time.** First, a throwaway run: start
  the server as below, fetch its OpenAPI document, pick the operation that accepts
  `location[directory]` (e.g. the one listing agents or skills), stop the server, and `restale()`. Then
  the measured run. Fetch the document with
  `env_oc opencode api --server http://127.0.0.1:<port> GET <doc path>` (try `/doc`, then the path the
  server's root or `opencode api --help` names; record the path found). If the throwaway run shows a
  `location services booted directory=<start>` line caused by the client, make every folder request of
  the measured run with `curl -s 'http://127.0.0.1:<port>/<path>?location%5Bdirectory%5D=<folder>'`
  (adding the server's auth header if it asks for one) instead of `opencode api`. From
  `<scratchpad>/oc/start` run `env_oc opencode serve --hostname=127.0.0.1 --port=<free port> --print-logs > <scratchpad>/oc/serve.log 2>&1`
  in the background; readiness is a port check only (e.g. `bash -c 'echo > /dev/tcp/127.0.0.1/<port>'`),
  never a request with a location. Call the picked operation, from `<scratchpad>/oc/start`, as
  `env_oc opencode api --server http://127.0.0.1:<port> <operation> --param 'location[directory]=<folder>'`. For each
  trigger record the command, `ver()` before, `settle()` after, the `location services booted` and
  `location services reloaded count=N` lines, and the `failed to refresh skill` lines from both
  `<scratchpad>/oc/serve.log` and `<scratchpad>/oc/data/opencode/log/opencode.log`; if both logs are
  empty, record the log as missing, not clean. Validity: (c), (e) and the second read of (g) must show
  exactly one new `location services booted` line whose `directory=` is the intended folder; (a), (b)
  and the first read of (g) must show none; (d) may show `booted` lines for `p1` only, recorded as part
  of its result; (f) must show none. Otherwise mark the trigger `inconclusive (opened <dir>)`. Exception: if the throwaway run shows
  `booted directory=<start>` with no request made, that is the server's own start behaviour; record it
  under (a) and (g) as part of the result and exempt that one line from the "none" rule:
  (a) server start: read after the port answers;
  (b) `env_oc opencode reload --server http://127.0.0.1:<port>` with no folder open;
  (c) first `p1` request;
  (d) `env_oc opencode reload --server http://127.0.0.1:<port>` with `p1` open;
  (e) first `p2` request;
  (f) a repeated `p1` request while `p1` is already booted: first `restale()`, make one `p1` request and
  `settle()`; if it shows a `booted` line for `p1`, its reading is its own Finding line, "first open after
  a reload". Then make a second `p1` request and confirm it shows no new `booted` line, then `restale()`
  and measure (f);
  (g) stop and start the server: read after the port answers; if that read moved, `restale()`; then read
  after its first `p1` request.
  Stop the server at the end.
- [ ] **Step 5: Background service, read-only.** Under `## Earlier observations`, quote from
  `~/.local/share/opencode/log/opencode.log` the 2026-12-09 `location services reloaded count=0` lines of
  run `e677621c` and the start and refresh lines of run `ba0a25e4` around 11:37, including its
  `failed to refresh skill` lines. Trigger nothing on the service.
- [ ] **Step 6: Shared state untouched.** Repeat the Step 1 `for ... .opencode-version` loop and
  `ls -la ~/.config/opencode`; both equal the baseline. Compare `ls -la /tmp/opencode` too and record
  whether any difference comes from the experiment's run ids. `grep` the real
  `~/.local/share/opencode/log/opencode.log` for the run ids of the `env_oc` commands, taken from the
  scratch logs; expect no lines. Paste under `## Shared state after`.
- [ ] **Step 7: Write `## Finding`** at the top, by the Interfaces format. If no trigger refreshes the
  catalog, stop here and ask the owner by `task-run` (task's "If it does not fit").
- [ ] **Step 8: Commit.** `git add openspec/changes/readme-opencode-catalog-refresh/evidence && git commit -m "docs: record what refreshes the OpenCode skill cache"`.

## Task 2: Correct the README (task 2.1)

**Files:**
- Modify: `README.md:74` (section "### OpenCode (updates automatically)", lines 64-74)

**Interfaces:**
- Consumes: `## Finding` of Task 1.

- [ ] **Step 1: Replace the sentence** "Every skill in the catalog loads, and a new release is picked up at
  the next start or config reload." with one that keeps "Every skill in the catalog loads" and names only
  the triggers the Finding marks `refreshes`; when the Finding shows a config reload does not refresh, say
  so in a few words, since readers were told it does, naming the case shown (with or without a folder
  open) when the two differ. If a trigger refreshed only under the removed-folder method, say it picks up
  the catalog when the cached copy is missing, not for a stale one. Unless trigger (f) refreshes, say the refresh happens the first time a
  folder is opened since the server started, not on every open.
- [ ] **Step 2: Add the check** right after it: one sentence saying how to see the cached release, which
  also says `opencode debug paths` prints the cache folder when it is not `~/.cache/opencode`, then a
  `bash` code block of two lines: `cd ~/.cache/opencode/skills` and
  `grep . */task-run/.opencode-version` (the file has no trailing newline; `grep` ends the line and names
  the file when there are several catalogs). Nothing else is added to the section.
- [ ] **Step 3: Check the spec.** Each scenario of `specs/skill-distribution-catalogs/spec.md` holds for the
  new text; run the two README lines once and see `1.5.0` on its own line (with several catalog folders, one `<hash>/task-run/.opencode-version:1.5.0` line each).
- [ ] **Step 4: Commit.** At archive, sync adds the two README requirements to
  `openspec/specs/skill-distribution-catalogs/spec.md` and one clause to its Purpose saying it also covers
  the README's OpenCode install section. `git add README.md && git commit -m "docs(readme): say when OpenCode picks up a new skill release"`.

## Task 3: Checks and iPhone proof (tasks 3.1-3.2)

**Files:**
- Create: `openspec/changes/readme-opencode-catalog-refresh/evidence/iphone-readme.png`

- [ ] **Step 1: Standard checks.** `pnpm install --frozen-lockfile`, then `pnpm run check`,
  `node scripts/skills.mts validate`, `claude plugin validate .`. Expected: all exit 0.
- [ ] **Step 2: Push.** `git push -u origin HEAD` once verify passed for the tree.
- [ ] **Step 3: iPhone.** Using the `homepc` skill, find a physical iPhone; open
  `https://github.com/raidenyn/agentic-development-skills/blob/<branch>/README.md#opencode-updates-automatically`
  in the GitHub app; screenshot the section showing the new sentence and the check command with no cut-off
  text; save it as `evidence/iphone-readme.png`. If any new text is cut off, shorten it, re-run Step 1,
  push and take the screenshot again; the existing JSON block's long line is not new text. A simulator, emulator, Android phone or browser window does
  not count. If no physical iPhone is reachable, park by `task-run`'s Park with the reason.
- [ ] **Step 4: Commit and push** the screenshot (`docs: add iPhone proof of the OpenCode README section`),
  before the pull request is opened.
