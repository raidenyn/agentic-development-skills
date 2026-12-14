# Run one task as a workflow: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. The apply phase names the executor.

**Goal:** One T3 workflow, `project-conductor-task`, started by hand, takes one Ready task of a board from claim to a merged pull request with no conductor thread, and `task-run` learns the workflow path it needs.

**Architecture:** The run's order is a pure generator of operations (`task-run.mts`) over small decision modules in `src/conductor/lib/`; every I/O happens inside the closures of `step` and `owned` operations, which take injected callers. One adapter (`engine.mts`) maps the operations to the T3 primitives inside `Effect.fn`; unit tests drive the same generator with a fake driver, a fake GitHub and a fake ledger store. A built copy is installed into `~/.t3/workflows/` by `cli.mjs install`, with a generated entry file that calls `T3.workflow`.

**Tech Stack:** Strict TypeScript (erasable syntax, `.mts`), Node built-ins only, `node:test`, Biome, `scripts/build.mts`; at run time T3 Workflows (T3 0.1.15, Effect v4 globals), `gh`, `git`, `t3`.

**Spec:** this change folder, `openspec/changes/run-task-as-workflow/`: `design.md` (D1 to D14), `specs/conductor-workflow/spec.md`, `specs/task-run-thread/spec.md`, `specs/conductor-phase-stop/spec.md`, `proposal.md`, `brainstorm.md` (Key Decisions, "Decided without you"), `tasks.md`. Today's procedure the code ports: `skills/project-conductor/references/run-github.md` (Settings block, Board, Ready filter, Look before claiming, Writes, Release, Models, Switch › Care, Instructions). Platform: the T3 workflow skill (`t3-workflows`, the docs copy used for this plan).

## Conventions used below

- `unit <file>` means `node --disable-warning=ExperimentalWarning --import ./tests/support/unit-preload.mts --test <file>`. The whole unit set is `pnpm run test:unit`.
- `integ <file>` means `node --disable-warning=ExperimentalWarning --import ./tests/support/isolate-home.mts --test <file>`. The whole set is `pnpm run test:integration`.
- "Lint" means `pnpm run typecheck && pnpm run lint`; run it before every commit.
- Every commit is made with the subject given in its step, and this trailer as the last line:

  ```bash
  git commit -m "<subject>" -m "Co-Authored-By: <the executing model's trailer>"
  ```

- A "fixture" is a JSON file under `tests/support/fixtures/conductor/` (Biome ignores `tests/**/fixtures`, and nothing there is built). Fixtures that copy a real command's output are captured once by hand with the command named in the step; the test never runs it.
- Fakes shared by the tests live in `tests/support/conductor/` (Task 1.2 and later add to them). They are plain `.mts` repository files, not shipped.
- Every `interface` and `type` shown in an Interfaces block (for example `PrRef`, `PrView`, `ThreadShow`, `LookRead`, `TurnSpec`, `ReleasePlan`, `CareCase`) is declared in `src/conductor/lib/conductor.types.mts` and imported with `import type`; the module named in the block exports only functions, classes and constants (AGENTS.md: type-only declarations go in `*.types.mts`). A snippet shows such declarations under a `// conductor.types.mts` line, apart from the module's own lines. A type derived from a value (for example `TemplateName` from `TEMPLATE_NAMES`) is declared there too, with `import type { TEMPLATE_NAMES } from './messages.mts'` and `typeof`. `Script` and `Driven` of the fake driver stay in `tests/support/conductor/`.
- A step's result, `ask` data and the fake driver's script values are `unknown`: JSON by convention, and the engine journals them with `Schema.Unknown`. There is no `Json` type (a recursive JSON type rejects interfaces under strict `tsc`, TS2322: index signature missing).
- Shipped modules (everything under `src/conductor/` that is not a test) hold no `from '<relative>'`, `from "<relative>"`, `import '<relative>'` or `import('<relative>')` inside a string, a template literal or a comment. The build's `SPECIFIER` regex in `scripts/build.mts` (`/(\bfrom\s*|\bimport\s*|\bimport\s*\(\s*)(['"])([^'"\n]+)\2/g`) reads any of them as an import: `checkSpecifiers` fails the build on a relative path that the tool does not emit, and the rewrite pass changes a `.mts` one. `checkSpecifiers` also fails on a non-relative match that does not start with `node:`, so `from 'gh'` in a comment breaks the build too: no quote may directly follow `from` or `import` (with optional spaces or `(`) anywhere in a string, template literal or comment of a shipped module. Text that must hold such a line is built so that no quote follows `from` or `import` in the source (see `ENTRY` in 6.1).
- `scripts/affected.mts` selects tests by imports, so an edit under `skills/project-conductor/templates/` reruns no conductor test and the verify cache keeps their old pass: after any such edit, run `pnpm run test:unit` by hand.
- The verify gate builds on `src/` edits, so built files appear under `skills/project-conductor/assets/conductor/` from the first module on. Every commit step that changes `src/conductor/` first runs `pnpm run build` and stages `skills/project-conductor/assets/conductor/` with its source, so each commit is build-clean; 6.2 only checks the output.

## Global Constraints

- No new dependency; shipped code imports only `node:` built-ins and files of its own tool (`scripts/build.mts` `checkSpecifiers` enforces it).
- Strict TypeScript, erasable syntax only (no `enum`, `namespace`, parameter properties). Type-only declarations go in `*.types.mts`; a comment above a type in a `.mts` module ships orphaned.
- Biome: a function has at most 80 lines and cognitive complexity 15; no `biome-ignore`, no new `overrides` entry. `any` only at host and JSON boundaries.
- Unit tests are `*.test.mts` next to their source, use only `node:test` and `node:assert` plus repository support files, run on Node 24.0.0 (no API newer than Node 24.0.0, e.g. no `RegExp.escape`), and start no outside program (the preload blocks `child_process`).
- `pnpm run build` writes `skills/project-conductor/assets/conductor/`; never edit `skills/*/assets/` or `.agents/harness/` by hand.
- Every built module imports cleanly in plain Node (`tests/integrations/build/smoke.test.mts` imports every `.mjs` under `skills/`): `T3`, `Effect`, `Schema`, `Option` are touched only inside functions the engine calls; `cli.mjs` runs `main` only as a script.
- `src/conductor/` has no `tool.json`. `hooked-rules` gets one version bump in this pull request, then `pnpm run harness:update`.
- Existing tests (owner's rule, 2026-12-13: "it does make sense to change or remove tests for the logic we change, if it's intended"): an existing test may be changed or removed only where this task changes the logic it checks on purpose; never to make an unintended failure pass. Each such change is listed with its reason in `task-report.md`. Known case: the `hooked-rules` version pin in `tests/integrations/hooked-rules/cli.test.mts` (lines 80, 142, 145, 152, 157; on line 152 it is written `0\.12\.0` inside a regex), which every bump of `src/hooked-rules/tool.json` moves (as #177 did).
- Workflow name `project-conductor-task`; ledger key `project-conductor/claim/<run id>`; wait channel `<run id>/turn-<t>`; switch id `<run id> switch <k>`.
- Bounds: task turns 12 hours; switcher 45 minutes; switcher's own wait 30 minutes; idle fallback 30 × 1 minute; checks waits 2 hours; merged wait and channel waits 24 hours; at most 3 switches.
- Journal allowlist (D14): thrown errors carry the command name, exit code and at most 300 characters of redacted stderr; no token, no `origin` URL, no provider snapshot leaves its step.

## Review Focus

Inputs the specs imply that no listed test of tasks.md exercises; each line has its test added to the owning task below.

1. A `gh api graphql` call that exits 0 but whose JSON holds `errors` must throw (a transport failure the engine retries), never decode as an empty or untaken item. Test in 3.1.
2. A board readme saved with CRLF line endings, and `conductor: server:<id>` followed by spaces, must parse as today's parser does and name this server; an `environment-id` file ending in a newline is trimmed. Tests in 1.2 and 1.5.
3. A step result whose `head` is 40 hexadecimal characters in upper case is the same commit: it is lower-cased, not rejected; a 39-character or non-hex head is invalid. Test in 1.4.
4. A ledger entry that does not decode (written by hand, or by another version) must not be taken as "nothing acquired": the release throws and keeps the entry for the owner. Test in 4.2.
5. An owner's answer or a question text holding `$&`, `$1` or `{{runId}}` must reach the thread unchanged: the renderer inserts it by function, never as a replacement pattern. Test in 2.2.

---

## File structure

| File | Responsibility |
|---|---|
| `src/build.json` | adds tool `conductor` → skill `project-conductor`, no shared files |
| `src/conductor/lib/conductor.types.mts` | every type: operations, results, ledger, settings, board item, facts, callers, the T3/Effect/Schema globals used |
| `src/conductor/lib/github.mts` | async command caller with a time limit, decoders, redaction, `CommandError` |
| `src/conductor/lib/server.mts` | T3 home, environment id, `t3` calls (`thread show`, `thread list`, `workflow list`, `workflow store list`, `workflow start`) |
| `src/conductor/lib/run-key.mts` | run key, launch key, run naming, branch name |
| `src/conductor/lib/result.mts` | task and switch schema shapes, per-turn validation |
| `src/conductor/lib/settings.mts` | settings block parser (today's rules + `boardThread`, `model.switch`), `namesServer` |
| `src/conductor/lib/models.mts` | cell split, snapshot match, both selection forms, gap wording, command character |
| `src/conductor/lib/messages.mts` | template set, renderer, brief builders, result rules, review values |
| `skills/project-conductor/templates/*.md` | the fifteen templates |
| `src/conductor/lib/board.mts` | board, issue, repository, branch and compare reads; board writes with read-backs |
| `src/conductor/lib/pr.mts` | `pr-find` selection; care reading (checks decoder, comments, cases) |
| `src/conductor/lib/claim.mts` | look and claim facts, expected snapshot, guards, transition table, `runOwned` |
| `src/conductor/lib/ledger.mts` | `emptyLedger` (1.1); ledger decode, release decision, release driver (4.1, 4.2) |
| `src/conductor/lib/advance.mts` | checks of a `done` result, merged identity |
| `src/conductor/lib/switch.mts` | switch id, next step after the switcher, idle, confirmation |
| `src/conductor/lib/ops.mts` | typed `yield*` helpers for each operation (no I/O) |
| `src/conductor/task-run.mts` | `taskRun`, the run's order, as sub-generators |
| `src/conductor/engine.mts` | `drive`/`perform`: operations to T3 primitives; promise store bridge |
| `src/conductor/conductor.mts` | `definition`: name, `options()`, `body()`, `onEnd`; wiring only |
| `src/conductor/lib/install.mts`, `src/conductor/cli.mts` | install, check, remove, start |
| `tests/support/conductor/fakes.mts` | fake caller, fake store, fake clock |
| `tests/support/conductor/fake-github.mts` | in-memory board answering the `gh` calls the run makes |
| `tests/support/conductor/fake-driver.mts` | drives `taskRun` from a script, records operations |
| `src/hooked-rules/lib/run-mark.mts`, `run-mark.types.mts` | four `step-*` hand-offs |
| `skills/task-run/references/workflow-run.md` (new), `SKILL.md`, `run-mark.md`, `ask-owner-github.md`, `follow-up-github.md` | the workflow path |
| `tests/integrations/task-run/workflow-run.test.mts` | tests of the skill texts |

---

## 1. Tool skeleton and contracts

### 1.1 Build entry and the contract types

**Files:**
- Modify: `src/build.json`
- Create: `src/conductor/lib/conductor.types.mts`, `src/conductor/lib/ledger.mts` (its first part: `emptyLedger` only; 4.1 adds the rest)
- Test: `src/conductor/lib/conductor.types.test.mts`

**Interfaces:**
- Produces: every type below; later tasks import them with `import type { … } from './conductor.types.mts'`.
- Produces (`ledger.mts`): `export function emptyLedger(): Ledger` returning `{ facts: null, intents: [], release: { baseline: null, entries: [], stamp: null } }`, a new object on each call. It lives here, not in `claim.mts`, so that 1.2's `fakeStore` (which applies `update` to `value ?? emptyLedger()`) and 3.6's `runOwned` import it from one module that exists from 1.1 on.

- [ ] **Step 1: Write the failing type test.** `src/conductor/lib/conductor.types.test.mts` builds one value of each type and one of each `Op` variant, typed with the imported names, and has one runtime test `test('the contract types hold sample values', () => assert.equal(samples.length, 9))` where `samples: Op[]` holds the nine variants. It also asserts that `StepResult` accepts `{kind: 'done', phase: 'item'}` (D7, spec "Item done without a head"), and that `emptyLedger()` deep-equals the empty ledger above and returns a new object each call.
- [ ] **Step 2: Run it and see it fail.** `pnpm run typecheck` fails: cannot find module `./conductor.types.mts`.
- [ ] **Step 3: Add the build entry.** In `src/build.json` add `"conductor": { "skill": "project-conductor", "shared": [] }`.
- [ ] **Step 4: Write `conductor.types.mts`.** The load-bearing declarations:

```ts
/** The run's payload (D3). `repo` is the canonical nameWithOwner. */
export interface RunInput { board: string; repo: string; issue: number; attempt: number; ready: string; project: string }

export type Phase = 'plan' | 'implement';
export type StepResult =
  | { kind: 'done'; phase: Phase | 'item'; head?: string; pullRequest?: string }
  | { kind: 'question'; text: string; parked?: string }
  | { kind: 'waiting'; for: string }
  | { kind: 'stopped'; reason: string };

export interface ModelSelection { instanceId: string; model: string; options: unknown }
export interface SwitchResult { configured: boolean; readBack: ModelSelection | null; sent: boolean; ended: boolean; detail: string }

export interface EngineModel { instanceId: string; model: string; options: { id: string; value: string }[] }
export interface Resolved {
  cell: string; effort: string; c: '/' | '$';
  engine: EngineModel;                                                      // agent.try's `model`
  configure: { instanceId: string; model: string; options: Record<string, string> }; // t3_thread_configure
}
export type Workspace = { type: 'root' } | { type: 'worktree'; baseRef: string; startFromOrigin: true; branch: string };

export type Transition = 'assign' | 'status' | 'attempt' | 'phase' | 'branch' | 'run-thread' | 'phase-implement' | 'phase-care';
export type Intent = 'facts' | Transition;
export interface Done { t: Transition; value?: string }        // value: the thread id of `run-thread`

export type GuardOutcome = { kind: 'pass'; item: BoardItem | null } | { kind: 'fail'; reason: string } | { kind: 'merged'; url: string; number: number }; // item null: factsOp's guard, which reads nothing
export interface OwnedResult { action: 'write' | 'skip' | 'stop' | 'merged'; detail: string }
export type OwnedGuard = (ledger: Ledger) => Promise<GuardOutcome>;
export type OwnedCheck = (ledger: Ledger, item: BoardItem | null) => OwnedResult;

export type Op =
  | { op: 'name'; title: string; subject: string; tags: string[] }
  | { op: 'step'; name: string; run: () => Promise<unknown> }   // the value is JSON by convention
  | { op: 'owned'; name: string; intent: Intent; guard: OwnedGuard; check: OwnedCheck; write: () => Promise<void>;
      record?: (l: Ledger) => Ledger }                            // applied in the update that records the intent
  | { op: 'agent'; name: string; kind: 'task' | 'switch'; brief: string; project?: string; thread?: unknown;
      model?: EngineModel; workspace?: Workspace; title?: string; timeout: string }
  | { op: 'ask'; name: string; title: string; choices: AskChoice[]; data: unknown }
  | { op: 'wait'; name: string; channel: string; timeout: string }
  | { op: 'prWait'; name: string; project: string; url: string; until: 'checks' | 'merged'; timeout: string }
  | { op: 'sleep'; name: string; duration: string }
  | { op: 'stop'; reason: string };
export type AskChoice = string | { value: string; description?: string; requireReason?: boolean };

export interface AgentOutcome<V> { outcome: 'done' | 'failed'; value?: V; reason?: string; thread?: unknown; threadId?: string }
export interface AskAnswer { choice: string; reason?: string; answeredBy?: string }
export interface Standing { state: 'open' | 'merged' | 'closed'; checks: 'passing' | 'failing' | 'pending' | 'none'; url: string }
export type RunEnd = { outcome: 'completed'; issueState: string; pullRequest: string } | { outcome: 'stopped'; reason: string };
```

  Also declare, each with a doc comment on its fields:
  - `ClaimSnapshot { assignees: string[]; status: string | null; statusStamp: string | null; attempt: number | null; runPhase: string | null; runThread: string | null; branches: string[] }`;
  - `FieldIds { status: string; ready: string; inProgress: string; runPhase: string; plan: string; implement: string; care: string; attempt: string; runThread: string }`;
  - `ClaimFacts { itemId; issueId; projectId; repo; owner; issue; attempt; agent; defaultBranch; branch; launchKey; project; fields: FieldIds; revision: { bodySha256: string; lastEditId: string | null }; before: ClaimSnapshot }`;
  - `ReleaseWrite = 'r1' | 'r2' | 'r3' | 'r4a' | 'r4b' | 'r6'`, `ReleaseEntry { write; state: 'started' | 'done'; at: string }`, `ReleaseBaseline { snapshot: ClaimSnapshot; acquired: Transition[] }`;
  - `Ledger { facts: ClaimFacts | null; intents: Intent[]; release: { baseline: ReleaseBaseline | null; entries: ReleaseEntry[]; stamp: string | null } }`;
  - `LedgerStore { read(): Promise<Ledger | null>; update(f: (l: Ledger) => Ledger): Promise<Ledger>; remove(): Promise<void> }`; and, only when the probe of 3.6 Step 1 fails, `StoreOp` (3.6);
  - `Settings { conductor: string | null; boardThread: string | null; maxParallel; reviewRounds; reconcileMinutes; maxAttempts: number | null; model: { plan; review; implement; switch: string | null } }`, `ParsedSettings { settings: Settings; gaps: string[] }`;
  - `FieldValue { name?: string; updatedAt?: string; text?: string; number?: number }`, the `Value` fragment of `run-github.md` › Board (`name` and, in this tool's fragments, `updatedAt` of a single-select value; `text` of a text value; `number` of a number value), and `Connection<T> { totalCount: number; nodes: T[] }`;
  - `IssueContent`, the `IssueFacts` fragment plus `id` and `editIds`: `{ id: string; number: number; title: string; state: 'OPEN' | 'CLOSED'; closedAt: string | null; body: string; repository: { nameWithOwner: string; owner: { login: string } }; milestone: { number: number; state: string } | null; author: { login: string } | null; assignees: Connection<{ login: string }>; labels: Connection<{ name: string }>; blockedBy: Connection<{ number: number; state: string; stateReason: string | null }>; linkedBranches: Connection<{ ref: { name: string } | null }>; closedByPullRequestsReferences: Connection<{ number: number; isCrossRepository: boolean; headRefName: string; headRepository: { nameWithOwner: string } | null; authorAssociation: string; author: { login: string } | null; mergedAt: string | null }>; userContentEdits: Connection<{ editor: { login: string } | null; deletedAt: string | null }>; editIds: string[] }` (`editIds` newest first, from the reread's `userContentEdits { nodes { id } }`);
  - `BoardItem { id: string; type: string; isArchived: boolean; status: { name: string; updatedAt: string } | null; phase: FieldValue | null; runPhase: FieldValue | null; attempt: FieldValue | null; runThread: FieldValue | null; content: IssueContent }`;
  - `CallResult { code: number | null; stdout: string; stderr: string; timedOut: boolean; error?: string }`, `Caller = (args: readonly string[], opts?: { cwd?: string; timeoutMs?: number }) => Promise<CallResult>`;
  - `Deps { gh: Caller; git: Caller; t3: Caller; readFile(path: string): Promise<string>; now(): Date; t3Home: string; templatesDir: string }`;
  - `EngineGlobals { T3: T3Api; Effect: EffectApi; Schema: SchemaApi; Option: OptionApi }` with `any`-typed members for exactly the calls `engine.mts` and `result.mts` make (`T3.workflow/step/agent.try/ask/wait/sleep/stop/title/subject/tags/pullRequests.wait/store.entry`; `Effect.fn/gen/tryPromise/map/context/runPromiseWith` (T3 0.1.15's Effect has `context`, not `services`); `Schema.Unknown/String/Number/Boolean/Null/Struct/optional/Literals/NullOr/Array`; `Option.isNone`). No `declare global`: `engine.mts` reads them with `globalThis as unknown as EngineGlobals` inside a function;
  - `EngineCtx { runId: string; g: EngineGlobals }`: what `drive` and `perform` (5.5) carry, the run id for the ledger key and the globals read once.

- [ ] **Step 5: Run and see it pass.** `pnpm run typecheck` passes; `unit src/conductor/lib/conductor.types.test.mts` passes; `pnpm run build` emits only `lib/ledger.mjs` for the tool (the types file is never emitted), and `pnpm run build:check` then passes.
- [ ] **Step 6: Commit.** Lint, `pnpm run build`, then `git add src/build.json src/conductor skills/project-conductor/assets/conductor` and commit `feat(project-conductor): add the conductor tool and its contract types`.

### 1.2 GitHub, git and T3 callers

**Files:**
- Create: `src/conductor/lib/github.mts`, `src/conductor/lib/server.mts`, `tests/support/conductor/fakes.mts`
- Test: `src/conductor/lib/github.test.mts`, `src/conductor/lib/server.test.mts`
- First do 8.1 Step 1 (find the scratch repository's T3 project folder and check its `origin`) and note `<folder>` in this task's commit body; 3.6 and 8.1 use that note.
- Fixtures: `t3-thread-show.json` (from `t3 thread show <id> --json --messages 4` of a throwaway thread on the scratch project, asked only to reply `ok`, archived afterwards), `t3-thread-list.json` (`t3 thread list --project <folder> --json`, captured before the throwaway thread is archived, since the list holds active threads only: T3 0.1.15's `t3 thread list` has no flag for archived ones. Look's launch-key check and release therefore count active threads only, as today's start guard does with `t3_thread_search`; an archived thread with the launch key does not make a task taken), `t3-workflow-list.json` (`t3 workflow list --json` for the real row shape: keep one row, with placeholders, and derive from it by hand the rows the tests need, a running, a waiting and a paused run of `project-conductor-task`, one run of another workflow, and one run id present in two status answers; this server has no unfinished run to capture), `t3-store-list.json` (`t3 workflow store list project-conductor/claim/ --json`, captured after `t3 workflow store set` of a dummy entry `project-conductor/claim/fixture`, so the list holds one entry; then `t3 workflow store delete project-conductor/claim/fixture`). Capture each from this server first. Trim each fixture to the fields `server.mts` decodes, and replace real paths, thread ids, titles and message text with placeholders; before committing, `grep -rnE 'gh[pousr]_|github_pat_|Authorization|://[^/@]+@' tests/support/fixtures/conductor/` prints nothing and exits 1. Note in the commit body which of these commands lack `--json`; for those, the fixture is the command's text (`.txt`) and `server.mts` parses that text.

**Interfaces:**
- Produces (`github.mts`):

```ts
// conductor.types.mts
export type ExecFile = typeof import('node:child_process').execFile;
// github.mts
export class CommandError extends Error {}
/** One async child per call, `GH_PROMPT_DISABLED=1`, `GIT_TERMINAL_PROMPT=0`, killed at `timeoutMs`; never rejects. */
export function commandCaller(file: 'gh' | 'git' | 't3', defaultTimeoutMs: number, exec?: ExecFile): Caller;
/** Credentials URLs, `gh[pousr]_…`, `github_pat_…` and `Authorization:` lines → `[redacted]`; then cut to 300 characters. */
export function redact(text: string): string;
/** Throws CommandError(`<name>: exit <code>[ (time limit)]: <redacted stderr>`). */
export function fail(name: string, r: CallResult): never;
export function decodeJson(name: string, r: CallResult): unknown;        // exit 0 and parseable, else fail
export function decodeGraphql(name: string, r: CallResult): any;        // decodeJson + `errors` absent + `data` present
export function isNotFound(r: CallResult): boolean;                     // exit 1 and stderr holds `HTTP 404`
```

  Default limits: `gh` 60 s, `git` 15 s, `t3` 30 s. A business state (404, `no checks reported`) is returned by the call's own decoder; only transport failures throw (D2).
- Produces (`server.mts`): `t3Home(env: NodeJS.ProcessEnv, home: string): string` (`T3CODE_HOME` or `<home>/.t3`); `environmentId(readFile, t3Home): Promise<string>` (trimmed; empty is an error); `threadShow(t3, id, messages = 4): Promise<ThreadShow>`; `threadsTitled(t3, folder, title): Promise<string[]>` (exact title match among the listed, active threads); `unfinishedRuns(t3, workflow): Promise<string[]>` (three calls, `t3 workflow list --status running|waiting|paused --json`, merged, since the unfiltered list stops at the 500 newest runs); `claimEntries(t3): Promise<string[]>`; `startRun(t3, input: RunInput, key: string): Promise<string>`, which returns the command's raw stdout, trimmed and not decoded (a failed command throws by `fail`). No fixture of `t3 workflow start` output is captured: `main` (6.1) prints that text as is, and 8.2 Step 1 reads the run id from it. `ThreadShow { id; title; branch: string | null; archived: boolean; providerInstanceId; model; activeRunId: string | null; pendingBackgroundTasks: number; pendingRequestCount: number; messages: { role: 'system' | 'user' | 'assistant'; text: string }[] }`, decoded from the fixture's real field names.
- Produces (`tests/support/conductor/fakes.mts`): `fakeCaller(entries: [RegExp, Partial<CallResult> | ((args: string[]) => Partial<CallResult>)][]): Caller & { calls: string[] }` (matched against `args.join(' ')`, first match wins, unmatched exits 0 empty, as `head-review.test.mts` does); `fakeStore(initial?: Ledger | null): LedgerStore & { value: Ledger | null; failReads?: boolean }` (`update` applies its function to `value ?? emptyLedger()`, imported from `src/conductor/lib/ledger.mts` of 1.1); `fakeClock(...iso: string[]): () => Date` (each call takes the next value, the last repeats).

- [ ] **Step 1: Write the failing tests.** `github.test.mts`:
  - `redact` replaces `https://user:secret@github.com/o/r.git`, `ghp_abc123`, `gho_x`, `github_pat_11AB_cd` and a line `Authorization: token x` with `[redacted]`, and cuts a 1,000-character stderr to 300 characters; no input string containing `secret` survives.
  - `commandCaller('gh', 50, fakeExec)` with a `fakeExec` that never calls back resolves `{timedOut: true, code: null}` after the limit; with one that calls back `(null, 'out', '')` resolves `{code: 0, stdout: 'out'}`; with an `ENOENT` error resolves `{code: null, error: 'spawn gh ENOENT'}`.
  - `fail('gh api', {code: 2, stderr: 'ghp_x bad'})` throws `CommandError` whose message is `gh api: exit 2: [redacted] bad`.
  - `decodeGraphql` throws on exit 0 with `{"errors":[{"message":"x"}]}` and on `{"data":null}` (Review Focus 1); returns `data` otherwise.
  - `isNotFound` is true for exit 1 with `gh: Not Found (HTTP 404)`.

  `server.test.mts`: `t3Home({T3CODE_HOME: '/x'}, '/h')` is `/x`, `t3Home({}, '/h')` is `/h/.t3`; `environmentId` of `"abc\n"` is `abc` (Review Focus 2), of `""` throws; `threadShow` decodes the fixture; `threadsTitled` returns only exact titles (`o/r#1 attempt 1` does not match `o/r#15 attempt 1`); a failing `t3` call throws (fails closed); `unfinishedRuns` makes the three `--status running|waiting|paused --json` calls (asserted in `calls`), drops a run of another workflow, lists a run returned by two calls once, and throws when one call fails (the three answers are cut from the derived rows of the fixture; an empty `[]` answer for all three gives `[]`); `claimEntries` on the store-list fixture returns its one key, and on an empty list returns `[]`; `startRun` calls `t3 workflow start project-conductor-task --input <json> --key <key>` with the input JSON as one argument, and returns the fake's stdout `run abc started\n` as `run abc started`, unchanged otherwise.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/github.test.mts` and `unit src/conductor/lib/server.test.mts`: module not found.
- [ ] **Step 3: Implement `github.mts` and `server.mts`.** The caller uses `execFile` with `{timeout, maxBuffer: 16 MiB, encoding: 'utf8'}` and a settle timer like `src/hooked-rules/lib/exec-runner.mts`; `exec` defaults to the imported `execFile` so tests inject theirs. Write the fakes.
- [ ] **Step 4: Run and see them pass.** Same two commands.
- [ ] **Step 5: Commit.** Lint; commit `feat(project-conductor): add the gh, git and t3 callers`.

### 1.3 Run key and naming

**Files:** Create `src/conductor/lib/run-key.mts`; Test `src/conductor/lib/run-key.test.mts`.

**Interfaces:**
- Produces: `runKey(i: Pick<RunInput, 'repo' | 'issue' | 'attempt' | 'ready'>): string`; `launchKey(repo, issue, attempt): string`; `runNaming(i: RunInput): { title: string; subject: string; tags: string[] }`; `branchName(item: { number: number; title: string; phase: string | null; body: string }): string | null` (null: no type for that Phase).

- [ ] **Step 1: Write the failing tests.**
  - `runKey({repo: 'o/r', issue: 7, attempt: 1, ready: '2026-12-01T10:00:00Z'})` is `o/r#7 attempt 1 ready 2026-12-01T10:00:00Z`; the same input twice gives the same key; `attempt: 2` or another `ready` gives another key (spec Run key: Started twice, Ready again after a release).
  - `launchKey('o/r', 7, 1)` is `o/r#7 attempt 1`.
  - `runNaming` gives `{title: 'o/r#7 attempt 1', subject: 'https://github.com/o/r/issues/7', tags: ['https://github.com/users/u/projects/6']}`.
  - `branchName`: `R1: add a greeting function` #15 Phase `Feature` → `feat/15-r1-add-a-greeting-function`; `Refactor` → `refactor/…`; `Hardening` → `fix/…`; `Spike`, `Planning`, or a body whose first line is `<!-- plan: a/b -->` → `chore/…`; empty Phase, `Foundation`, `Migration` → `feat/…`; a title of only non-Latin characters → `feat/15`; a 60-character title is cut to 40 characters before trimming `-`; Phase `Other` → `null`.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/run-key.test.mts`.
- [ ] **Step 3: Implement** by `run-github.md` › Writes (the branch rule) and D3.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): add the run key, launch key and branch name`.

### 1.4 Step result

**Files:** Create `src/conductor/lib/result.mts`; Test `src/conductor/lib/result.test.mts`.

**Interfaces:**
- Produces:

```ts
// conductor.types.mts
export type Validated<T> = { ok: true; value: T } | { ok: false; reason: string };
// result.mts
export function taskResultSchema(S: SchemaApi): unknown;   // one Struct: kind Literals of the four, the rest optional
export function switchResultSchema(S: SchemaApi): unknown; // configured, readBack NullOr(Struct{instanceId, model, options Unknown}), sent, ended, detail
export function validateResult(value: unknown, phase: Phase): Validated<StepResult>;
export function validateSwitchResult(value: unknown): Validated<SwitchResult>;
```

- [ ] **Step 1: Write the failing tests.** A fake `SchemaApi` whose constructors return tagged objects (`{struct: fields}`, `{literals: [...]}`, `{optional: inner}`) lets the test assert the shapes without Effect: `kind` is `Literals(['done','question','waiting','stopped'])`, `phase` is optional `Literals(['plan','implement','item'])`, `head`, `pullRequest`, `text`, `parked`, `for`, `reason` are optional strings. Per-turn cases:
  - `{kind:'done', phase:'plan'}` for `plan` → `{ok:false, reason:'a plan done needs a 40-character head'}` (spec "Done without a head").
  - a plan done with a valid head → ok; an implement done without `pullRequest` → not ok; an implement done with a pull request but without `head` → not ok; a done whose phase is not the turn's (`implement` in a plan turn, `item` in either) → not ok.
  - head `ABCDEF…` (40 upper-case hex) → ok with the head lower-cased; 39 characters or a `g` → not ok (Review Focus 3).
  - `{kind:'question', text:''}` → not ok; `{kind:'question', text:'Q', parked:'device'}` → ok.
  - `{kind:'waiting'}` → not ok; `{kind:'stopped', reason:''}` → not ok; `null` and `'done'` → not ok with `no step result`.
  - `validateSwitchResult({configured:false, readBack:null, sent:false, ended:false, detail:'refused'})` → ok (a null read-back); a `detail` of 501 characters → not ok; a missing `ended` → not ok.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/result.test.mts`.
- [ ] **Step 3: Implement.** The schema functions touch only their `S` argument; validation is plain code.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): add the step result contract`.

### 1.5 Settings and board registration

**Files:** Create `src/conductor/lib/settings.mts`; Test `src/conductor/lib/settings.test.mts`.

**Interfaces:**
- Produces: `parseSettings(readme: string): ParsedSettings` (a TypeScript port of `settings.jq` in `run-github.md` › Settings block, with the known keys `conductor`, `boardThread`, `model.plan`, `model.review`, `model.implement`, `model.switch` and the four numbers); `gapMessage(gap: string): string` (today's table, plus `not-a-token:boardThread` → "Write `boardThread` in the board readme block as one thread id without spaces."); `namesServer(s: Settings, environmentId: string): boolean` (`s.conductor === 'server:' + environmentId`).

- [ ] **Step 1: Write the failing tests.**
  - Today's example block with `conductor: server:abc` gives the four defaults where absent, the model cells as written, `boardThread: null`, `model.switch: null`, no gaps.
  - Each of today's gaps by its exact code: `missing-marker`, `two-markers` (and `conductor` null then), `missing-block`, `unknown-key:foo` (spec "Unknown key"), `repeated-key:model.plan`, `not-a-positive-integer:maxParallel=0`, `out-of-range:reconcileMinutes=1441 (1 to 1440)`, `missing-conductor`; a repeated number is `null`, never its default.
  - `boardThread: t-1` parses; `boardThread: a b` gives `not-a-token:boardThread`; `model.switch: opencode/x#low` parses.
  - A readme with `\r\n` endings and `conductor: server:abc   ` parses to `server:abc` (Review Focus 2).
  - With environment id `abc`, `namesServer` is true for `conductor: server:abc`, and false for `conductor: abc`, `conductor: server:other` and a thread id (spec "Board names another server").
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/settings.test.mts`.
- [ ] **Step 3: Implement** in small functions: `blockLines`, `entries`, `numberValue`, `gaps`.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): parse the settings block and the board registration`.

### 1.6 Model resolution

**Files:** Create `src/conductor/lib/models.mts`; Test `src/conductor/lib/models.test.mts`; Fixtures `snapshot-opencode.json`, `snapshot-claudeAgent.json` (`{"models":[…]}` only, cut from `<T3 home>/caches/<instance>.json`: drop every other top-level key (`auth`, `usageLimits`, `skills`, `slashCommands` and the rest), keep only the models of the scratch board's cells, each cut to `slug` and `capabilities.optionDescriptors[].{type,id,options[].id}`; capture them and confirm the field names `models[].slug` and `capabilities.optionDescriptors[]` with `type`, `id` and `options[].id` before writing the code; when they differ, use the real names and record the difference in the commit body).

**Interfaces:**
- Produces: `splitCell(cell: string | null): { kind: 'missing' } | { kind: 'bare'; cell: string } | { kind: 'split'; instance: string; model: string; effort: string }`; `resolveCell(role: string, cell: string | null, readFile: (path: string) => Promise<string>, t3Home: string): Promise<ResolveOutcome>`; `commandChar(instance: string): '/' | '$'`. `conductor.types.mts` declares `ResolveOutcome = { ok: true; value: Resolved } | { ok: false; gap: string }`.

- [ ] **Step 1: Write the failing tests.**
  - `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` with a snapshot whose model has select option `variant` holding `high` → `engine {instanceId:'opencode', model:'ollama-cloud/deepseek-v4.1-flash:1017', options:[{id:'variant', value:'high'}]}` and `configure` with `options: {variant: 'high'}` (spec "Effort resolved").
  - The three cells of the scratch board table in `run-github.md` › Models resolve to its `modelSelection`s.
  - `#xhigh` → the unsupported-effort gap with today's wording, listing the offered values (spec "Unsupported effort"); `#t3:default` never matches.
  - Missing, bare (`Opus-5.5`, `a/#x`, `a/b#`) and no-match gaps have today's wording with the role; an instance `../x` is a no-match gap and reads no file; an unreadable snapshot is a no-match gap that names `<T3 home>/caches/opencode.json`.
  - A model id that is a prefix of another slug (`gpt-6.2-sol` vs `gpt-6.2-sol-fast`) matches only exactly.
  - `commandChar('claudeAgent')` `/`, `commandChar('opencode')` `$`, `commandChar('codex')` `/`.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/models.test.mts`.
- [ ] **Step 3: Implement.** Instance check `^[A-Za-z0-9_-]+$`; split at the first `/` and the last `#`; exactly one select option whose `options[].id` include the effort.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): resolve model cells against the provider snapshot`, after `grep -rnE 'gh[pousr]_|github_pat_|Authorization|://[^/@]+@' tests/support/fixtures/conductor/` prints nothing and exits 1.

## 2. Messages and templates

### 2.1 The fifteen templates

**Files:** Create `skills/project-conductor/templates/{answer,apply,board-notice,care,close,continue,fresh-session,planning,refresh,restart-close,restart-planning,restart-start,result,start,switcher}.md`, copied from `openspec/design/archive/2026-12-workflow-conductor/templates/` (the archive is left unchanged), then edited as below (D10). The checks are the tests of 2.2.

- [ ] **Step 1: Copy.** `mkdir -p skills/project-conductor/templates && cp openspec/design/archive/2026-12-workflow-conductor/templates/*.md skills/project-conductor/templates/`; `git status` shows fifteen new files and no change under `openspec/design/`.
- [ ] **Step 2: `switcher.md`.** Four calls: call 3 unchanged; add call 4: "`t3_thread_wait` on the same `threadId` until its turn has ended. One call is bounded: call it again until the turn has ended, for at most 30 minutes in all." The result line becomes `{"configured": <true or false>, "readBack": <only instanceId, model and options of what call 2 returned, or null when a call was refused>, "sent": <true or false>, "ended": <true when call 4 saw the turn end>, "detail": "<at most 500 characters: the answer or error of the call that failed, or empty; no other tool output>"}`. "Make exactly these three" becomes "four".
- [ ] **Step 3: `fresh-session.md`.** The sentence `Run: {{runId}}.` leaves the text; after a blank line the template ends with two field lines `Run: {{runId}}` and `Switch: {{switchId}}`.
- [ ] **Step 4: `result.md`.** Before the list: "Before you give the result, record its hand-off in the run mark as task-run says (`step-done`, `step-question`, `step-waiting` or `step-stopped`), when the mark exists." In the waiting bullet replace the signal command with `t3 workflow signal --workflow project-conductor-task --channel {{waitChannel}} '{"ok":true}'` and drop `{{waitName}}`.
- [ ] **Step 5: `answer.md` and `continue.md`.** Each opens with: "Load the task-run skill. Check that this message is your run's (its `Run:` and `Launch key:` lines match the run mark) before changing anything; then set the run mark's hand-off back to null, as task-run's workflow run says; then:". In `answer.md` replace "The run has already tried to post the answer on the issue and has handled the label `blocked`: post no answer comment and change no label. From Ask the owner, Answer, of the task-run skill, do only the mark reset and the record of the answer." with "Post no answer comment and change no label. From the workflow run's questions in the task-run skill, do only the record of the answer." (D10: no claim that the run posted).
- [ ] **Step 6: Check.** `grep -L "{{resultRules}}" skills/project-conductor/templates/{start,apply,answer,continue,care,planning,close}.md` prints nothing; `grep -c "{{waitName}}\|--run {{runId}}" skills/project-conductor/templates/*.md | grep -v ':0'` prints nothing.
- [ ] **Step 7: Commit** `feat(project-conductor): add the fifteen message templates`.

### 2.2 Renderer and briefs

**Files:** Create `src/conductor/lib/messages.mts`; Test `src/conductor/lib/messages.test.mts`.

**Interfaces:**
- Consumes: `Resolved` (1.6), `Settings` (1.5), `launchKey` (1.3).
- Produces:

```ts
// conductor.types.mts
import type { TEMPLATE_NAMES } from './messages.mts';
export type TemplateName = (typeof TEMPLATE_NAMES)[number];
export type TemplateSet = Record<TemplateName, string>;
export interface BriefBase { repo: string; issue: number; attempt: number; branch: string; boardUrl: string; runId: string; turn: number }

// messages.mts
export const TEMPLATE_NAMES = ['answer', 'apply', 'board-notice', 'care', 'close', 'continue', 'fresh-session', 'planning',
  'refresh', 'restart-close', 'restart-planning', 'restart-start', 'result', 'start', 'switcher'] as const;
export function loadTemplates(readFile: (p: string) => Promise<string>, dir: string): Promise<TemplateSet>;

const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;
export function templateNames(template: string): string[] { return [...new Set([...template.matchAll(PLACEHOLDER)].map((m) => m[1]!))]; }
export function render(template: string, values: Readonly<Record<string, unknown>>): string {
  const missing = templateNames(template).filter((n) => typeof values[n] !== 'string');
  if (missing.length > 0) throw new Error(`template value missing: ${missing.join(', ')}`);
  return template.replace(PLACEHOLDER, (_, name: string) => values[name] as string); // one pass; values never rescanned
}

export function reviewValues(cell: string | null, rounds: number): { reviewModel: string; reviewRounds: string; startReviewSentence: string; applyReviewSentence: string };
export function resultRules(t: TemplateSet, v: { phase: Phase; runId: string; waitChannel: string }): string;
export function startBrief(t: TemplateSet, b: BriefBase, plan: Resolved, s: Settings): string;
export function applyBrief(t: TemplateSet, b: BriefBase, impl: Resolved, s: Settings, head: string, change: string): string;
export function answerBrief(t: TemplateSet, b: BriefBase, phase: Phase, a: { question: string; answer: string; answeredBy: string; takeover: boolean }): string;
export function continueBrief(t: TemplateSet, b: BriefBase, phase: Phase, waitedFor: string): string;
export function freshSessionMessage(t: TemplateSet, b: Pick<BriefBase, 'repo' | 'issue' | 'attempt' | 'runId'>, switchId: string): string; // switchGuard (4.4) builds `b` from the facts and the run id
export function switcherBrief(t: TemplateSet, threadId: string, impl: Resolved, message: string): string;
```

  `reviewValues(null | 'none', r)` gives `reviewModel 'none'` and two empty sentences; otherwise `startReviewSentence ' Use <cell> for review.'` and `applyReviewSentence '. Use <cell> for review.'` (run-github.md › Instructions). `resultRules` renders `result.md` with `doneResult` `{"kind":"done","phase":"plan","head":"<the pushed sha, 40 characters>"}` or, for implement, with `"pullRequest":"<its URL>"`, and `waitChannel` `<run id>/turn-<t>`. `restartParagraph` is `''` (attempt 1). `answerBrief` puts `nextStep` "Then go on with the task." or, on a takeover, "The owner took the task over: do no further task work and return the result `stopped` with the reason `taken over`."; `answeredBy` falls back to `the owner`.

- [ ] **Step 1: Write the failing tests.**
  - `render('a {{head}}', {})` throws naming `head` (spec "Missing value"); a non-string value throws.
  - An answer `use {{runId}} here $& $1` given as `answerQuoted` comes out unchanged (spec "Answer with braces", Review Focus 5).
  - For each name in `TEMPLATE_NAMES`, the file under `skills/project-conductor/templates/` exists, and rendering it with every `templateNames` value set to `x` leaves no `{{` in the output; no template holds `{{waitName}}`.
  - `startBrief` with `model.review: opencode/openai/gpt-6.3-astra#high` and `reviewRounds: 5`: the first line ends with ` Use opencode/openai/gpt-6.3-astra#high for review.`, the brief holds `Review model: opencode/openai/gpt-6.3-astra#high` and `Review rounds: 5`; the same for `applyBrief` (spec "Review cell copied"); with no cell, `Review model: none` and the first line ends with `the design approval.` and `task-run` respectively. No `resolveCell` is called for review (the brief functions take no review `Resolved`).
  - `startBrief` with a `claudeAgent` plan model starts with `/openspec-ff-change`; `applyBrief` with an `opencode` model starts with `$openspec-apply-change`.
  - `freshSessionMessage(…, 'r1 switch 2')` ends with the lines `Run: r1` and `Switch: r1 switch 2`.
  - `resultRules` for turn 3 of run `r1` holds `--channel r1/turn-3` and the hand-off sentence; the implement `doneResult` holds `pullRequest`.
  - `answerBrief` with `takeover: true` holds "do no further task work"; both `answer.md` and `continue.md` briefs start with "Load the task-run skill."
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/messages.test.mts`.
- [ ] **Step 3: Implement.** Quoted values go only into `…Quoted` placeholders.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): render the message templates`.

## 3. Board reads, writes, guard and claim

### 3.1 Board reads

**Files:** Create `src/conductor/lib/board.mts`; Test `src/conductor/lib/board.test.mts`; Fixtures `reread.json` (a real `gh api graphql` answer of the query below for one scratch issue), `fields.json` (`gh project field-list <n> --owner <o> --format json`), `compare.json` (`gh api repos/<repo>/compare/<base>...<head>` for a scratch branch that adds one file under `openspec/changes/<name>/`: push such a branch, capture, then delete it).

**Interfaces:**
- Consumes: `decodeGraphql`, `decodeJson`, `isNotFound`, `fail` (1.2); `threadsTitled` (1.2).
- Produces:

```ts
export function parseBoardUrl(url: string): { root: 'user' | 'organization'; login: string; number: number };
export const FRAGMENTS: string;   // today's Value/RunFields/IssueFacts, plus `updatedAt` on the single-select value and `id` on Issue
export function rereadIssue(gh: Caller, repo: string, issue: number, projectId: string): Promise<{ items: BoardItem[]; editIds: string[] }>;
export function readBoard(gh: Caller, board: string): Promise<{ projectId: string; readme: string; fields: FieldIds | { gap: string } }>;
export function readRepo(gh: Caller, repo: string): Promise<{ nameWithOwner: string; defaultBranch: string | null; push: boolean; owner: string } | { unreadable: true }>;
export function agentLogin(gh: Caller): Promise<string>;
export function remoteHead(gh: Caller, repo: string, branch: string): Promise<string | null>;   // null on 404
export function compareChanges(gh: Caller, repo: string, base: string, head: string): Promise<{ aheadBy: number; addedChangeFolders: string[] }>;
export function launchKeyThreads(t3: Caller, folder: string, key: string): Promise<string[]>; // delegates to threadsTitled
```

  `rereadIssue` keeps only the items whose `project.id` is the board's and fails when `projectItems` overflow (as today's `reread`). `readBoard` runs `gh project view <n> --owner <login> --format json --jq .id`, the readme query and `gh project field-list`; a missing field or option is a `gap` with today's wording (Preflight › The board), including Run phase `care`. `compareChanges` counts folders `openspec/changes/<name>/` (not `archive/`) with a file of status `added`.

- [ ] **Step 1: Write the failing tests** with `fakeCaller`:
  - the reread fixture decodes into one `BoardItem` with `status.updatedAt`, `content.id` and `editIds`; an item of another board is dropped; `projectItems` overflow throws.
  - GraphQL `errors` with exit 0 throws (Review Focus 1).
  - `parseBoardUrl('https://github.com/users/u/projects/6')` and `/orgs/o/projects/2`; anything else throws.
  - `readBoard` maps the field fixture to `FieldIds`; a fixture without option `care` gives `{gap: …}`.
  - `readRepo` returns `nameWithOwner` as GitHub spells it (`o/r` for a request of `O/R`), `push` false, and `{unreadable: true}` on 404.
  - `remoteHead` returns the sha, `null` on 404, throws on exit 1 without 404.
  - `compareChanges` on the fixture gives `aheadBy` and one folder; a fixture with files under `openspec/changes/archive/` counts none of them.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/board.test.mts`.
- [ ] **Step 3: Implement** one small function per read with its decoder.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): read one board item, the readme and the repository`, after `grep -rnE 'gh[pousr]_|github_pat_|Authorization|://[^/@]+@' tests/support/fixtures/conductor/` prints nothing and exits 1.

### 3.2 Board writes and read-backs

**Files:** Modify `src/conductor/lib/board.mts`; Test `src/conductor/lib/board-writes.test.mts`; Create `tests/support/conductor/fake-github.mts`.

**Interfaces:**
- Produces (`board.mts`), each one command of `run-github.md` › Writes or Release, throwing `CommandError` on a failed command:
  `assignAgent(gh, repo, issue, agent)` (`gh issue edit <n> --repo <repo> --add-assignee <agent>`), `removeAgent`, `setOption(gh, facts, fieldId, optionId)`, `setNumber(gh, facts, fieldId, n)`, `setText(gh, facts, fieldId, text)`, `clearField(gh, facts, fieldId)` (`gh project item-edit --id <item> --project-id <project> --field-id <f> …`), `createBranch(gh, facts)` (`gh issue develop <n> --repo <repo> --name <branch> --base <default>`), `deleteBranch(gh, facts)` (`gh api -X DELETE repos/<repo>/git/refs/heads/<branch>`), and `readBack(gh, facts, expect: (item: BoardItem) => boolean, what: string): Promise<BoardItem>` (reread; throws `read-back <what> failed` when `expect` is false).
- Produces (`fake-github.mts`): `fakeGitHub(state: FakeBoardState): Caller & { calls: string[]; writes(): string[] }`. `FakeBoardState` holds one item (fields, assignees, linked branches, title, body, state, edits), the readme, fields, repository info, branch heads, commits ahead, pull requests, checks, comments and permissions. It answers: the reread and board graphql queries, `project view`, `project field-list`, `api repos/<repo>`, `api user`, `issue edit`, `project item-edit`, `issue develop`, `api …/git/ref/heads/…`, `api -X DELETE …`, `api …/compare/…`, `api …/pulls?…`, `pr list`, `pr view`, `pr checks`, `api --paginate …/pulls/<n>/comments`, `api …/collaborators/<login>/permission`, `issue view`. Writes mutate the state; `writes()` lists the mutating calls. As GitHub does, the fake's reread shows no linked branch while its state holds a pull request from that branch that closes the issue, and lists that pull request under `closedByPullRequestsReferences`; a test that scripts an open closing pull request (5.3, 5.4) therefore runs its later guards on an unlinked branch. Build it as a module-level table of `{match: RegExp, answer: (state, args) => …}` entries, one small handler per command shape, with `fakeGitHub` only looking up the first match (an unmatched command throws), so that no function passes Biome's limits. A `hooks` map lets a test change the state before a given call (an edit by someone else).

- [ ] **Step 1: Write the failing tests** with `fakeGitHub`: each write makes the exact command and `readBack` passes; `setNumber` writes `--number 1`; `clearField` writes `--clear`; `deleteBranch` then `remoteHead` gives `null` and the linked branch is gone; `readBack` throws when the fake does not apply the write (a hook undoes it).
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/board-writes.test.mts`.
- [ ] **Step 3: Implement** the writes and the fake.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): add the claim and release writes with read-backs`.

### 3.3 Pull request lookup

**Files:** Create `src/conductor/lib/pr.mts`; Test `src/conductor/lib/pr.test.mts`.

**Interfaces:**
- Produces:

```ts
// conductor.types.mts
export interface PrRef { number: number; url: string; state: 'OPEN' | 'MERGED' | 'CLOSED'; headRefName: string; headRepository: string; isCrossRepository: boolean; closes: number[]; mergedAt: string | null }
export type Found = { kind: 'none' } | { kind: 'many'; count: number } | { kind: 'one'; pr: PrRef };
// pr.mts
export function selectClosing(list: readonly PrRef[], repo: string, branch: string, issue: number): PrRef[];
export function findPullRequest(gh: Caller, facts: Pick<ClaimFacts, 'repo' | 'branch' | 'issue'>): Promise<Found>;
```

  `findPullRequest` runs `gh pr list --repo <repo> --head <branch> --state all --json number,url,state,isCrossRepository,headRepository,headRefName,closingIssuesReferences,mergedAt`. `selectClosing` keeps a pull request only when `url` starts with `https://github.com/<repo>/pull/`, `headRepository.nameWithOwner === repo` exactly, `isCrossRepository` is false, `headRefName === branch` and the issue is among its closing issues. `closes` holds only the numbers of `closingIssuesReferences` whose `repository.owner.login/repository.name` equals the facts' `repo` (case-insensitive), so a pull request closing `other/repo#7` does not count as closing the task's #7; `viewPullRequest` builds `closes` the same way.

- [ ] **Step 1: Write the failing tests:** one matching open pull request → `one`; none → `none`; two matching (spec "Two matching pull requests") → `many`; one from a fork, one whose URL is another repository, one on another branch, one not closing the issue → each dropped; a merged one and a closed one are `one` with their state; `O/R` in the URL against facts `o/r` is dropped (exact compare against the canonical name); a pull request whose only closing reference is `other/repo#<issue>` is dropped.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/pr.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): find the task's pull request`.

### 3.4 Look before claiming

**Files:** Create `src/conductor/lib/claim.mts`; Test `src/conductor/lib/claim-look.test.mts`.

**Interfaces:**
- Consumes: 1.2 to 1.6, 3.1, 3.3.
- Produces:

```ts
// conductor.types.mts (`readRepo` by `import type` from './board.mts')
export interface LookRead {
  settings: ParsedSettings; environmentId: string; items: BoardItem[]; editIds: string[];
  repo: Awaited<ReturnType<typeof readRepo>>; agent: string; fields: FieldIds | { gap: string }; projectId: string;
  originMatches: boolean; models: { plan: ResolveOutcome; implement: ResolveOutcome; switch: ResolveOutcome };
  threads: string[] | { error: string };
}
export type LookOutcome = { ok: true; facts: ClaimFacts } | { ok: false; reason: string };   // journaled: no BoardItem, so no issue body and no edit history (D14)
// claim.mts
export function originMatches(url: string, repo: string): boolean;          // host and path only, case ignored
export function readLook(deps: Deps, input: RunInput): Promise<LookRead>;  // all reads; the origin URL never leaves it
export function judgeLook(read: LookRead, input: RunInput): LookOutcome;   // pure
export function admission(read: Omit<LookRead, 'threads' | 'models'>, input: RunInput, facts: ClaimFacts): string | null; // look's checks but the thread search and models; revision equals the facts
```

  `judgeLook` checks, in this order, returning the first failure as `reason`: settings gaps (`settings gap: <gapMessage>`), `namesServer` (`the board names another conductor: <value>`), item present, not archived, open, keyed (task first line), not Outline, not Phase Planning, not a plan item, a branch type for the Phase (`branchName` not `null`, else `no branch type for Phase <phase>`, as `run-github.md`), no open blocker (`blocker open: #<n>`), Status Ready, the payload's ready stamp, overflow (`overflow: assignees,…`), taken (`taken: assignee,run-thread,attempt,run-phase,branch,pr`), trust (`untrusted: <login>`), repository unreadable, default branch, push, field gap, `origin`, plan, implement and switch model gaps (spec Look before claiming), `thread search failed: …`, `taken: thread <title>`. On success it builds `ClaimFacts`: canonical `repo` from `readRepo`, `branch` from `branchName`, `revision.bodySha256` (SHA-256 of the body) and `lastEditId` (`editIds[0]`, GitHub lists edits newest first), and `before` from the item, and returns only the facts: the `look` step's journaled value holds no `BoardItem` (no issue body, no edit history; D14, spec "Journal holds no secret"). `origin` is read with `git -C <folder> remote get-url origin` inside `readLook`, which returns only the boolean.

- [ ] **Step 1: Write the failing tests**, each from one passing `LookRead` changed in one place, asserting `ok: false` and the reason: Phase `Other` → `no branch type for Phase Other`; the board names another server; a settings gap; an untrusted edit by `mallory` (reason names `mallory`, spec "Untrusted edit"); an incomplete or deleted edit history; archived; Phase `Outline`; Phase `Planning` (spec "Planning item"); a plan item; an open blocker; overflow of each list; taken by each of the six; stamp mismatch; no default branch; no push; a field gap; each of plan, implement and switch model gaps (spec "Switch model missing"); `originMatches` false; an existing launch-key thread (spec "Thread with the launch key exists"); a failed search. The passing case returns facts with `repo` canonical, `branch`, `before.assignees: []`, `before.status: 'Ready'` with its stamp, and its keys are exactly `ok` and `facts`; with an issue body holding `BODY-MARKER` and an edit by `editor-x`, `JSON.stringify(judgeLook(…))` holds neither (spec "Journal holds no secret").
  - `originMatches`: `https://github.com/O/R.git`, `git@github.com:o/r.git`, `ssh://git@github.com/o/r` match `o/r`; `https://github.com/o/r2` and `https://gitlab.com/o/r` do not; `https://user:secret@github.com/o/r.git` matches, and `JSON.stringify(await readLook(…))` with that remote holds no `secret` (spec "Remote with credentials").
  - `admission` fails on a changed body, a new blocker and a new assignee (spec "Body edited after look").
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/claim-look.test.mts`.
- [ ] **Step 3: Implement** as one small check function per group, listed in an array and run in order (keeps complexity low).
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): look before claiming and keep the claim facts`.

### 3.5 Expected snapshot and guards

**Files:** Modify `src/conductor/lib/claim.mts`; Test `src/conductor/lib/claim-guard.test.mts`.

**Interfaces:**
- Produces:

```ts
// conductor.types.mts
export interface TransitionSpec { t: Transition; field: keyof ClaimSnapshot; before: unknown; target: unknown }
export interface Current { spec: TransitionSpec; intentRecorded: boolean }
export interface GuardRead { settings: ParsedSettings; environmentId: string; items: BoardItem[]; editIds: string[] }
export interface TurnGuardValue { kind: 'turn'; brief: string; model: Resolved; cutoff: string | null }
export type JudgedGuard = { ok: true; item: BoardItem } | { ok: false; reason: string; closedOrGone: boolean };
export type TurnGuardOutcome = TurnGuardValue | { kind: 'fail'; reason: string } | { kind: 'merged'; url: string; number: number } | { kind: 'reswitch'; model: Resolved; cutoff: string | null };

// claim.mts
export function transitionSpec(t: Transition, facts: ClaimFacts, value?: string): TransitionSpec;
// D6 table: assign → assignees facts→facts+agent (sorted set); status → Ready@stamp→'In progress';
// attempt → null→n; phase → null→'plan'; branch → facts' (none)→[facts.branch]; run-thread → null→value;
// phase-implement → 'plan'→'implement'; phase-care → 'implement'→'care'.
export function snapshotOf(item: BoardItem, branches: string[]): ClaimSnapshot;   // look (the `before` facts) and release pass the raw linked branch names; judgeGuard passes `claimedBranches`
/** The claimed branch (design D6 "The branch field after the pull request"): the linked branch names when there are any; else, with `branchDone`, the one `headRefName` shared by every `closedByPullRequestsReferences` node with `isCrossRepository` false and `headRepository.nameWithOwner === repo`, as a one-element list; else `[]`. `'ambiguous'` when those nodes name different branches or the connection's `totalCount` exceeds its `nodes`. */
export function claimedBranches(item: BoardItem, repo: string, branchDone: boolean): string[] | 'ambiguous';
export function expectedSnapshot(facts: ClaimFacts, done: readonly Done[]): ClaimSnapshot {
  return done.reduce((snap, d) => applyTarget(snap, transitionSpec(d.t, facts, d.value)), structuredClone(facts.before));
}
/** Pure. First, before any field comparison: `closedOrGone` = the issue is closed, or (once `branch` is in `done`) `claimedBranches` is `[]`; when true it fails at once with that flag. `'ambiguous'` fails with `closedOrGone: false`. `judgeGuard` computes `claimedBranches(item, facts.repo, done has branch)` first, fails on `'ambiguous'`, and passes the array to `snapshotOf`, so a guard never compares the raw linked branches. Look's `taken` check is separate and unchanged: a linked branch or any trusted closing pull request, cross-repository included, as today's filter. Then: the facts' item and issue, open, revision; settings and server; every field equal to the snapshot, the field of `current` allowed at its before-state or (with its intent) its target. */
export function judgeGuard(read: GuardRead, facts: ClaimFacts, done: readonly Done[], current: Current | null): JudgedGuard;
/** I/O: reread, readme; after phase-implement a `closedOrGone` failure first runs findPullRequest; a merged one is `merged`. */
export function guard(deps: Deps, facts: ClaimFacts, done: readonly Done[], current: Current | null): Promise<GuardOutcome>;
export function turnGuard(deps: Deps, facts: ClaimFacts, done: readonly Done[], base: BriefBase, turn: TurnSpec): Promise<TurnGuardOutcome>;
```

  `base` carries the run id, the turn number `t`, the board URL and the rest of `BriefBase` (2.2), so that `turnGuard` renders the brief with the result rules and the wait channel `<run id>/turn-<t>`. `TurnSpec` names the template and its inputs (`{ brief: 'start' } | { brief: 'apply'; head; change; confirmed: Resolved; first: boolean } | { brief: 'answer'; phase; question; answer; answeredBy; takeover } | { brief: 'continue'; phase; waitedFor }`). `turnGuard` runs `guard` with no `current`, re-reads the settings and resolves the turn's model (plan for start, implement for apply and for later implement turns), loads the templates and renders the brief; for `apply`, a model whose instance, model or effort differs from `confirmed` gives `reswitch`, and `first: true` records `cutoff = deps.now().toISOString()` in either variant (`turn` or `reswitch`); `first: false` gives `cutoff: null`. Assignee and branch sets compare sorted; Status compares by name, with the ready stamp checked only where the before-state is Ready.

- [ ] **Step 1: Write the failing tests:**
  - after `[assign, status, attempt, phase]` the snapshot has Run phase `plan`; after `phase-implement` it has `implement` and Run phase is compared once (the latest transition wins; spec "Phase after the implement write").
  - with `current` = `status`, Status `Ready` with the facts' stamp passes, `In progress` passes only with `intentRecorded`, `Backlog` fails.
  - a turn guard (no `current`) fails when the agent is no longer assigned (spec "Claim gone after a wait"), when `conductor` names another server (spec "Board names another server after an answer"), when the body's SHA differs, when the item left the board.
  - after `phase-implement`, a closed issue whose merged pull request `findPullRequest` finds gives `merged` with its URL and number (spec "Merged while a question was open"); before `phase-implement` the same board fails; a closed issue with an open or no pull request fails.
  - `judgeGuard` on a closed issue whose Status is `Done` (so Status also differs from the snapshot) returns `closedOrGone: true`, not a Status mismatch; after `phase-implement` with a merged pull request, `guard` gives `merged` (spec: the merged pull request is looked for before comparing fields). The facts' branch unlinked after `branch` is done, with no closing pull request, gives `closedOrGone: true`; before `branch` is done an unlinked branch does not.
  - the branch unlinked by its pull request: no linked branch and one same-repository closing pull request whose `headRefName` is the facts' branch passes (spec "Branch unlinked by the open pull request"); the same with the pull request on another branch fails without `closedOrGone` (spec "Closing pull request from another branch"); two such pull requests on different branches, and a closing list whose `totalCount` exceeds its nodes, fail; a cross-repository closing pull request alone counts as none (`closedOrGone: true`).
  - `turnGuard` for `start` with `model.review: a/b#high` renders a brief whose first line ends ` Use a/b#high for review.` and, with `base` of run `r1` turn 1, holds `--channel r1/turn-1`; for `apply` with a changed implement effort returns `reswitch`; `first: true` records the fake clock's time and `first: false` records `null`.
  - `turnGuard` for `apply` with `first: true` and a changed implement effort returns `{kind: 'reswitch', …}` whose `cutoff` is the fake clock's time.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/claim-guard.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): guard every write and turn against the expected snapshot`.

### 3.6 Owned writes

**Files:** Modify `src/conductor/lib/claim.mts`; Test `src/conductor/lib/claim-owned.test.mts`.

**Interfaces:**
- Consumes: `transitionSpec`, `guard`, `admission` (3.4, 3.5); board writes (3.2); `LedgerStore`.
- Produces:

```ts
// emptyLedger comes from the ledger module (1.1)
export function ownedCheck(spec: TransitionSpec, ledger: Ledger, item: BoardItem | null): OwnedResult; // write | skip | stop "taken: <field> changed by someone else"; a null item stops "no board item read"
export function recordIntent(intent: Intent, record?: (l: Ledger) => Ledger): (l: Ledger) => Ledger {
  return (l) => {
    const next = l.intents.includes(intent) ? l : { ...l, intents: [...l.intents, intent] };
    return record ? record(next) : next;
  };
}
export async function runOwned(store: LedgerStore, guard: OwnedGuard, check: OwnedCheck, intent: Intent, write: () => Promise<void>, record?: (l: Ledger) => Ledger): Promise<OwnedResult> {
  const ledger = (await store.read()) ?? emptyLedger();   // a read error throws: nothing recorded
  const read = await guard(ledger);                        // a read error throws: nothing recorded
  if (read.kind === 'fail') return { action: 'stop', detail: read.reason };
  if (read.kind === 'merged') return { action: 'merged', detail: String(read.number) };   // nothing recorded, no write
  const decided = check(ledger, read.item);
  if (decided.action !== 'write') return decided;
  await store.update(recordIntent(intent, record));       // the intent and the op's `record` patch in one update
  await write();                                           // write, then read back; throws on a mismatch
  return { action: 'write', detail: intent };
}
/** The Op for one transition: its guard (with `current`), its check, and its write with read-back. */
export function ownedOp(name: string, t: Transition, facts: ClaimFacts, done: readonly Done[], deps: Deps, value?: string): Extract<Op, { op: 'owned' }>;
export function factsOp(facts: ClaimFacts): Extract<Op, { op: 'owned' }>; // intent `facts`, no board write; `record: (l) => ({ ...l, facts })` stores the facts
export function readAdmission(deps: Deps, input: RunInput): Promise<Omit<LookRead, 'threads' | 'models'>>; // readLook's reads without the thread search and the models
export function guardReadOf(read: Omit<LookRead, 'threads' | 'models'>): GuardRead;   // its settings, environment id, items and editIds
```

  `ownedOp` passes no `record`; `factsOp` sets `record` so the facts land in the same `store.update` that records the `facts` intent (its `write` does nothing). Its guard reads nothing: `async () => ({ kind: 'pass', item: null })` (no claim write precedes it, `claim-assign`'s guard rereads and runs `admission`, and the `look` step journals no board item); its check ignores the item and is `(l) => l.intents.includes('facts') ? { action: 'skip', detail: 'facts' } : { action: 'write', detail: 'facts' }`. The `claim-assign` guard runs `readAdmission` once, derives its `GuardRead` with `guardReadOf` for `judgeGuard`, and runs `admission` on that same read before the check: the assignee set equal to the facts' passes as is; exactly the target with the `assign` intent counts as the before-state for the untaken check and the step answers `skip`; anything else stops. `run-thread`'s guard first runs `threadShow`: title equal to the launch key, branch equal to the facts' branch, not archived, else `fail` (spec "Plan thread on another branch"). A `merged` result keeps the pull request number in `detail`; 5.4 routes it.

  **Fallback, used only when Step 1's store round trip fails:** `runOwned` becomes a generator of store operations, `function* runOwned(guard, check, intent, write, record?): Generator<StoreOp, OwnedResult, unknown>`, with `StoreOp = { s: 'read' } | { s: 'update'; f: (l: Ledger) => Ledger } | { s: 'remove' } | { s: 'io'; run: () => Promise<unknown> }` in `conductor.types.mts` (`io` runs the guard and the write). Its one `update` carries `f: recordIntent(intent, record)`, so `factsOp`'s patch is applied with the intent there too. The engine drives it inside the step's `Effect.gen` (`read`/`update`/`remove` → the store entry's effects, `io` → `Effect.tryPromise`), so no promise bridge is needed; tests drive it with `driveStore(gen, store)` added to `tests/support/conductor/fakes.mts`. `releaseOnCancel` (4.2) then takes the same form. The tests below stay as written, run through `driveStore`.

- [ ] **Step 1: Probe the engine bridge before building on it.** T3 Workflows is on (Settings → Labs). Write a throwaway `~/.t3/workflows/probe-conductor.mjs` registering `probe-conductor` (version 1) whose body has one `T3.step` running `Effect.gen` that takes `const ctx = yield* Effect.context()`, makes two `update` calls on `T3.store.entry('probe-conductor/x', Schema.Unknown)` (the first on the absent entry, the second on the existing one; note what the callback receives and what `update` returns each time, expected an Option) and one `get`, all through `Effect.runPromiseWith(ctx)` from inside a promise, and one `T3.agent.try` with `project` the scratch repository's T3 project folder (the `<folder>` noted in 1.2; not this worktree, whose stop and verify hooks would run on the probe thread), `workspace {type: 'root'}` and the brief "Reply with the single word ok. Call no tool and change no file.", returning `Object.keys` of its thread handle. Its `onEnd` builds the same bridge (its own `Effect.gen` with `Effect.context()` and `Effect.runPromiseWith(ctx)`) and does one `get` and one `delete` of `probe-conductor/x` through it. `t3 workflow list` lists runs, not definitions, so registration shows as the server output line `Workflows registered` listing `probe-conductor` and as `t3 workflow start` being accepted (an unknown workflow is refused); when it is refused, read the server output (service journal or stdout) for `A workflow definitions file was not loaded`, record the error and fix the file before going on. Start it with `t3 workflow start probe-conductor --input '{}' --key probe-1` and read `t3 workflow show <run> --json`; after the run ends, `t3 workflow store list probe-conductor/` is empty (when it is not, the `onEnd` bridge failed: record that, and delete the entry with `t3 workflow store delete probe-conductor/x`). The body reaches the step and the agent through a plain `function*` helper delegated with `yield*` inside `Effect.fn`, as `drive`/`perform` (5.5) do, so the probe also checks that delegation. It also imports a helper from a subfolder (`probe-conductor/h.mjs`); after one run, edit the helper and start a second run with a new key: record whether the second run uses the new code without a server restart. If it does, 8.1 Step 6 needs no restart after a re-install. At the end, after the second run, remove `probe-conductor.mjs` and the folder `probe-conductor/`; `ls ~/.t3/workflows/` shows neither. Expected: the value round-trips in the step and in `onEnd`, the delegation runs, and the handle's id key is named (a spike run's `t3 workflow list --json` already shows `"thread":{"threadId":…}`; confirm it). Record all three, and whether the `.mjs` file registered, in this task's commit body; 5.5 reads `threadId` from that key. When the round trip fails, implement the fallback above.
- [ ] **Step 2: Write the failing tests** on `fakeStore` and `fakeGitHub`:
  - before-state → `write`, the intent is recorded before the write call (the fake store's update index precedes the fake GitHub's write index);
  - target with the intent → `skip` and no write (spec "Stop between two writes");
  - target without the intent → `stop` with "taken", no intent recorded, no write (spec "Someone else assigns the agent after look");
  - a guard or store read error → the promise rejects and the store is unchanged;
  - an `assign` intent recorded with the assignee set still at the facts' → `write` again (spec "Intent recorded, write lost");
  - `claim-assign` after a body edit since look → `stop`, nothing recorded (spec "Body edited after look");
  - `claim-assign` at the target with its intent and an unchanged revision → `skip`; with a new blocker → `stop`;
  - `run-thread` with Run thread `other` → `stop` (spec "Run thread set by someone else during planning"); with a thread on another branch → `stop`, no write;
  - `factsOp` stores the facts once; a second run of it is `skip`; its guard makes no `gh` call and returns `{kind: 'pass', item: null}`;
  - after `claim-facts` (`runOwned` on `factsOp(facts)`), the fake store's ledger holds `facts` deep-equal to the given facts and `intents: ['facts']`, written by one `update`;
  - a guard that returns `{kind: 'merged', url, number: 12}` → `{action: 'merged', detail: '12'}`, no intent recorded, no write.
- [ ] **Step 3: Run and see them fail.** `unit src/conductor/lib/claim-owned.test.mts`.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run and see them pass.**
- [ ] **Step 6: Commit** `feat(project-conductor): make every board write an owned write`, with the probe's findings in the body.

## 4. Release, advance, switch, pull request

### 4.1 Release decision

**Files:** Modify `src/conductor/lib/ledger.mts` (1.1 created it with `emptyLedger`); Test `src/conductor/lib/ledger.test.mts`.

**Interfaces:**
- Produces:

```ts
// conductor.types.mts
export interface ReleaseRead { item: BoardItem | null; environmentId: string; settings: ParsedSettings; threads: string[]; branchPrs: number; closing: { number: number; isCrossRepository: boolean }[]; aheadBy: number | null; branchHead: string | null }
export type ReleasePlan =
  | { kind: 'nothing' }                                          // no claim field at its target with its intent: write nothing, delete the ledger
  | { kind: 'keep'; reason: string; keepLedger: boolean }        // keepLedger: a baseline was already stored
  | { kind: 'release'; baseline: ReleaseBaseline; writes: ReleaseWrite[] };
// ledger.mts
export function ledgerKey(runId: string): string;                 // `project-conductor/claim/<run id>`
export function decodeLedger(value: unknown): Ledger;            // throws on any other shape
export function acquired(facts: ClaimFacts, ledger: Ledger, item: BoardItem): Transition[];   // claim transitions at their target with their intent
export function releaseWrites(acq: readonly Transition[]): ReleaseWrite[];                   // r1 if branch, r2 if phase, r3 if attempt, r4a, r4b, r6 if assign
export function releaseDecision(ledger: Ledger | null, read: ReleaseRead): ReleasePlan;
export function releaseGuard(write: ReleaseWrite, ledger: Ledger, read: ReleaseRead): string | null; // null: may write
export function resumeState(entry: ReleaseEntry, ledger: Ledger, read: ReleaseRead): 'done' | 'retry' | 'keep';
export function stampIsOurs(updatedAt: string, readyStamp: string, startedAt: string): boolean {
  const s = (iso: string) => Math.floor(Date.parse(iso) / 1000);
  return updatedAt !== readyStamp && s(updatedAt) >= s(startedAt) - 5;
}
```

  `releaseDecision`: with a stored baseline it returns `release` from that baseline (never judged again). Otherwise, with no ledger, no facts or no acquired transition → `nothing`; a field neither at its before-state nor at an acquired target, a non-empty Run thread, a launch-key thread, a pull request from the branch, a non-cross-repository closing pull request, a closing list whose `totalCount` exceeds the nodes read (the query reads ten: an unseen one may be same-repository, so the claim is kept; `ReleaseRead` carries `closingOverflow: boolean`, checked by `releaseGuard` too), commits beyond the base on the facts' branch whenever the `branch` intent is recorded, linked or not (spec Release on cancel: "a branch with a recorded intent has no commit beyond the default branch"; `readRelease` reads `remoteHead` and `compareChanges` for the facts' branch by name, not through the issue's link), another server or another item → `keep` with `keepLedger: false`. The release snapshot is the baseline with the target of every `done` release write applied (latest per field; after `r4b` Status Ready at `release.stamp`). Before-states: `r1` the facts' branch linked; `r2` `plan`; `r3` `<n>`; `r4a` `In progress` with `status` acquired, or Ready with the facts' stamp without it; `r4b` empty after `r4a` is done; `r6` the facts' set plus the agent.

- [ ] **Step 1: Write the failing tests:**
  - no ledger, an empty ledger, and a ledger with intents but every field at its before-state → `nothing` (spec "Cancel before any claim write");
  - assignee at target with intent, nothing else → `release` with writes `['r4a','r4b','r6']` (spec "Cancel right after the assignee write");
  - all five acquired → `['r1','r2','r3','r4a','r4b','r6']`;
  - before a baseline: commits on the branch (spec "Cancel during planning with commits"), Run thread set or a launch-key thread (spec "Cancel after the thread started"), Status Backlog (spec "Owner moved the task to Backlog"), a pull request from the branch, a closing pull request with no branch → `keep`, `keepLedger: false`;
  - after a baseline: `releaseDecision` returns `release` from the stored baseline; the same unexplained value is then refused by `releaseGuard` (or `resumeState` → `keep` for a started write), and the driver (4.2) returns `kept-ledger`;
  - a table over the six release writes (`r1`, `r2`, `r3`, `r4a`, `r4b`, `r6`), each at its before-state (`releaseGuard` null), at its target (already done: skipped) and at another value (refused);
  - `resumeState`: `r4b` started, Status empty → `retry` (spec "Cleanup stopped between clearing and setting Status"); `r4b` started, Ready at a new stamp 3 s before the start → `done`; at the facts' stamp → `keep`; 6 s before → `keep`; `r1` started and the branch 404 and unlinked → `done`; `r6` started, agent gone, rest equal → `done`; Status Backlog → `keep`.
  - `stampIsOurs` compares whole seconds: `…:10.900Z` against start `…:15.100Z` is ours (10 ≥ 15 − 5).
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/ledger.test.mts`.
- [ ] **Step 3: Implement** with one function per write's before-state and target.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): decide the release of a cancelled claim`.

### 4.2 Release driver

**Files:** Modify `src/conductor/lib/ledger.mts`; Test `src/conductor/lib/ledger-release.test.mts`.

**Interfaces:**
- Consumes: 4.1, board writes (3.2), `launchKeyThreads`, `compareChanges`, `remoteHead`.
- Produces: `readRelease(deps: Deps, facts: ClaimFacts): Promise<ReleaseRead>` (`closing` is `item.content.closedByPullRequestsReferences.nodes` of the reread, as `{number, isCrossRepository}` (the `IssueContent` node type already holds both); `branchPrs` is the count of `gh pr list --repo <repo> --head <branch> --state all --json number`, unfiltered: any pull request from the facts' branch keeps the claim, closing the issue or not, spec Release on cancel); `releaseOnCancel(deps: Deps, store: LedgerStore): Promise<'nothing' | 'released' | 'kept' | 'kept-ledger'>`; `onEndAction(outcome: 'completed' | 'stopped' | 'cancelled' | 'skipped'): 'delete' | 'release'`.

  Order: read and decode the ledger (a decode failure throws, Review Focus 4); `decide`; on `release` with no baseline, store the baseline first; then for each write in order: skip `done` ones, resolve a `started` one by `resumeState`, run `releaseGuard` on a fresh read, record `started` with `deps.now()`, write, read back, record `done` (after `r4b` also `release.stamp`); a read error throws and leaves the store; at the end delete the ledger; `keep` deletes it only when `keepLedger` is false.

- [ ] **Step 1: Write the failing tests** with `fakeGitHub`, `fakeStore`, `fakeClock`, one per Release on cancel scenario of the spec:
  - before any commit, with every claim write made: the writes are exactly, in order, `api -X DELETE …`, Run phase clear, Attempt clear, Status clear, Status Ready, `--remove-assignee` (spec "Cancel before any commit"); the baseline is stored before the first write; every entry ends `done`; the ledger is deleted; the new stamp is stored.
  - commits on the branch; a Run thread; a launch-key thread; Status Backlog; a pull request from the branch that does not close the issue (`branchPrs` 1); a closing pull request with no branch; ten cross-repository closing pull requests with `totalCount` 11: no write, ledger deleted.
  - the assignee acquired, the `branch` intent recorded, no linked branch, no pull request, and the remote facts' branch one commit ahead (`aheadBy: 1`): no write, the claim kept, ledger deleted.
  - cancel right after the assignee write: Status cleared and set Ready, assignee removed, no branch call.
  - cancel before any claim write: no write, ledger deleted.
  - a resume between `r4a` and `r4b` (store holds `r4a` done, `r4b` started, Status empty): the guard runs again and Ready is set.
  - after the baseline, a hook moves Status to Backlog before `r3`: no further write, `kept-ledger`, the ledger stays.
  - a fake GitHub that fails the first reread: the promise rejects and the store is unchanged.
  - a ledger value `{facts: 'x'}`: the promise rejects and the entry stays (Review Focus 4).
  - `onEndAction('completed')`, `('stopped')` and `('skipped')` are `delete` (a skipped run deletes its ledger); `('cancelled')` is `release`.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/ledger-release.test.mts`.
- [ ] **Step 3: Implement** as a loop over small functions (`resolveStarted`, `releaseOne`).
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): release an empty claim on cancel`.

### 4.3 Checks of a done result

**Files:** Create `src/conductor/lib/advance.mts`; Test `src/conductor/lib/advance.test.mts`.

**Interfaces:**
- Produces:

```ts
// conductor.types.mts
export type PlanCheck = { ok: true; change: string } | { ok: false; reason: string };
export type ImplementCheck = { route: 'open'; pr: PrRef } | { route: 'merged'; pr: PrRef } | { route: 'stop'; reason: string };
// PrView: { url; number; state: 'OPEN' | 'MERGED' | 'CLOSED'; isDraft?; mergeable?; headRefOid; headRefName;
//           headRepository: string; isCrossRepository: boolean; mergedAt: string | null; closes: number[]; autoMergeRequest?: unknown; body?: string; comments?; reviews? }
// advance.mts
export function checkPlanDone(deps: Deps, facts: ClaimFacts, done: readonly Done[], threadId: string, head: string): Promise<PlanCheck>;
export function checkImplementDone(deps: Deps, facts: ClaimFacts, done: readonly Done[], head: string, url: string): Promise<ImplementCheck>;
export function mergedIdentity(view: PrView, facts: ClaimFacts, head: string | null, number: number | null): string | null; // null: identity holds
export function issueState(gh: Caller, facts: ClaimFacts): Promise<string>;
export function viewPullRequest(gh: Caller, url: string, fields: readonly string[]): Promise<PrView>;
```

  Plan: Attempt `<n>`, Run phase `plan` and Run thread this thread on a fresh reread; `remoteHead` equals `head` (404 → `reason`; another failure throws); `compareChanges(default, head)` adds exactly one change folder. Implement: first match `pullRequest` against the fixed pattern `^https://github\.com/([^/]+/[^/]+)/pull/([0-9]+)$` and compare group 1, lower-cased, with `facts.repo` lower-cased (no repository name inside a regex: names hold `.`, and `RegExp.escape` is not on Node 24.0.0); else `{route: 'stop', reason: 'not a pull request of <repo>: <value>'}` with no `gh` call; then `gh pr view <url> --json url,number,state,isCrossRepository,mergedAt,headRepository,headRefName,headRefOid,closingIssuesReferences` first (`number`, `isCrossRepository` and `mergedAt` fill the returned `PrRef` and the number `mergedIdentity` and `readRound` use); merged → `mergedIdentity` only (no board read, spec "Merged before the run read it"); closed → stop; open → Attempt and Run phase `implement` on the board, the pull request from the facts' branch and repository and closing the issue, `headRefOid` and the branch's remote head equal `head`. The merged-from-wait route calls `mergedIdentity(view, facts, null, selectedNumber)` (no head).

- [ ] **Step 1: Write the failing tests:** an implement `pullRequest` of `not-a-url`, one naming another repository's pull request, and, for facts `o/r.js`, `https://github.com/o/rxjs/pull/1` → `stop`, with no `pr view` in `fake.calls`; plan ok; head moved (spec "Head moved"); branch 404; two change folders (spec "Two change folders"); Run thread another thread; implement open ok; open with another head; closed unmerged; merged with the reported head and the branch deleted and the issue closed → `merged` and no `project`, `graphql` or `ref` call in `fake.calls`; merged with another `headRefOid` → stop; `mergedIdentity` with another number, fork head or a non-closing pull request → a reason.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/advance.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): check a done result as Advance does`.

### 4.4 Switch decisions

**Files:** Create `src/conductor/lib/switch.mts`; Test `src/conductor/lib/switch.test.mts`.

**Interfaces:**
- Produces:

```ts
// conductor.types.mts
export type Confirm = { ok: true } | { ok: false; detail: string };
export type SwitchGuardOutcome = { kind: 'ready'; impl: Resolved; switcher: Resolved; brief: string } | { kind: 'gap'; reason: string } | { kind: 'fail'; reason: string } | { kind: 'merged'; url: string; number: number };   // `merged` as the turn guard's: once `phase-implement` is done, a closed issue or gone branch with a merged pull request
// switch.mts
export function switchId(runId: string, k: number): string;                                  // `<run id> switch <k>`
export function afterSwitcher(r: AgentOutcome<SwitchResult>): 'confirm' | 'idle-check' | 'retry';
// failed, invalid, !configured or !sent → retry; ended → confirm; else idle-check
export function isIdle(show: ThreadShow): boolean;   // activeRunId null, no background task, pendingRequestCount 0
export function readBackMatches(readBack: ModelSelection | null, impl: Resolved): boolean;  // options as [{id,value}] or {id: value}
export function isReady(text: string): boolean;      // case and punctuation ignored
export function confirmSwitch(r: SwitchResult, idleEnded: boolean, show: ThreadShow, impl: Resolved, id: string): Confirm;
export function sameModel(a: Resolved, b: Resolved): boolean;   // instance, model and effort
export function switchGuard(deps: Deps, facts: ClaimFacts, done: readonly Done[], k: number, threadId: string, runId: string): Promise<SwitchGuardOutcome>;
```

  `switchGuard` renders `brief` with `switcherBrief(t, threadId, impl, freshSessionMessage(t, { repo: facts.repo, issue: facts.issue, attempt: facts.attempt, runId }, switchId(runId, k)))`: both functions take no `BriefBase` beyond that `Pick` (2.2), so the signature above needs no board URL, branch or turn. `confirmSwitch` needs `(r.configured && r.sent && r.ended) || idleEnded`, `readBackMatches`, `show.providerInstanceId`/`show.model` the implement model's, `isIdle(show)`, the newest message `assistant` and `isReady`, and the message before it holding the line `Switch: <id>` exactly. `switchGuard` expects Run phase `plan`, or `implement` once `phase-implement` is in `done`; a gap in `model.implement` or `model.switch` is `gap`.

- [ ] **Step 1: Write the failing tests:** a confirmed switch; read-back in object form and in array form; a half-done result (`sent: false`) → `retry` (spec "Half-done switch"); `ended: false` with configured and sent → `idle-check`; idle with `pendingRequestCount: 1` → not idle; newest `ready` answering `Switch: r switch 1` when confirming attempt 2 → not ok (spec "Earlier attempt's reply"); provider other than the implement model's → not ok; `isReady('Ready.')` true, `isReady('ready now')` false; `switchGuard` with `model.switch` and `model.implement` on different models returns the switcher's model as the agent op's model and a brief that names the implement model's instance, model and effort; `switchGuard` with no `model.switch` → `gap`, not `fail`; `switchGuard` after `phase-implement` passes with Run phase `implement` and fails with `plan`.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/switch.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): decide and confirm the model switch`.

### 4.5 Care reading of the pull request

**Files:** Modify `src/conductor/lib/pr.mts`; Test `src/conductor/lib/pr-care.test.mts`; Fixtures captured with the installed `gh` against a scratch pull request: `gh-pr-checks-pass.json`, `-fail.json`, `-pending.json`, `-skipping.json` (stdout of `gh pr checks <n> --json name,state,bucket`, without `--required`: the scratch repository has no branch protection, so no check is required, and the output has the same shape; record each exit code. Only the fixtures are captured without the flag; `readRound` always passes `--required`. Each fixture is the captured array cut to the named jobs: pass `[pass]`, fail `[pass, fail]`, pending `[pass, slow]`, skipping `[skip]`), and the stderr texts of "no checks reported" and "no required checks reported" with their exit codes, `gh-pr-view.json`, `gh-pr-comments.json`.

- [ ] **Step 0: Make the scratch pull request.** On `raidenyn-shadow/conductor-workflow-scratch`, push a branch `fixture-care` that adds one change folder `openspec/changes/fixture-care/` (a one-line `proposal.md`) and a throwaway `.github/workflows/fixture-checks.yml`, triggered `on: pull_request`, with four jobs: `pass` (`true`), `fail` (`exit 1`), `slow` (`sleep 900`) and `skip` (`if: false`). Open a pull request from it and add one review comment on a line. Capture `-pending.json` while `slow` runs, the others once `pass`, `fail` and `skip` have ended; capture "no required checks reported" with `--required` on this pull request, and "no checks reported" on a pull request opened from a branch with no workflow (close it at once). Take 3.1's `compare.json` again from this branch if 3.1 had none with an added change folder. When the push of the workflow file is refused (the token lacks the `workflow` scope) or Actions does not run, post commit statuses instead with `gh api repos/<repo>/statuses/<sha> -f state=success|failure|pending -f context=<name>` for the pass, fail and pending fixtures, build `-skipping.json` from the pass fixture with `bucket` `skipping` and `state` `SKIPPED`, and say so in the commit body. Never print the token.

**Interfaces:**
- Produces:

```ts
// conductor.types.mts
export type ChecksClass = 'failed' | 'pending' | 'passed' | 'none';
export interface CareCase { kind: 'check' | 'conflict' | 'comment' | 'draft' | 'unreviewed-head' | 'auto-on-unreviewed' | 'auto-off-reviewed'; head: string; key: string }
export type PrRound = { state: 'merged' } | { state: 'closed' } | { state: 'open'; cases: CareCase[] };
// pr.mts
export function decodeRequiredChecks(r: CallResult): ChecksClass {
  if (r.code === 1 && /no (required )?checks reported/.test(r.stderr)) return 'none';
  if (r.code !== 0) fail('gh pr checks', r);
  const list = decodeJson('gh pr checks', r);
  if (!Array.isArray(list) || !list.every(isBucket)) fail('gh pr checks', { ...r, stderr: 'unexpected output' });
  if (list.some((c) => c.bucket === 'fail' || c.bucket === 'cancel')) return 'failed';
  if (list.some((c) => c.bucket === 'pending')) return 'pending';
  return list.length === 0 ? 'none' : 'passed';   // pass and skipping count as passed
}
export function careCases(view: PrView, checks: ChecksClass, newWriteComments: number, reportedHead: string): CareCase[];
export function readRound(gh: Caller, facts: ClaimFacts, url: string, cutoff: string, reportedHead: string): Promise<PrRound>;
export function unacknowledged(cases: readonly CareCase[], acked: readonly string[]): CareCase[];
```

  `readRound` reads `gh pr view <url> --json state,isDraft,mergeable,headRefOid,autoMergeRequest,body,comments,reviews` and decides merged and closed before anything else; for an open pull request it reads the checks with `gh pr checks <url> --required --json name,state,bucket` (`--required` as the spec says; only the fixtures are captured without it), `gh api --paginate repos/<repo>/pulls/<n>/comments`, and the permission of each author of a comment, inline comment or review created after `cutoff` who is not the agent (`admin`, `write`, `maintain` count). `key` is `<kind>@<head>`. Head review lines are the body lines starting `Head review: ` that name the head, read as `src/hooked-rules/lib/head-review.mts` reads them: an optional `- ` bullet, and a trailing `, head <sha>` of 7 to 40 hexadecimal characters that is a prefix of the current head, case ignored.

- [ ] **Step 1: Write the failing tests:** each captured checks fixture decodes to its class, with exit 0 for the failing one (spec "Failing check with exit 0"); the `pr checks` call in `fake.calls` holds `--required`; the two diagnostics are `none`; exit 1 with another stderr and a non-array stdout throw; merged and closed are returned before the checks are read (no `pr checks` call); each care case alone; auto-merge off for the reported head with a `Head review:` line naming it → no case; a bulleted line with an 8-character prefix of the head names it, and an 8-character value that shares only its first 7 characters with the head does not; a comment by the agent after the cut-off → no case; a comment by a `read` account → no case; a comment before the cut-off → no case; `unacknowledged` drops a key already acknowledged and keeps the same kind on a new head.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/pr-care.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): read the pull request for care-needed cases`, after `grep -rnE 'gh[pousr]_|github_pat_|Authorization|://[^/@]+@' tests/support/fixtures/conductor/` prints nothing and exits 1; then close the scratch pull request and delete its branch and the throwaway workflow file from the scratch repository.

## 5. The run

All five tasks test `taskRun` through `tests/support/conductor/fake-driver.mts`, written in 5.1:

```ts
export interface Script {
  agent: Record<string, AgentOutcome<unknown>>;     // by op name, e.g. 'turn-1', 'switch-1'
  ask?: Record<string, AskAnswer | null>;
  wait?: Record<string, unknown>;                     // a signal's JSON value, or null for a timeout
  prWait?: Record<string, Standing | null>;
  until?: string;                                     // stop before yielding this name
}
export interface Driven { names: string[]; ops: Op[]; end: RunEnd | null; journal: Map<string, unknown> }
/** Runs `step` closures and `owned` ops (through runOwned on `store`, with the op's `record`) for real, answers the rest from `script`; an unscripted name throws, except: `sleep` resolves `undefined` with no script entry, `name` resolves `undefined` and is not added to `names`, and `stop` sets `end` to `{outcome: 'stopped', reason}` and ends the drive. */
export function drive(input: RunInput, runId: string, deps: Deps, store: LedgerStore, script: Script, journal?: Map<string, unknown>): Promise<Driven>;
```

**Fixed ends.** No test written in one of 5.1 to 5.4 may change when a later task extends the run. A test whose path would go past its own task's scope either sets `until` to the first op after the prefix it asserts (for example `until: 'check-1'` after `run-thread`, `until: 'check-2'` after `turn-2`), or scripts its last turn as `{kind:'stopped', …}`. A test with `until` asserts `names` and the ops, never `end`: until the later task exists the run reaches a temporary end first (`end` is set), and afterwards it stops at `until` (`end: null`). Each task's generator ends its path with a temporary `stopRun('not yet built: <next part>')` where the next task picks up, and that task replaces it: 5.1 after `run-thread`, 5.2 after a passing `check-1`, 5.3 after `routeResult` returns the apply turn's `done`. 5.4 leaves no temporary end, so each 5.4 case scripts its run to `completed` or `stopped`.

`journal` replays: a name already in it is answered from it without running anything, as the engine does after a restart. With `script.until`, `drive` stops when the generator yields an op of that name, before running or answering it, and returns the names and the journal so far with `end: null` (a restart point); without it `end` is always set. `deps` is a `fakeGitHub` for `gh`, a `fakeCaller` for `git` and `t3`, `fakeClock`, a `readFile` that serves the real templates and the snapshot fixtures. Long scripts and name lists (for example the plan-turn prefix and the full happy path) are module-level constants or small builders (`planDone(head)`, `switchOk(k)`), so that no test function passes Biome's 80-line limit.

### 5.1 Look, claim, plan turn and Run thread

**Files:** Create `src/conductor/lib/ops.mts`, `src/conductor/task-run.mts`, `tests/support/conductor/fake-driver.mts`; Test `src/conductor/task-run-claim.test.mts`.

**Interfaces:**
- Produces (`ops.mts`): typed helpers that only yield, e.g. `function* step<T>(name: string, run: () => Promise<T>): Generator<Op, T, unknown> { return (yield { op: 'step', name, run }) as T; }` (no constraint on `T`: the value is JSON by convention), and `owned`, `agent`, `ask`, `wait`, `prWait`, `sleep`, `named`, and `stopRun(reason): Generator<Op, RunEnd, unknown>` (yields `stop`, returns `{outcome: 'stopped', reason}`).
- Produces (`task-run.mts`):

```ts
// conductor.types.mts
export interface RunState {
  input: RunInput; runId: string; deps: Deps; facts: ClaimFacts | null; done: Done[];
  turn: number; guards: Record<number, number>; ask: number; switches: number;
  thread: unknown; threadId: string | null; confirmed: Resolved | null; cutoff: string | null; acked: string[];
}
// task-run.mts
export function* taskRun(input: RunInput, runId: string, deps: Deps): Generator<Op, RunEnd, unknown>;
```

  Sub-generators, each within 80 lines: `lookAndClaim`, `planTurn`, `routeResult` (5.2), `switchAndApply` (5.3), `care` (5.4). Order: `name` (from `runNaming`) → step `look` (`judgeLook(await readLook(...))`) → `claim-facts` (`factsOp(facts)` with the look step's facts) → `claim-assign`, `claim-status`, `claim-attempt`, `claim-phase`, `claim-branch` (`ownedOp`; `write`/`skip` push `Done`, `stop` stops) → `guard-1-1` (`turnGuard` start) → agent `turn-1` (`project` folder, `workspace {type:'worktree', baseRef:'origin/<branch>', startFromOrigin: true, branch}`, the plan `engine` model, `title` launch key, `timeout '12 hours'`) → `stopped` (decided by `kind === 'stopped'` before validation, so a stopped result with an empty reason is still a stop, shown as `no reason given (thread <id>)`): stop with `<reason> (thread <id>)`, so the thread id is in the run's result (D7), no `run-thread`; a failed outcome with no thread handle: stop `the plan turn failed: <reason>`, no `run-thread`; otherwise (a valid result, an invalid result, or a failed outcome that carries a thread handle) `run-thread` owned with the thread id first (spec "Claim writes": only `stopped` skips it), then: failed → stop `the plan turn failed: <reason> (thread <id>)`; invalid → stop with the validation reason and ` (thread <id>)`; valid → route (5.2). In 5.1 the generator ends after `run-thread` with a temporary `stopRun('not yet built: result routes')`, which 5.2 replaces with the route (see Fixed ends above).

- [ ] **Step 1: Write the failing tests:**
  - with `until: 'look'`, the first op is `name` with title `o/r#7 attempt 1`, subject the issue URL and tags `[board]`;
  - a board that names another server: the names are `['look']`, the run ends stopped, `fakeGitHub.writes()` is empty;
  - a happy start, `turn-1` a plan `done` with a valid head and `until: 'check-1'`: names are exactly `look, claim-facts, claim-assign, claim-status, claim-attempt, claim-phase, claim-branch, guard-1-1, turn-1, run-thread`; the `turn-1` op has the worktree workspace on `origin/<facts branch>` and `timeout '12 hours'`;
  - replay, on the happy-start script with `until: 'check-1'`: the same script driven twice gives the same `names` (spec "Replay walks the same path"); driven a second time with the first run's `journal`, no step closure runs again;
  - `turn-1` returns `{kind:'stopped', reason:''}` → stopped `no reason given (thread <id>)`, no `run-thread`;
  - `turn-1` failed with no thread → stopped, no `run-thread`; failed with a thread handle → `run-thread`, then stopped `the plan turn failed: <reason> (thread <id>)`; `turn-1` value `{kind:'done', phase:'plan'}` → `run-thread`, then stopped "a plan done needs a 40-character head (thread <id>)" (spec "Done without a head");
  - `t3 thread show` with another branch → stopped, no Run thread write (spec "Plan thread on another branch");
  - Run thread `other` when the turn returns → stopped (spec "Run thread set by someone else during planning");
  - `turn-1` returns `{kind:'stopped', reason:'wrong branch'}` → ends stopped with `wrong branch (thread <turn-1's id>)`, no `run-thread` op and no write after `claim-branch` (spec "Stopped plan turn");
  - a hook edits the title after `claim-branch`, on the happy-start script with `until: 'check-1'`: `guard-1-1` passes and every branch the run uses is the facts' (spec "Title edited after the claim");
  - the preload stays in force: the test file runs under `unit` and no `child_process` call is made, on the happy-start script with `until: 'check-1'` (spec "Unit tests start no outside program").
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/task-run-claim.test.mts`.
- [ ] **Step 3: Implement** `ops.mts`, `lookAndClaim`, `planTurn` and the fake driver.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): claim the task and give the plan turn`.

### 5.2 Result routes and waits

**Files:** Modify `src/conductor/task-run.mts`; Test `src/conductor/task-run-routes.test.mts`.

**Interfaces:**
- Produces: `function* routeResult(s: RunState, phase: Phase, result: StepResult): Generator<Op, StepResult & { kind: 'done' } | RunEnd, unknown>`: loops until a `done` comes back (returned to the caller) or the run ends. The caller of `routeResult` yields `check-<t>` on the `done` it returns, as a step: after a plan turn `planTurn` yields step `check-<t>` running `checkPlanDone` (4.3) with the turn's thread id and head; a failed check stops with its reason; a passing one goes to `applyTurn` (5.3); in 5.2 a passing `check-1` ends with a temporary `stopRun('not yet built: switch and apply')`, which 5.3 replaces with `applyTurn`. After an implement turn `afterImplement` (5.4) yields `check-<t>` with `checkImplementDone`. `function* nextTurn(s, phase, spec: TurnSpec): Generator<Op, StepResult | RunEnd, unknown>`: `t = ++s.turn`, `guard-<t>-<g>`, then agent `turn-<t>` with `thread: s.thread`, the brief and `timeout '12 hours'`; a `merged` guard goes to `settled-<t>` and ends completed.

  Routes (D7): `question` → `ask-<++s.ask>` (`title` "Question from <launch key>", `choices [{value:'answer', requireReason: true}, 'take over']`, `data {question, parked}`, no timeout) → `answer`: answer turn; `take over`: answer turn with `takeover`, then stop `taken over by the owner` whatever it returns; `null`: stop `question not answered`. `waiting` for `checks` → `pr-find-<t>-<r>` (`findPullRequest`; not exactly one → stop; merged → `settled-<t>` after `mergedIdentity`; closed → stop) → prWait `turn-checks-<t>-<r>` (`until 'checks'`, `'2 hours'`): merged → `settled-<t>`, closed → stop, open → continue turn; `null` → `ask-<q>` "go on waiting" / "stop": "go on waiting" renews with `r + 1`, repeating the lookup (`pr-find-<t>-<r+1>`, then `turn-checks-<t>-<r+1>`); "stop" or `null` ends stopped. Other `waiting` → wait `wait-<t>-<r>` on `<run id>/turn-<t>`, `'24 hours'`: a value → continue turn (`continue.md`, `waitedFor` = `for`); `null` → the same ask and renewal. `stopped` → stop with the reason.

- [ ] **Step 1: Write the failing tests:**
  Every case whose last asserted name is `turn-2` scripts `turn-2` as a plan `done` with a valid head and sets `until: 'check-2'`; every other case ends stopped or completed within 5.2's own routes, or names its `until` below.
  - question then answer: names `… turn-1, run-thread, ask-1, guard-2-1, turn-2` (`until: 'check-2'`); the `turn-2` brief holds the answer between the markers and "Then go on with the task.";
  - takeover: `ask-1 'take over'` → `guard-2-1, turn-2` (brief "do no further task work"), then the run ends stopped `taken over by the owner` even when `turn-2` returns `done`;
  - withdrawn question (`ask-1: null`) → stopped `question not answered`, no `turn-2`;
  - waiting for a command on turn 1: `wait-1-1` has channel `<run>/turn-1`, `timeout '24 hours'`; its value leads to `guard-2-1, turn-2` with `continue.md` (`until: 'check-2'`; spec "Waiting for a command"); a `wait-1-1` timeout asks `ask-1`, "go on waiting" gives `wait-1-2` on the same channel (`until: 'guard-2-1'`, with `wait-1-2` scripted to a value; spec "Wait renewed"); "stop" or `null` ends stopped; there is never a turn after a timeout without the ask;
  - checks renewal: `turn-checks-1-1` answers `null`, `ask-1` "go on waiting" → `pr-find-1-1, turn-checks-1-1, ask-1, pr-find-1-2, turn-checks-1-2` (`until: 'guard-2-1'`); with `ask-1` answering "stop", and with `null`, the run ends stopped after `ask-1`;
  - checks: `pr-find-1-1, turn-checks-1-1, guard-2-1, turn-2` (`until: 'check-2'`); the prWait has `until 'checks'`, `timeout '2 hours'`; two matching pull requests → stopped with no prWait (spec "Two matching pull requests"); a merged standing → `settled-1`, completed, no guard and no write (spec "Merged during a checks wait"); a closed standing → stopped;
  - the agent unassigned by a hook during `wait-1-1` → `guard-2-1` fails, the run ends, no `turn-2` and `fakeGitHub.writes()` unchanged since `run-thread` (spec "Claim gone after a wait"); `conductor` changed during `ask-1` → the same (spec "Board names another server after an answer").
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/task-run-routes.test.mts`.
- [ ] **Step 3: Implement** with one sub-generator per route.
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): route questions, waits and stops`.

### 5.3 Switch, phase-implement and the apply turn

**Files:** Modify `src/conductor/task-run.mts`; Test `src/conductor/task-run-switch.test.mts`.

**Interfaces:**
- Produces: `function* switchModel(s: RunState): Generator<Op, true | RunEnd, unknown>`: at most 3 attempts in all, over the whole run (a reswitch continues the count): `for k = 1..3`, with `k = ++s.switches` and the loop ending once `s.switches` reaches 3. Each attempt: `guard-switch-<k>` → `gap`/`fail` stop, `merged` → `settled`, completed, before any switcher is launched (tested: a merge between a `guard-2-1` that returned `reswitch` and `guard-switch-2`); agent `switch-<k>` kind `switch`, `project` folder, `workspace {type:'root'}`, the switcher `engine` model, `title '<launch key> switch <k>'`, `timeout '45 minutes'`; `afterSwitcher`: `retry` → next attempt; `idle-check` → for `i = 1..30`: step `idle-<k>-<i>` (`isIdle(threadShow)`), idle → confirm, else `sleep idle-sleep-<k>-<i>` `'1 minute'`; after `idle-sleep-<k>-30` the attempt fails; `confirm` (or idle) → `confirm-<k>` (`confirmSwitch` on `threadShow(…, 4)`); confirmed sets `s.confirmed` and returns `true`. Once all 3 switches are used (also when a reswitch finds `s.switches` already at 3, which yields no new `guard-switch-<k>`), stop with the fixed reason `the switch did not succeed: <detail>`, where `<detail>` is the last failed attempt's detail (the switcher's `detail`, the agent's failure reason, or the failed confirmation's `detail`), or `no detail` when there is none. `function* applyTurn(s, check: PlanCheck & {ok: true}, head: string)`: `switchModel` → `phase-implement` (only when not yet in `done`) → `guard-<t>-<g>` (`apply`, `first` true only for `g = 1`) → whenever `s.cutoff` is still `null`, set it from the guard outcome's `cutoff` (either variant, `turn` or `reswitch`) → on `reswitch` another `switchModel` then `guard-<t>-<g+1>`; on `fail` stop with its reason; on `merged` → `settled-<t>`, completed (as `nextTurn` in 5.2) → on `turn`, agent `turn-<t>` → `routeResult` (5.2) in phase `implement`. In 5.3 the `done` that `routeResult` returns ends with a temporary `stopRun('not yet built: care')`, which 5.4 replaces with `afterImplement`.

- [ ] **Step 1: Write the failing tests:**
  `PLAN` below is the module constant `look, claim-facts, claim-assign, claim-status, claim-attempt, claim-phase, claim-branch, guard-1-1, turn-1, run-thread, check-1`; each case asserts the full `names`. Every case whose names end in `turn-2` scripts `turn-2` as an implement `done` with a pull request and sets `until: 'check-2'` (on each drive of a restart case); the others end stopped within 5.3:
  - plan done → `PLAN, guard-switch-1, switch-1, confirm-1, phase-implement, guard-2-1, turn-2`; `turn-2` passes `thread` equal to `turn-1`'s handle (the same thread) and the apply brief holds `Head:` and `Change folder:`;
  - apply guard fails (the fake unassigns the agent before `guard-2-1`) → `PLAN, guard-switch-1, switch-1, confirm-1, phase-implement, guard-2-1`, ended stopped with the guard's reason and no `turn-2`;
  - apply guard finds the pull request merged with the reported head (a hook merges it before `guard-2-1`) → `PLAN, guard-switch-1, switch-1, confirm-1, phase-implement, guard-2-1, settled-2`, ended completed, no `turn-2`;
  - half-done (`switch-1` with `sent: false`) → `PLAN, guard-switch-1, switch-1, guard-switch-2, switch-2, confirm-2, phase-implement, guard-2-1, turn-2`: no `confirm-1`, no apply before `confirm-2` passes (spec "Half-done switch");
  - `ended: false`, idle at the second look → `PLAN, guard-switch-1, switch-1, idle-1-1, idle-sleep-1-1, idle-1-2, confirm-1, phase-implement, guard-2-1, turn-2`;
  - `ended: false`, never idle, `switch-2` confirmed → `PLAN, guard-switch-1, switch-1, idle-1-1, idle-sleep-1-1, …, idle-1-30, idle-sleep-1-30, guard-switch-2, switch-2, confirm-2, phase-implement, guard-2-1, turn-2` (built by a helper; no `idle-1-31`, no `confirm-1`);
  - the switcher op has `timeout '45 minutes'` and the switcher model;
  - three failures (`sent: false` each) → `PLAN, guard-switch-1, switch-1, guard-switch-2, switch-2, guard-switch-3, switch-3`, stopped with exactly `the switch did not succeed: <switch-3's detail>` (and `the switch did not succeed: no detail` when `switch-3`'s `detail` is empty), no `phase-implement`, no apply turn (spec "Switch keeps failing");
  - no `model.switch` at `guard-switch-1` → `PLAN, guard-switch-1`, stopped with the gap, `switch-1` never yielded;
  - `model.implement` effort edited after `confirm-1` (hook before `guard-2-1`) → `PLAN, guard-switch-1, switch-1, confirm-1, phase-implement, guard-2-1, guard-switch-2, switch-2, confirm-2, guard-2-2, turn-2`, `phase-implement` appears once (spec "Settings changed after the confirmation"); `s.cutoff` is the clock's time at `guard-2-1` (from its `reswitch`), not at `guard-2-2`;
  - `switch-1` with `sent: false` and the agent unassigned before `guard-switch-2` → `PLAN, guard-switch-1, switch-1, guard-switch-2`, stopped, no further write;
  - restart before a new turn: driving with `until: 'phase-implement'` gives `PLAN, guard-switch-1, switch-1, confirm-1` and `end: null`; driving again with that journal and `until: 'check-2'` gives the full `PLAN, guard-switch-1, switch-1, confirm-1, phase-implement, guard-2-1, turn-2`, with `phase-implement` and `guard-2-1` run as new ops and `turn-2` only after `guard-2-1`;
  - restart after a board change sends and writes nothing more (spec Guard before every write and turn): drive with `until: 'phase-implement'` to `confirm-1` and keep `fakeGitHub.writes()`; then change the board with a hook (one case unassigns the agent, one changes `conductor` in the readme to another server); drive again with that journal. The run stops at its next owned step, `phase-implement`, whose guard fails: names `PLAN, guard-switch-1, switch-1, confirm-1, phase-implement`, ended stopped, no `guard-2-1` and no `turn-2`, and `fakeGitHub.writes()` equals the list kept before the restart;
  - `check-1` fails with "head moved" (the branch's remote head is not the reported head, as in 4.3): names `PLAN` (ending in `check-1`), the run ends stopped with that reason, and nothing comes after `check-1` (no `guard-switch-1`, no switch, no write).
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/task-run-switch.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): switch the model and give the apply turn`.

### 5.4 Care phase and merge rounds

**Files:** Modify `src/conductor/task-run.mts`; Test `src/conductor/task-run-care.test.mts`.

**Interfaces:**
- Produces: `function* afterImplement(s, done: StepResult & {kind: 'done'})`: `check-<t>` (`checkImplementDone`); `merged` → `settled`, completed with no guard, write or wait; `stop` → stop; `open` → `phase-care` → `careRounds`. `phase-care` is the owned write whose guard can find the issue closed and the pull request merged: its `merged` result goes to `settled` with the pull request from `check-<t>`, completed with no further write; a `detail` number other than that pull request's stops. `function* careRounds(s, pr: PrRef, head: string)`: for `n = 1, 2, …`: prWait `checks-<n>` (`until 'checks'`, `'2 hours'`; skipped when the previous `merged-<n-1>` returned merged or closed) → step `pr-<n>` (`readRound` with `s.cutoff` and the reported head) → merged: `settled`, completed with `issueState`; closed: stop; open with unacknowledged cases: `ask-<q>` "the pull request needs a care turn, which this run does not give" with `go on waiting` / `stop` and the cases as data; `go on waiting` adds their keys to `s.acked`; anything else stops → prWait `merged-<n>` (`until 'merged'`, `'24 hours'`).

- [ ] **Step 1: Write the failing tests.** 5.4 leaves no temporary end, so each case scripts every round it reaches up to a fixed end: a merged standing at its last `merged-<n>` (then `pr-<n+1>`, `settled`, completed), a closed standing, or a `stop` answer; none relies on an unscripted name to end it.
  - "One task from claim to merge" (spec Task run workflow): one test from look to `completed`, every turn `done`, a body with a `Head review:` line for the head and auto-merge on: names `look, claim-facts, claim-assign, claim-status, claim-attempt, claim-phase, claim-branch, guard-1-1, turn-1, run-thread, check-1, guard-switch-1, switch-1, confirm-1, phase-implement, guard-2-1, turn-2, check-2, phase-care, checks-1, pr-1, merged-1, pr-2, settled`; the apply turn uses `turn-1`'s thread handle; the fake's state gains the open closing pull request before `check-2` (a `hooks` entry), so `phase-care` and every later guard run with the branch unlinked; the end is `{outcome:'completed', issueState:'CLOSED', pullRequest}`;
  - closed unmerged at `pr-1` → stopped;
  - a failing required check with exit 0 → `ask-1`, no turn; "go on waiting" → `merged-1`; the same case on the same head in round 2 does not ask again; on a new head it asks `ask-2`;
  - no `Head review:` line: one pause for the reported head;
  - `merged-1` timeout (`null`) → `checks-2, pr-2` (spec: a merged wait that times out starts the next round);
  - an implement `done` naming an already-merged pull request → `check-2, settled`, no `phase-care`, no write after `phase-implement` (spec "Merged before the run read it");
  - a hook merges the pull request and closes the issue after `check-2` → `phase-care` returns `merged`, then `settled`, completed with `check-2`'s pull request; Run phase is not written to `care`;
  - an implement-phase question while auto-merge merges the pull request and the issue closes → the answer turn's `guard-3-1` takes the merged route and ends completed (spec "Merged while a question was open");
  - a checks-wait timeout question is `ask-1` and a later care pause is `ask-2` (spec "Question after a timeout question"). This run-wide question counter test sits here, not in 5.2 as tasks.md 5.2 lists it, because the care pause exists only from 5.4;
  - the cut-off: the fake clock gives `T1` at `guard-2-1` and `T2` at `guard-2-2` (a reswitch); `pr-1` counts a comment made between `T1` and `T2` as new.
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/task-run-care.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass**, then `pnpm run test:unit`.
- [ ] **Step 5: Commit** `feat(project-conductor): wait for the merge in care rounds`.

### 5.5 Engine adapter and definition

**Files:** Create `src/conductor/engine.mts`, `src/conductor/conductor.mts`; Modify `src/conductor/lib/result.mts` (`payloadSchema`); Test `src/conductor/conductor.test.mts`, add to `src/conductor/lib/result.test.mts`.

**Interfaces:**
- Consumes: `taskRun`, `runOwned`, `releaseOnCancel`, `onEndAction`, `ledgerKey`, `decodeLedger`, `taskResultSchema`, `switchResultSchema`, `payloadSchema`, `EngineCtx`, the callers.
- Produces:

```ts
// engine.mts: no top-level use of T3, Effect, Schema or Option.
export function host(): EngineGlobals { return globalThis as unknown as EngineGlobals; }
export function ctx(runId: string): EngineCtx { return { runId, g: host() }; }
/** Exported for its test only: one operation as the matching primitive's effect. */
export function perform(op: Op, ctx: EngineCtx): Generator<unknown, unknown, unknown>;
export function* drive(gen: Generator<Op, RunEnd, unknown>, ctx: EngineCtx): Generator<unknown, RunEnd, unknown> {
  let last: unknown;
  for (;;) {
    const { value, done } = gen.next(last);
    if (done) return value;
    last = yield* perform(value, ctx);   // a table from op name to a function returning an Effect
  }
}
export function promiseStore(entry: any, run: (effect: any) => Promise<any>): LedgerStore; // entry.get / entry.update / entry.delete
// T3 0.1.15: `entry.get` yields an Option; `entry.update`'s callback takes an Option and its result is an Option; `undefined` from the callback deletes.
// `read`: None → null, Some → decodeLedger. `update(f)`: the callback maps None → f(emptyLedger()) and Some(v) → f(decodeLedger(v)), always returning a ledger; the returned Some is unwrapped.
// conductor.mts
export const definition = {
  name: 'project-conductor-task',
  options: () => ({ version: 1, payload: payloadSchema(host().Schema), onEnd }),
  body: () => host().Effect.fn(function* (payload: RunInput, run: { id: string }) { return yield* drive(taskRun(payload, run.id, realDeps()), ctx(run.id)); }),
};
```

  `payloadSchema(S: SchemaApi): unknown` is a function in `result.mts`, next to the 1.4 schemas: a `Struct` of `RunInput`'s six fields (`attempt` and `issue` `Number`, the rest `String`), with a test in `result.test.mts` (on the fake `SchemaApi` of 1.4) that it names those six fields.

  `perform` maps per D2: `name` → `title`, `subject`, `tags`; `step` → `T3.step(name, {returns: Schema.Unknown}, Effect.tryPromise(run))`; `owned` → one `T3.step` whose effect is `Effect.gen` that takes the step's context (`const ctx = yield* Effect.context()`), builds `promiseStore(T3.store.entry(ledgerKey(runId), Schema.Unknown), Effect.runPromiseWith(ctx))` and runs `runOwned` with the op's `record` (or, after a failed probe in 3.6, drives the `StoreOp` generator in that `Effect.gen`); `agent` → `T3.agent.try` with `returns` from the kind's schema, mapped to `AgentOutcome` with `threadId` read from the handle key the 3.6 probe named. An op with `thread` sends only `thread`, the brief, `returns` and `timeout`: never `project`, `model`, `workspace` or `title` together with `thread`; `ask` and `prWait` → the primitive; `wait` → `T3.wait(name, {returns: Schema.Unknown, channel, timeout})`; for all three, `Option` mapped to the value or `null`; `sleep` → `T3.sleep`; `stop` → `T3.stop`. Every primitive's options object is built field by field and omits every undefined key, and the operation's own fields (`op`, `kind`, `name`) are never passed through (no spread of the op). `onEnd(payload, end)` builds the same store bridge (its own `Effect.gen` with `Effect.context()` and `Effect.runPromiseWith(ctx)`), or drives the `StoreOp` generator for the fallback, and runs `onEndAction(end.outcome) === 'delete' ? store.remove() : releaseOnCancel(...)`. `realDeps()`, in `conductor.mts`, builds the three callers, `t3Home(process.env, homedir())`, `templatesDir` = `fileURLToPath(new URL('./templates/', import.meta.url))`.

- [ ] **Step 1: Write the failing test.** `conductor.test.mts`: importing `conductor.mts` touches no global (run with `globalThis.T3` undefined); `definition.name` is `project-conductor-task`; with a fake `globalThis` holding recording `T3`, `Effect`, `Schema`, `Option` stubs, `definition.options()` returns `version: 1` and a function `onEnd`, and `definition.body()` calls `Effect.fn` once; `perform` of an `agent` op with `thread` and `project: undefined` passes `T3.agent.try` an options object with no `project`, `model`, `workspace`, `title`, `op`, `kind` or `name` key; `perform` of a `wait` op calls `T3.wait` with the op's name and an options object whose keys are exactly `returns`, `channel` and `timeout`, with `returns` the stub's `Schema.Unknown` (no `op` or `name` key); restore the globals in `t.after`. No test runs the adapter against the engine (design Risks).
  - `promiseStore` on a recording stub entry whose `get` and `update` use the stub `Option`: `read` of an absent entry is `null`; `update` on an absent entry hands the updater `emptyLedger()` and returns its result; `update` on an existing entry hands it the decoded stored ledger; stored data that is not a ledger makes `read` and `update` throw (when the 3.6 probe showed another shape than an Option, follow what it recorded and say so in the commit body).
- [ ] **Step 2: Run and see it fail.** `unit src/conductor/conductor.test.mts`.
- [ ] **Step 3: Implement** `engine.mts` with one small function per operation and `conductor.mts` as wiring only.
- [ ] **Step 4: Run and see it pass**, then `pnpm run build`, `integ tests/integrations/build/smoke.test.mts` (unchanged) passes.
- [ ] **Step 5: Commit** (the engine bridge and the handle key were probed in 3.6 Step 1; this adapter follows what was recorded there) `feat(project-conductor): map the run's operations to the T3 engine`.

## 6. Install command

### 6.1 Install, check, remove, start

**Files:** Create `src/conductor/lib/install.mts`, `src/conductor/cli.mts`; Test `src/conductor/lib/install.test.mts`, `src/conductor/cli.test.mts`.

**Interfaces:**
- Consumes: `unfinishedRuns`, `claimEntries`, `startRun`, `t3Home` (1.2); `rereadIssue`, `readBoard`, `readRepo` (3.1); `runKey` (1.3).
- Produces:

```ts
// conductor.types.mts
export interface InstallSource { modulesDir: string; templatesDir: string }   // assets/conductor, skills/project-conductor/templates
// install.mts
export function workflowsDir(env: NodeJS.ProcessEnv, home: string): string;  // T3CODE_WORKFLOWS or <T3 home>/workflows; throws when T3CODE_WORKFLOWS names one definition file (ends in .ts, .mts, .js or .mjs)
const ENTRY_SPECIFIER = "'./project-conductor/conductor.mjs'";   // quotes inside the value: no quote follows `from` in the source
export const ENTRY = `// Installed by project-conductor. Do not edit.\nimport { definition } from ${ENTRY_SPECIFIER};\nexport default T3.workflow(definition.name, definition.options(), definition.body());\n`;
export interface InstallFs { writeFile(path: string, data: string): Promise<void>; rename(from: string, to: string): Promise<void>; mkdir(path: string, opts: { recursive: true }): Promise<unknown>; rm(path: string, opts: { force: true; recursive?: boolean }): Promise<void> }  // in conductor.types.mts
export function install(dir: string, src: InstallSource, t3: Caller, fs?: InstallFs): Promise<{ written: string[]; removed: string[] }>;  // fs defaults to node:fs/promises
export function check(dir: string, src: InstallSource): Promise<{ missing: string[]; differing: string[]; extra: string[] }>;
export function remove(dir: string, t3: Caller): Promise<void>;
export function refusal(t3: Caller): Promise<string | null>;   // unfinished runs, then claim entries, each named
export function startPayload(gh: Caller, board: string, issueRef: string, project: string): Promise<{ input: RunInput; key: string } | { refused: string }>;
// cli.mts
export async function main(argv: string[], deps: { gh: Caller; t3: Caller; env: NodeJS.ProcessEnv; home: string; source: InstallSource; out: (s: string) => void; err: (s: string) => void }): Promise<number>;
const isScript = (() => { try { return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; } catch { return false; } })();  // the isScript form of src/hooked-rules/cli.mts, with its try/catch
if (isScript) process.exitCode = await main(process.argv.slice(2), realCliDeps());
```

  `ENTRY` renders to the three lines `// Installed by project-conductor. Do not edit.`, `import { definition } from './project-conductor/conductor.mjs';` and `export default T3.workflow(definition.name, definition.options(), definition.body());`, each ending in `\n`. Its source was checked against the build's `SPECIFIER` regex: the source lines give no match (after `from` comes `$`, and the specifier string has no `from` or `import` before it), while the rendered text gives `./project-conductor/conductor.mjs`. Do not write the rendered line in a comment or a plain string (Conventions).

  `realCliDeps()`, in `cli.mts`, builds `main`'s deps: `commandCaller('gh', …)` and `commandCaller('t3', …)`, `process.env`, `homedir()`, `source`, and `out`/`err` writing a line to stdout and stderr. `source` is added to the deps (so tests pass a temporary folder) and `realCliDeps()` resolves it from `import.meta.url` of the built `cli.mjs` in `skills/project-conductor/assets/conductor/`: `modulesDir` = `fileURLToPath(new URL('./', import.meta.url))`, `templatesDir` = `fileURLToPath(new URL('../../templates/', import.meta.url))` (`skills/project-conductor/templates/`).

  On a re-install, install first removes the old entry (so the server never loads the old entry against half-copied modules), then proceeds as below. Install copies every module of `modulesDir` except `cli.mjs` into `<dir>/project-conductor/` (keeping `lib/`), copies the templates into `<dir>/project-conductor/templates/`, writes `<dir>/project-conductor/install.json` `{files: {<relative path>: <sha256>}}`, removes files the old record lists that the new set does not hold, and writes the entry `<dir>/project-conductor.mjs` last, to the dot-file `<dir>/.project-conductor.mjs.tmp` (the loader ignores dot-files) renamed into place: the server loads the entry as soon as it appears, so every module it imports must already be there when it does. `startPayload` parses `owner/name#n`, reads the repository's canonical name, rereads the item, requires Status Ready (else `refused` with the reason), and builds `{board, repo: <canonical>, issue, attempt: 1, ready: <status.updatedAt>, project}` and `runKey`. The commands: `install [--dir <d>]`, `check [--dir <d>]`, `remove [--dir <d>]`, `start --board <url> --issue <owner/name#n> --project <folder>`; after an install over an older one, `install` prints "If a run does not use the new code, restart the T3 server." (after the 3.6 probe, set this line and design D11 to what the probe showed)

- [ ] **Step 1: Write the failing tests** on a temporary folder (`tempDir`) and a fake `t3`:
  - `ENTRY` is exactly the rendered three-line text above (compared as a literal string in the test, which is not shipped), and its second line is `import { definition } from './project-conductor/conductor.mjs';`; install writes the entry with exactly `ENTRY`, the modules, the templates and the record; the installed entry imports `definition` and calls `definition.options()` and `definition.body()`;
  - the entry is the last file written: install takes the optional `fs: InstallFs` (default `node:fs/promises`), the test records the order of written paths, and `project-conductor.mjs` comes after every module, template and `install.json`, written as `.project-conductor.mjs.tmp` renamed into place;
  - with an entry already installed, the first recorded `fs` call is the `rm` of `<dir>/project-conductor.mjs`, and the entry is still the last file written;
  - a second install whose source no longer holds `lib/old.mjs` removes it (spec "Newer version drops a file");
  - `check` reports a missing module, an edited installed template as differing (spec "Edited installed template") and an extra file;
  - install and remove refuse while `unfinishedRuns` lists a run, and while `claimEntries` lists `project-conductor/claim/r1`, naming that entry (spec "Cleanup still pending"); nothing is written then;
  - `remove` takes away the entry, the folder and the record;
  - `startPayload` for `O/R#7` with GitHub naming `o/r` builds key `o/r#7 attempt 1 ready <stamp>` and `repo: 'o/r'` (spec "Name typed in another case"); an item in Backlog is refused with "not Ready: Status is Backlog";
  - `main(['install', '--dir', <temp>])` with `deps.source` on a temporary source folder copies that folder's modules and templates;
  - `main(['start', …])` calls `t3 workflow start project-conductor-task --input <json> --key <key>` and passes `startRun`'s raw text to `out` unchanged; `main(['bogus'])` returns 2 with a usage line;
  - `main(['check','--dir',<empty temp>])` returns 1 and prints each missing file; after a clean install `main(['check','--dir',<temp>])` returns 0 and prints nothing missing;
  - `workflowsDir(env, home)`: `T3CODE_WORKFLOWS` set → that folder; only `T3CODE_HOME` set → `<T3CODE_HOME>/workflows`; neither → `<home>/.t3/workflows` (spec Install command); `T3CODE_WORKFLOWS=/w/one.mjs` → throws naming the variable;
  - `main(['install','--dir',<temp>])` prints the number of files written (`installed <n> files`), so an empty run is visible;
  - importing `cli.mts` runs nothing (no `t3` or `gh` call is made on import).
- [ ] **Step 2: Run and see them fail.** `unit src/conductor/lib/install.test.mts` and `unit src/conductor/cli.test.mts`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run and see them pass.**
- [ ] **Step 5: Commit** `feat(project-conductor): install, check, remove and start the workflow`.

### 6.2 Build and commit the output

- [ ] **Step 1:** `pnpm run build`; `git status` shows no change, since each earlier step committed its built files with its source (any file it lists lies only under `skills/project-conductor/assets/conductor/`). `git ls-files skills/project-conductor/assets/conductor/` lists `conductor.mjs`, `engine.mjs`, `task-run.mjs`, `cli.mjs` and `lib/*.mjs`, and no `.test.` or `.types.` file.
- [ ] **Step 2:** `pnpm run build:check` prints `build: up to date`.
- [ ] **Step 3:** `integ tests/integrations/build/smoke.test.mts` passes unchanged. `tests/integrations/build/no-tests-shipped.test.mts` does not cover this tool: its roots are the five `agent-harness-*` skills' `assets/` and `.agents/harness/`, not `project-conductor`. The build's own check covers it: `buildable` in `scripts/build.mts` never emits a `*.test.mts` or `*.types.mts`, and Step 1's `git ls-files` check confirms the output.
- [ ] **Step 4:** `node skills/project-conductor/assets/conductor/cli.mjs check --dir "$(mktemp -d)"` reports every file missing and exits non-zero (the built CLI runs as a script).
- [ ] **Step 5: Commit** `build(project-conductor): build the conductor tool`, only when Step 1 left a change to commit; otherwise tick it as not needed.
- [ ] **Step 6: AGENTS.md (owner's choice).** Add one sentence to the Node code section of `AGENTS.md`: `src/conductor/` is not a harness tool; it has no `tool.json`, gets no version bump and no `harness:update`, and is installed into T3 by `node skills/project-conductor/assets/conductor/cli.mjs install`. Commit `docs: say the conductor tool has no tool.json`.

## 7. task-run and the stop hook

### 7.1 Stop hook accepts the step hand-offs

**Files:** Modify `src/hooked-rules/lib/run-mark.mts`, `src/hooked-rules/lib/run-mark.types.mts`, `skills/agent-harness-hooked-rules/SKILL.md` (the Validity bullet), `src/hooked-rules/tool.json`; Test: add to `src/hooked-rules/lib/run-mark.test.mts` and `src/hooked-rules/conductor-stop.test.mts`, reusing their module-local helpers (new tests only; the existing tests in them are not changed, which the owner's rule allows; list it in `task-report.md`).

- [ ] **Step 1: Write the failing tests.** In `run-mark.test.mts` add `test('each step- handoff parses', …)` over `['step-done','step-question','step-waiting','step-stopped']` with a mark that also holds `run: '8a0d'` and no `conductorThread` (spec "Workflow step handed off"). In `conductor-stop.test.mts` add a test, modelled on the existing loop at line 188, that a mark with `handoff: 'step-waiting'` does not block the turn end and writes no record (spec "Handed off").
- [ ] **Step 2: Run and see them fail.** `unit src/hooked-rules/lib/run-mark.test.mts` and `unit src/hooked-rules/conductor-stop.test.mts`.
- [ ] **Step 3: Implement.** `Handoff` gains the four literals; `HANDOFFS` gains the four strings; the doc comment of `readRunMarkWithId` lists them. The SKILL.md Validity bullet lists `step-done`, `step-question`, `step-waiting` or `step-stopped` after `item-closed`.
- [ ] **Step 4: Run and see them pass**, then the existing hooked-rules tests unchanged: `unit src/hooked-rules/**/*.test.mts` via `pnpm run test:unit`, and `integ tests/integrations/hooked-rules/delivery.test.mts`.
- [ ] **Step 5: Bump and refresh.** `src/hooked-rules/tool.json` `version` `0.12.0` → `0.13.0`; `pnpm run harness:update`; `git status` shows the rebuilt `skills/agent-harness-hooked-rules/assets/` and `.agents/harness/` copies. Change the five `0.12.0` occurrences in `tests/integrations/hooked-rules/cli.test.mts` (three asserts, the stderr regex on line 152, written `0\.12\.0`, so a literal search finds four, and the test title) to `0.13.0`, and nothing else in that file; run `integ tests/integrations/hooked-rules/cli.test.mts`. List this edit in `task-report.md` under deviations, and in the report to the owner before the pull request (8.6), since #187 says existing tests pass unchanged.
- [ ] **Step 6: Commit** `feat(hooked-rules): accept the workflow step hand-offs`.

### 7.2 The workflow path in task-run

**Files:** Create `skills/task-run/references/workflow-run.md`; Modify `skills/task-run/SKILL.md`, `skills/task-run/references/run-mark.md`, `ask-owner-github.md`, `follow-up-github.md`. Checked by 7.3.

- [ ] **Step 1: `workflow-run.md`.** Sections, each stating the rule of the matching spec requirement of `specs/task-run-thread/spec.md`:
  - **When this applies:** field lines with `Run:` and no `Conductor thread:`; after the mark, `run` in the mark; a mark with `conductorThread` (also after compaction) is a run of the conductor thread and routes as today; "a conductor run" elsewhere still means the mark exists.
  - **What it replaces:** the list of replaced requirements and the general rule, and what still holds (design approval, Park returning `question` with `parked`, the fix count and bound returning `question`, required-check rules, archived-change handling).
  - **Start:** accepted by its `Run:` line and the host showing it as the run's (role `system`); branch check, then the worktree check, then the mark with `run` (command in `run-mark.md`); a failed check writes no mark and returns `stopped`. The apply instruction rewrites the mark with the same `run=` command and phase `implement` (never the `conductorThread` write command).
  - **Every agent step ends with one result:** the four kinds with their JSON; the engine's two correction prompts, "Your turn ended without an accepted result… call `t3_submit_output` now" for a missing result and "The result you submitted does not fit: <reason>… call `t3_submit_output` again with a corrected result" for a rejected one, carry no `Run:` line and belong to the run: record the hand-off and submit the result, with no other work; record `step-<kind>` first when a mark exists; the signal-only turn and the fresh-session reply return none and record nothing; a blocked turn end is answered by recording the hand-off and giving the result when none was given this turn.
  - **No report and no watch:** no phase report, care report, care entry or `watch_pull_request`; `waiting` for background work, then only the signal command `t3 workflow signal --workflow project-conductor-task --channel <channel> '<json>'` from the result rules; `waiting` for `checks`; implement ends `done` when ready and auto-merge is armed or cannot be.
  - **Questions:** return `question` (with `parked`), record `step-question` and the `question` text, the brainstorm record as Ask the owner says; no comment, no label; the decision policy's issue copy and `blocked` are left to the run (task 2); the answer message is matched by `Run:` and `Launch key:` before anything is changed; every message that starts work then resets `handoff` and `question` to null before the work; after a takeover, record and return `stopped` `taken over`, no further work.
  - **Plain stops:** returned as `stopped`, with `step-stopped` when a mark exists.
  - **Only the run's messages:** a person's message (also the owner's, also quoting a run message) gets one reply pointing to the board thread or the Workflows page and no result; the fresh-session message is answered `ready` by its `Run:` and `Switch:` lines, whatever its role, with no tool; where the provider shows no role, the `Run:` line against the mark's `run` is the check, and the pull request records that limit.
  - **One pull request and follow-ups:** as the two conductor-run rules, with a failed follow-up write returning `stopped` and no pull request.
- [ ] **Step 2: `SKILL.md`, within 85 lines.** Change the existing `Conductor thread` row in place to: ``| `Conductor thread` or `Run` | yes | yes | The id of the conductor thread; an instruction with `Run: <run id>` instead is a workflow run: follow [workflow-run.md](references/workflow-run.md). |``. Add `step-` hand-offs to the existing Run mark paragraph's sentence ("… or a `step-` hand-off in a workflow run"). Check `wc -l skills/task-run/SKILL.md` ≤ 85 and that the `test -f … conductor-run.json` fence is unchanged.
- [ ] **Step 3: `run-mark.md`.** The `launchKey, attempt, conductorThread` bullet adds "in a workflow run `run`, the `Run:` value, in place of `conductorThread`"; the `handoff` bullet adds the four `step-` values; the `question` bullet adds "or the question's short text with `step-question` in a workflow run"; the existing record command's value list becomes `<plan-reported|pr-armed|item-closed|step-done|step-waiting|step-stopped>`. Add three new command fences, placed after the existing fences (after the review-refresh fence), each starting with a first token no other fence in the file starts with, so `fenceStartingWith` finds it: the workflow write command, starting `run='<Run>';` (then the existing `mark=…` and `jq` with `--arg run "$run"` and `run: $run` in place of `conductorThread`; in this new fence the attempt is read with `(($key | match("attempt ([0-9]+)$").captures[0].string | tonumber) // error("launch key has no attempt"))`, not with the existing fence's named capture, whose `(?<n>` the test helper `tests/support/doc-fence.mts` reads as an unfilled placeholder; the existing fence stays as it is); the `step-question` command, starting `asked='<Question>';`, setting `handoff` to `step-question` and `question` to `$asked` together, with the sentence beside it that `ask-owner-github.md` has for quoting: write each `'` in the question as `'\''`; and the reset command, starting `reset=null;`, setting both to `null`.
- [ ] **Step 4: One line each.** At the top of `ask-owner-github.md`: "In a workflow run (an instruction with a `Run:` line), ask by [workflow-run.md](workflow-run.md) instead: return `question`; post no comment and add no label." At the top of `follow-up-github.md`: "In a workflow run, [workflow-run.md](workflow-run.md) holds: a failed write here returns `stopped`, and no pull request is opened."
- [ ] **Step 5: Check.** `integ tests/integrations/hooked-rules/delivery.test.mts` and `pnpm run test:integration` pass unchanged; `node scripts/skills.mts validate` passes.
- [ ] **Step 6: Commit** `docs(task-run): add the workflow run path`.

### 7.3 Tests of the skill texts

**Files:** Create `tests/integrations/task-run/workflow-run.test.mts`, in the style of `care-auto-merge.test.mts` (read the files, `between`, `assertOrder`, `assert.ok(text.includes(…))`); the `run-mark.md` fences are taken with `fenceStartingWith` and run with `runFence` from `tests/support/doc-fence.mts`, with a `prepare` that runs `git init` in the temp folder (the fences call `git rev-parse --git-dir`), as `prepareRepo` in `tests/integrations/project-conductor/refresh.test.mts` does, and every placeholder filled: `<Issue>`, `<Launch key>`, `<plan|implement>`, `<Run>`, `<Review model>`, `<Review rounds>` and `<Question>`; for the `step-question` and reset fences, `prepare` also writes an existing mark, as `prepareRepo(dir, mark)` does.

- [ ] **Step 1: Write the tests.** They pass against 7.2's texts. To see them fail first, run the file once after `git checkout HEAD~1 -- skills/task-run` (7.2's commit is `HEAD`) and `mv skills/task-run/references/workflow-run.md "$(mktemp -d)/"` (a checkout of `HEAD~1` does not remove a file `HEAD~1` lacks), then restore with `git checkout HEAD -- skills/task-run` (which also brings `workflow-run.md` back); `git status` must then show only the new test file. Expected in that run: every test fails, since each reads `workflow-run.md` or a line 7.2 added to `SKILL.md` or `run-mark.md`; a test that passes there is checked against 7.2's diff, and the commit body names it and the unchanged text it reads. The tests:
  - `SKILL.md` names `references/workflow-run.md` for a `Run:` line and stays ≤ 85 lines;
  - `workflow-run.md` lists every replaced requirement by name and the general replacement rule;
  - one result per step: the four JSON shapes, `t3_submit_output`, the hand-off before the result;
  - no watch, no report: `watch_pull_request` appears only in a "call no" sentence; "phase report" only as not sent;
  - no work on a person's message: the board thread / Workflows page reply and no result;
  - the first message accepted by `Run:` and role `system`, before the mark exists; the fresh-session message answered `ready` with no tool, by its `Run:` and `Switch:` lines;
  - the signal-only turn returns no result and records nothing, and names `t3 workflow signal --workflow project-conductor-task --channel`;
  - the hand-off reset on answer, continue and apply messages, before work, and after the `Run:` and `Launch key:` match (`assertOrder`, in `workflow-run.md` and in the `answer.md` template);
  - a takeover returns `{"kind":"stopped","reason":"taken over"}`;
  - the `step-question` fence, run with `runFence` on a question holding `'` written as `'\''`, records the question unchanged;
  - a reconcile stop in a workflow run posts nothing and returns `question` with `step-question`, not `waiting`;
  - a blocked turn end answered by recording the hand-off and giving the result;
  - both engine correction prompts (missing result and rejected result) named and answered by recording the hand-off and submitting the result, with no other work, although they have no `Run:` line;
  - plain stops (before the mark, failed worktree check, failed follow-up write) return `stopped`; a failed branch check writes no mark;
  - the fix bound and park return `question` (park with `parked`);
  - one pull request reused; the follow-up created and verified before the pull request; a failed follow-up write returns `stopped`;
  - a mark with `conductorThread` after compaction routes as a run of the conductor thread;
  - `run-mark.md`'s workflow write command (`fenceStartingWith(text, "run='<Run>';")`), filled and run through `jq` in a temp folder, writes `run` `8a0d`, `launchKey` `o/r#7 attempt 1`, `phase` `plan`, `handoff` null and no `conductorThread` (spec "Workflow start writes the mark"); its `step-question` command (`fenceStartingWith(text, "asked='<Question>';")`) sets `handoff` and `question`; its reset command (`fenceStartingWith(text, 'reset=null;')`) sets both to `null`; the same `run='<Run>';` fence filled with `implement` writes `run` `8a0d`, `phase` `implement`, `handoff` null and no `conductorThread`; `workflow-run.md` says the apply instruction rewrites the mark with that command; each of the three tokens starts exactly one fence of `run-mark.md`, and the three fences come after the existing ones.
- [ ] **Step 2: Run.** `integ tests/integrations/task-run/workflow-run.test.mts` passes; `integ tests/integrations/task-run/care-auto-merge.test.mts` passes unchanged.
- [ ] **Step 3: Commit** `test(task-run): check the workflow run path`.

## 8. Real run

These are procedures on the scratch board https://github.com/users/raidenyn-shadow/projects/6 and repository `raidenyn-shadow/conductor-workflow-scratch`. Every finding goes into `openspec/changes/run-task-as-workflow/real-run.md` as it happens.

This section is a procedure on a live system, written before anything ran; the steps say what is expected, not what is certain. One rule covers every case a step does not name: when T3, a provider or GitHub behaves differently from what a step expects, record what happened in `real-run.md`, make no write the step did not name, and go on only when the step's goal is still reached; otherwise stop and ask the owner in this thread. Never work around a surprise by touching a board or repository other than the two named above.

Checked on this machine on 2026-12-13, before the plan's last review (check again in 8.1, since the machine can change): `task-run` exists in exactly three places, the global copy `~/.agents/skills/task-run` (linked from `~/.claude/skills/task-run`), the Claude Code plugin `task-run@agentic-development-skills` and OpenCode's cache of the skills URL (`~/.cache/opencode/skills/<hash>/task-run`); the scratch checkout has no `.agents/`, `.claude/` or `.opencode/` folder, so no project skill and no harness yet; its `openspec/config.yaml` says `schema: spec-driven`; OpenCode has Superpowers through its own `plugins` line, which stays; the `openspec-*` skills are global copies linked from `~/.claude/skills/`.

### 8.1 Prepare the scratch board and repository

- [ ] **Step 1: T3 project.** The scratch repository is a T3 project on this server; note its folder (`<folder>`). `git -C <folder> remote get-url origin` names `github.com/raidenyn-shadow/conductor-workflow-scratch`.
- [ ] **Step 2: Fields and settings.** The board has Status (Ready, In progress), Phase, Attempt, Run phase (plan, implement, care) and Run thread. The settings block reads `conductor: server:<cat <T3 home>/userdata/environment-id>`, `model.plan` on `claudeAgent`, `model.implement` on `opencode` with a model that offers at least two efforts, `model.switch` on a cheap model, and `model.review` on a cheap model with `reviewRounds` 1 (owner's choice: bound the review cost; with superspec the run pays planning, apply and head reviews). `resolveCell` only shows that T3 knows the model: start the review CLI once with it (`claude -p` or `opencode run`, one-line prompt) to show it starts and has quota; a reviewer fallback to the session model during the run is recorded in `real-run.md`. Confirm with a node one-liner that `parseSettings` on the saved readme has no gaps and each `resolveCell` resolves. Confirm that neither the server nor the scratch project overrides the default runtime mode (`full-access` today), so unattended turns wait on no approval; record it.
- [ ] **Step 3: Skills and harness on the scratch repository.** `task-run` comes from one global copy for the user account, not from a project skill of the scratch repository and not from any other source (owner's choices: one global copy, no duplicate). First list every place a skill of the run can come from, so no copy is found late: `ls -la ~/.claude/skills ~/.agents/skills ~/.config/opencode/skills <folder>/.claude/skills <folder>/.agents/skills <folder>/.opencode 2>/dev/null`, `claude plugin list`, the `skills` and `plugins` lines of `~/.config/opencode/opencode.jsonc`, and `ls ~/.cache/opencode/skills/*/`. The list must match the facts at the top of this section; a `task-run` anywhere else is reported to the owner before going on. Then, in this order:
  1. **Global copy.** `~/.agents/skills/task-run` (installed by the skills CLI, recorded in `~/.agents/.skill-lock.json`, linked from `~/.claude/skills/task-run`) holds an older released copy. When no live conductor task is mid-run (ask the owner), copy it aside to `~/.agents/task-run.backup-<date>` and replace its contents with this branch's `skills/task-run/`; it keeps the conductor-thread path, so live conductor threads still work. After the pull request merges, and also if it does not, reinstall `task-run` from main with the skills CLI (the backup is only a fallback). Right before 8.2 Step 1 and again at the end of 8.2, `diff -r skills/task-run ~/.agents/skills/task-run` shows no difference.
  2. **Claude Code plugin.** Uninstall `task-run@agentic-development-skills` for good with `claude plugin uninstall task-run@agentic-development-skills`; a new Claude Code session lists only `task-run`, not `task-run:task-run`.
  3. **OpenCode URL source.** First list what OpenCode will read once the URL is gone: `~/.agents/skills/` (whose entries are either served by the URL or linked from `~/.claude/skills/`) and compare each cached skill but `task-run` with its global copy (`task-run` was just replaced in sub-step 1, so compare the cached `task-run` with the backup `~/.agents/task-run.backup-<date>` instead, and record its differences without treating them as a miss) using `diff -r -x .opencode-version -I 'agentic-development-skills-release' -I '^metadata:$' ~/.cache/opencode/skills/<hash>/<name> ~/.agents/skills/<name>`; the expected result is that only `superspec-setup` differs (by 3 lines), which the owner accepted as is; report any other difference to the owner before going on. Then remove the `skills` URL line from `~/.config/opencode/opencode.jsonc` for good (owner's choice). Then run sub-step 4's provider check. When the `opencode` thread reports no `task-run` at all, stop and ask the owner. Only when it still reports a `task-run` path under `~/.cache/opencode/skills/`, restart OpenCode (owner's choice: the agent restarts when needed): find which OpenCode process T3's `opencode` provider uses (`opencode-web.service`, a systemd user unit on port 4096, the separate `opencode serve --service` process, or a server T3 starts itself per session, whose state is under `<T3 home>/userdata/opencode-servers/`), restart it (`systemctl --user restart opencode-web.service` for the unit), record which one and when in `real-run.md`, and run the provider check again. A restart ends live OpenCode sessions on this machine, so tell the owner in this thread before it happens (if this executor itself runs on OpenCode, the restart ends its own turn: hand the restart to the owner instead).
  4. **Provider check.** In a throwaway thread on the scratch project for `claudeAgent` and one for `opencode`, ask each to report the path of the `task-run` `SKILL.md` it loaded and whether it names `references/workflow-run.md`, to list its skills and to run `openspec --version`: each reported path resolves with `readlink -f` to `~/.agents/skills/task-run/SKILL.md` (Claude Code reaches it through the `~/.claude/skills/task-run` link), no path lies under `~/.cache/opencode/skills/`, the file names `references/workflow-run.md`, both list `openspec-ff-change` and `openspec-apply-change`, and print a version. Record both answers; archive the two threads (their titles are not the launch key).
  5. **Harness.** The hook runtime and this branch's `hooked-rules` (7.1) are committed to the scratch `main`, so a worktree from `origin/<branch>` has the stop hook and accepts a `step-` mark: from this worktree run `node skills/agent-harness-hook-runtime/assets/hook-runtime/cli.mjs install --repo <folder>` and `node skills/agent-harness-hooked-rules/assets/hooked-rules/cli.mjs install --repo <folder>`, each followed by its `check`; set `"hooked-rules": {"stops": ["conductor-phase-open"]}` in the scratch `.agents/harness.json` (sub-step 7's onboarding adds `superspec-finalize-pending`; both stay on, as in this repository), copy `.agents/hooked-rules/repo-conductor-run.md` from this repository, run `node .agents/harness/hooked-rules/cli.mjs pointers` there, and commit and push it all to the scratch `main`.
  6. **Stop hook proof.** In a throwaway thread on each provider, briefed "write this mark, end your turn; when the turn end is blocked, quote the block, delete the mark and do nothing else", write a workflow-form mark (`run` a made-up id, `launchKey` `proof#0 attempt 1`, `phase` `plan`, `handoff` null, no `conductorThread`) with the `run=` command of `run-mark.md`; the turn end is blocked; the thread runs with `workspace root`, so afterwards `<folder>/.git/agent-harness/` holds no `conductor-run.json`; archive the thread.
  7. **Superspec on scratch (owner's choice).** The scratch repository uses `schema: spec-driven` today, with no `openspec/schemas/` and no `openspec/decision-policy.md`. Onboard it with the `superspec-setup` skill (schema, `openspec/config.yaml` switched to the superspec schema, decision policy and reminder; it also switches on the `superspec-finalize-pending` stop, which stays on as in this repository). Then rewrite the Process section of the scratch `AGENTS.md`, which today prescribes the old flow (a proposal, one spec, design and tasks; a hand archive; a pull request marked ready), to name the superspec flow: `openspec-ff-change` through the schema's plan step, then `openspec-apply-change`, verify and finalize by the schema (draft pull request, head review, then ready); keep its `src/` test line and "no CI checks". Commit and push both to the scratch `main`, and check that `openspec schemas` there lists the schema. Then repeat sub-step 4 (the provider check, with the `opencode` thread also listing `subagent-driven-development` and the output of `openspec schemas`) and sub-step 6 (the stop-hook proof) on this final setup; the earlier runs of 4 and 6 only gate the steps before 7. When a repeated check misses (a wrong `task-run` path, a missing skill, no schema listed, or a turn end that is not blocked), stop and ask the owner.
- [ ] **Step 4: One Ready task.** Its work is certain to return `waiting` in the plan turn: the task's text tells the thread, during planning and before it writes the plan, to run one slow command in the background (`sleep 120 && echo done`) and wait for it, at a named late point: after every other planning file is written, directly before `plan.md`. The plan turn runs on `claudeAgent`, the only provider that reports a background command's end (`skills/task-run/SKILL.md`); on `opencode` such work runs in the foreground, so a `waiting` there would never be woken. Keyed, trusted, no blocker, untaken. Also add a second keyed, open issue to the board with Status Backlog, for the idle run of 8.3 Step 3.
- [ ] **Step 5: No leftover thread.** `t3 thread list --project <folder> --json` holds no title equal to the run's launch key; archive a spike's thread that does (the list holds active threads only, so an archived one no longer takes the key), and run the list again to see it gone.
- [ ] **Step 6: Install.** T3 Workflows is on (Settings → Labs). `node skills/project-conductor/assets/conductor/cli.mjs install`, then `check` reports nothing; when an older install was replaced and the 3.6 probe showed that a helper change is not picked up without a restart, ask the owner to restart the T3 server (this agent runs on it) and wait for their word; a single `A workflow definitions file was not loaded` line logged during the install itself is transient and not a failure; the server's output (its service journal or stdout; record where it was read in `real-run.md`) shows `Workflows registered` listing `project-conductor-task` after the install and no `A workflow definitions file was not loaded` line for the entry since then (`t3 workflow list` lists runs only, so it shows no load error); 8.2 Step 1's `t3 workflow start` being accepted is the confirmation that the workflow registered.
- [ ] **Step 7:** Record the setup (board, repository, cells, that the `conductor` cell names this server (not the environment id itself: owner's choice), the installed version: this branch's commit sha and workflow version 1) in `real-run.md`.

### 8.2 The run, by hand, to the merged pull request

- [ ] **Step 1:** `node skills/project-conductor/assets/conductor/cli.mjs start --board https://github.com/users/raidenyn-shadow/projects/6 --issue raidenyn-shadow/conductor-workflow-scratch#<n> --project <folder>`; note the run id and key. When the run stops before the claim (at `look`, writing nothing), Status keeps its stamp and the same key would return the finished run: fix the cause, ask the owner to move the task off Ready and back, start again and check that the printed run id is new.
- [ ] **Step 2: Restart (by the owner; owner's choice: the continue turn).** After the first `waiting` plan turn has been signalled, during the first continue turn (given with `thread`, so a retry stays in the same thread), the owner restarts the T3 server and, while it is down, changes the effort of `model.implement` in the settings block to another effort the model offers; `guard-switch-1` then sees the change. Note the time of the restart, the turn and the new effort. A restart during `turn-1` is not tried: it is the known guard gap, reported in 8.6. When the run ends early (stopped, failed or cancelled before a pull request, for any reason), follow Step 8 instead of the remaining steps.
- [ ] **Step 3: Sender, plan turn.** After the restart has resumed and while the plan phase's continue turn (`claudeAgent`) still runs, the owner posts one message into the task thread. Note its time and text.
- [ ] **Step 4: Sender, apply turn.** During the apply turn (`opencode`), the owner posts one message into the task thread. Note its time and text.
- [ ] **Step 5: Hand over.** Right after Step 1, record the board once after the claim (`claim-branch` done), then give the owner Steps 2, 3, 4 and 6 in one message, with "if the run ends before a pull request, stop and tell me" and "if the run pauses with a question before the pull request (for example a review stop in the task thread), note the question and its time, answer it in the Workflows page and tell me afterwards" (the restart ends this executor's own turn, since it runs on the same server), and end the turn. Record each such question and answer in `real-run.md`. On the owner's word that the run has ended, read `t3 workflow show <run> --json` once and record each step's name, start and end time, the task thread id, the switcher thread and its model, that the apply turn (the turn after `phase-implement`) ran in the same thread as `turn-1`, which `task-run` `SKILL.md` path the task thread read in `turn-1` and in the apply turn, and the `waiting` turn and its signal; record the task thread's provider and model after the switch (from `t3 thread show <thread> --json`) and its effort (from the `switch-<k>` step's `readBack` and the `guard-switch-<k>` step's `impl` in `t3 workflow show --json`, since `thread show` reports no model options); record the board once more at the end. If the `waiting` turn's wait does not end within a few minutes of the background command finishing, the owner may wake it by hand with `t3 workflow signal --workflow project-conductor-task --channel <run id>/turn-<t> '{"ok":true}'`; record that it was needed.
- [ ] **Step 6:** With superspec on the scratch repository, finalize writes a `Head review:` line, so no care pause for the head is expected; a pull request body without that line is a finding to record (the thread did not follow the schema's finalize), not only a pause. If `pr-1` still pauses (for example a new head after the head review, or a comment by someone with write access), record the case and its question, and answer "go on waiting" in the Workflows page. The scratch repository cannot arm auto-merge: the owner merges the pull request, or allows the agent to with `gh pr merge`. Record who merged.
- [ ] **Step 7:** The run ends `completed` with the issue's state; record the merged pull request's URL; `t3 workflow store list project-conductor/claim/` is empty.
- [ ] **Step 8: Fallback, only when the run ended early** (the restart, a Sender message, or anything else before a pull request). Record the early end's findings in `real-run.md` (its cause, the step it ended at, its outcome, the board and the ledger left behind); they answer the Restart or Sender question for the action that caused it (8.3). The owner resets the task to Ready (a new Status stamp, so a new run key), after clearing what the first run left (assignee, Attempt, Run phase, Run thread, the branch) and archiving its task thread, whose title is the launch key the new run reuses (8.1 Step 5), so the title is free and T3 removes its worktree; when `git -C <folder> worktree list` still shows its worktree, remove it with `git -C <folder> worktree remove <path>`; then delete the old local branch (`git -C <folder> branch -D <branch>`) and check that `git -C <folder> worktree list` no longer shows it, since a new `turn-1` cannot check out a branch another worktree holds; run Step 1 again, then the remaining steps for the claim-to-merge evidence, leaving out the action that ended the first run (its question is answered from the first run). When the restart was left out, or ended the first run, restart instead during the second run's continue turn or apply turn (a turn given with `thread` is retried in the same thread), with a second effort change, so the recheck half of 8.3 Step 1 is still shown; if that is not possible, report the recheck half "not done" in 8.6. Record both run ids.

### 8.3 The open questions

- [ ] **Step 1: Restart.** From 8.2 Step 2 and the run's record: whether a turn or a side effect repeated, and whether the resumed run rechecked the board: the switch (`guard-switch-1`) and the apply guard use the new effort.
- [ ] **Step 2: Sender.** From 8.2 Steps 3 and 4: for each message whether it steered or was queued, any extra switch attempt it caused, the thread's reaction, whether the provider shows the message role, and any limit; the same text goes to `task-report.md`.
- [ ] **Step 3: Cost.** From the session records, as the RFC measured Wake cost: the whole task's tokens against today's figure, with the reviewer children's tokens (separate `claude -p` / `opencode run` session records) on a separate line; and an idle run started with `t3 workflow start project-conductor-task --input '<hand-built payload>' --key <key>`, where the payload's `ready` is a stamp no earlier run used (`2000-01-01T00:00:00Z`) and `<key>` is built from it with `runKey`, so the engine starts a new run rather than returning a finished one with the same key; check that the printed run id is new, `look` stops it before any write (use an open scratch issue that is not Ready, so the reason is `not Ready`; with a closed issue it stops as closed), and record the stamp, the key and the run id; compare its cost against today's idle wake.
- [ ] **Step 4:** Write the three answers in `real-run.md`.

### 8.4 Checks

- [ ] **Step 1:** `pnpm install --frozen-lockfile`; `pnpm run check` passes.
- [ ] **Step 2:** `node scripts/skills.mts validate` passes; `claude plugin validate .` passes.
- [ ] **Step 3:** Commit `real-run.md` with `docs(project-conductor): record the real run`.

### 8.5 Task report

- [ ] **Step 1:** Write `openspec/changes/run-task-as-workflow/task-report.md`, the pull request body's text outside the orientation section: the line `Closes raidenyn/agentic-development-skills#187`; each acceptance criterion of #187 with its evidence; a placeholder line for the link to `real-run.md`, filled at finalize once the archive folder exists; the contracts (Run key, Step result, Board registration) and the code areas changed; the size against the estimate; assumptions that proved wrong; discovered work as a proposed new task; the guard gaps of brainstorm 7a (a restart between a guard step and its agent step; the engine's retry of a turn that died in a restart); the issue copy and `blocked` left to task 2; any sender limit; deviations (including the `hooked-rules` version pin moved in `tests/integrations/hooked-rules/cli.test.mts`) and effects on later tasks.
- [ ] **Step 2:** Commit `docs(project-conductor): write the task report`.

### 8.6 Report to the owner before the pull request

- [ ] **Step 1:** Tell the owner, in this thread: each existing test changed or removed and why (the owner allowed intended changes); the restart part of the guard criterion marked "not done" with its reason and a proposed split, unless the owner accepts the gap; any other unmet criterion the same way; ask the owner to confirm `real-run.md`.
- [ ] **Step 2:** Record the owner's choice, quoted as the owner's answer, in `task-report.md` and in `brainstorm.md`. On a refusal of a partial pull request, stop.

### 8.7 Follow-up, only for a partial pull request

- [ ] **Step 1:** When the owner agreed to a partial pull request: create and verify the follow-up task as `skills/task-run/references/follow-up-github.md` says, keep every task #187 blocks linked and add the follow-up to each as a blocker, update `task-report.md` with the follow-up and the "moved to" marks; a failed write blocks finalize. When no partial pull request is needed, tick this task as not needed. When no coherent part passes the checks, leave the branch clean, report to the owner, write no receipt and stop.
- [ ] **Step 2:** The pull request is opened by finalize after verify: at finalize step 7 the body file is the archived `task-report.md` followed by the orientation section, and `gh pr view --json closingIssuesReferences` lists #187.

After the last task: write the receipt and verify as the `apply:` block of `openspec/schemas/superspec/schema.yaml` says.
