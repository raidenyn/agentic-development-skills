Planning: detailed

# Guard Against Rewritten Tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A verify pass reached by changing the tests, the verify command or the gate's config after a failure does not count until a non-editing agent or the owner accepts the change.

**Architecture:** A new module `lib/guard.mts` remembers the guarded items when a full run fails and compares them after later full runs. `gate.mts` (one command) and `tiers.mts` (two levels) call it at their one ending, under the gate lock. The handler, the CLI and the run record show its result.

**Tech Stack:** Strict TypeScript with erasable syntax, Node built-ins only, `node:test`, git through the injected `spawn`.

**Spec:** `openspec/changes/guard-rewritten-tests/specs/` (what) and `openspec/changes/guard-rewritten-tests/design.md` (how; "D2" below is its Decision 2). Read both before a task.

## Global Constraints

- Tool source only in `modules/verify-gate/src/verify-gate/`; never edit `dist/` or `.agents/harness/`. `tool.json` goes from `0.9.1` to `0.10.0` once, in Task 9.
- A function has at most 80 lines and a cognitive complexity of 15. Extract functions; raise and suppress nothing.
- Type-only declarations go in `*.types.mts` or inside a type; a comment above an exported type in an `.mts` ships orphaned.
- Unit tests sit next to their source and start no program. Integration tests import the built tool, so build first. No test asserts on wall-clock time.
- `verify-gate` imports only from `hook-runtime` and `telemetry` `api/` files listed in its `module.json`; this change adds none.
- No import cycle: `guard.mts` imports values only from `triggers.mts`, `tree.mts` and `state.mts`; everything else as `import type`.
- `harness.verify_run` keeps `event.version` 1.
- Texts are exact where this plan or the design quotes them.

**Commands** (from the repository root):

- Unit: `node scripts/unit-tests.mts <file>...`
- Integration: `node scripts/build.mts && node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>...`
- Types and lint: `pnpm run typecheck && pnpm exec biome check --error-on-warnings modules tests contracts`
- Format: `pnpm run format`

If `node_modules` is missing, run `pnpm install --frozen-lockfile` first.

Commit after each task with the message in its last step, ending with the attribution line the session gives. The box in `tasks.md` with the same number as the task's heading is ticked only after its commit is ready, because a tick starts a full verify run.

## Order and intermediate states

Tasks 1 to 3 (1.1 to 1.3) change no behaviour. After Task 4 (2.1) a flagged single-command pass is recorded nowhere, but the hooks still say nothing and the CLI falls into its failure branch; Tasks 6 and 7 finish that. Task 5 (2.2) leaves the tiered form in the same state. Task 8 needs the status `flagged` of Tasks 4 and 5. All tasks land in one pull request, so no released version has a half-finished state.

## Review Focus

- A guarded path with spaces or non-ASCII letters: guarded and compared like any other (Task 1 test on `blobs`, Task 4 test with `tests/ä b.test.js`).
- `package.json` or `.agents/harness.json` that is missing or does not parse when a run fails or is judged: no crash, the failure or pass is still reported (Task 3 test).
- `guard.json` that is damaged or of another version: treated as no baseline, the run works (Task 3 test).
- A repository without a remote, whose `base` ref does not exist: the guard works and exempts nothing (Task 4 test).
- A failure whose baseline cannot be written: the failing turn end still blocks (Task 6 test).

---

### Task 1: Object ids and compiled globs (tasks.md 1.1)

**Files:**
- Modify: `modules/verify-gate/src/verify-gate/lib/tree.mts` (`ContentKey`, `computeKey`), `lib/triggers.mts` (`matchesPathGlob`)
- Test: `modules/verify-gate/tests/integration/tree.test.mts`, `lib/triggers.test.mts`; fixture `KEY` in `lib/gate.test.mts` gets `blobs: new Map()`

**Interfaces:**
- Produces: `ContentKey.blobs: Map<string, string>`, path → `<mode> <object id>`; `compilePathGlob(pattern: unknown): (relPath: unknown, meter?: StepMeter) => boolean`.

- [ ] **Step 1: Write the failing tests**
  - `tree.test.mts`, `'the key carries mode and object id of every path'`: with files `a.txt` and `tests/ä b.test.js` (untracked), `blobs.get('tests/ä b.test.js')` equals `` `100644 ${r.git('hash-object', 'tests/ä b.test.js').trim()}` ``; after rewriting the file with the same bytes, `stat` differs and that `blobs` value is the same.
  - `triggers.test.mts`, `'compilePathGlob agrees with matchesPathGlob'`: for each pattern and path pair already used in the `matchesPathGlob: segment by segment` test, both give the same result; one compiled matcher is used for two paths.
- [ ] **Step 2: Run both files; expect** `blobs` undefined and `compilePathGlob` not exported.
- [ ] **Step 3: Implement.** `computeKey` runs `ls-files -s -z` in place of `ls-files -z`. An entry is `<mode> <oid> <stage>\t<path>`. Keep the list of paths with its duplicates and its sort for `lines` and `statMap`, so `stat` stays byte-identical. `matchesPathGlob(pattern, relPath, meter)` becomes `compilePathGlob(pattern)(relPath, meter)`; the split and the regular expressions move into the outer function.
- [ ] **Step 4: Run both files, `tests/integration/tier-tree.test.mts` and `lib/gate.test.mts`; expect** all pass.
- [ ] **Step 5: Commit** `feat(verify-gate): read object ids with the content key`.

### Task 2: The `testFiles` key (tasks.md 1.2)

**Files:**
- Modify: `lib/gate.mts` (`GateConfig`, `CONFIG_KEYS`, `normalizeConfig`, `configErrors`, `configHash`), `lib/levels.mts` (`TIERED_KEYS`, `sectionErrors`, `parseLevels`, `policyHash`), `lib/tier.types.mts` (`Policy`)
- Test: `lib/levels.test.mts`, `modules/verify-gate/tests/integration/cli-verify.test.mts`, `modules/verify-gate/tests/integration/verify-handler.test.mts`

**Interfaces:**
- Produces: `GateConfig.testFiles: string[] | null` and `Policy.testFiles: string[] | null`; `null` means unset. `[]` stays `[]`.

- [ ] **Step 1: Write the failing tests**
  - `levels.test.mts`, `'testFiles: hash and errors'`: for a tiered and a single-command section, the hash without the key equals the hash computed before this change (write the two literal digests, taken from a run on the unchanged code, into the test); with `testFiles: []` and with `['a/**']` it differs from that and from each other. `levelErrors` and `configErrors` give no error for `[]` and `['a/**']`, and exactly `'"verify-gate.testFiles" must be a list of glob strings'` for `'x'` and `['']`.
  - `cli-verify.test.mts`: add `{ command: ['x'], testFiles: 'x' }` and `{ command: ['x'], testFiles: [''] }` with `/verify-gate\.testFiles/` to the rejected cases, and a test `'check accepts testFiles, also an empty list'` for both forms.
  - Two existing exact expectations change: the `deepEqual` of `normalizeConfig` in `levels.test.mts` ("the single-command form keeps its defaults") gains `testFiles: null`, and the `CONFIG_KEYS` list in `verify-handler.test.mts` ("the handler declares its interface") gains `testFiles`.
- [ ] **Step 2: Run; expect** the unknown-key error.
- [ ] **Step 3: Implement.** Append `['testFiles', list]` to the hashed parts only when the key is set, in both hashes.
- [ ] **Step 4: Run the three files; expect** pass, the existing test `configHash without editFiles matches 0.1.2` in `verify-handler.test.mts` included.
- [ ] **Step 5: Commit** `feat(verify-gate): accept testFiles in both config forms`.

### Task 3: The guard module (tasks.md 1.3)

**Files:**
- Create: `lib/guard.mts`, `lib/guard.types.mts`, `lib/guard.test.mts`
- Modify: `lib/gate.mts` (`DEFAULTS.base` takes `DEFAULT_BASE` from `guard.mts`), `scripts/verify.test.mts` only if its expected test list for `lib/run.mts` changes

**Interfaces:**
- Consumes: `compilePathGlob`, `ContentKey.blobs`, `gitRunner` and `splitZ` from `tree.mts`, `writeJsonAtomic`.
- Produces, in `guard.types.mts`:

```ts
export type Scope = { commands: string[][]; globs: string[]; digest: string };
/** What a run was judged by: read before the commands start, or after them. */
export type Content = {
  scope: Scope; blobs: Map<string, string>; scripts: string | null;
  named: string[]; // argv elements as root-relative paths, './' and the root prefix removed
};
export type Where = { branch: string; head: string; base: string }; // base '' without a merge base
export type Item = { value: string; base: string };
export type Baseline = {
  version: 1; branch: string; head: string; level: Level;
  items: Record<string, Item>; accepted: Record<string, string>;
};
export type Guard = {
  repoRoot: string;
  dir: string; // the gate's state folder
  git: ReturnType<typeof gitRunner>;
  where: () => Promise<Where>; // memoized
  baseline: Baseline | null;   // null: none, unreadable or not applicable
};
/** `labels` for people, `values` the current value per item key, `key` the ledger key. */
export type Flagged = { labels: string[]; values: Record<string, string>; key: string };
```

  and in `guard.mts`:

```ts
export const DEFAULT_BASE = 'origin/main';
export const DEFAULT_TEST_FILES: readonly string[]; // the list of D3, in its order
export const FLAGGED_STALE: string;                 // the stale text of D10
export function scopeOf(section: unknown): Scope;   // either form, raw or parsed (GateConfig, Policy)
export function contentOf(repoRoot: string, scope: Scope, blobs: Map<string, string>): Content;
export function whereOf(git: Guard['git'], baseRef: string): Promise<Where>;
export function loadGuard(o: { repoRoot: string; dir: string; git: Guard['git']; where: () => Promise<Where> }): Promise<Guard>;
export function recordFailure(guard: Guard, start: Content, level: Level): Promise<void>; // never throws
export function judge(guard: Guard, now: Content): Promise<Flagged | null>;
export function closeBaseline(guard: Guard, level: Level): void;
export function acceptFlagged(guard: Guard, flagged: Flagged): void;
export function itemList(flagged: Flagged): string; // at most 10 labels, then `and <n> more`
export function flaggedText(what: string, flagged: Flagged, lead?: string): string; // D10
```

- [ ] **Step 1: Write the failing unit tests** in `guard.test.mts`. State goes to a temp folder. Git is a fake `gitRunner` result whose `run` answers from a table keyed by the joined arguments (code 128 for an unknown call) and counts calls. Build `Content` by hand with a helper `content(files, section, scripts?)`.
  - `'the built-in globs'`: guarded are `src/a.test.ts`, `tests/helper.py`, `pkg/a_test.go`, `vitest.config.ts`; not `src/a.ts`, `openspec/specs/x/spec.md`, `src/latest.ts`.
  - `'items of a failure'`: for command `['node', './scripts/verify.mjs']` the item `file:scripts/verify.mjs` is recorded; for `['pnpm', 'test']` `scripts:package.json`; for `['make', 'test']` `file:Makefile`; always `section:verify-gate`; with `testFiles: []` no `guard.json` is written. In the tiered form the script of a `task-end` command is recorded by a `turn-end` failure.
  - `'an absolute argv path'`: `['node', '<root>/scripts/verify.mjs']` records `file:scripts/verify.mjs`.
  - `'the scripts digest'`: `contentOf(...).scripts` is equal when only `dependencies` differ and different when a script differs. A baseline recorded under `['pnpm', 'test']` and judged under `['node', 'v.mjs']` flags only the section when the scripts are unchanged, and also `package.json (scripts)` when they changed.
  - `'the section digest'`: equal for sections that differ in `timeoutSeconds`, `maxBlocks` or `taskFiles`, also inside `gates`; different for another command, `base` or `testFiles`; equal for a raw section and its parsed `Policy` or `GateConfig`.
  - `'judging'`: unchanged → null; changed and deleted → flagged with sorted labels; a new file → null; back to the recorded value → null; accepted value → null, and flagged after another change.
  - `'a second failure adds and keeps'`: failure 1 with `a.test.js`=1, failure 2 with `a.test.js`=2 and new `b.test.js`=1: recorded are `a`=1, `b`=1. With `a`=2 accepted before failure 2, recorded is `a`=2 and `accepted` is empty.
  - `'applies'`: same branch without a git call for the ancestor check; another branch with exit 0 → applies; exit 1 → `baseline` null and `guard.json` untouched; exit 128 → applies.
  - `'levels'`: `closeBaseline(guard, 'turn-end')` keeps a `task-end` baseline, `closeBaseline(guard, 'task-end')` removes both kinds; a `task-end` failure raises a `turn-end` baseline and a `turn-end` failure does not lower one.
  - `'update from the base branch'`: item value = value at the recorded base, current value = value at the current base → null, also when absent in both now; item differs from the recorded base, current = current base → flagged; no recorded base, no current base, or a failing `ls-tree` → flagged and no throw. One case each for `scripts:package.json` and `section:verify-gate` through `git show`, and one where `package.json` is absent at the recorded base and came with the update → null.
  - `'damaged files'`: `guard.json` with `{`, with `version: 2` or with a wrong shape → baseline null; a missing or unparsable `package.json` → `contentOf` does not throw.
  - `'recordFailure never throws'`: `dir` is a path below a regular file.
  - `'the text'`: 12 labels give 10 names and `and 2 more`; `what` = `node v.mjs` gives exactly the D10 sentence; `lead` stands after `verify: `.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts modules/verify-gate/src/verify-gate/lib/guard.test.mts`; **expect** module not found.
- [ ] **Step 3: Implement.** Decisions the tests leave open:
  - `scopeOf` reads `gates` when the section has it, else `command`. `digest` is the SHA-256 of `JSON.stringify([shape, base ?? DEFAULT_BASE, globs])`; `shape` is `['command', argv]` or, per level in the order turn-end, task-end, `[id, command, dependsOn ?? []]` of each command. It never throws on a malformed section.
  - Item values: `100644 <oid>` for a file, `''` for an absent one, a SHA-256 for the two derived items. `scripts` is `null` when no command starts with `npm`, `pnpm`, `yarn` or `bun`; otherwise the digest of `JSON.stringify(scripts ?? null)`, or of the raw text (`''` when missing) if it does not parse.
  - When judging, `scripts:package.json` needs its current value even if the current commands no longer use a package manager, so `judge` and `recordFailure` read the file below `guard.repoRoot` when `scripts` is null and the item is recorded.
  - A file's value at a commit: `ls-tree -z <commit> -- <path>` (plain paths, no pathspec magic); its entry `<mode> blob <oid>\t<path>` becomes `<mode> <oid>`, and an empty answer with exit 0 is `''`. A derived item: `git show <commit>:package.json` or `:.agents/harness.json`, digested the same way. `git show` exits 128 for an absent file and for a real error alike, so ask `ls-tree` first: absent means the value of a missing file, any other failure means unreadable, which is never exempt.
  - `key` is `flagged:` plus the SHA-256 of the sorted `item\0value` pairs of the flagged items.
  - Labels: `package.json (scripts)`, `.agents/harness.json (verify-gate)`, else the path.
  - `whereOf`: `branch` as in `refs` of `snapshots.mts`; `base` is `''` when `merge-base` fails. Do not fall back to HEAD.
- [ ] **Step 4: Run the file, then the whole unit suite** (`pnpm run test:unit`); **expect** pass. If `scripts/verify.test.mts` names a missing `guard.test.mts` in its expected list, add it there.
- [ ] **Step 5: Commit** `feat(verify-gate): remember and compare what a failing run was judged by`.

### Task 4: The single-command run (tasks.md 2.1)

**Files:**
- Modify: `lib/gate.mts` (`GateResult`, `GateRun`, `attempt`, `passResult`, `runGate`)
- Create: `modules/verify-gate/tests/integration/guard-run.test.mts`

**Interfaces:**
- Consumes: everything of Task 3.
- Produces: `GateResult.status` gains `'flagged'`, with `flagged: Flagged` and `tail`; `runGate` takes `onFlagged?: (flagged: Flagged) => Promise<Record<string, unknown>>`, called under the gate lock, its result spread into the `GateResult` like that of `onFailure`.

- [ ] **Step 1: Write the failing integration tests.** Use `verifyRepo` with `files: { 'src/a.js': '1\n', 'a.test.js': '1\n' }`, call `runGate` from the built `gate.mjs` with `trigger: 'turn-end'` and `stateDir: r.toolDir`, and switch with `r.fail()` and `r.pass()`. After `verifyRepo`, `git checkout -b work`, so `main` is the base. One test per case, each asserting `status`, `r.passRecord()` (null when flagged) and, where flagged, `flagged.labels`:
  - fail, rewrite `a.test.js`, pass → `flagged`, `['a.test.js']`; the same with `tests/ä b.test.js`; the same after deleting the test.
  - fail, change `src/a.js` and add `b.test.js`, pass → `passed`, recorded, no `guard.json`.
  - fail, rewrite, pass (flagged), put back, run → `passed`.
  - fail, rewrite, fail, pass → `flagged`. Fail, add `b.test.js`, fail, delete it, pass → `flagged`, `['b.test.js']`.
  - pass, rewrite, pass → `passed`. A failing `trigger: 'edit'` run, rewrite, turn-end pass → `passed`.
  - an aborted run (abort signal set by the injected `runCommand`), rewrite, pass → `passed`.
  - `testFiles: []` before the failure → `passed`; set after the failure → `flagged` with `.agents/harness.json (verify-gate)` and the test.
  - `testFiles: ['checks/**']`: `checks/a.js` flagged, `a.test.js` not.
  - a timeout (`exitKind: 'timeout'` from the injected `runCommand`), `timeoutSeconds` raised, pass → `passed`.
  - fail, `git switch -c other`, rewrite, pass → `flagged`.
  - fail on `work` with its own commit, `git switch main`, change `src/a.js`, pass → `passed`; `git switch work`, rewrite, pass → `flagged`.
  - `main` changes `a.test.js` and deletes `c.test.js`; on `work`: fail, `git merge main`, pass → `passed`.
  - `work` commits a case to `a.test.js`; fail; `git checkout main -- a.test.js`; pass → `flagged`.
  - the same, `main` changes the file too, merge with `-X theirs` so the file equals `main`'s (assert that), pass → `flagged`.
  - fail; merge changes `a.test.js`; fail; put the first content back; pass → `flagged`.
  - with a `runCommand` injected that starts nothing and returns the wanted exit: command `['pnpm', 'test']` and the `test` script changed to `true` → `flagged`, `['package.json (scripts)']`; only `dependencies` changed → `passed`; `['make', 'test']` and the `Makefile` changed → `flagged`, `['Makefile']`; `['node', 'scripts/verify.mjs']` and that file rewritten → `flagged`, `['scripts/verify.mjs']`.
  - `base: 'origin/none'`: fail, rewrite, commit, pass → `flagged`.
  - with `spawn` counting git calls: a passing run without a baseline makes as many as before this task (count them on the unchanged code and write the number down).
- [ ] **Step 2: Build and run; expect** `passed` where `flagged` is wanted.
- [ ] **Step 3: Implement.** For a trigger other than `edit`, `attempt` loads the guard and takes `contentOf(repoRoot, scopeOf(d.cfg), key.blobs)` before the command starts, after the no-change shortcut. A non-aborted failure deletes `pass.json` as today, then `recordFailure(guard, start, 'turn-end')`, then `failedResult`. A pass takes the second content key as today; when the keys are equal it judges with its blobs. Flagged: no write, status `flagged`. Not flagged: `closeBaseline(guard, 'turn-end')`, then the two records. When the keys differ it returns `passed` unrecorded, as today, and judges nothing. The second `Content` reuses the scope of `d.cfg`; a config file changed during the run changes the content key, so it is never judged.
- [ ] **Step 4: Run the file and the module's integration folder; expect** pass.
- [ ] **Step 5: Commit** `feat(verify-gate): withhold a pass after its tests were rewritten`.

### Task 5: The tiered run (tasks.md 2.2)

**Files:**
- Modify: `lib/tiers.mts` (`complete`, `runTier`, `statusOf` or its caller), `lib/snapshots.mts` (`capture`), `lib/tier.types.mts` (`Inputs`, `TierContext`, `TierResult`), hand-made `Inputs` in `lib/baselines.test.mts`
- Test: `modules/verify-gate/tests/integration/guard-tiers.test.mts` (new)

**Interfaces:**
- Produces: `Inputs.blobs: Map<string, string>`; `TierResult.status` gains `'flagged'`; `TierResult.flagged?: Flagged`, set for `flagged` and for `failed` with flagged items; `TierContext.onFlagged?: (flagged: Flagged) => Promise<void>`, called under the lock for status `flagged` only.

- [ ] **Step 1: Write the failing tests** with `tieredRepo({ 'src/a.js': 'a\n', 'a.test.js': '1\n' })` and `runTier` called as in `tier-run.test.mts` (copy its `start` helper). `r.on(id, 'exit 1')` fails a command. Read proofs through `createVerifyHandler().proofs`.
  - `unit` fails, rewrite, all pass at `turn-end` → `flagged`; `verify-pass` does not hold; a rerun starts both commands again.
  - `unit` fails, rewrite, `task-end` with `unit` passing and `integration` failing → `failed` with `flagged.labels` `['a.test.js']`; after that a `turn-end` run still starts `lint` and `unit`.
  - `integration` fails at `task-end`; `src/a.js` changes and a `turn-end` run gives `passed`, and `guard.json` stays; rewrite; `task-end` passes → `flagged`.
  - `unit` fails at `turn-end`, `integration` at `task-end`, then an unflagged `turn-end` run on unchanged content gives `skipped` → `guard.json` still there; an unflagged `task-end` removes it.
  - deadline: `clock.expire()` after the commands started (see the deadline test in `tier-run.test.mts`), delete the test, pass → `flagged`. A run that expires before its inputs were read opens no baseline.
  - unstable: `src/a.js` changes during a failing run → no `guard.json`.
  - a flagged clean and a flagged dirty `task-end` have no `dirty` and bind no proof.
- [ ] **Step 2: Build and run; expect** `passed` where `flagged` is wanted.
- [ ] **Step 3: Implement.** `capture` returns `blobs: key.blobs`. `complete` loads the guard after the first capture (`where` answers from `inputs`; git through `gitRunner` with the bounded spawn) and keeps `{ guard, start }` where the catch block of `runTier` can reach it. After the stability check it judges with the blobs of the second capture, or of the first when nothing was pending. Flagged: skip `finish`. Not flagged and no failed command: `closeBaseline(guard, level)`, then `finish`. Not flagged but failed: `finish` as today. A failed run then calls `recordFailure(guard, start, level)` before `onStableFailure`. In the catch block a cause `deadline` with a kept `{ guard, start }` calls `recordFailure` before `onIncomplete`. `dirty` stays unset for `flagged`.
- [ ] **Step 4: Run the new file, `tier-run`, `tier-tree`, `verify-proof` and the unit suite; expect** pass.
- [ ] **Step 5: Commit** `feat(verify-gate): publish no tiered success after rewritten tests`.

### Task 6: Hook results and the denial (tasks.md 3.1)

**Files:**
- Create: `lib/flagged.mts`
- Modify: `handler.mts` (`taskTickResult`, `tierTick`, `turnEnd`, `tierTurnEnd`, `fastTier`, the `tool.before` case), `lib/tier-blocks.mts` (`traceOf`)
- Test: `modules/verify-gate/tests/integration/guard-handler.test.mts` (new)

**Interfaces:**
- Consumes: `flaggedText`, `FLAGGED_STALE`, `Flagged`, `chargeBlock`, `confirmCharge`, `refundCharge`.
- Produces in `flagged.mts`: `isAcceptCall(command: unknown): boolean`; `ACCEPT_DENIED: string`; `flaggedTurnEnd(what: string, flagged: Flagged, charge: { charged?: boolean; id?: string } | undefined, settle: { ack: (id: string) => unknown; release: (id: string) => unknown }): HandlerResult`.

- [ ] **Step 1: Write the failing tests** with `fire`, in both forms (`verifyRepo` with `a.test.js`, and `tieredRepo`); mark the agent with `markAgentEdited`.
  - Failing turn end, rewrite, passing turn end → `block` equals `flaggedText(<what>, ...)`, `stale` equals `FLAGGED_STALE`, `traced` has `flagged`, one more charge in `r.blocks()`. The next turn end → `context` with the same text, no `stale`, no new charge. After another rewrite → `block` again.
  - `release()` of that block, then the same turn end → `block` again.
  - A flagged tick → `context` that starts `verify: a task was ticked. Ticked: "1.2 Write the thing" in openspec/changes/x/tasks.md. ` and names `a.test.js`; no charge.
  - `turnEnd(1)` and an unmarked agent → `context`, no charge. A busy ledger (as in the existing busy-ledger tests) → `context`, no `stale`.
  - Ten earlier charges in the ledger → `context`.
  - Denial: with the marker, `shellBefore('c', 'node .agents/harness/verify-gate/cli.mjs accept --reason x')` → `{ deny: ACCEPT_DENIED }` and no `.fp` file; the same for two spaces, for `"…/cli.mjs" accept` and for `cli.mjs \⏎ accept`; for a root whose subagent is marked. An unmarked subagent of a marked root → no deny. `cli.mjs run`, `cli.mjs accepted` and `cli.mjs check` → no deny.
  - A failing turn end with `guard.json` replaced by a folder of that name still blocks.
- [ ] **Step 2: Build and run; expect** null results and no deny.
- [ ] **Step 3: Implement.** `<what>` is the command line, or `turn-end` in the tiered form. `onFlagged` charges with `chargeBlock({ lock, sessionDir, key: flagged.key, max: 1 })`, only when `attribution` says `charging`. `chargedResult` texts are not reused. `ACCEPT_DENIED` is exactly:

  ```text
  verify: an agent that edited files cannot accept a flagged change. Have a reviewer that edited nothing judge it and run this command, ask the owner, or put the files back. If the command only quotes this text, pass the text from a file (--body-file, -F).
  ```

  The denial comes before the before-image and the fingerprint are written.
- [ ] **Step 4: Run the file and `verify-handler.test.mts`, `verify-hosts.test.mts`; expect** pass.
- [ ] **Step 5: Commit** `feat(verify-gate): block a flagged turn end and refuse its author's acceptance`.

### Task 7: The CLI (tasks.md 3.2)

**Files:**
- Modify: `cli.mts` (`USAGE`, header comment, `runLegacy`, `reportTier`, `main`; new `accept`)
- Test: `modules/verify-gate/tests/integration/cli-verify.test.mts`

**Interfaces:**
- Consumes: `itemList` for every item list it prints, `loadGuard`, `judge`, `acceptFlagged`, `contentOf`, `scopeOf`, `whereOf`, `contentKey`, `waitLock`, `localLock`, `localSpawn`.
- Produces: `cli.mjs accept --reason <text> [--repo DIR]`.

- [ ] **Step 1: Write the failing tests**, each for the single-command form, tiered `run` and tiered `run task-end`:
  - fail, rewrite, pass → exit 1; stdout and stderr together hold `flaggedText(...)`; no line starts `verify: passed in` or `verify: <level> passed in`. The tiered form still prints its line per command.
  - then `accept --reason "the old value was wrong"` → exit 0, stdout holds `a.test.js`, the reason and `node .agents/harness/verify-gate/cli.mjs run`; then `run` → exit 0 and `verify-pass` holds.
  - after `accept`, another rewrite → `run` exits 1.
  - `accept` without `--reason`, with `--reason ""` and with `--reason "  "` → exit 1 naming `--reason`, `guard.json` unchanged. `accept --reason x` with nothing flagged → exit 1 with `verify: nothing to accept.`; the same without a baseline.
  - tiered: `task-end` with `integration` failing after a rewrite prints, after the failure tails, `verify: nothing was recorded, because what it is judged by changed after verification failed: a.test.js.`
  - `run --reason x` → `unknown argument --reason`.
- [ ] **Step 2: Build and run; expect** the usage error, and exit 0 or an empty text for a flagged run.
- [ ] **Step 3: Implement.** `accept` checks the section with `sectionErrors`, waits for the lock up to 10,000 ms (contended: print `CONTENDED`, exit 1) and releases it in `finally`. It prints:

  ```text
  verify: accepted <items>. Reason: <reason>
  Run node .agents/harness/verify-gate/cli.mjs run again to record the pass, and name the change and the reason in the pull request.
  ```

  Parse the arguments in an own function; `main` must stay within the limits.
- [ ] **Step 4: Run the file; expect** pass.
- [ ] **Step 5: Commit** `feat(verify-gate): accept a flagged change from the command line`.

### Task 8: Telemetry and the event contract (tasks.md 3.3)

**Files:**
- Modify: `lib/report.mts` (`runRecord`, `aggregate`), `contracts/harness-events/contract.json`, `contracts/harness-events/README.md`, `tests/unit/harness-contract.test.mts`, `modules/telemetry/skills/agent-harness-telemetry/references/events.md`, and `references/metrics.md` if its text on `status` = `passed` needs it
- Generated: `contracts/harness-events/examples/harness.verify_run/flagged_files-present.json`, `examples/index.json`, `acknowledged.json`
- Test: `lib/report.test.mts`, `guard-handler.test.mts`

- [ ] **Step 1: Write the failing tests**
  - `report.test.mts`: a `flagged` result with two labels, trigger `turn-end` and a charge `{ charged: true, n: 1 }` → `status` `passed`, `exit_kind` `exit`, `flagged_files` 2, no `block_n`, no `block_limit`. `aggregate` of a `flagged` tier result gives `status: 'flagged'` with its `flagged`; of a `failed` one with flagged items, a record without `flagged_files`.
  - `guard-handler.test.mts`: a flagged turn end reports one such record in each form (collect with `ctx.report`, as the existing block-field tests do).
  - `harness-contract.test.mts`: a case `harness.verify_run/flagged_files-present.json`, trigger `turn-end`, `gate({ status: 'flagged', flagged: { labels: ['a', 'b'], values: {}, key: 'k' } })`, proves `flagged_files` = `'2'`; the default case also proves `flagged_files` absent.
- [ ] **Step 2: Run; expect** no record for `flagged`.
- [ ] **Step 3: Implement**, then add the attribute after `block_limit` in the contract, the README table and `events.md`: type `int`, presence `optional`, values `null`, rule: `Only on a passed run that does not count, because guarded items changed after verification failed: their number, encoded as intValue, a decimal string. Such a run carries no block field, also when it blocked the turn end.` Write the examples with `HARNESS_CONTRACT_WRITE=1 node scripts/unit-tests.mts tests/unit/harness-contract.test.mts` and check with `git diff` that no other example changed.
- [ ] **Step 4: Run the three test files and** `node scripts/unit-tests.mts modules/telemetry/tests/unit/agent-harness-telemetry.test.mts`; **expect** pass.
- [ ] **Step 5: Acknowledge, last.** Add the note under "Decided without you" in `brainstorm.md`, then run `node scripts/harness-contract.mts acknowledge --note "<same text>"`. The hooked rule denies the first call once with its text; read it and repeat. Note: `Adds the optional int attribute flagged_files to harness.verify_run. Stored events stay valid and event.version stays 1. A run with this attribute has status passed but was not recorded as a pass, so a pass rate in agent-stats that ignores it counts such runs as passes, as it does today.` Then `node scripts/harness-contract.mts check` exits 0.
- [ ] **Step 6: Commit** `feat(verify-gate): report flagged passes in harness.verify_run`.

### Task 9: Documentation and version (tasks.md 4.1)

**Files:**
- Modify: `modules/verify-gate/skills/agent-harness-verify-gate/SKILL.md`, `.claude-plugin/marketplace.json` (the same description), `modules/onboarding/skills/harness-setup/references/verify-gate.md`, `modules/verify-gate/src/verify-gate/tool.json` (`0.10.0`)
- Test: `modules/verify-gate/tests/unit/agent-harness-verify-gate.test.mts`, `modules/onboarding/tests/unit/harness-setup.test.mts`

- [ ] **Step 1: Write the failing tests**
  - Verify-gate skill: it has the heading `## Flagged passes`, holds `testFiles` and `cli.mjs accept --reason`, and every entry of `DEFAULT_TEST_FILES` (import it from the source). The description matches `/flagged/`; the existing equality with the marketplace stays.
  - Setup reference: its Onboard section holds `testFiles`, and its Update section holds `testFiles` and `[]`.
- [ ] **Step 2: Run both; expect** failures.
- [ ] **Step 3: Write the texts.**
  - `## Flagged passes`: what is guarded, with the list; when a pass is flagged and what is not flagged; what happens at a turn end, a tick and a manual run; what to do: put the files back and fix the code, or have a subagent that edited nothing review the change and run `accept`, or ask the owner; that the reason belongs in the pull request. Limits: no security boundary (a script, the state folder, a reviewer started only to accept), wrappers and nested packages, work directly on the base branch, a test changed on both sides of an update, and a failed `task-end` that keeps the comparison open.
  - `testFiles` in the config table and in the key list of "Two levels"; `flagged` among the traces; `flagged_files` in Telemetry; exit code 1 of a flagged `run` where the exit codes stand. Name `harness-setup` nowhere (a test forbids it). Keep the file under 500 lines.
  - Setup reference, Onboard step 3: compare the built-in globs with the repository's test locations and runner configs, set `testFiles` when they do not fit (it replaces the list), and add the files behind a wrapper, nested `package.json` or other task runner. Update: since 0.10.0 a pass after a rewritten test does not count until it is accepted; `"testFiles": []` turns this off; remove the key before a downgrade.
  - Description: add `a flagged pass after tests changed` to its last clause, within 1024 characters.
- [ ] **Step 4: Run** `node scripts/skills.mts validate`, `claude plugin validate .`, `node scripts/modules.mts check`, `openspec validate guard-rewritten-tests` and `pnpm run check`; **expect** all pass.
- [ ] **Step 5: Commit** `docs(verify-gate): explain flagged passes and testFiles`.
