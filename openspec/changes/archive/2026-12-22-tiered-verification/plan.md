Planning: detailed

# Tiered verification implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give repositories fast incremental checks and a cumulative pre-PR check through one gate.

**Architecture:** Keep the legacy runner intact. A typed graph, snapshot store and scheduler feed a shared tiered runner. CLI and hooks adapt its result to exit codes, proofs, blocks and events.

**Tech Stack:** Node built-ins, Git, strict erasable TypeScript, node:test, pnpm.

**Spec:** Read `brainstorm.md`, `design.md`, `tasks.md`, `specs/{verify-gate-triggers,verify-run-events,harness-setup-skill}/spec.md` here and `docs/superpowers/specs/2026-12-22-tiered-verification-design.md`.

## Global Constraints

- Paths below use `S=modules/verify-gate/src/verify-gate`, `I=modules/verify-gate/tests/integration`. New shared types live in `S/lib/tier.types.mts`.
- Node 26 for scripts, Node 24.0.0 compatible tool tests. No dependencies, outside processes in unit tests, wall-time assertions, handwritten dist or installed changes. Inject clocks; keep functions ≤80 lines and complexity ≤15.
- Unit loop U: `pnpm run test:unit`. Integration loop I: `pnpm run test:integration` (includes build). Each red step requires the named missing behavior, each green step zero failures. Commit only listed files after each task with `git add -- <paths>` and `git commit -m "<subject>" -- <paths>` substituting that task's paths and subject.
- Tasks 1.1–1.3 build internal interfaces. In 2.1 only, assert that tiered ticks and turn ends launch no checks, grant no proof and return `Run node .agents/harness/verify-gate/cli.mjs run by hand.` Replace that temporary behavior and assertion in 2.2. Task 2.3 completes reporting. Only 3.1 advertises adoption. Ship together.

## Review Focus

1. Invalid tiered settings must never fall through to legacy defaults.
2. A deferred command must remember a context reset after fast checks pass.
3. Inherited environment paths must never leak across siblings.
4. A staged change masked by the working tree must defeat PR proof.
5. Out-of-order failures and stale responses must count or refund one session block.

---

## Task 1.1: Configuration

**Files:** Create `S/lib/{tier.types,levels,levels.test}.mts`; modify `S/tool.json`.

**Interfaces:** `Level = 'turn-end' | 'task-end'`; `Check = {id:string; command:string[]; dependsOn:string[]}`; `Policy = {base:string; taskFiles:string[]; maxBlocks:number; gates:Record<Level,{timeoutSeconds:number;commands:Check[]}>}`. Export `parseLevels(section:unknown):Policy` and `select(policy:Policy, level:Level):Check[]`.

- [ ] **1.** Add tests using the approved JSON fixture: `assert.deepEqual(select(p,'task-end').map(c=>c.id),['lint','unit','build','types','integration'])`; assert defaults 10/180 and rejection via `assert.throws` for mixed forms, extra keys, empty levels, malformed argv, duplicate IDs, cycles, unknown or upward edges and invalid numbers. Pin legacy defaults and configHash against pre-change output.
- [ ] **2.** Run U; expect missing levels module.
- [ ] **3.** Validate raw shapes before applying defaults, check edges by ID and detect cycles. Preserve fast-first declaration order. Bump tool 0.8.0 → 0.9.0 once.
- [ ] **4.** Run U green. Commit `feat: validate tiered verification graphs`.

## Task 1.2: Snapshots and baselines

**Files:** Modify `S/lib/tree.mts`; create `S/lib/{snapshots,baselines,baselines.test}.mts`, `I/tier-tree.test.mts`; extend `S/lib/tier.types.mts`.

**Interfaces:** `Inputs` holds branch, head, base, policy hash, tree, stat digest, branch paths and path fingerprints. `capture(root:string,dir:string,p:Policy,spawn:Spawn,signal:AbortSignal,clock:Clock,deadline:number):Promise<Inputs>` uses `Spawn` from gate.mts and `Clock` from clock.types.mts. `begin(dir:string,input:Inputs,all:Check[],selected:Check[]):Attempt` retains inputs and `pending:Map<string,string[]|null>` (absent ID cached; null broad); `finish(a:Attempt,passed:string[],level:Level,clean:boolean):void` publishes stable results and binds HEAD even on a fully cached clean task-end.

- [ ] **1.** Test A pass, B unit failure, C edit: `assert.deepEqual(a.pending.get('unit'),['B','C'])`, lint only C. Assert fresh empty list, unchanged skip, failed empty retry, corruption, and `assert.equal(a.pending.get('build'),null)` after fast-only reset.
- [ ] **2.** Add real Git cases for committed/staged/unstaged/untracked paths, whitespace, rename, delete, revert, stat-only changes, separate worktrees, missing base, newline names, branch and base switches. After an empty commit on detached HEAD assert `assert.equal(a.pending.get('unit'),null)` because the SHA identifies that checkout; the same commit on a named branch with unchanged base preserves reuse. Run U and I red for missing interfaces.
- [ ] **3.** Reuse private index and stat map. Resolve merge-base strictly, parse NUL-delimited entries including mode and object, diff with no rename detection and no legacy stat union. Fail on unrepresentable names. Capture HEAD separately from cache context per design decision 2.
- [ ] **4.** Validate a versioned atomic `tiers.json` under the lock. Compare union of fingerprint keys. Keep per-ID success reference, retry and broad flags and level eligibility; mark outstanding before spawn. Never lose pending work on interruption. Implement finish per design decision 4, pruning unused maps.
- [ ] **5.** Run U and I green. Commit `feat: track verification inputs per command and worktree`.

## Task 1.3: Parallel execution

**Files:** Create `S/lib/{schedule,schedule.test}.mts`; modify `S/lib/{tier.types,gate,run}.mts`, `I/run.test.mts`.

**Interfaces:** `schedule(checks:Check[],a:Attempt,ctx:RunContext):Promise<Outcome[]>`. Context carries root, state dir, trigger, hook flag, injected spawn, clock, signal and deadline. Outcome carries ID, state (passed, cached, failed or blocked), duration, optional existing Failure, bounded tail and phases.

- [ ] **1.** Use deferred promises to assert `assert.deepEqual(started,['build','lint'])` before resolving build. Fail build, pass lint; assert blocked integration, ordered results and no sibling phase/pending collisions. Test cached prerequisite, unset inherited variables and expired clock.
- [ ] **2.** Run U red. Add I coverage for a CLI child ignoring TERM and verify group cleanup via process state with hang guard only.
- [ ] **3.** Memoize one promise per ID, await dependencies, schedule all roots, collect in declaration order. Reuse runCommand, random private filenames, shared read-only branch list, remove temporary files in finally. Pass no shell or inherited edit file. Omit pending on broad, phases on manual.
- [ ] **4.** Bound Git and checks by remaining time and parent abort. Ensure local spawn escalates group TERM to KILL after 5 seconds even before close, cleans timers, handles spawn errors and never signals an absent PID. Preserve supervisor cleanup.
- [ ] **5.** Run U and I green. Commit `feat: schedule bounded parallel verification commands`.

## Task 2.1: CLI and evidence

**Files:** Create `S/lib/tiers.mts`; modify `S/{cli,handler}.mts`, `S/lib/{gate,baselines,tier.types}.mts`, `I/{cli-verify,verify-proof,contract}.test.mts`.

**Interfaces:** `runTier(policy:Policy,level:Level,ctx:RunContext):Promise<TierResult>` with ordered outcomes, status (passed, skipped, failed or incomplete), elapsed command time and diagnostic. Extend RunContext with `lock:Lock` and optional `onStableFailure?:(outcomes:Outcome[])=>Promise<void>` invoked under lock. `tierProof(policy:Policy,level:Level,ctx:RunContext):Promise<string|null>` returns null only for valid evidence.

- [ ] **1.** Exercise installed `check`, both levels, default and `--repo`, invalid level, legacy upgrade, hook proof registry and unchanged rerun. Assert `assert.notEqual(await proof('verify-task-end-pass'),null)` after fast pass, staged-only masked changes, HEAD change or config drift. Verify unchanged clean rebind starts zero commands. Run I red.
- [ ] **2.** Dispatch before legacy normalization on presence of gates. Update allowed/required key metadata, install placeholder handling and validation diagnostics. Keep legacy hash and test that legacy rejects both explicit levels. Register both proofs, deny task-end proof in legacy mode. Use the installed Node CLI in all remedies, tested without a wrapper.
- [ ] **3.** Under one lock run capture → begin → schedule → recapture including reread config → finish. Bound lock and validation too. Suppress publication on drift, cancellation or exhausted budget. Prove against the current snapshot under the existing proof wait; inspect real staged and working changes including untracked files. Dirty success warns and grants no PR proof.
- [ ] **4.** Test concurrent mutation, contention, first-use slow list, shared checks, failure retry, nonzero incomplete exit, dirty success with warning, every proof reason in spec order, and no reuse of legacy evidence. Run I green. Commit `feat: expose cumulative verification and head-bound evidence`.

## Task 2.2: Hooks and retries

**Files:** Modify `S/handler.mts`, `S/lib/{gate,tiers,tier.types}.mts`, `I/{verify-handler,ledger-worktree,verify-hosts}.test.mts`; create `S/lib/tier-blocks.mts`.

**Interfaces:** Consume runTier; expose `chargeFailures(keys:string[],dir:string,lock:Lock,max:number):Promise<{id?:string;counts:Record<string,number>;limit?:number;busy?:boolean}>` using the existing ledger lock.

- [ ] **1.** Test ordinary edits, shell ticks, turn end after CLI, read-only and background notices. For lint plus unit then unit alone assert `assert.equal(counts[unitKey],2)`; check one entry per turn, stale refund, old entries, per-key limit and session cap. Run I red.
- [ ] **2.** Route ticks and turn ends to fast only, retain attribution and before-images. Derive hook deadline from fast timeout plus runtime margin. Give unstable results an uncharged notice. Keep stable failure charging under gate lock via a runner callback before release.
- [ ] **3a.** Key by ID plus existing normalized identity. Store eligible keys together with a single confirmation/refund token and v1-compatible first key per design 5. Preserve old ledger entries, exempt turns and three-per-key maximum, ten total. Assert exact tick, block and stale text for mixed counts per Tiered diagnostics.
- [ ] **3b.** Table-test all Tiered incomplete runs cases using injected deadlines: assert charge keys, notice vs block, local trace name, no publication including completed siblings, and task-end recovery followed by zero fast spawns. Extend RunContext with `onIncomplete?:(cause:string)=>Promise<void>` under lock for synthetic charges. Implement precedence and remediation text in tiers.mts and handler.mts; update tier.types.mts.
- [ ] **4.** Run I green on both hosts. Commit `feat: verify logical steps and group concurrent failure charges`.

## Task 2.3: Aggregate reporting

**Files:** Modify `S/{handler,lib/report,lib/phases,lib/tier.types}.mts`, `I/telemetry.test.mts`.

**Interfaces:** `aggregate(result:TierResult,charged:Set<string>):GateResult` selects the representative for existing runRecord and its block fields.

- [ ] **1.** Reverse completion and inject elapsed readings. Assert `assert.equal(records.length,1)`, elapsed group duration, representative exit and block fields, declaration order, 32 phases maximum and no ID, path or output. Assert zero records for manual, proof, no-change, unstable and contended paths. Run I red.
- [ ] **2.** Test each incomplete cause with and without a started command; only acquired timeout after start emits one failed `timeout` record. Adapt outcomes per design decision 5. Preserve host time source, existing reporting budget, event version and legacy behavior.
- [ ] **3.** Run I and `pnpm run contract:check` green. Commit `feat: aggregate tiered verification events`.

## Task 3.1: Adoption and release checks

**Files:** Modify `modules/verify-gate/skills/agent-harness-verify-gate/SKILL.md`, `modules/onboarding/skills/harness-setup/references/verify-gate.md`, `modules/{verify-gate/tests/unit/agent-harness-verify-gate,onboarding/tests/unit/harness-setup}.test.mts`, `I/cli-verify.test.mts`, `.claude-plugin/marketplace.json` and `README.md`; create `tests/integrations/tier-pr-proof.test.mts`.

**Interfaces:** Document approved JSON and executable `#!/bin/sh` wrapper with `CDPATH= cd -- "$(dirname -- "$0")" || exit 1` then `exec node .agents/harness/verify-gate/cli.mjs run "$@"`. Test from a subdirectory. Document and assert the wrapper collision fallback from the setup spec.

- [ ] **1.** Assert `assert.match(setup,/VERIFY_PENDING_FILES/)`, setup-only instructions, current proof names and default budgets. Exercise wrapper exit forwarding and a fixture where A and B select one shared test twice, with a second unrelated test excluded. Run U and I red.
- [ ] **2a.** Document daily triggers, proof limits and variables. Update skill description, `.claude-plugin/marketplace.json` description and `README.md` table for gates and pending files. In setup include wrapper, CI-derived commands, dependency-aware fallback, ignored outputs, cold/warm and broad timing, task-end recovery with shell timeout ≥200 seconds for defaults, and migration/rollback per design. Require read-only checks on tracked files and identical verification scope regardless of VERIFY_TRIGGER.
- [ ] **2b.** Create `tests/integrations/tier-pr-proof.test.mts`. Extract design decision 6's exact example from the setup reference into a tiered fixture with hooked-rules. Run its `check` and simulate shell tool.before for `gh pr create` and `gh pr create --draft`: deny twice after fast only, allow after clean task-end, deny after edit. Assert unrelated commands unaffected. Run I red, add the template to setup with pointer refresh, explicit remote SHA and target checks for drafts, forks and APIs, then I green. No installed rule in this repository.
- [ ] **3.** Run `node scripts/skills.mts validate`, `claude plugin validate .`, `pnpm run check` and `openspec validate tiered-verification --strict`; expect zero exits and no generated files staged. Commit `docs: teach incremental verification and pre-PR checks`.
