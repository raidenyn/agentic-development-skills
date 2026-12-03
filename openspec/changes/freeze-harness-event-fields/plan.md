# Freeze the Harness Event Field Names Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (recommended here: the tasks are sequential evidence gathering with one owner pause, not independent code units) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Write the decision record that freezes the `harness.versions` and `harness.verify_run` field names, on evidence from both repositories' contract tests and agent-stats' store, with the decider's acceptance.

**Architecture:** No code changes. Evidence is gathered read-only into a private bundle in the git directory, shown to the owner through `task-run`'s Ask the owner, and copied unchanged into one ADR beside the RFC. The Verify phase report stays provisional (design D4) and moves to a follow-up task.

**Tech Stack:** Node 26 / pnpm (producer tests), Python 3 `unittest` and `sqlite3` (receiver tests, store queries), `agent-stats` CLI, `gh`.

**Spec:** `openspec/changes/freeze-harness-event-fields/specs/harness-event-freeze/spec.md`, with `design.md` (D1–D6, Publishing report output, Ship, Evidence bundle), `tasks.md`, and `brainstorm.md` (Evidence: starting test map and store recipe).

## Global Constraints

- Record path: `openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md`. The RFC file `rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md` MUST NOT change.
- No change to `src/`, `skills/`, `scripts/`, `.agents/`, agent-stats or server-config; no tool version bump; no new dependency.
- Store access is read-only: `sqlite3.connect("file:/var/lib/agent-stats/usage.db?mode=ro", uri=True)`, then `conn.backup()` into the bundle.
- Nothing published (PR, issue comment) contains a session id, a path under a home directory, or content; branch names not on `origin` become `branch-<n>`.
- Paths: `B="$(cd "$(git rev-parse --git-dir)" && pwd)/agent-harness/evidence-108"` (bundle, absolute) and `W="$B/work"` (checkouts and temporary files; the session scratchpad is not used, so a later session finds everything). Create both with `umask 077; mkdir -p "$W"; chmod 700 "$B" "$W"` before writing anything. Never commit them. Every command below uses these two variables.
- The bundle shares `<git dir>/agent-harness/` with the hook runtime's state. Do not clean that directory or remove or recreate this worktree while the run is open; harness commands do not touch `evidence-108`.
- The CLI is always invoked as `python3 /home/dev/.config/agent-stats/agent-stats` and the companion imports from `/home/dev/.config/agent-stats`, so both run one revision, recorded in Task 3 Step 2.
- A rename, removal or redefinition request, an unaccepted freeze or charged-block meaning, or no cited prior agreement to exclude `edit` from the first-run pass rate stops the task with no record and no pull request (design, Ship).
- A missing required assertion cell, or a failing or skipped cited test, stops the task before the owner is asked (design D2).

## Review Focus

- The receiver is on another host: `docker inspect` from the dev container may see no agent-stats container. Expected: the cutoff is recorded "unproven", counts are labeled "no cutoff", and the run goes on (D3, D4); Task 3 Step 2 handles it.
- A store schema newer than the recipe (renamed column, `user_version` > 8). Expected: Task 3 Step 1 prints the columns, and a missing column is named as an evidence gap rather than crashing the query; Task 3 Step 4 guards each query by the column list.
- A report run where one host has no phase table or prints `n/a` for first-run rate. Expected: criterion 1 unmet, no question to the owner on that evidence; Task 3 Step 5.
- Corrections whose summaries fall outside the 28-day window. Expected: rerun with a larger `--days` per design D3; Task 3 Step 3.
- The bundle disappears between the question and the answer (worktree recreated). Expected: regenerate the evidence and ask again; Task 5 Step 1.

---

### Task 1: Pinned revisions and contract test runs (tasks 1.1–1.2)

**Files:**
- Create (bundle, not committed): `$B/README.md`, `$B/tests-producer-*.txt`, `$B/tests-receiver.txt`

**Interfaces:**
- Produces: `PRODUCER_SHA`, `SERVER_SHA` (40-hex, in `$B/README.md` under "Pinned revisions"); `$W/producer` (worktree), `$W/server-config` (checkout).

- [ ] **Step 1: Pin and check out**

```bash
B="$(cd "$(git rev-parse --git-dir)" && pwd)/agent-harness/evidence-108"; W="$B/work"; umask 077; mkdir -p "$W"; chmod 700 "$B" "$W"
git fetch origin main && PRODUCER_SHA=$(git rev-parse origin/main)
SERVER_SHA=$(gh api repos/raidenyn/server-config/commits/main --jq .sha)
git worktree add --detach "$W/producer" "$PRODUCER_SHA"
gh repo clone raidenyn/server-config "$W/server-config" -- --filter=blob:none && git -C "$W/server-config" checkout --detach "$SERVER_SHA"
test "$(git -C "$W/producer" rev-parse HEAD)" = "$PRODUCER_SHA" && test "$(git -C "$W/server-config" rev-parse HEAD)" = "$SERVER_SHA"
```
Run the block with `set -e`; any failed command or mismatched HEAD stops the task here (a `task-run` stop), before any test runs.
Write both shas and the UTC time to `$B/README.md`.

- [ ] **Step 2: Run producer tests**

Run in `$W/producer`, each suite on its own with its real exit status (no pipe):
`pnpm install --frozen-lockfile > "$B/tests-producer-install.txt" 2>&1; echo "exit $?" >> "$B/tests-producer-install.txt"`, then the same form for `pnpm run test:unit` → `$B/tests-producer-unit.txt` and `pnpm run test:integration` → `$B/tests-producer-integration.txt`.
Expected: each file ends `exit 0`; summaries show 0 failed, 0 skipped. Record `git -C "$W/producer" rev-parse HEAD` = `PRODUCER_SHA` in `$B/README.md`.

- [ ] **Step 3: Run receiver tests**

Run in `$W/server-config/dev/.config/agent-stats`: `python3 -m unittest discover -s tests -v > "$B/tests-receiver.txt" 2>&1; echo "exit $?" >> "$B/tests-receiver.txt"`; record `git -C "$W/server-config" rev-parse HEAD` = `SERVER_SHA`.
Expected: ends `exit 0`, `OK`, no `skipped`. A failure or skip of a test the matrix cites is a blocker for Task 2 Step 3.

- [ ] **Step 4: Remove the producer worktree** (`git worktree remove "$W/producer"`) after the matrix is built in Task 2.

### Task 2: Assertion matrix (tasks 1.3–1.4)

**Files:**
- Create (bundle): `$B/matrix.md`

**Interfaces:**
- Consumes: `$W/producer`, `$W/server-config` from Task 1.
- Produces: `$B/matrix.md`, a table with columns Field, Value, Construction, Serialization, Parsing, Placement, Delivery; each cell `test-file::test-name — assertion line` or `missing` or `N/A (reason)`.

- [ ] **Step 1: Check the suspected cells first**: `exit_kind` `signal` and `spawn-error` (serialization in `tests/integrations/verify-gate/telemetry.test.mts` or `src/verify-gate/lib/report.test.mts`; parsing in `tests/test_verify.py`), `aborted` (construction, non-delivery per `verify-run-events` Aborted run, parsing; serialization N/A), `time_source` `receipt-late` parsing (not only placement). Use `grep -n` on the pinned checkouts and cite the exact assertion lines.
- [ ] **Step 2: Fill the rest of the matrix** from the starting map in `brainstorm.md` (Evidence), every field and every fixed-set value of both events, including envelope items (resource `service.name`, scope name `agent-harness`, body = event name, `timeUnixNano` decimal string, `intValue` as producer decimal string vs receiver tolerance of JSON integers, batching).
- [ ] **Step 3: Gate.** If any required cell is `missing`, or Task 1 shows a cited test failing or skipped: run `git worktree remove "$W/producer"`, send the owner the matrix in the task thread with the follow-ups (receiver tests in server-config, producer wire assertions here, each as its own task), and stop the turn as a `task-run` stop. Do not go on to Task 3.

### Task 3: Snapshot, reports and store counts (tasks 2.1–2.7)

**Files:**
- Create (bundle): `$B/usage.db` (snapshot), `$B/store-schema.txt`, `$B/cutoff.txt`, `$B/report-claude.raw.txt`, `$B/report-opencode.raw.txt`, `$B/report-*.pub.txt`, `$B/branch-map.json`, `$B/companion.py`, `$B/companion.txt`, `$B/companion-keys.json`, `$B/queries.py`, `$B/queries.txt`

**Interfaces:**
- Produces: `CUTOFF_NS` or `unproven` in `$B/cutoff.txt`; per-host counts in `$B/queries.txt` with host, repo (or `unassigned`) and window on every line.

- [ ] **Step 1: Snapshot.** `python3 -c` opening the store `mode=ro`, `conn.backup(sqlite3.connect(B+'/usage.db'))`; write size, sha256, UTC time to `$B/README.md`; write `PRAGMA user_version` and `PRAGMA table_info` of `sessions`, `session_versions`, `verify_runs`, `verify_turns`, `turns`, `events`, `counters`, `verify_meta`, `session_branch` to `$B/store-schema.txt`.
- [ ] **Step 2: Cutoff (D3).** Try `docker inspect` for the agent-stats container (start time, image, source revision label). Without a label, compare the source inside the running image (`docker cp <container>:/opt/agent-stats/agent-stats/agent_stats "$W/image-src"`, then `diff -r` against `dev/.config/agent-stats/agent_stats` at each candidate from `git -C "$W/server-config" log --format=%H 511025a^..$SERVER_SHA -- dev/.config/agent-stats`). Call the cutoff proved only when a matching revision R exists and `git -C "$W/server-config" merge-base --is-ancestor 511025a R` succeeds; else write `unproven` with the reason (e.g. the container runs on another host). Also record which server-config revision `/home/dev/.config/agent-stats` matches (`diff -r` against `$W/server-config/dev/.config/agent-stats` at candidate commits, starting at `SERVER_SHA`).
- [ ] **Step 3: Reports with companion check (D3).** For each host `a` in `claude opencode`: record `t0` as `time.time()` epoch seconds (UTC shown for display only; `select` takes epoch seconds); run (and record its exit status, which must be 0) `python3 /home/dev/.config/agent-stats/agent-stats report --db "$B/usage.db" --repo raidenyn/agentic-development-skills --section verify --agent $a > "$B/report-$a.raw.txt"`; record `t1`. Write `$B/companion.py` that imports `agent_stats.report_verify` from `/home/dev/.config/agent-stats`, builds the same `args` as an `argparse.Namespace` with the attributes `select` reads: `days` (28, or 60 on the retry), `agent` (`claude` or `opencode`), `repo` (`raidenyn/agentic-development-skills`), `branch=None`, `tool=None`, `skills=None`, `config=None`, calls `select(conn, args, now)` at `t0` and at `t1`, saves the selected lines' private session and turn keys to `$B/companion-keys.json` (owner-only, never published) for Step 4 part (a), and prints: the bracket length `t1 - t0` (must be shorter than the report window), lines identical (yes/no), distinct sessions with an instrumented turn joined by `turn_id` to a full `task`/`turn-end` run whose effective summary (a v1 summary, a full `rev > 0` replacement, or a full contribution on a move to `instrumented`) is in the selected lines, and delta corrections without an effective baseline. If that last count is non-zero, rerun the whole pair (report and companion, fresh `t0`/`t1`) with `--days 60`; still non-zero → criterion 1 evidence unmet.
- [ ] **Step 4: Counts (recipe in `brainstorm.md`, D3).** `$B/queries.py` runs only queries whose columns exist in `$B/store-schema.txt`, and prints counts only, in two labeled parts: (a) "report population" per host: the sessions and turns in `$B/companion-keys.json` from Step 3, with their versions→sessions and runs→turns join counts; (b) "repo-attributed, receipt-time window" per host: rows with `sessions.repo` = this repo and `received_ns` inside the window of the final report run of Step 3 (its `--days` and `t0`), with unmatched, pending and unjoined runs counted apart, and unassigned rows apart again. Then, in part (b): `session_versions` per host, joined to `sessions` with `repo` = this repo vs unassigned, non-null `tools`/`skills`/`config`/`build_config`; `verify_runs` per host and `subagent`, per `state`, `trigger`, `status`, `exit_kind`, `time_source`, non-null `block_n`/`block_limit`/`phases`, `phases` entries per phase, `ok` 1/0, fourth part 1/0; joins to `sessions` and to `turns` by `turn_id`; unmatched, pending, unassigned apart; `counters` labeled receiver-wide with snapshot time. Every line names host, repo or `unassigned`, and window (first/last `received_ns` UTC of the enclosing population; empty population → `no eligible rows` with the bounds).
- [ ] **Step 5: Gate criterion 1 (D3).** Each host passes only if every D3 condition holds: the report exited 0; the bracket is shorter than the window and the companion's selected lines are identical at `t0` and `t1`; the raw report shows numbers (not `n/a`) for runs per turn and first-run pass rate, timings for every populated trigger bucket (a bucket with zero runs is labeled "no runs"), and a phase table; the companion shows at least one real session; and part (a) of Step 4 shows positive versions→sessions and runs→turns joins for that host. Any miss: criterion 1 unmet → the task's "If it does not fit": tell the owner in the thread and stop.
- [ ] **Step 6: Spans (D4, task 2.5).** With a proved cutoff, compute receipt-time and trigger-time spans of repo-attributed rows with `phases` and `time_source` `host`/`receipt` after it; otherwise label spans "retained-store context, cutoff unproven". Information only: the phase report stays provisional.
- [ ] **Step 7: Publishable copies.** `git ls-remote --heads origin` gives the public branches. Parse the two branch tables of each raw report and replace only the first (branch) column's value, when it is not on `origin`, with `branch-<n>`, one mapping shared by both reports (kept in `$B/branch-map.json`, owner-only, never published). Write `report-*.pub.txt`; then check that every line outside those columns is byte-identical to the raw report, and check the copies with the same two greps as Task 4 Step 1a → no hits.

### Task 4: Proposed record and the owner's answer (tasks 2.8, 3.1–3.3)

**Files:**
- Create (bundle): `$B/proposed-record.md`

**Interfaces:**
- Consumes: `$B/matrix.md`, `$B/queries.txt`, publishable reports.
- Produces: `$B/proposed-record.md` (envelope checklist + three tables: common attributes and resource; `harness.versions`; `harness.verify_run`; columns Field, Values, Encoding, Serves metric, Seen in real data), copied unchanged into the ADR in Task 5.

- [ ] **Step 1: Write `$B/proposed-record.md`** from the RFC's field reference and Metrics table, `verify-run-events` and `agent-hook-runtime` specs, `$B/matrix.md` and `$B/queries.txt`. "Seen in real data" uses only: a count with window, `not observed in retained rows in <window>`, or `not observable in the store` (`event.version`, value encoding, raw subagent id, resource attributes, the `harness.versions` wire timestamp); the last two forms also name the covering tests from `$B/matrix.md`.
- [ ] **Step 1a: Publishable copies of scripts and logs.** For every bundle file the PR will quote (`queries.py`, `queries.txt`, `companion.py`, `companion.txt`, `matrix.md`, `tests-*.txt`, `README.md`), write `<name>.pub` with absolute paths replaced by `<git dir>`, `<agent-stats>` or `<work>`; then `grep -n '/home/' "$B"/*.pub` → no hits, and `grep -nwoE '[0-9a-f]{24}' "$B"/*.pub` (session-id-shaped tokens: exactly 24 hex characters as a whole word; 40-hex shas and 64-hex digests do not match) → no hits. The PR quotes only `.pub` files and the `report-*.pub.txt` copies.
- [ ] **Step 1b: Manifest.** `(cd "$B" && sha256sum README.md matrix.md proposed-record.md report-*.raw.txt report-*.pub.txt queries.py queries.txt companion.py companion.txt companion-keys.json cutoff.txt store-schema.txt tests-*.txt branch-map.json *.pub > MANIFEST.sha256)`, every artifact the PR or the ADR uses; the question quotes the manifest's own sha256.
- [ ] **Step 2: Citation (3.1).** Search #102 (`gh issue view 102 --repo raidenyn/agentic-development-skills --comments`) and server-config's archived `report-verify-runs` change (`$W/server-config/openspec/changes/archive/*report-verify-runs*/`) for the first-run pass rate's `edit` exclusion; note the quote and link, or "none found".
- [ ] **Step 3: Ask (3.2)** by `task-run`'s Ask the owner: post the question comment, set `blocked`, write the mark, add the brainstorm entry, then in the thread show the full `proposed-record.md`, both publishable reports, session and join counts, not-observed and not-observable fields, and the D5 questions. The issue comment and the brainstorm entry name the bundle only as `<git dir>/agent-harness/evidence-108` with the manifest's sha256, never an absolute path; the absolute path stays in the thread and the local bundle. Questions: (1) freeze the names as listed; (2) prior agreement to exclude `edit` (with the citation or its absence); (3) keep the charged-block meaning of `block_n`. End the turn.
- [ ] **Step 4: Answer (3.3).** Follow `task-run`'s Answer steps. Stop with no record and no PR if (1) or (3) is not accepted, or (2) has no cited prior agreement.

### Task 5: Decision record, follow-up and checks (tasks 4.1–5.2)

**Files:**
- Create: `openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md`

**Interfaces:**
- Consumes: `$B/proposed-record.md`, `$B/README.md`, the owner's answer and date.

- [ ] **Step 1: Resume check.** `(cd "$B" && sha256sum -c MANIFEST.sha256)` passes and the manifest's sha256 equals the one quoted in the question; otherwise redo Tasks 1–4 and ask again.
- [ ] **Step 2: Write the ADR** in the layout of `openspec/design/archive/2026-11-unattended-task-runs/adr-keep-run-state-on-the-board.md`: header table (Status Accepted, Date = answer date, Decider "Repository owner (raidenyn)", Refines = links to the RFC's `#harness-event` and `#verify-phase-report`); Context (evidence windows, pinned shas, the owner's 2026-12-03 start decision); Decision (the bundle's envelope checklist and three tables unchanged; frozen names, additive only, changed meaning raises `event.version`; versions acceptance rule: at least one UTF-8-encodable string in `harness.tools`, `harness.skills` or `harness.config`, `build.config` alone refused, producer formats separately; blocked turn ends = charged block, later refund not told apart, the decider's answer with date; first-run pass rate meaning with the citation; Verify phase report still provisional with the span evidence and reason; residual provenance risk); Options considered; Consequences.
- [ ] **Step 3: RFC unchanged.** Run `git diff --exit-code origin/main -- openspec/design/archive/2026-11-velocity-quality-metrics/rfc-report-harness-versions-and-verify-runs-to-agent-telemetry.md` → exit 0.
- [ ] **Step 3b: Evidence check.** Extract the envelope checklist and tables from the ADR and `diff` them against `$B/proposed-record.md` → identical. Finalize repeats this check and `sha256sum -c` before arming auto-merge; a difference means asking the owner again.
- [ ] **Step 4: Spec check.** Read `specs/harness-event-freeze/spec.md` requirement by requirement against the ADR; every SHALL has its sentence or table.
- [ ] **Step 5: Follow-up task (5.1)** by `task-run`'s Work that does not fit (`references/follow-up-github.md`): key `velocity-quality-metrics/verify-runs/<next>`, title "Make the Verify phase report stable", body in the task format with the remaining criterion and D4's reason (provenance evidence the store can supply); board Status Backlog; blocked by #108; blocks what #108 blocks; read the links back.
- [ ] **Step 6: Checks (5.2).** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` → all exit 0; save outputs to `$B/checks.txt` and a redacted `$B/checks.txt.pub` with the two greps of Task 4 Step 1a → no hits.
- [ ] **Step 7: Commit** the ADR: `git add openspec/design/archive/2026-11-velocity-quality-metrics/adr-freeze-harness-event-fields.md openspec/changes/freeze-harness-event-fields/tasks.md openspec/changes/freeze-harness-event-fields/brainstorm.md && git commit -m "docs: freeze the harness event field names"`.

After Task 5: the apply receipt and verify, then finalize per `design.md` Ship (approval gate before auto-merge).
