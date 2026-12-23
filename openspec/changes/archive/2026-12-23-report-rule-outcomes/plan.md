Planning: detailed

# Rule outcome telemetry: implementation plan

> **For agentic workers:** the executor is the one recorded in `brainstorm.md` (Execution: direct). Steps use checkbox (`- [ ]`) syntax.

**Goal:** The rule engine sends one `harness.rule` record for each rule that acted on a hook event, under a proven contract, and the telemetry skill says what the records mean.

**Architecture:** The pure decision returns outcomes beside its result; the handler collects them per call and hands them to the runtime's existing `ctx.report` once. The contract, its examples and the guidance then describe that record.

**Tech Stack:** Strict TypeScript (`.mts`, erasable syntax only), `node:test`, Biome. No new dependency.

**Spec:** `openspec/changes/report-rule-outcomes/specs/`, with `design.md` (D1 to D6) and `brainstorm.md`.

## Global Constraints

- Moments: `skill`, `command`, `gate`, `proof`, `protect`, `stop`. Outcomes: `delivered`, `denied`, `passed`, `blocked`. Event name: `harness.rule`. `eventVersion` stays 1.
- A record's own fields are exactly `rule`, `moment`, `outcome`.
- `envelope` in `contract.json`, the guard's comparison rules and what the hooked rule calls additive do not change.
- No decision, text, ledger entry or session record of the engine changes.
- Functions: at most 80 lines, cognitive complexity 15; never suppress.
- Files under `modules/rule-engine/{src,api,tests}` name no plug-in, guard or shipped rule (`stands-alone.test.mts` lists the words).
- Unit tests start no process and read no wall clock for an assertion.
- Never edit `dist/` or `.agents/harness/`.
- Commits follow Conventional Commits; each ends with the attribution line of the session.

## Order and intermediate states

1 → 2 → 3 → 4 → 5 → 6. After task 1 the outcomes exist and nobody reads them. After task 2 the engine reports an event the contract does not describe yet; the branch is not releasable between tasks 2 and 3. Task 3 changes the contract, so a full verify run blocks on the guard until it is acknowledged: task 3 acknowledges at its end, and task 4, which adds a fingerprinted file, acknowledges again with the same note. Task 5 gives task 6 the issue number.

## Review Focus

- A command that matches a deny-once rule and a failing proof rule: both are denied, one record each (task 2).
- The ledger lock is lost while a proof fails: one record, not two (task 2).
- `ctx.report` missing (older runtime) or throwing: the answer is unchanged (task 2).
- One rule listed by two stops that block together: one record (task 2).
- A stop block that the cap cuts: only the rules whose text is in it are reported (task 2).
- A rule file name with dots, such as `a.b.md`: `rule` is `a.b` (task 2).

---

## Task 1: Outcomes of a decision (tasks.md 1.1)

**Files:**
- Create: `modules/rule-engine/src/rule-engine/lib/outcomes.types.mts`
- Modify: `modules/rule-engine/src/rule-engine/lib/deliver.mts`, `lib/deliver.types.mts`
- Test: `modules/rule-engine/src/rule-engine/lib/deliver.test.mts`

**Interfaces — Produces:**

```ts
// outcomes.types.mts
export type RuleMoment = 'skill' | 'command' | 'gate' | 'proof' | 'protect' | 'stop';
export type RuleResult = 'delivered' | 'denied' | 'passed' | 'blocked';
/** What one rule did at one event. `rule` is the rule's file name, `.md` included. */
export interface RuleOutcome { rule: string; moment: RuleMoment; outcome: RuleResult }

// deliver.types.mts
export interface Decided { result: DecisionResult; outcomes: RuleOutcome[] }
export interface Decision extends Decided { ledger: Ledger }

// deliver.mts
export function proofOutcomes(applied: Rule[], proofs: ReadonlyMap<string, string | null>): RuleOutcome[];
export function protectedRules(rules: Rule[], files: readonly string[]): Rule[]; // in rule-name order
```

- [ ] **Step 1: Write the failing tests** in `deliver.test.mts`. Build rules with `parseRule`; start from `{ version: 1, generation: 0, entries: {}, reported: [] }`.

| Test name | Asserts on `outcomes` |
|---|---|
| `a skill delivery names every included rule` | two rules with `skills: ["s"]` → both `skill`/`delivered`, in name order |
| `a slash prompt is a skill moment` | prompt `/s` → `skill`/`delivered` |
| `a command delivery is a command moment` | `commands` rule, successful shell event → `command`/`delivered` |
| `a skill match wins over a command match` | one shell event with `skill` set that matches both lists → one outcome, `skill` |
| `a repeated trigger has no outcome` | same event again on the returned ledger → `[]` |
| `a rule over the cap has no outcome` | three 4000-byte rules at one skill → the first two only |
| `a deny-once gate is denied, then passed, then silent` | three equal commands → `gate`/`denied`; `gate`/`passed` with `result: null`; `[]` |
| `a requires rule has no outcome in decide` | failing proof map → `result` has `deny`, `outcomes` is `[]` |
| `proofOutcomes reports denied and passed per rule` | rule `a` requires `x` (fails), `b` requires `y` (`null`) → `proof`/`denied`, `proof`/`passed` |
| `protectedRules returns the rules that cover a touched file` | two of three rules cover `dist/x` → those two, by name; no file → `[]` |

- [ ] **Step 2:** Run `node --import ./tests/support/unit-preload.mts --test modules/rule-engine/src/rule-engine/lib/deliver.test.mts`. Expected: FAIL, `proofOutcomes` is not exported.
- [ ] **Step 3: Implement.**
  - `moment`: one outcome per included rule; `skill` when one of its matched triggers starts with `skill:`, else `command`.
  - `gateRules` also returns the names it confirmed (`pending` to `delivered`). `gate` returns `denied` for each included rule without `requires`, then `passed` for each confirmed one.
  - Every other return of `decide` carries `outcomes: []`.
  - `proofOutcomes` uses `proofFailure`; a rule is `denied` when any of its proofs fails.
  - `protectedDenial` takes its rules from `protectedRules`; its text does not change.
- [ ] **Step 4:** Run the command of step 2 and `pnpm run typecheck`. Expected: PASS. The handler still compiles, because `Decision` only gained a field.
- [ ] **Step 5:** Commit `feat(rule-engine): return the outcome of each rule from a decision`.

## Task 2: Report the outcomes (tasks.md 1.2)

**Files:**
- Create: `modules/rule-engine/src/rule-engine/lib/outcomes.mts`, `lib/outcomes.test.mts`, `modules/rule-engine/src/rule-engine/handler-outcomes.test.mts`
- Modify: `modules/rule-engine/src/rule-engine/handler.mts`, `lib/deliver.mts`, `handler.types.mts`, `tool.json` (0.1.0 → 0.2.0), `modules/rule-engine/module.json` (`uses` gains `telemetry`, `specs` gains `rule-outcome-events`), `modules/rule-engine/AGENTS.md` (generated)

**Interfaces — Consumes:** task 1. **Produces:**

```ts
// lib/outcomes.mts
type ReportContext = Pick<HandlerContext, 'host' | 'sessionId' | 'agentId' | 'receivedAt' | 'hostCreatedAt' | 'report'>;
/** One `harness.rule` record per distinct outcome. */
export function outcomeRecords(outcomes: RuleOutcome[], ctx: ReportContext, nowMs: number): HarnessEventRecord[];
/** Hands the records to the runtime once; no outcome, no report function or a throwing one is no error. */
export function reportOutcomes(outcomes: RuleOutcome[], ctx: ReportContext, nowMs: number): void;

// handler.types.mts
export interface Env { /* existing fields */ outcomes: RuleOutcome[] }
export interface StopBlock { block: string; release: () => Promise<void>; rules: string[] }

// lib/deliver.mts: `included` holds the rules whose text fits; `blockText` keeps its signature and returns this text
export function stopText(rules: Rule[], line: string): { included: Rule[]; text: string };
```

- [ ] **Step 1: Write the failing tests of `outcomes.mts`.**
  - `a record holds the rule, the moment and the outcome and nothing else`: `a.b.md`/`gate`/`denied` → `name` `harness.rule`, `fields` deep-equal `{ rule: 'a.b', moment: 'gate', outcome: 'denied' }`.
  - `the time is the host's, else the receipt's, else now`: `hostCreatedAt: 3, receivedAt: 2`, now 1 → 3; without host → 2; `hostCreatedAt: 0, receivedAt: Number.NaN` → 1.
  - `equal outcomes make one record`: the same outcome twice → one record.
  - `the agent defaults to main`.
  - `a missing or throwing report is swallowed`, and `no outcome reports nothing` (the spy is not called).
- [ ] **Step 2: Write the failing handler tests** in `handler-outcomes.test.mts`. Copy the `rule`, `gate`, `set` and `setup` helpers of `handler-plugins.test.mts`, with `report: (records) => reported.push(records)` in the context. Assert the list of `fields` and that `reported.length` is 1 per acting event.

| Test name | Event | Expected |
|---|---|---|
| `a delivery reports skill delivered` | skill call | `skill`/`delivered` |
| `a deny-once gate reports denied, then passed, then nothing` | the same command three times | two reports, then none |
| `a proof gate reports denied each time and passed when it holds` | proof fails, fails, holds | `denied`, `denied`, `passed` |
| `a deny-once rule and a failing proof rule report one record each` | one command matching both | `gate`/`denied` and `proof`/`denied` |
| `a lost ledger lock still reports the proof denial once` | `ctx.lock` whose `acquire` returns null, proof fails | `deny` returned, one `proof`/`denied` |
| `a protected edit reports one denied per rule` | edit covered by two rules | two `protect`/`denied` |
| `a turn end blocked by two stops of one rule reports one blocked` | two open stops of a fake plug-in, one rule listing both | one `stop`/`blocked`; the returned result has no `rules` key |
| `a stop rule left out by the cap is not reported` | one open stop, listed by three rules of 4000 bytes | `stop`/`blocked` for the first two only |
| `an event that matches no rule reports nothing` | plain command | `reported` is empty |
| `an aborted gate reports nothing for a deny-once rule` | aborted signal | `reported` is empty |
| `a guard's denial reports nothing` | fake guard whose `before` denies | `reported` is empty |
| `a throwing report leaves the denial unchanged` | `report` throws | same `deny` text as without it |
| `a subagent's record holds its agent id` | `agentId: 'agent-1'` | `agentId` is `agent-1` |

- [ ] **Step 3:** Run both files as in task 1, step 2. Expected: FAIL, `outcomes.mts` is missing.
- [ ] **Step 4: Implement.**
  - `handle` builds `env` with `outcomes: []`, awaits `handleEvent`, then calls `reportOutcomes(env.outcomes, ctx, nowOf(env))` and returns the result. A throw skips the report.
  - The ledger value becomes `Decided`: `decideLocked`, `deliver` and `writeSessionThenLedger` use `LedgerOperation<Decided>`. One helper `settle(env, decided: Decided | null): HandlerResult | null` pushes the outcomes and returns `resultOf(decided.result)`; it replaces `resultOf` on the delivery paths. `tell` keeps `DecisionResult`.
  - `gatedCommand` pushes `proofOutcomes(applied, proofs)` once, right after `resolveAll`.
  - `protectedEdit` pushes `protect`/`denied` for each rule of `protectedRules` when it denies.
  - `partOf` also takes its text from `stopText` and returns the names of the rules that included, `stopWrite` puts them in `StopBlock.rules`, and `stop` pushes `stop`/`blocked` per distinct name and returns `{ block, release }` only.
- [ ] **Step 5:** Edit `tool.json` and `module.json`, then run `node scripts/modules.mts map`.
- [ ] **Step 6:** Run, in parallel: `pnpm run test:unit`, `pnpm run typecheck`, `pnpm run check:modules`, `pnpm run lint`. Then `pnpm run build` and `node --import ./tests/support/isolate-home.mts --test "tests/integrations/rule-engine/**/*.test.mts" "modules/rule-engine/tests/integration/**/*.test.mts"`. Expected: PASS with no changed expectation in an existing test.
- [ ] **Step 7:** Commit `feat(rule-engine): report what each rule did as harness.rule`.

## Task 3: The contract (tasks.md 2.1)

**Files:**
- Modify: `contracts/harness-events/contract.json`, `contracts/harness-events/README.md`, `tests/unit/harness-contract.test.mts`, `modules/telemetry/skills/agent-harness-telemetry/references/events.md`
- Generated: `contracts/harness-events/examples/harness.rule/*.json`, `examples/index.json`, `acknowledged.json`

**Interfaces — Consumes:** `outcomeRecords` (task 2).

- [ ] **Step 1: Add the cases** to `harness-contract.test.mts`: a `RuleCase` (`file`, `event: 'harness.rule'`, `proves`, `outcome: RuleOutcome`, optional `ctx`, `timeMs`), a `ruleBody` that posts `outcomeRecords([c.outcome], ctxOf(c.ctx), FIXED_MS)` through `postRecords` with source `record`, and `harness.rule` in `EVENT_DIRS`. The test's `EventSpec` gains `timeSource?: string`; `assertEnvelope` asserts that `harness.rule`'s is `record`, that `envelope.timeUnixNano.sources` has exactly the two older events, and compares each body's source with `contract.events[name].timeSource ?? time.sources[name]`. Replace "one of the two event directories" in its message and comment by "an event directory". The rule is `example-rule.md`.

| File | Outcome | Proves |
|---|---|---|
| `default.json` | `gate`/`denied` | the five shared attributes, `rule` = `example-rule`, `moment` = `gate`, `outcome` = `denied` |
| `moment-skill.json` | `skill`/`delivered` | both fields |
| `moment-command.json` | `command`/`delivered` | `moment` |
| `moment-proof.json` | `proof`/`passed` | both fields |
| `moment-protect.json` | `protect`/`denied` | `moment` |
| `moment-stop.json` | `stop`/`blocked` | both fields |
| `agent.host-opencode.json` | `gate`/`denied`, `host: 'opencode'`, `hostCreatedAt: FIXED_MS + 37` | `agent.host`; the time is `FIXED_MS + 37` |
| `agent.id-agent-example.json` | `gate`/`denied`, `agentId: 'agent-example'` | `agent.id` |

- [ ] **Step 2:** Run the file with the unit preload. Expected: FAIL, `harness.rule` is not in the contract.
- [ ] **Step 3: Extend `contract.json`.** `events["harness.rule"].timeSource` is `record`; do not touch `envelope` (design D5). The event has the five shared attributes as `harness.verify_run` has them, and `rule` (string, always, `null`), `moment` and `outcome` (string, always, the fixed sets of Global Constraints). The `rule` texts state: the file name without `.md`; what each moment is, `gate` being a gate without `requires` and `proof` one with it; the allowed pairs; that `passed` means this rule let the command go; and that `blocked` is a block the engine returned, which a host may still supersede. `notSent`:
  1. A rule that did not act sends nothing: no match, already delivered, or left out by the text cap, in a stop block too.
  2. A plug-in guard's denial sends nothing, because no rule made it.
  3. An event that expired or failed before its answer sends nothing for that answer.
  4. No usable endpoint: the text of `harness.verify_run`.
  5. A sender past its report deadline: the text of `harness.verify_run`.
- [ ] **Step 4:** Regenerate with `HARNESS_CONTRACT_WRITE=1` on the same test command, then run it without the variable. Expected: PASS. `git diff --stat contracts/harness-events/examples` shows only new files and `index.json`.
- [ ] **Step 5:** Update `README.md` (three events, the time source and why it stands in the event's entry, a `harness.rule` attribute table, its never-sent list, the examples tree and fixed inputs) and `events.md`: a section `` ## `harness.rule` `` with a `| Field | Type | Presence | Values | Meaning |` table and a `### Never sent` list, the `record` time of `harness.rule` in the prose of its Envelope section, and "Both events" and similar counts corrected. In the README also add the `harness.rule/` folder to the copy instructions of "Consuming the examples from server-config". Run `modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`. Expected: PASS.
- [ ] **Step 6:** Acknowledge. The gate denies the first call with its rule; run it again.

```sh
node scripts/harness-contract.mts acknowledge --note "Adds the event harness.rule; eventVersion stays 1. Stored harness.versions and harness.verify_run records are unchanged. The agent-stats parser does not know harness.rule: it counts the record as an unknown shape and stores nothing until server-config adds a parser."
node scripts/harness-contract.mts check
```

  Expected: `check` exits 0, and `git diff origin/main -- contracts/harness-events/contract.json` shows no change under `envelope`. If `check` names a break, stop and ask; do not change the guard. The note says what `brainstorm.md` lists under "Decided without you"; keep them equal in content.
- [ ] **Step 7:** Commit `feat(telemetry): add harness.rule to the event contract`.

## Task 4: The built hook sends it (tasks.md 2.2)

**Files:**
- Create: `modules/rule-engine/tests/integration/contract.test.mts`
- Modify: `scripts/harness-contract.mts` (`CONTRACT_FILES`), `scripts/affected.mts` (`CONTRACT_FILES`), `scripts/harness-contract.test.mts` (`CONTRACT_TESTS`), `scripts/affected.test.mts`, `.agents/hooked-rules/repo-harness-event-contract.md` (its list of contract tests)

- [ ] **Step 1:** In `affected.test.mts`, extend `a full run for the guard or a contract test runs the contract check` with the new path. Run it. Expected: FAIL.
- [ ] **Step 2:** Add the path to the three lists and to the hooked rule. Run `scripts/affected.test.mts` and `scripts/harness-contract.test.mts`. Expected: PASS once the file of step 3 exists.
- [ ] **Step 3: Write the integration test.** Install the hook runtime and the engine as `plugins.test.mts` does, with a rule `example.md` gating `\bnpm\s+publish\b`. Start a receiver on `127.0.0.1`, as the verify gate's `contract.test.mts` does, and point a temporary `HOME`'s `telemetry.json` at it. Run the built `claude.mjs` with `claudePayload('PreToolUse-Bash', r.dir)`, its command replaced by `npm publish`. Wait with `until`.
  - `a denied command posts one harness.rule record`: the hook's output denies; the one `harness.rule` record has `rule` `{stringValue: 'example'}`, `moment` `gate`, `outcome` `denied`, and the raw body holds neither `npm publish` nor the rule's text.
  - `a machine without an endpoint sends nothing and still denies`: `telemetry.json` is `{}`; the output is the same denial; the receiver has no request after the hook exited.
- [ ] **Step 4:** Run `pnpm run build`, then the file with `--import ./tests/support/isolate-home.mts`. Expected: PASS.
- [ ] **Step 5:** Acknowledge again with the note of task 3; `check` exits 0. Run `node .agents/harness/rule-engine/cli.mjs check` and `pointers --check`. Expected: PASS.
- [ ] **Step 6:** Commit `test(rule-engine): prove harness.rule through the built hook`.

## Task 5: Follow-up issue (tasks.md 3.1)

The owner approved this issue (`brainstorm.md`, Key Decisions). Follow `task-run`'s `references/follow-up-github.md`, except that the issue is created in `raidenyn/server-config`, because its work is there and that repository is on the same board.

- [ ] **Step 1:** Search the open issues of `raidenyn/server-config` for `harness.rule`; reuse a match instead of creating one.
- [ ] **Step 2:** Create `agent-stats: store and report harness.rule events`. The body states:
  - **Goal:** `agent-stats` stores each valid `harness.rule` record and `report` shows the rule metrics.
  - **Input:** the contract and the examples of this change, by path in `raidenyn/agentic-development-skills`.
  - **Acceptance:** the parser accepts every example and refuses an unknown `moment` or `outcome`; a duplicate delivery is stored once; a report section gives, per rule, `denied`, `passed`, `delivered` and `blocked` by moment, the `proof` denial rate and repeated denials; it honours `--repo`, `--branch`, `--days` and the version filters; the receiver's own contract copy is updated.
  - **Then:** update the "not shown yet" note in this repository's metrics reference.
- [ ] **Step 3:** Add it to board 5 with Status Backlog, Phase Feature and Area `agent-stats receiver, report and dashboard (server-config)`, blocked by #225. Read each write back.
- [ ] **Step 4:** Note its URL for task 6 and for "Work discovered" in the pull request.

## Task 6: Guidance (tasks.md 3.2)

**Files:**
- Modify: `modules/telemetry/skills/agent-harness-telemetry/SKILL.md`, `references/metrics.md`, `modules/rule-engine/skills/agent-harness-rule-engine/SKILL.md`
- Test: `modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`

- [ ] **Step 1: Write the failing test** `the metrics reference defines the rule metrics and their limits`: `metrics.md` has a heading `## Rule outcomes`, and that section names `harness.rule`, each moment and outcome in backticks, `denied / (denied + passed)`, `--branch` and the issue URL of task 5.
- [ ] **Step 2:** Run it. Expected: FAIL, no such heading.
- [ ] **Step 3: Write the section** from design D6 and the spec's two rule-metric requirements: the three metrics, how to read them per pull request (`gh pr view <n> --json headRefName`, then the sessions whose latest branch it is) and per harness version, the limits, and that no `agent-stats` section shows them yet, with the issue. Correct the opening line of the page, which speaks of "the two harness events". The seven metrics stay as they are.
- [ ] **Step 4:** In the telemetry `SKILL.md`, correct the event count, name `harness.rule` in the intro, "When to use" and "Reference", add to "When nothing is sent" that a rule that did not act and a plug-in guard's denial send no `harness.rule`, and keep the description's existing triggers. It must not name the hook runtime or verify gate skill. In the rule engine's `SKILL.md`, add a short `## Telemetry` section: which outcomes are sent, that no command, path or rule text is, and a pointer to `agent-harness-telemetry`. Keep it under 500 lines.
- [ ] **Step 5:** Run, in parallel: `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check:modules`. Then `pnpm run check`. Expected: PASS.
- [ ] **Step 6:** Commit `docs(telemetry): define the rule metrics`.
