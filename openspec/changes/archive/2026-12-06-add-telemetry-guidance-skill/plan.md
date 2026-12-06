# Telemetry Guidance Skill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Publish the skill `agent-harness-telemetry` (host wiring, onboarding, both events, phase report, seven metrics), kept in step with `contracts/harness-events/contract.json` by a unit test that the verify command runs on the skill's edits.

**Architecture:** A short `SKILL.md` to follow plus `references/events.md` (parseable tables) and `references/metrics.md`. A pure comparison module in `scripts/skill-tests/` turns the contract and the reference into one shape and lists differences; its test runs on the real files and on altered copies. `scripts/affected.mts` gains a naming rule that selects `scripts/skill-tests/<name>.test.mts` for a changed `skills/<name>/` path.

**Tech Stack:** Node 26 `.mts` repo scripts, `node:test`, `node:assert/strict`, Biome, strict `tsc`.

**Spec:** `openspec/changes/add-telemetry-guidance-skill/` — `design.md` (D1–D6), `specs/telemetry-guidance/spec.md`, `specs/code-quality-checks/spec.md`, input task https://github.com/raidenyn/agentic-development-skills/issues/110.

## Global Constraints

- Skill name `agent-harness-telemetry` everywhere: folder, frontmatter `name`, marketplace plugin `name`; marketplace `source` `./skills/agent-harness-telemetry`; no `version` in `.claude-plugin/marketplace.json`.
- `description` starts with "Use when", at most 1024 characters, no `<` or `>`; frontmatter only spec keys.
- `SKILL.md` under about 500 lines; long material in `references/`.
- Do not change anything under `src/`, `skills/*/assets/`, `.agents/harness/` or `contracts/harness-events/`; no tool version bump; no contract acknowledgement.
- Edits to `skills/agent-harness-hook-runtime/SKILL.md` and `skills/agent-harness-verify-gate/SKILL.md` are one added line each, nothing else.
- No new dependency. Tests use Node built-ins only and start no outside program.
- Functions: Biome cognitive complexity ≤ 15 and ≤ 80 lines; never raise a limit.
- Conventional Commits; every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `contract.json` is authoritative; where older skill text differs (for example the verify gate skill's `aborted` wording), the new skill follows the contract.

## Review Focus

1. A table row with a backticked name in the first cell outside the event tables (for example in the phase-format prose of `events.md`) — the parser must read only the tables under the event and phase headings, or it reports false extras. Pinned in Task 1 (`ignores rows outside the event tables`).
2. Values written with extra spaces or in a different order (`` `task`,`edit` ``) — comparison is by sets after trimming, so order and spacing do not cause a difference. Pinned in Task 1 (`value order does not matter`).
3. An attribute present in both events (`event.name`, `session.id` …) — compared per event, so a row missing from one event's table is reported for that event. Covered by the per-event shape in Task 1.
4. A skill path under `assets/` or a skill without a test file — no test is added and the plan is unchanged. Pinned in Task 2.
5. A metric definition that drifts from #102 (for example counting edit runs in first-run pass rate) — not machine-checked; Task 4's self-check list quotes each #102 answer and the head review checks it.

---

### Task 1: Contract comparison module and test

**Files:**
- Create: `scripts/skill-tests/telemetry-events.mts`
- Create: `scripts/skill-tests/agent-harness-telemetry.test.mts` (inline fixtures only; the real-files test comes in Task 3)

Maps to `tasks.md`: Task 1 → 1.1, Task 2 → 1.2, Task 3 → 2.1 and 2.2, Task 4 → 2.3, Task 5 → 2.4 and 2.5, Task 6 → 3.1.

**Interfaces:**
- Produces, in `scripts/skill-tests/telemetry-events.mts`:
  ```ts
  export interface FieldSpec { type: string; presence: string; values: string[] | null }
  export interface EventsView {
    events: Map<string, Map<string, FieldSpec>>;      // event name -> field -> spec
    notSent: Map<string, Map<string, string[]>>;      // event name -> field -> never-sent values
    phases: string[];                                 // sorted
  }
  export function parseEvents(markdown: string): EventsView;
  export function contractView(contract: unknown): EventsView;
  export function compareEvents(expected: EventsView, actual: EventsView): string[]; // sorted, empty when equal
  ```
- Markdown shape `parseEvents` reads (design D2):
  - `## \`<event>\`` starts an event section; within it the first table whose header row is `| Field | Type | Presence | Values | Meaning |` gives fields; a later table with header `| Field | Never sent values |` gives notSent values.
  - `## Phase report` starts the phase section; its table with header `| Phase |` gives phase names.
  - Rows count only when their first cell is one backticked name. `Values` cell: `free` → `null`; otherwise backticked tokens split on `,`, trimmed, sorted. Only a level-2 heading (`/^## /`) ends a section; a `### Never sent` heading inside an event section does not. `SAMPLE` in Step 1 puts its never-sent table under a `### Never sent` heading.
- Difference strings, exact forms:
  - `missing event <e>` / `extra event <e>`
  - `missing field <e> <f>` / `extra field <e> <f>`
  - `<e> <f> type: expected <x>, found <y>` (same for `presence`)
  - `<e> <f> values: expected <a,b>, found <c,d>` (`free` for null)
  - `<e> <f> never sent: expected <a,b>, found <c,d>` (missing side written `none`)
  - `missing phase <p>` / `extra phase <p>`

- [ ] **Step 1: Write the failing tests** in `scripts/skill-tests/agent-harness-telemetry.test.mts`, using an inline fixture markdown `SAMPLE` and an inline contract object `CONTRACT` (one event `harness.verify_run` with `trigger` {string, always, [edit, task, turn-end]} and `duration_ms` {int, always, null}, notSent `{values: {status: ['skipped','contended']}}`, `phaseReport.names` `['build','other']`):
  - `test('equal views have no differences')`: `assert.deepEqual(compareEvents(contractView(CONTRACT), parseEvents(SAMPLE)), [])`.
  - `test('a removed trigger row is reported')`: remove the line starting `` | `trigger` `` from `SAMPLE`; expect `['missing field harness.verify_run trigger']`.
  - `test('an extra field row is reported')`: add `` | `extra` | string | always | free | x | ``; expect `['extra field harness.verify_run extra']`.
  - `test('an extra phase name is reported')`: add `` | `deploy` | `` to the phase table; expect `['extra phase deploy']`.
  - `test('a changed value and type are reported')`: trigger values `` `edit`, `task` `` and duration type `string`; expect both difference strings, sorted.
  - `test('value order does not matter')`: trigger values written `` `turn-end`,`edit`, `task` `` → `[]`.
  - `test('ignores rows outside the event tables')`: add under a `## Notes` heading a table `| Field | x |` with row `` | `bogus` | y | `` → `[]`.
  - `test('never-sent values are compared')`: drop `` `contended` `` from the never-sent row → `['harness.verify_run status never sent: expected contended,skipped, found skipped']`.

- [ ] **Step 2: Run and see them fail**

Run: `node scripts/unit-tests.mts scripts/skill-tests/agent-harness-telemetry.test.mts`
Expected: FAIL, module `./telemetry-events.mts` not found.

- [ ] **Step 3: Implement the three functions** in `scripts/skill-tests/telemetry-events.mts`. `contractView` reads `events[e].attributes[f].{type,presence,values}`, merges every `events[e].notSent[i].values` map per field (sorted, deduplicated), and `phaseReport.names`; it throws on a missing `events` or `phaseReport` object. Keep each helper small (row splitting, section walking, set comparison) to stay within the function limits.

- [ ] **Step 4: Run and see them pass**

Run: `node scripts/unit-tests.mts scripts/skill-tests/agent-harness-telemetry.test.mts` → PASS. Then `node_modules/.bin/biome check scripts/skill-tests` and `pnpm run typecheck` → no errors.

- [ ] **Step 5: Commit**

```bash
git add scripts/skill-tests
git commit -m "test(skills): compare a telemetry event reference with the harness contract"
```

### Task 2: Verify planner selects a skill's content test

**Files:**
- Modify: `scripts/affected.mts` (test selection, next to `namedIntegration`/`addSelected`)
- Test: `scripts/affected.test.mts`

**Interfaces:**
- Consumes: nothing from Task 1 at runtime.
- Produces: `planChecks(['skills/<name>/<rest>'], mode, root)` includes `[...UNIT_RUNNER, 'scripts/skill-tests/<name>.test.mts']` when that test is in the index's unit tests and `<rest>` does not start with `assets/`.

- [ ] **Step 1: Write the failing tests** in `scripts/affected.test.mts`: add `scripts/skill-tests/demo.test.mts` (content `import { test } from 'node:test';\n`) to the temporary `fixture` map, then
  - `test('a skill file selects its content test')`: `assert.deepEqual(planChecks(['skills/demo/references/x.md'], 'full', root), [VALIDATE, [...UNIT_RUNNER, 'scripts/skill-tests/demo.test.mts']])`.
  - `test('a skill asset or a skill without a content test selects none')`: `planChecks(['skills/demo/assets/t/a.mjs'], 'full', root)` contains no `scripts/skill-tests/` argument; `planChecks(['skills/s/SKILL.md'], 'full', root)` stays `[VALIDATE]` (existing assertion at line 131 keeps passing).
  The existing `ALL_UNIT` list in `scripts/affected.test.mts` must gain `scripts/skill-tests/demo.test.mts`, since the fixture now holds it; change no other assertion.

- [ ] **Step 2: Run and see them fail**

Run: `node scripts/unit-tests.mts scripts/affected.test.mts` → the new skill-file test FAILs (plan is `[VALIDATE]`).

- [ ] **Step 3: Implement** a function `skillContentTest(index: Index, file: string): string[]` (match `^skills/([^/]+)/(.+)$`, skip when the rest starts with `assets/`, return `[\`scripts/skill-tests/${name}.test.mts\`]` when `index.files.has` it) and call it from `addSelected` like `namedIntegration`. Update the file's header comment line on selection to mention it.

- [ ] **Step 4: Run and see them pass**

Run: `node scripts/unit-tests.mts scripts/affected.test.mts scripts/verify.test.mts` → PASS; `node_modules/.bin/biome check scripts/affected.mts scripts/affected.test.mts` → clean.

- [ ] **Step 5: Commit**

```bash
git add scripts/affected.mts scripts/affected.test.mts
git commit -m "feat(verify): run a skill's content test when the skill changes"
```

### Task 3: Scaffold the skill and write the event reference

**Files:**
- Create via scaffold: `skills/agent-harness-telemetry/SKILL.md`, marketplace entry in `.claude-plugin/marketplace.json`
- Create: `skills/agent-harness-telemetry/references/events.md`
- Modify: `README.md` (Skills table row)
- Modify: `scripts/skill-tests/agent-harness-telemetry.test.mts` (real-files test)

**Interfaces:**
- Consumes: `parseEvents`, `contractView`, `compareEvents` from Task 1.

- [ ] **Step 1: Write the failing real-files test**: `test('the skill names the events as contract.json has them')` reads `contracts/harness-events/contract.json` and `skills/agent-harness-telemetry/references/events.md` (paths from `join(import.meta.dirname, '..', '..', ...)`) and asserts `compareEvents(contractView(contract), parseEvents(md))` deep-equals `[]`; and `test('removing trigger from the real reference fails the comparison')` removes the line starting `` | `trigger` `` from the real text and expects `['missing field harness.verify_run trigger']`. Run them: FAIL (file missing).

- [ ] **Step 2: Scaffold**

Run: `node scripts/skills.mts new agent-harness-telemetry "Use when setting up or checking harness telemetry in a repository or on a machine: the receiver address in ~/.config/agent-harness/telemetry.json, Claude Code and OpenCode OpenTelemetry wiring, a missing harness.versions or harness.verify_run record, reporting verify phases from a verify command, or what a harness metric such as first-run pass rate, verify runs per turn or blocked turn ends means and where agent-stats shows it."`
Expected: folder, `SKILL.md` stub and marketplace entry created. Add the README Skills table row in the same format as `agent-harness-verify-gate`'s row.

- [ ] **Step 3: Write `references/events.md`** in the D2 shape from `contract.json`: an intro saying `contract.json` is authoritative; the envelope (POST `<endpoint>/v1/logs`, `service.name` `agent-harness`, scope `agent-harness`, body = event name, `timeUnixNano` source per event, `intValue` as decimal string); `## \`harness.versions\`` and `## \`harness.verify_run\`` each with the full field table (all five common attributes repeated in each), a Meaning column paraphrasing the contract `rule`, and a "Never sent" list of every `notSent` rule plus a `| Field | Never sent values |` table (`harness.verify_run`: `status` `skipped`, `contended`; `exit_kind` `aborted`; `harness.versions` has no such table); a note that a run started by hand (`cli.mjs run`) and the `verify-pass` proof send nothing; `## Phase report` with `VERIFY_PHASES_FILE`, the line `{"phase", "ms", "ok", "cached"?}`, the `| Phase |` table (`build`, `test`, `lint`, `typecheck`, `other`), unknown/missing name → `other`, invalid line rejected, `ms` rounded and capped at 86400000, at most 32 entries, first 1 MiB of a regular file, entry `phase:ms:ok[:cached]` with `1`/`0`, `cli.mjs run` unsets the variable, optional and provisional.

- [ ] **Step 4: Run and see it pass**

Run: `node scripts/unit-tests.mts scripts/skill-tests/agent-harness-telemetry.test.mts` → PASS; `node scripts/skills.mts validate` → PASS.

- [ ] **Step 5: Commit**

```bash
git add skills/agent-harness-telemetry .claude-plugin/marketplace.json README.md scripts/skill-tests
git commit -m "feat(agent-harness-telemetry): add the skill with the harness event reference"
```

### Task 4: Metrics reference

**Files:**
- Create: `skills/agent-harness-telemetry/references/metrics.md`

- [ ] **Step 1: Capture the real output** on the dev server: `agent-stats report --repo raidenyn/agentic-development-skills --section versions --days 7`, `... --section verify --days 7`, `agent-stats check --repo raidenyn/agentic-development-skills` (Harness versions block). Use their labels.

- [ ] **Step 2: Write `references/metrics.md`**: an intro (per repository, over time; joined by `session.id`; `--repo`, `--days`, `--agent`, `--branch`, `--tool`, `--skills`, `--config` filters), the cohorts (instrumented: a turn with a verify event, or a known `verify-gate` version at or above the first reporting version; older; unknown; decided when the turn's summary settles) and run placement (late, unmatched, pending), then one section per metric with "Counts" and "Shows in" exactly as design D5's table. Required wording from #102: first-run pass rate = share of turns whose first `task` or `turn-end` run passed, edit runs excluded, turns without a full run counted apart; failed runs before the first pass = per branch, full runs in the report window in time order, failed runs before the first passed one, branch with no pass in the window under "no pass yet", a pass before the window is not looked up; blocked turn ends = charged blocks (`block_n` present), not proof of delivery, and "turn ends not blocked, limit reached" (`block_limit` present); runs per turn = runs that ran the command per instrumented turn, a turn without a run counts as 0, edit runs included; verify time = `duration_ms` total and median by trigger, plus verify seconds per turn wall second; verify time by phase = `phases` entries summed per phase (a phase may repeat; phases may overlap so their sum is not `duration_ms`), share of runs with a cached part, runs without phases; by harness version = existing statistics grouped by `harness.tools`, `harness.skills`, `harness.config`; share of sessions with versions = `agent-stats check` "Harness versions".

- [ ] **Step 3: Self-check** each #102 answer above against the file; run `node scripts/skills.mts validate` → PASS.

- [ ] **Step 4: Commit**

```bash
git add skills/agent-harness-telemetry/references/metrics.md
git commit -m "docs(agent-harness-telemetry): define the harness metrics and their agent-stats sections"
```

### Task 5: `SKILL.md` and the pointers

**Files:**
- Modify: `skills/agent-harness-telemetry/SKILL.md`
- Modify: `skills/agent-harness-hook-runtime/SKILL.md` (Telemetry section, one line)
- Modify: `skills/agent-harness-verify-gate/SKILL.md` (Telemetry section, one line)

- [ ] **Step 1: Write `SKILL.md`** per design D1, sections in order: title and one-paragraph flow (hosts send their own OTLP records; the harness sends `harness.versions` and `harness.verify_run` to the same receiver; agent-stats joins them by `session.id`); **When to use**; **Host wiring** (Claude Code `env` keys with values and one-line meaning each: the keys starting `CLAUDE_CODE_` or `OTEL_` in the `env` of server-config `dev/.claude/settings.json`, fetched with `gh api repos/raidenyn/server-config/contents/dev/.claude/settings.json --jq .content | base64 -d`, the local `~/.claude/settings.json` only as a cross-check; the OpenCode plugin entry with its options from server-config `dev/.config/opencode/opencode.jsonc`, the same way; settings file with `endpoint`, created holding `{}` by any harness tool's `install`/`update`, usable-endpoint rule, no `XDG_CONFIG_HOME`, no variable; why a file; proxy note); **Onboard a repository** (the six ordered steps of D1, each naming the skill or command); **Check it works** (new session per host, the two `agent-stats` commands, what a missing record means → **When nothing is sent** summary: no usable endpoint, subagent or post-compaction start, the 900 ms send budget used up, skipped/contended/untimed/aborted run, a report deadline already passed, run by hand, receiver down — no retry; it says `references/events.md` lists every never-sent rule); **Reference** links to `references/events.md` and `references/metrics.md` and to the two tool skills.

- [ ] **Step 2: Add the pointer lines** — at the end of each tool skill's Telemetry section intro: "For host wiring, onboarding a repository and what each harness metric means, see the `agent-harness-telemetry` skill."

- [ ] **Step 3: Check**

Run: `node scripts/skills.mts validate` → PASS; `wc -l skills/agent-harness-telemetry/SKILL.md` → under 500; `git diff --stat skills/agent-harness-hook-runtime skills/agent-harness-verify-gate` → 1 insertion each.

- [ ] **Step 4: Commit**

```bash
git add skills/agent-harness-telemetry/SKILL.md skills/agent-harness-hook-runtime/SKILL.md skills/agent-harness-verify-gate/SKILL.md
git commit -m "docs(agent-harness-telemetry): host wiring and onboarding steps, pointers from the tool skills"
```

### Task 6: Checks and PR evidence

- [ ] **Step 1:** `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` → all exit 0.
- [ ] **Step 2:** Prove the removed-field criterion on a copy: `cp skills/agent-harness-telemetry/references/events.md "$TMP/events.md"`, delete the `` `trigger` `` row there, run `node --input-type=module -e` importing `scripts/skill-tests/telemetry-events.mts`, comparing `contract.json` with the copy, printing the differences and ending with `process.exit(diffs.length ? 1 : 0)` → prints `missing field harness.verify_run trigger` and exits 1. Record the output and the exit code.
- [ ] **Step 3:** Fetch server-config's `dev/.claude/settings.json` and `dev/.config/opencode/opencode.jsonc` with `gh api repos/raidenyn/server-config/contents/<path> --jq .content | base64 -d`; write a key-by-key comparison table (key, skill meaning, server-config value) into the change folder as `evidence.md` together with the metric → skill section → `agent-stats` output table. Both tables, and the removed-field run of Step 2, also go into the pull request body at finalize (criteria 2–4 ask for them in the pull request).
- [ ] **Step 4: Commit**

```bash
git add openspec/changes/add-telemetry-guidance-skill/evidence.md
git commit -m "docs(openspec): evidence for add-telemetry-guidance-skill"
```
