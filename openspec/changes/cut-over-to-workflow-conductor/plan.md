# Cut Over to the Workflow Conductor Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development
> to implement this plan task-by-task.

**Goal:** Onboarding puts a board on the T3 workflow conductor, boards #5 and #6 move to it one after the other, and the old conductor thread's procedure, specs and tests are gone.

**Architecture:** A new value `conductor: held` makes a board foreign to every conductor while it is prepared. A third workflow, `project-conductor-smoke`, proves the platform parts on this server before a board is activated. Onboarding is rewritten around both; then the boards move by a recorded procedure; only then is the old conductor removed.

**Tech Stack:** Node 26, strict TypeScript with erasable syntax (`src/conductor/`, built to committed `.mjs`), `node:test`, Markdown skills, `gh`, `t3`, OpenSpec with the Superspec schema.

**Spec:** `proposal.md` (lists 1 to 3), `design.md` (D1 to D8) and `specs/` in this folder. `tasks.md` is the checklist: plan task N.x carries out checkbox N.x there; tick it when its steps are done.

## Global Constraints

- Never edit `skills/*/assets/` or `.agents/harness/` by hand: `pnpm run build` writes the first. `src/conductor/` has no `tool.json`: no version bump, no `harness:update`.
- Every commit that changes `src/conductor/` or `templates/` holds the built assets too: run `pnpm run build` first, then `build:check`, `typecheck`, `lint` and `test:unit`.
- Functions stay within Biome's limits: cognitive complexity 15, 80 lines. No suppression, no raised limit.
- Tests never assert on wall-clock time; unit tests start no outside program.
- Run `repo-search -- "<words>"` before any grep for a where/why question, else a hook blocks the whole command.
- No message, record, commit or pull request holds the webhook secret or the token of a hook URL. The agent never runs `cli.mjs secret` or `cli.mjs register-hook`.
- Never cancel a run, delete a `claim/` or `cancel/` entry, or restart the T3 server: those are the owner's.
- Ask the owner right before each move of board #5 and #6. Board #4 and `raidenyn/line-mcp#133` are not touched.
- Conventional Commits; commit messages end with the attribution line of the session.
- Groups run in order 1, 2, 3, 4, 5, 6, 7, 8, 9. Group 7 does not start before both live boards have moved.

## Review Focus

- A board turned to `held` between `register-hook`'s first read and its write: the write goes on, since held is allowed. Turned to another server or a thread id: nothing is written. (1.2)
- `conductor: Held` or `held # note`: not held, so treated as an old thread id, never as free. (1.1)
- The smoke run's store delete fails: the check `store` fails and names the key, no turn starts. (2.2)
- The second smoke turn reports success in words but returns another word, or none: failed. (2.2)
- `smoke` is started while T3 cannot answer reads: three failed reads in a row end the wait with exit 1 and the run id, and nothing is cancelled. (2.4)

## File Structure

| File | Responsibility |
|---|---|
| `src/conductor/lib/settings.mts` | `isHeld`, the changed gap message |
| `src/conductor/lib/hooks.mts`, `lib/triggers.mts`, `lib/status.mts`, `tick.mts` | held board at the hook guard; read-only check; `no (held)`; the new hint |
| `src/conductor/smoke.mts`, `smoke.test.mts` (new) | the smoke run's generator |
| `src/conductor/engine.mts`, `conductor.mts`, `lib/server.mts`, `lib/install.mts`, `lib/result.mts`, `lib/messages.mts` | agent kind, definition, names, cache prefix, schema, templates |
| `src/conductor/cli.mts` | `smoke`, `--read-only` |
| `skills/project-conductor/templates/smoke.md`, `smoke-again.md` (new) | the two briefs |
| `skills/project-conductor/SKILL.md`, `references/onboarding-github.md` | onboarding |
| `tests/integrations/project-conductor/onboarding.test.mts` (new) | checks of the onboarding text |
| `openspec/changes/cut-over-to-workflow-conductor/move-record.md`, `test-map.md` (new) | evidence |

---

## Task 1: Held board and read-only check

**Interfaces produced:**

```ts
// lib/settings.mts
export function isHeld(s: Settings): boolean;                       // s.conductor === 'held'
// lib/triggers.mts
export async function checkTriggers(deps: Deps, store: Store, board: string,
  opts: { repair: boolean; readOnly?: boolean }): Promise<TriggerReport>;
// lib/conductor.types.mts, StatusRead gains
held: boolean;
```

### 1.1 `isHeld`

- [ ] **Step 1:** In `src/conductor/lib/settings.test.mts`, beside the `namesServer` test, add a table test `held only for the exact value`. Each row is a block `conductor: <value>` put through `parseSettings`: `held` → true; `Held`, `held # note`, `thread-1`, `server:env-1` → false; a block without the key → false.
- [ ] **Step 2:** In `wording of each gap`, expect for `missing-conductor`: ``Add `conductor: <conductor id>` to the board readme block, or run the onboarding procedure of project-conductor for this board.``
- [ ] **Step 3:** `node --test src/conductor/lib/settings.test.mts` fails on both. Implement; it passes. The comment on `Settings.conductor` in `lib/conductor.types.mts` becomes "`server:<environment id>`, `held`, or a thread id of an earlier version."

### 1.2 The hook guard

- [ ] **Step 1:** In `lib/hooks.test.mts` add, with the file's `world`, `withSecret` and `register`:
  - `Held board: the hook is registered as for a board that names this server`: `w.state.readme = README.replace('server:env-1', 'held')` → `report.outcome === 'created'` and one hook.
  - `a held board without an item of the repository refuses the registration`: reason matches `/holds no item/`, `w.gh.writes()` is empty.
  - `a held board that names another server before the write: nothing is written`: built like `Board renamed between the read and the hook write`, starting from held.
- [ ] **Step 2:** In `lib/preflight.test.mts` add `a held board is not ours`: `preflight` gives `identity: false` with no further read, and `stillOurs` gives false. In `tick.test.mts` add `Held board: a timer tick starts nothing and writes nothing on it`: a Ready item on a held board, and afterwards `gh.writes()` is empty and no run was started. These pass at once: they pin D1.
- [ ] **Step 3:** The hook tests fail with `does not name this server`. In `freshBoard` (`lib/hooks.mts`) refuse only when the board neither holds this server's identity nor `isHeld(parseSettings(read.readme).settings)`. Change nothing in `preflight.mts`. The refusal text stays; update the comment above `registerHook`.
- [ ] **Step 4:** `node --test src/conductor/lib/hooks.test.mts src/conductor/lib/preflight.test.mts src/conductor/tick.test.mts` passes.

### 1.3 Status

- [ ] **Step 1:** In `lib/status.test.mts` and `cli.test.mts` (`conductorWorld`) expect the line `this server: no (held)` for a held board; a thread id still gives `this server: no`.
- [ ] **Step 2:** `readStatus` sets `held` from `isHeld`; `statusText` prints `yes`, `no (held)` or `no`. The `status()` helper in `lib/status.test.mts` gets `held: false`. Tests pass.

### 1.4 `--read-only`

- [ ] **Step 1:** In `lib/triggers.test.mts`:
  - `Read-only check: the same findings and no store entry`: a right hook and an empty store; `checkTriggers(..., { repair: false, readOnly: true })` equals the normal check's `findings`, and no key starts with `TRIGGERS_PREFIX` after the read-only one. A second case has an entry `{ ownerStep: true, lastCheck }` and proves that it is unchanged.
  - `an outstanding owner step is named`: entry `{ ownerStep: true }`, hooks not readable → the finding's text holds `outstanding owner step`; an unreadable hook without it keeps today's text, a confirmed one stays `confirmed by the owner and not verified`.
- [ ] **Step 2:** In `cli.test.mts`: `status --board B --check-triggers --read-only` prints the check and makes no `workflow store set` or `delete` call; `--read-only --check-triggers --repair` and `--read-only` alone exit 2 with the usage text and call nothing.
- [ ] **Step 3:** Implement. Pass one `record` function down instead of calling `recordTrigger` directly, so `judgeRepoHook` and `repoFinding` hold no second condition: it is `recordTrigger` bound to the store, or a no-op when `readOnly`. `unreadableFinding` takes the trigger entry. Add `'read-only': { type: 'boolean' }` to `OPTIONS` and `[--check-triggers [--repair | --read-only]]` to `USAGE`.
- [ ] **Step 4:** Both test files pass.

### 1.5 The hint

- [ ] **Step 1:** In `tick.test.mts` add to the test that expects `[NOT_LISTED]`: the text matches `/access to a repository of the board's owner/` and does not match `/link/`. Rename that test to `Unlinked board of a third account: the hand tick conducts it and names the missing access`.
- [ ] **Step 2:** `NOT_LISTED` becomes: `Timer and webhook ticks will not find this board until the agent can reach a repository of the board's owner: give its account access to a repository of the board's owner.`
- [ ] **Step 3:** `pnpm run build`, then `pnpm run build:check`, `pnpm run typecheck`, `pnpm run lint` and `pnpm run test:unit` pass. Commit source and assets together: `feat(project-conductor): hold a board and check its triggers read-only`

## Task 2: Smoke run

**Interfaces produced:**

```ts
// lib/conductor.types.mts
export interface SmokeCheck { name: 'settings' | 'store' | 'turn' | 'same thread'; ok: boolean; detail: string }
export interface SmokeResult { ok: boolean; checks: SmokeCheck[] }
// Op 'agent': kind: 'task' | 'switch' | 'keeper' | 'smoke'
// lib/result.mts
export function smokeResultSchema(S: SchemaApi): unknown;           // S.Struct({ word: S.String })
// lib/server.mts
export const SMOKE_WORKFLOW = 'project-conductor-smoke';            // added to WORKFLOWS
// smoke.mts
export const SMOKE_PREFIX = 'project-conductor/smoke/';
export function smoke(payload: { board: string }, runId: string, deps: Deps): Generator<Op, SmokeResult, unknown>;
// conductor.mts
export const smokeDefinition;                                       // third in definitions
// cli.mts
export function smokeKey(board: string, now: Date, nonce: string): string; // smoke/<board>/<ISO time>/<nonce>
```

### 2.1 Agent kind and templates

- [ ] **Step 1:** In `lib/messages.test.mts` add `the second smoke brief does not hold the word`: `templateNames` of `smoke` is `['word']`, and of `smoke-again` is `[]`. `every template file loads…` covers both once they are in `TEMPLATE_NAMES`; give it the value `word`.
- [ ] **Step 2:** In `conductor.test.mts`, beside `a new thread sends project, model, workspace and title; a switch returns the switch schema`, expect `{ word: String }` for an op of kind `smoke`.
- [ ] **Step 3:** Write `skills/project-conductor/templates/smoke.md`:

```markdown
You are the conductor's smoke turn. Load no skill, read no file and change no file.

The word is: {{word}}

A program reads the result of this turn, not a person. End the turn with `t3_submit_output`: `{"word": "<the word above, unchanged>"}`. Load the tool with ToolSearch when it is not loaded.

Do not settle this thread: one more message follows in it.
```

  and `smoke-again.md`:

```markdown
This is the second message of the conductor's smoke turn. Load no skill, read no file and change no file.

Your first message in this thread gave you a word. First settle this thread with `t3_thread_organize` and the action `settle`. Then end the turn with `t3_submit_output`: `{"word": "<that word, unchanged>"}`. Load the tools with ToolSearch when they are not loaded.

When you do not see the word in this thread, return an empty word. Do not guess and do not search for it.
```

- [ ] **Step 4:** Add both names to `TEMPLATE_NAMES`, in alphabetical order, the kind to `Op`, and `smoke: smokeResultSchema` to `RETURNS` in `engine.mts`. Tests pass.

### 2.2 The generator

- [ ] **Step 1:** Write `src/conductor/smoke.test.mts` on `boardWorld()`, `driveScript`, `anyAgent` and `fakeThread`. The world: `README` with a `model.switch` line that resolves in the snapshot fixture, the keeper entry set to a folder the fake `t3` lists, and a held board. Read the world's nonce for the word. One test per row:

| Test | Arrangement | Assertion |
|---|---|---|
| All checks pass | held board, both turns return the word, thread settled | `ok`, four passed checks in order, no key under `SMOKE_PREFIX`, `gh.writes()` empty, the second agent op carries the first one's `thread` and no `model` |
| Switch model does not resolve | unknown model | only `settings`, failed, its detail holds the gap; no agent op |
| No keeper folder | no entry | `settings` failed, detail `no keeper project` |
| Readme cannot be read | `gh` fails | `settings` failed with the reason; the generator does not throw |
| Store value differs, put fails, delete fails | three cases | `store` failed; for the delete the detail holds the key; no agent op |
| Turn times out | `{ outcome: 'failed', reason: 'timeout' }` | `turn` failed, no second agent op |
| First turn returns another word | | `turn` failed, no second agent op |
| Second turn lost the session | second word `''`, then another word | `same thread` failed, not `ok` |
| Thread left unsettled | `settled: false` | `ok`, and the detail of `same thread` names the thread id |
| Settled state cannot be read | `thread show` fails | `ok`, and the detail says so |

- [ ] **Step 2:** Run it: fails, module missing.
- [ ] **Step 3:** Implement `smoke.mts` with one generator per check, each returning its `SmokeCheck` and what the next one needs. A driver stops at the first failed check. Values fixed here:
  - Every outside call is in `attempt`, so a throw is a failed check and never a paused run.
  - The settings check reads the readme with `readBoardHead`, collects `gaps.map(gapMessage)`, resolves `plan`, `implement` and `switch` with `resolveCell`, then calls `keeperFolder`. A missing or unresolved `model.review` is no failure.
  - Narrow the first parameter of `keeperFolder` (`lib/keeper.mts`) to `Pick<TickCtx, 'deps'>`; its callers need no change.
  - The word comes from a recorded step (`attempt('smoke word', async () => deps.nonce())`), so a replay sees the same word.
  - The store key is `${SMOKE_PREFIX}${runId}`, its value `{ word }`. The delete runs also when the value read back differs.
  - Turn 1: `agent({ name: 'smoke turn', kind: 'smoke', project: folder, model: engine, workspace: { type: 'root' }, title: 'Conductor smoke run', timeout: '5 minutes', brief })`. Turn 2: `agent({ name: 'smoke again', kind: 'smoke', thread: first.thread, timeout: '5 minutes', brief })`. A first turn without a `thread` handle fails `turn`.
  - The word is compared after `trim()`. The thread's state is read with `threadShow(...).settled`.
- [ ] **Step 4:** `node --test src/conductor/smoke.test.mts` passes.

### 2.3 Definition and install

- [ ] **Step 1:** Change the tests first: `conductor.test.mts` lists three names, and a new test expects version 1, a payload struct with only `board`, and neither `triggers` nor `onEnd`. `lib/install.test.mts`: `remove deletes this server caches…` gets an entry `project-conductor/smoke/run-9` that goes; a new test `install refuses while a smoke run is unfinished`; the `ENTRY` test's title says "every workflow". A new test in `lib/server.test.mts` expects `WORKFLOWS` to hold the three names.
- [ ] **Step 2:** Implement: `SMOKE_WORKFLOW` in `WORKFLOWS`, `'project-conductor/smoke/'` in `CACHE_PREFIXES`, and `smokeDefinition` with `body: () => host().Effect.fn((payload, run) => drive(smoke(payload, run.id, realDeps()), ctx(run.id)))`, last in `definitions`. The versions 3 and 2 of the other two stay.
- [ ] **Step 3:** The three test files pass.

### 2.4 The command

- [ ] **Step 1:** In `cli.test.mts`, beside the `tick` tests and with their fakes:
  - passing run: one line per check, `<name>: ok` with ` - <detail>` when there is one; exit 0;
  - `Failed check`: `settings: ok`, then `store: failed - <detail>`; exit 1;
  - `Run repeated`: two calls use two different `--key` values, both starting `smoke/`;
  - `Wait runs out`: 15 sleeps, output holds the run id and `has not finished`, no `workflow cancel` call; exit 1;
  - `Not installed`: `workflow start` exits non-zero → stderr holds its message, `cli.mjs install` and `Workflows`; exit 1;
  - a run that ended without a readable result, such as status `cancelled`: its status is printed, exit 1;
  - three failed reads in a row: stderr holds the run id, exit 1;
  - no `--board`: usage, exit 2.
- [ ] **Step 2:** Implement `runSmoke(values, deps)`. Give `waitRun` a third parameter `minutes = RESTART_WAIT_MINUTES` and call it with `SMOKE_WAIT_MINUTES = 15`. Start with `workflow start project-conductor-smoke --input {"board":…} --key … --json`. Send every printed line through `redactHookUrls`. Add `smoke --board <url>` to `USAGE` and `dispatch`. When `dispatch` passes the complexity limit, move its board commands into a lookup table `Record<string, (values, positionals, deps) => Promise<number>>`.
- [ ] **Step 3:** `cli.test.mts` passes.

### 2.5 and 2.6 Stale names and the build

- [ ] **Step 1:** In `lib/messages.test.mts` rename `the question comment keeps the form of ask-owner-github and its text is not rescanned` to `the question comment keeps its form and its text is not rescanned`, and `the restart comments keep the form conductor-wake reads` to `the restart comments keep the form the restart rules read`. In `lib/owner.mts` the comment above `questionComment` says "in the form of conductor-workflow's `Owner question on the issue`".
- [ ] **Step 2:** `pnpm run build`, then `pnpm run build:check`, `pnpm run typecheck`, `pnpm run lint` and `pnpm run test:unit` pass. Commit source, templates and assets: `feat(project-conductor): prove a server with a smoke run`

## Task 3: Onboarding

### 3.1 The test, first

- [ ] **Step 1:** Create `tests/integrations/project-conductor/onboarding.test.mts`. It reads `SKILL.md` from "## Onboard a board" to the next `## ` heading, the sections "Onboarding inputs", "Names this procedure writes" and "Onboarding rules" of the same file, and the whole of `onboarding-github.md`. Tests:
  - `the steps come in the order of the spec`: the `### <n>. <name>` headings are exactly: Preflight; Fields; Repositories of the board; Discovery; Workflow files; Settings block, held; Webhook secret; Smoke run; Hooks; Activation; Skills.
  - `every check of list 1 is there`: a table of proposal.md list 1 rows marked kept or changed, each with one phrase that has to occur in the text.
  - `nothing of the conductor thread is left`: none of `launch line`, `request_secret`, `list_scheduled_tasks by`, `schedule_task`, `t3_thread_update`, `run-github.md`, `triggers-github.md`. `list_scheduled_tasks` itself may occur only where the block names a thread of an earlier version.
  - `the owner runs the secret and the hook commands`: each paragraph that holds `cli.mjs secret` or `cli.mjs register-hook` also says `owner`, and the rules say that the agent runs neither.
  - `every command and option exists`: collect `cli.mjs <command>` and each `--option` after it; every one occurs in the `USAGE` text, read from `src/conductor/cli.mts`. First assert that the collected commands include `check`, `install`, `secret`, `smoke`, `register-hook` and `status`, and that the test above found at least one paragraph for `secret` and one for `register-hook`, so neither passes on an empty set.
  - `the documented parser knows every key`: run the fence that starts with `cat > <work>/settings.jq` with `runFence` on a readme whose block holds all ten keys and `conductor: held` → no `gap` line, and `settings.json` holds `boardThread`, `conductor: "held"` and `model.switch`. A second readme with `modle.plan` prints `gap unknown-key:modle.plan`.
  - `the states without a command are documented`: the text holds `project-conductor-webhook` with `stat -c`, `project-conductor/keeper`, `project-conductor/webhook/origin`, `environment-id`, and headings "Model resolution" and "Discovery".
- [ ] **Step 2:** `node --test tests/integrations/project-conductor/onboarding.test.mts`: every test fails.

### 3.2 The text

- [ ] **Step 1:** Rewrite the onboarding sections of `SKILL.md`. Each step says Survey and Write, as today, and names its board-onboarding requirement. Content per step: design D3's table and bullets, and the requirement's own words. Replace "Run the eight steps". Inputs: the board URL, the dry-run form, the public origin, the keeper folder, the implement and switch models, another board thread. Rules to change: the list of what the procedure manages; the dry run, with no steps that need a conductor thread; "The secret stays the owner's"; "A failed step does not stop the run", whose exceptions now are who conducts the board, the discovery, the workflow files, the smoke run and the activation.
- [ ] **Step 2:** Rewrite `references/onboarding-github.md` to the same steps. Keep the headings Preflight, Markers and Trust. Keep Fields, Keys, Approval rule and the readme write as they are. Remove "Conductor thread", the rename, the secret card, the triggers and the backward scan. Move in, and adapt:
  - from `run-github.md` "Settings block": the parser fence, whose `known` gets `boardThread` and `model.switch` and whose output gets both; add the gap `not-a-token:boardThread`; the table of gaps with the messages of `gapMessage` in `settings.mts`;
  - from `run-github.md` "Models": the resolution, for `plan`, `implement`, `switch` and `review`, against `<T3 home>/caches/<instance>.json` as `resolveCell` does it;
  - from `run-github.md` "Repositories": the repository facts and the T3 project match.
- [ ] **Step 3:** Document the read-only commands, with `<T3 home>` as `${T3CODE_HOME:-$HOME/.t3}`:
  - secret file: `stat -c '%F %u %a' <T3 home>/userdata/secrets/project-conductor-webhook`, right when it prints `regular file <own uid> 600`;
  - keeper and origin: `t3 workflow store list project-conductor/keeper --json` and `t3 workflow store list project-conductor/webhook/origin --json`;
  - environment id: `cat <T3 home>/userdata/environment-id`;
  - discovery: `gh api graphql --paginate` over `viewer.repositories(affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER])` and the viewer's login and organizations. The board is listed when its owner is the viewer, one of those organizations, or the owner of one of those repositories, and the board is not closed (`closed` is read in Preflight);
  - an earlier version's thread: `list_scheduled_tasks` filtered by its thread id, and `t3_thread_read` for a running or queued turn.
- [ ] **Step 4:** The report template gets the sections Created, Changed, Reused, Pending, Could not do (owner step), Smoke run, Hooks, Who conducts the board.

### 3.3 and 3.4 The other references

- [ ] **Step 1:** `board-thread.md`: onboarding may run in the board thread. `workflow-triggers.md`: the Install section names three workflows, "any of the three" and the `smoke/` prefix; a new section on `smoke`; `--read-only` under "Check the triggers"; "names this server, or is held" under "Register the hook".
- [ ] **Step 2:** `git diff --stat` shows no change in `run-github.md` or `triggers-github.md`, and the four old sections of `SKILL.md` have no diff. The tests that read them pass.

### 3.5 First push

- [ ] **Step 1:** `pnpm run build`, `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass. Commit: `feat(project-conductor): onboard a board to the workflow`
- [ ] **Step 2:** Push and open a draft pull request, titled `feat(project-conductor)!: cut over to the workflow conductor`. The body names #190, says in its first lines "Do not merge before boards #5 and #6 have moved", and lists the three parts in review order. Link it to the thread.

## Task 4: Scratch board, forward, back, forward

`move-record.md` gets one section per move. Each entry: time, step number of D6 or D7, what was done, the read that proves it. Old blocks are saved in full. The hook URL's token is written `<redacted>`. Commit the record after every move with `docs(openspec): record the move of <board>`.

- [ ] **4.1 Step 1:** Read and record: `t3 workflow list --json` (unfinished runs), `t3 workflow store list project-conductor/ --json` (keys only), `cli.mjs check`, the readmes of the boards #5 and #6 and of the scratch board, the state of their old threads, `list_scheduled_tasks` for each, and the facts of D7 on the scratch board. Where a fact differs from proposal list 2 or D7, record it, and correct the procedure before a step that depends on it.
- [ ] **4.1 Step 2:** With an unfinished run, such as the pilot run `aad069adb1ddbaa0777e670f9204d6d6`: give the owner its id and its question, say that it blocks the install, and end the turn. Cancel nothing.
- [ ] **4.2 Step 1:** `node skills/project-conductor/assets/conductor/cli.mjs install --project <folder>`, with the folder of `agentic-development-skills` in T3. Ask the owner to restart the T3 server, say that this interrupts running threads, this one included, and end the turn.
- [ ] **4.2 Step 2:** After it: `cli.mjs check` prints nothing and exits 0, and the server lists the three workflows. Record both.
- [ ] **4.3:** Ask for the owner's go for the scratch board. Then prepare it as D7 says, each change recorded with the value to put back: an open milestone with one board item in Backlog; `task-run-scratch` #20, #21, #22 and `task-run-scratch-2` #1 to Backlog; the old thread renamed to `task-run scratch Conductor`.
- [ ] **4.4:** Follow D6 steps 1 to 13 by running the new "Onboard a board" from this branch for the steps it covers. The owner runs `cli.mjs secret` when the file is missing, and `register-hook`. Accepted when the smoke run printed four `ok` lines, the trigger check is recorded, the block names this server, and `cli.mjs tick --board <url>` is recorded.
- [ ] **4.5:** Follow D7 steps 1 to 6. While the board is held, wait for one timer tick and record its run id and the board's entry in its result: only the phase `preflight` and the note that the board does not name this server, no start and no gap. The board's items and the comments of its issues are unchanged. Accepted when one wake of the old conductor passes preflight and its report names no gap but the missing T3 project of `task-run-scratch-2`.
- [ ] **4.6:** Move forward again by D6, with D7's "a draining timer wake makes the timer again": `reconcileMinutes: 2`, the hook disabled, one issue closed after the trigger check of 4.5, and the first timer wake more than 2 minutes after the close; write the hold and delete the triggers while that wake runs. Accepted when step 8 found and deleted a new timer. First confirm that the old thread holds an `## Onboarding:` report within the reach of the documented backward scan; without one the automatic check cannot fire, so go straight to the fixture. After three tries without a new timer, write the fixture `tests/integrations/project-conductor/drained-wake.test.mts`, which runs the documented automatic check for a thread without a timer, and record that it was used.
- [ ] **4.7:** Undo the preparation in this order: take the prepared item off; close or delete the prepared milestone; see that the board counts as ended; then put the four items back to Ready. Reopen the issue closed in 4.6 unless it was made for the test, and delete the old conductor's dead hook on `task-run-scratch`, whose URL ended with its trigger. Commit the record and push.

## Task 5: Board #5

- [ ] **5.1:** Give the owner the old block, the new block, the repositories and the owner steps, and ask two questions: go now, and which T3 thread is the board thread. End the turn. Write nothing before the answer.
- [ ] **5.2:** D6 steps 1 to 13 for `https://github.com/users/raidenyn/projects/5`. Startable Ready items go to Backlog only when a move has to wait for a claim (D6). Between steps 3 and 12 do nothing else.
- [ ] **5.3:** Record the trigger check for each repository with the events `issues` and `pull_request`. `raidenyn/agentic-development-skills` is expected as confirmed by the owner and not verified, `raidenyn/line-mcp` as an owner step.
- [ ] **5.4:** Record the first tick that conducts the board: its run id, and the task it started or that it found nothing to do. Commit the record and push.

## Task 6: Board #6

- [ ] **6.1:** Ask as in 5.1. After the go, and before the hold: #31 to `Backlog`, unassign #190, #190 to `In review`. Record the three reads. Until then no wake of the old conductor may run on this board: it would release #190.
- [ ] **6.2:** D6 steps 1 to 13 for `https://github.com/users/raidenyn/projects/6`.
- [ ] **6.3:** Record the trigger check and the first tick as in 5.3 and 5.4. #31 stays in Backlog.
- [ ] **6.4:** Show the owner both records and ask for confirmation. Commit the record and push.

## Task 7: Remove the old conductor from `project-conductor`

- [ ] **7.1:** Read the blocks of #5 and #6: both hold `conductor: server:ae4a4ef3-e2d1-46d5-ab60-62a3a3412bc3`. With any other value stop here and tell the owner.
- [ ] **7.2 Step 1:** Write `test-map.md` with the columns `Retired test case | Behavior stays? | Proved by (file: test name) | Added here`, one row per `test(` or generated case of the nine files in proposal list 3. Start from D8's table, and open each named unit test to see that it asserts the same behavior.
- [ ] **7.2 Step 2:** For each row that stays and has no proof, write the unit test beside its module, see it pass, and fill the row. When such a test fails, the workflow lacks a rule: fix it test first, `pnpm run build`, and record that the server needs a new install.
- [ ] **7.3 Step 1:** Move the nine files' checks of files that stay: those on `task-run` files to `tests/integrations/task-run/`, those on templates to `lib/messages.test.mts`. Checks of text that group 8 removes retire with a row in the map. `care-auto-merge.test.mts` gets its own path constant in place of `DOC`.
- [ ] **7.3 Step 2:** Delete `references/run-github.md`, `references/triggers-github.md`, the nine test files, and `drained-wake.test.mts` when it exists. Take `DOC` out of `tests/support/doc-fence.mts` and correct its head comment. `pnpm run test:integration` passes.
- [ ] **7.4:** `SKILL.md` keeps: what the skill is for, the board thread, onboarding, the report, installing and checking (links to `workflow-triggers.md`). It loses Run one wake, Check the triggers, Restart a task and Register the webhook. `workflow-triggers.md` and `board-thread.md` lose their sentences on a board that names a conductor thread. The description starts with "Use when", names onboarding, the trigger check, the hook and the owner's commands from a board thread, and has at most 1024 characters. The README row and the marketplace entry follow.
- [ ] **7.5:** `pnpm run check` and `node scripts/skills.mts validate` pass. Commit: `feat(project-conductor)!: remove the conductor thread's procedure`, with a `BREAKING CHANGE:` footer: a board whose block names a conductor thread must be onboarded again.

## Task 8: Remove the conductor thread from `task-run` and the hooked rule

- [ ] **8.1:** Tests first, in `tests/integrations/task-run/workflow-run.test.mts` unless another file owns the subject:
  - `SKILL.md` has at most 85 lines and names `references/workflow-run.md`;
  - it maps "ask in the task's T3 thread" to `question` and "phase report" to `done`, and is the only file of the skill that holds the words "phase report";
  - an instruction without `Run:` starts no work and writes no mark; a mark without `run` is a leftover;
  - waiting on checks is `waiting` for `checks`, and only required checks are waited for;
  - no file of the skill matches `/conductor thread|care report|entry line|watch_pull_request|gh pr checks --watch/i`, except the sentence that forbids a watch, which the test names;
  - every relative link and anchor between the skill's files resolves.

  Change `care-auto-merge`, `park`, `worktree-sync` and the checks moved in 7.3 to the new text. A case goes only when its requirement is under REMOVED in the `task-run-thread` delta. The new tests fail.
- [ ] **8.2:** Rewrite `SKILL.md` to the delta: the instruction's fields with `Run:`, Hand-offs as step results, Ask, Waiting, Review refresh, Stops, and the description of "Skill exists". The `task-run` row of `README.md` and its entry in `.claude-plugin/marketplace.json` follow the new description: no "phase report" and no pull request wake.
- [ ] **8.3:** Rewrite the references as `tasks.md` 8.3 and design D5 say. Shell fences that stay keep their text, so their tests keep running them.
- [ ] **8.4 Step 1:** In `tests/integrations/hooked-rules/delivery.test.mts`, test "this repository's rules load…": the rule body does not hold `pull request T3 watches`; the list `waiting` loses `` `watch_pull_request` `` and `` `gh pr checks --watch --required` `` and gets `` `waiting` `` and `` `checks` ``. The assertions on subagents, polling, the 85 lines and the equal example stay.
- [ ] **8.4 Step 2:** Take the pull request that T3 watches out of `.agents/hooked-rules/repo-conductor-run.md` and, byte for byte the same, out of the example in `skills/agent-harness-hooked-rules/SKILL.md`. No file under `src/hooked-rules/` changes, so no version goes up.
- [ ] **8.5:** Rewrite the Purpose of `openspec/specs/task-run-thread/spec.md`, `board-onboarding/spec.md` and `conductor-tick/spec.md`: a workflow run is the only run, onboarding registers a board on the workflow, and the tick conducts every board. Change no requirement there: the archive does that.
- [ ] **8.6:** `pnpm run check` and `node scripts/skills.mts validate` pass. Commit: `feat(task-run)!: run only as a workflow run`

## Task 9: Proof

- [ ] **9.1:** Run the search of `tasks.md` 9.1 and put its output in `move-record.md` under "Search", each hit beside the allowed reason it has. A hit without one is fixed, not explained.
- [ ] **9.2:** In a new folder of the session's scratchpad, copy the repository without `node_modules` and run `openspec archive cut-over-to-workflow-conductor --yes` there. `openspec/specs/conductor-wake` and `conductor-triggers` are gone, `openspec validate --specs` has 0 failures, and the search over `openspec/specs/` finds only what 9.2 allows. Record the three results. Never run the archive in the worktree before finalize.
- [ ] **9.3:** `pnpm run check`, `node scripts/skills.mts validate` and `claude plugin validate .` pass on the last commit.
- [ ] **9.4:** Rewrite the pull request body: each acceptance criterion of #190 with its evidence, the summary of the three scratch moves and the two live moves, the link to `test-map.md`, what differs from the task (board #4 and `line-mcp#133` left out by the owner, `held`, the smoke run as a third workflow), the effect on board #4, and the owner's open steps, such as removing the old hooks.
- [ ] **9.5:** After the last push and before ready: read both live blocks again, and run `cli.mjs check`. A difference means a later commit changed installed files: list the install and the restart as an owner step.

Then go on as the end of `tasks.md` says: the lifecycle action or the `apply:` block, the receipt, verify, and at finalize the Purpose of `conductor-rules`.
