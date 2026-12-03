# Hold Only the Task Thread Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The `conductor-phase-open` stop predicate holds only the session that owns the conductor run (the one that wrote the run mark), so that nested reviewer and fixer sessions in the same worktree end their turns normally.

**Architecture:** The hooked-rules handler records the run's owner in `<git dir>/agent-harness/conductor-run.owner.json`, bound to the run mark's file identity (`ino`, `mtimeMs`, `size`). It claims on a successful main-context shell `tool.after`, which is the task thread's own `jq … && mv` mark write. At `turn.end` it skips the conductor part for a session the run is owned elsewhere for. With no matching record, it holds as before.

**Tech Stack:** strict TypeScript (erasable syntax) under `src/hooked-rules/`, built by `pnpm run build` into `skills/agent-harness-hooked-rules/assets/`; `node:test`; Biome.

**Spec:** `openspec/changes/hold-only-task-thread/specs/conductor-phase-stop/spec.md`, `design.md` (D1–D4) and `tasks.md` in the same folder.

## Global Constraints

- The owner file path is `<git dir>/agent-harness/conductor-run.owner.json`, where the git dir is the one `checkoutGitDir` returns. The temp file is `conductor-run.owner.json.<pid>-<random>.tmp` in the same directory.
- The record is `{ launchKey, phase, mark: { ino, mtimeMs, size }, host, sessionId }`. `host` is the `HostName` (`claude-code` or `opencode`).
- The owner reading rules are the mark's: non-blocking open, a regular file, at most 65,536 bytes, fatal UTF-8, a JSON object.
- The handler never writes the run mark and never spawns a process.
- A claim is best effort: every error is dropped, and the `tool.after` result is `deliver`'s.
- An unreadable or invalid owner record at turn end is no owner. It is never a `StopError` and never shows a failure notice.
- Biome limits: cognitive complexity 15 and 80 lines per function, with no new overrides. Type-only declarations go in `*.types.mts`.
- The version goes from `0.7.0` to `0.7.1` in `src/hooked-rules/tool.json`, and then `pnpm run harness:update` runs. Never edit `skills/*/assets/` or `.agents/harness/` by hand.
- Run one test file with `node scripts/unit-tests.mts <file>`.

## Review Focus

- **A reviewer's shell call while the task thread owns the run.** The record must stay unchanged. Pinned in Task 2 by "a matching record is not replaced by another session".
- **A mark rewritten in place, with the same size, within one mtime tick.** Tests must rewrite through a temp file and `renameSync`, or they can pass by accident. Pinned in Task 1 by "the identity changes on rename rewrite", and used by every Task 2 and 3 test.
- **A run that has a mark but no owner file (started before the upgrade).** It must hold as before. The existing conductor tests write no owner file and must keep passing unchanged (Task 3, step 4).
- **A damaged owner file at turn end.** It gives the normal block and must not reject. Pinned in Task 3 by "a broken owner record still blocks".
- **A finalize-armed nested session.** The finalize part must still block it. Pinned in Task 3 by "finalize still applies to a non-owner".

---

### Task 1: Mark identity and owner record (`run-mark.mts`)

**Files:**
- Modify: `src/hooked-rules/lib/run-mark.mts`
- Modify: `src/hooked-rules/lib/run-mark.types.mts`
- Test: `src/hooked-rules/lib/run-mark.test.mts`

**Interfaces:**
- Produces, in `run-mark.types.mts`:
  - `interface MarkId { ino: number; mtimeMs: number; size: number }`
  - `interface RunOwner { launchKey: string; phase: 'plan' | 'implement'; mark: MarkId; host: string; sessionId: string }`
  - `interface MarkRead { mark: RunMark; id: MarkId; gitDir: string }`
- Produces, in `run-mark.mts`:
  - `export const RUN_OWNER = ['agent-harness', 'conductor-run.owner.json']`
  - `export function readRunMarkWithId(repoRoot: string): MarkRead | null`. It throws `StopError` exactly where `readRunMark` does. `readRunMark` becomes `readRunMarkWithId(repoRoot)?.mark ?? null`.
  - `export function readRunOwner(gitDir: string): RunOwner | null`. It never throws.
  - `export function ownerMatches(owner: RunOwner | null, read: MarkRead): boolean`
  - `export function writeRunOwner(gitDir: string, owner: RunOwner): void`. It throws on failure, after removing its temp file.

- [ ] **Step 1: Write the failing tests** in `run-mark.test.mts`, reusing the file's existing checkout helpers:
  - `the identity changes on rename rewrite`: write the mark, read the `id`, write the same JSON to `mark.tmp` and `renameSync` it over the mark. Assert `readRunMarkWithId(dir).id` is not `deepEqual` to the first one, and that `gitDir` equals the checkout's git dir.
  - `a valid owner record is read`: write a record, and `readRunOwner(gitDir)` deep-equals it.
  - `an invalid owner record is null`: test each of these: missing file, `not json`, 65,537 bytes, no `sessionId`, `sessionId: ''`, `phase: 'done'`, `mark: 5`, `mark: { ino: 1, mtimeMs: null, size: 3 }`, and a directory at the path. Each gives `null` and does not throw.
  - `ownerMatches compares key and identity`: true for an equal record. False when `launchKey`, `phase`, `ino`, `mtimeMs` or `size` differs, one at a time, and false for `null`.
  - `writeRunOwner leaves the mark alone`: after a write, `readRunOwner` returns the record, the mark's bytes are unchanged, and `readdirSync(dirname(ownerPath))` holds no `.tmp` entry.
- [ ] **Step 2: Run** `node scripts/unit-tests.mts src/hooked-rules/lib/run-mark.test.mts`. Expected: the whole file FAILS at link time, because the named imports are missing, so the old tests fail too.
- [ ] **Step 3: Implement.**
  - Split `readMark` into `readSmall(path): { kind: 'absent' } | { kind: 'text'; text: string; id: MarkId }`, which keeps today's open, `fstat` and read-loop rules and takes `id` from that `fstat`.
  - The mark's `failure` and `invalid` messages stay as they are.
  - `readRunOwner` calls `readSmall` and `JSON.parse` inside a `try` that returns `null`, then validates the record in a small `isOwner(value)` guard, using `Number.isFinite` for each `mark` number.
  - `writeRunOwner` makes the directory with `mkdirSync(…, { recursive: true })`, then `writeFileSync` to the temp file and `renameSync`, and in a `catch` calls `rmSync(tmp, { force: true })` and rethrows.
- [ ] **Step 4: Run** the same command. Expected: PASS, the old tests included.
- [ ] **Step 5: Commit** `feat(hooked-rules): read the run mark's identity and the run owner record`.

### Task 2: Claim on a shell `tool.after` (`handler.mts`)

**Files:**
- Modify: `src/hooked-rules/handler.mts` (the `case 'tool.after'` in `handleEvent`; new `claimable` and `claimRun`)
- Test: `src/hooked-rules/conductor-stop.test.mts`

**Interfaces:**
- Consumes: `readRunMarkWithId`, `readRunOwner`, `ownerMatches`, `writeRunOwner` and `RunOwner` from Task 1.
- Produces:
  - `function claimable(event: EventPayload, ctx: Ctx, options: RuleOptions): boolean`: the conditions `isRoot(ctx)`, `event.tool?.kind === 'shell'`, a non-empty string `ctx.sessionId`, and `options.stops` includes `CONDUCTOR_PHASE_OPEN`.
  - `function claimRun(env: Env, event: EventPayload, ctx: Ctx, options: RuleOptions): void`
  - Test helpers: `context(r, { sessionId, host, … })`, `sessionDirOf(r, sessionId = 's1')`, `seed(r, state, sessionId = 's1')`, `toolAfter(command = 'mv a b')`, `rewriteMark(r, mark, markFile = markPath(r))`, `ownerPath(r)`, `readOwner(r)`.

- [ ] **Step 1: Extend the harness** in `conductor-stop.test.mts`:
  - `ContextOptions` gains `sessionId?: string`, `host?: string`, `deadline?: number` and `repoRoot?: string`, defaulting to `'s1'`, `'claude-code'`, `Date.now() + 20000` and `r.dir`;
  - `sessionDirOf`, `sessionPath`, `stored` and `seed` take a `sessionId` argument that defaults to `'s1'`;
  - `toolAfter` returns `{ type: 'tool.after', host: 'claude-code', ok: true, command, tool: { name: 'Bash', kind: 'shell', input: { command } } }`. The top-level `command` is what the adapter sets and `recordSession` reads;
  - `rewriteMark` writes `<mark>.tmp` and `renameSync`s it over the mark;
  - `ownerPath(r)` is `join(r.dir, '.git', 'agent-harness', 'conductor-run.owner.json')`.

  Run the file. Expected: the existing tests still PASS.
- [ ] **Step 2: Write the failing tests:**
  - `the task thread claims its mark write`: `rewriteMark(r, openMark())`, then `call(r, toolAfter())`. `readOwner(r)` has `launchKey: LAUNCH`, `phase: 'plan'`, `host: 'claude-code'`, `sessionId: 's1'`, and `mark` deep-equals `{ ino, mtimeMs, size }` of `statSync(markPath(r))`.
  - `a linked-worktree claim lands beside its mark`: set it up as follows (the `.git` file layout is the one in `run-mark.test.mts`, `a linked checkout reads its gitdir…`):
    - create `r.dir/wt` with a `.git` file `gitdir: <r.dir>/.git/worktrees/t1`;
    - write `wt/.agents/hooked-rules/repo-conductor-run.md` with `CONDUCTOR_RULE`;
    - `mkdirSync(<r.dir>/.git/worktrees/t1/agent-harness, { recursive: true })`, then write the mark through a temp file and rename it to `<r.dir>/.git/worktrees/t1/agent-harness/conductor-run.json`;
    - call `toolAfter` with `{ repoRoot: join(r.dir, 'wt') }`.

    The record exists at `<r.dir>/.git/worktrees/t1/agent-harness/conductor-run.owner.json`, and the mark's bytes are unchanged.
  - `a matching record is not replaced by another session`: the claim as `s1`, then `call(r, toolAfter(), { sessionId: 'rev' })`. The record still names `s1`.
  - `a rewritten mark is claimed by a new session`: the claim as `s1`, then `rewriteMark` with the same JSON and a claim as `s2`. The record names `s2`. Repeat with `phase: 'implement'`.
  - `no claim outside a successful main-context shell call`: no record after each of `{ ...toolAfter(), ok: false }`, `agentId: 'sub'`, `tool.kind: 'edit'`, `config: { stops: [FINALIZE] }`, and `{ deadline: Date.now() - 1 }`.
  - `claim errors are dropped`: with a mark of `not json`, the `tool.after` resolves to the same value as the same call in a repo with no mark, and no record exists.
  - `a rules-folder error is deliver's alone`: make `.agents/hooked-rules` a regular file (`repo({ '.agents/hooked-rules': 'x' })`), so that `rules.mts` reports a directory issue (`is not a directory`) and `loadChecked` throws. A broken rule *file* is not a rules-folder error. The `tool.after` settles exactly as the same call with `config: { stops: [FINALIZE] }`: same value, or a rejection with the same message. No record exists.
- [ ] **Step 3: Run** `node scripts/unit-tests.mts src/hooked-rules/conductor-stop.test.mts`. Expected: `the task thread claims its mark write`, `a linked-worktree claim lands beside its mark`, `a matching record is not replaced by another session` and `a rewritten mark is claimed by a new session` FAIL, because no record is written. The `no claim …`, `claim errors …` and `rules-folder …` tests already pass.
- [ ] **Step 4: Implement.**
  - In `case 'tool.after'`, after `if (event.ok !== true) return null;`, call `claimRun(env, event, ctx, options);`, then `return deliver(…)` as today.
  - `claimRun` returns at once unless `claimable(…)` holds. Then, inside one `try { … } catch {}`, it does the following in order:
    1. return unless some rule from `loadChecked(env.load, ctx, options).rules` lists `CONDUCTOR_PHASE_OPEN`;
    2. `const read = readRunMarkWithId(ctx.repoRoot)`, and return if it is null;
    3. return if `ownerMatches(readRunOwner(read.gitDir), read)`;
    4. return if `expired(ctx)`;
    5. call `writeRunOwner(read.gitDir, { launchKey, phase, mark: read.id, host: ctx.host, sessionId: ctx.sessionId })`.
- [ ] **Step 5: Run** the file. Expected: PASS.
- [ ] **Step 6: Commit** `feat(hooked-rules): claim the conductor run on the task thread's mark write`.

### Task 3: Owner check at turn end (`handler.mts`)

**Files:**
- Modify: `src/hooked-rules/handler.mts` (`stop`, `stopWrite`, `conductorPart`)
- Modify: `src/hooked-rules/handler.types.mts` if a `ConductorInput` type is added
- Test: `src/hooked-rules/conductor-stop.test.mts`

**Interfaces:**
- Consumes: Task 1's readers, and Task 2's test helpers.
- Produces:
  - `function ownedElsewhere(read: MarkRead, ctx: Ctx): boolean`: true when `ownerMatches(owner, read)` and `owner.host !== ctx.host || owner.sessionId !== ctx.sessionId`. The owner is read only when `read.mark.handoff === null`.
  - `stopWrite(env, session, ctx, finalizeRules, conductor: { mark: RunMark | null; rules: Rule[] })`, where `mark` is null when there is no mark or the run is owned elsewhere. `conductorPart(state, conductor)` changes to match.

- [ ] **Step 1: Write the failing tests:**
  - `a nested reviewer is not held`: the mark and a claim as `s1`, then `call(r, turnEnd(), { sessionId: 'rev' })`. The result is `null`, and `sessionDirOf(r, 'rev')` has no session file. Also, with `holdLock(sessionDirOf(r, 'rev'))` holding the reviewer's session lock (copy `lock held at turn end`), the call still returns `null` and does not reject.
  - `the owner is held`: the mark and a claim as `s1`, then `turnEnd` as `s1`. The block equals `${conductorLine(LAUNCH, 'plan')}\n\n${CONDUCTOR_TEXT}`.
  - `implement phase blocks again after its claim`: the `plan` block as `s1`, then `rewriteMark` with `openMark('implement')`, a claim as `s1`, and `turnEnd`. It blocks with the `implement` line.
  - `a broken owner record still blocks`: test each of a record of `not json`, a record for `phase: 'implement'` while the mark is `plan`, and a record whose `mark.ino` is off by one. The `turnEnd` as `rev` resolves (does not reject) to the normal conductor block.
  - `finalize still applies to a non-owner`: a repo with `FINALIZE_RULE`, a pending change with `apply.md` (as in `both predicates join`), `seed(r, armedState, 'rev')`, and the mark claimed by `s1`. `turnEnd` as `rev` blocks with exactly the finalize part, `stopLine(name)` plus `FINALIZE_TEXT`, and `stored` for `rev` has no `runStops`.
- [ ] **Step 2: Run** the file. Expected: `a nested reviewer is not held` and `finalize still applies to a non-owner` FAIL, and the others pass already.
- [ ] **Step 3: Implement.**
  - In `stop`, replace `readRunMark` with `readRunMarkWithId` (only when `conductorRules.length > 0`), and set `const mark = read !== null && !ownedElsewhere(read, ctx) ? read.mark : null`.
  - Leave `conductorPeek` as `mark !== null && mark.handoff === null`; with `mark` null for a non-owner, it is false.
  - Pass `{ mark, rules: conductorRules }` to `stopWrite`.
  - Keep every function under the Biome limits.
- [ ] **Step 4: Run** `node scripts/unit-tests.mts src/hooked-rules/conductor-stop.test.mts src/hooked-rules/handler.test.mts src/hooked-rules/lib/run-mark.test.mts`. Expected: PASS, every pre-existing conductor test included, without changes to them.
- [ ] **Step 5: Commit** `fix(hooked-rules): hold only the run's owner at turn end`.

### Task 4: Docs, version, and the full check

**Files:**
- Modify: `skills/agent-harness-hooked-rules/SKILL.md` (Conductor phase stop)
- Modify: `skills/task-run/SKILL.md` (Run mark)
- Modify: `src/hooked-rules/tool.json`
- Generated: `skills/agent-harness-hooked-rules/assets/**`, `.agents/harness/**` (by `pnpm run harness:update` only)

- [ ] **Step 1:** In `skills/agent-harness-hooked-rules/SKILL.md`, replace "any main-context session in a checkout whose mark has an open phase is held once per phase" with: only the run's owner is held, and another session in the checkout ends its turn normally and records nothing. Add an **Owner** bullet that names `<git dir>/agent-harness/conductor-run.owner.json` and its fields, the claim on a successful main-context shell `tool.after` that sees a new mark identity, the rule that a matching record is never replaced, and that a missing or unmatched record holds as before.
- [ ] **Step 2:** In `skills/task-run/SKILL.md` › Run mark, after "Only this skill writes it.", add: the session that writes the mark owns the run, and reviewers and fixers it starts in the worktree are not held. Write each mark in its own foreground shell call, never alongside another call or while a reviewer runs in the background.
- [ ] **Step 3:** Set `"version": "0.7.1"` in `src/hooked-rules/tool.json`, then run `pnpm run harness:update`. Expected: it exits 0, and `git status` shows changes under `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/`.
- [ ] **Step 4:** Run `node scripts/skills.mts validate && claude plugin validate . && pnpm run check`. Expected: all exit 0. Fix what fails in the sources, never in the generated files.
- [ ] **Step 5: Commit** `docs: describe the conductor run owner`, including the version bump and the generated files.

The Purpose of `openspec/specs/conductor-phase-stop/spec.md` is updated by hand at archive (tasks.md 4.5), not in this plan's commits.
