## Context

The task is issue #187, the first task of the accepted RFC `openspec/design/archive/2026-12-workflow-conductor/rfc-run-the-conductor-as-t3-workflows.md`, with its layout ADR in the same folder. `brainstorm.md` holds the key decisions; this file says how they are built.

Today a model-driven conductor thread claims a task (`skills/project-conductor/references/run-github.md`, sections Claim, Release, Switch, Models, Instructions) and steers a `task-run` thread with messages. The rules of `openspec/specs/conductor-wake/spec.md` for Start, Repair, Advance and Models stay in force for the old conductor and are taken over here in code for one run.

Facts of the platform this design rests on (T3 0.1.15; RFC appendix and this change's spikes):

- A workflow file in `~/.t3/workflows/` registers with `T3.workflow(name, {version, payload, onEnd, …}, Effect.fn(function* (payload, run) {…}))`. `T3`, `Effect`, `Schema`, `Option` are globals. The body is replayed from the top after every wait or restart; completed primitives return their journaled values.
- `step(name, {returns}, effect)` runs code once and journals the result; a failure pauses the run and retries after 5, 20 and 80 minutes. `agent.try(name, {project | thread, brief, returns, model, workspace, title, timeout})` returns `{outcome: "done", value, thread}` or `{outcome: "failed", reason, thread?}`. `ask`, `wait`, `pullRequests.wait` return an `Option`. `stop(reason)` ends the run as `stopped`. `title`, `subject`, `tags` name the run. `onEnd(payload, {id, outcome, reason})` runs once at the end.
- Checked in this change's spike: an agent step with `workspace: {type: "worktree", baseRef: "origin/<branch>", startFromOrigin: true, branch: "<branch>"}` works on that branch itself; `model: {instanceId, model, options: [{id, value}]}` is taken; `title` stays the thread's title; `subject` and `tags` are recorded. `t3 thread show --json` reports `providerInstanceId`, `model`, `activeRunId`, `pendingBackgroundTasks` and the latest messages with their `role` (`system` for a run's brief, `user` for a person, `assistant`), but no model options.
- `store.entry(key, Schema)` is durable key-value state shared by the server's workflows, usable only inside a `step` or `onEnd`; `entry.update` is an atomic read-modify-write. Checked in this change's spike: a step appended to an entry, the run was cancelled, and its `onEnd` read the entry and deleted it.
- Code steps must start commands asynchronously and with a time limit: a synchronous child that calls back into the server blocks it.
- No command line or workflow call lists T3 projects or provider models; the server keeps a provider snapshot in `<T3 home>/caches/<instance>.json`.

## Goals / Non-Goals

**Goals:**

- One task run workflow, started by hand, that takes a Ready task from claim to a merged pull request with no conductor thread.
- The three contracts Run key, Step result and Board registration, as code with unit tests.
- Every decision of the run, its order included, unit-tested with fakes; no test starts an outside program.
- All fifteen message templates in the skill, with a renderer and an installer.
- A `task-run` path for workflow runs that leaves the old path byte-for-byte in force.

**Non-Goals:**

- The tick, triggers, webhook, board discovery, preflight, slots, Repair and Settle for other runs, reconciling with board edits, stuck threads, restarts (task 2).
- Issue comments, the label `blocked`, board thread notices, the parked list (task 2).
- Care turns, branch update, item runs, refresh (task 3). Here a pull request that needs care pauses the run.
- Onboarding, moving a live board, removing the old conductor (task 4). `skills/project-conductor/SKILL.md`, `run-github.md` and `triggers-github.md` are not changed.

## Decisions

### D1. Layout

```
src/conductor/
  conductor.mts          definition: name, version, payload, onEnd, body adapter wiring; no logic
  task-run.mts           the run's order: a generator of operations
  engine.mts             runs the generator inside Effect.fn, mapping operations to T3 primitives
  cli.mts                install | check | remove | start
  lib/conductor.types.mts  types: operations, step result, board item, settings, T3 globals used
  lib/github.mts         gh caller: async spawn, time limit, {code, stdout, stderr}; injected everywhere
  lib/board.mts          read one issue with its item on the board, the readme and the field ids
  lib/settings.mts       parse the settings block (today's rules) plus the new keys
  lib/models.mts         split a cell, resolve it against the provider snapshot, command character
  lib/run-key.mts        run key, launch key, branch name
  lib/claim.mts          look before claiming, the five claim writes, guard, release
  lib/advance.mts        checks of a done result: attempt, claim, server, remote head, change folder, pull request
  lib/switch.mts         switcher brief inputs, confirmation decision, retry decision
  lib/result.mts         step result schema shape and validation per turn
  lib/messages.mts       template renderer
  lib/pr.mts             care-needed reading of a pull request (checks, conflict, new write-access comments)
  lib/install.mts        install, check, remove on a folder
  lib/server.mts         T3 home, this server's environment id, `t3` calls (thread show, workflow start)
skills/project-conductor/templates/*.md   the fifteen templates
skills/project-conductor/assets/conductor/  build output (generated)
```

The module names follow the ADR; the tick's modules are not created. Every module is plain functions that take the GitHub caller (and, where needed, a `t3` caller and a file reader) as arguments.

### D2. The run as a generator of operations

`taskRun(input, runId)` in `task-run.mts` is a generator. It yields operations and receives their results:

| Operation | Engine call | Result |
|---|---|---|
| `{op: "name", title, subject, tags}` | `title`, `subject`, `tags` | none |
| `{op: "step", name, run, intent?}` | `step(name, {returns: Schema.Unknown}, …)`: with `intent`, first adds it to the run's claim log (`store.entry("project-conductor/claim/<run id>").update`, a set, so a re-run adds nothing twice), then `Effect.tryPromise(() => run({hadIntent}))`, `hadIntent` true when the log already held the intent before this attempt (from the `update`'s previous value) | the JSON value `run` resolved to |
| `{op: "agent", name, brief, project?, thread?, model?, workspace?, title?, timeout}` | `agent.try(name, {…, returns: StepResultSchema})` | `{outcome, value?, reason?, threadId?}` |
| `{op: "ask", name, title, choices, data}` | `ask(name, …)` | `{choice, reason?, answeredBy?}` or `null` |
| `{op: "wait", name, timeout}` | `wait(name, {returns: Schema.Unknown, timeout})` | the signal value or `null` |
| `{op: "prWait", name, project, url, until, timeout}` | `pullRequests.wait(name, {project, url}, {until, timeout})` | the standing or `null` |
| `{op: "stop", reason}` | `stop(reason)` | ends the run |

`engine.mts` drives the generator: `for (;;) { const {value, done} = it.next(last); if (done) return value; last = yield* perform(value); }`. Because the generator depends only on its input and earlier results, a replay walks it the same way. All I/O, the clock and template reads happen inside `step` operations, never in the generator. A `step` whose command fails (non-zero exit, time limit, unreadable answer) throws, so the engine retries it; a step that reads fine but finds a fact that stops the run returns that fact as a value, and the generator yields `stop`.

Step names are journal keys, unique in the run: `look`, `claim-assign`, `claim-status`, `claim-attempt`, `claim-phase`, `claim-branch`, `brief-<turn>`, `guard-<turn>`, `turn-<turn>` (agent), `run-thread`, `check-<turn>`, `switch-<k>` (agent), `confirm-<k>`, `phase-implement`, `phase-care`, `ask-<n>`, `wait-<turn>`, `checks-<n>`, `pr-<n>`, `merged-<n>`, `settled`. Counters live in the generator.

Tests drive `taskRun` with a fake driver that answers each operation from a script and records it, and with a fake GitHub caller. "Nothing more is sent or written" is asserted on the recorded operations and the fake caller's calls.

### D3. Input, Run key, naming

Payload: `{board, repo, issue, attempt, ready, project}`: the board URL, `owner/name`, the issue number, the attempt (1 here), the ready stamp, and the T3 project folder of the repository.

- Run key `<repo>#<issue> attempt <n> ready <stamp>`; `<stamp>` is the `updatedAt` of the item's Status value read Ready. Launch key `<repo>#<issue> attempt <n>`.
- The run's `subject` is `https://github.com/<repo>/issues/<issue>`, its `tags` hold the board URL, its `title` is the launch key. The task thread's title is the launch key.
- `cli.mts start --board <url> --issue <owner/name#n> --project <folder>` reads the item, builds the key and the payload, and runs `t3 workflow start project-conductor-task --input <json> --key <key>`. Starting it twice prints the same run.

### D4. Board registration and settings

`settings.mts` ports today's parser exactly (marker, fence, `key: value` lines, defaults, gaps) and adds three known keys: `boardThread` (optional, a thread id), `model.switch` (a cell). The `conductor` value names this server when it equals `server:<id>`, `<id>` being the contents of `<T3 home>/userdata/environment-id`, trimmed; `<T3 home>` is `T3CODE_HOME` or `~/.t3`. A settings gap stops the run before any write. The block is read again in every guard, so a model edited between phases applies to the next phase.

### D5. Models

`models.mts` splits a cell at the first `/` and the last `#` as today, reads `<T3 home>/caches/<instance>.json`, takes the model whose `slug` equals the model id exactly, and takes the one `select` option of `capabilities.optionDescriptors` whose `options[].id` include the effort (`t3:default` never matches). It returns `{instanceId, model, options: [{id, value}]}` for the engine and `{instanceId, model, options: {[id]: value}}` for the switcher's `t3_thread_configure`. The four gaps keep today's wording (missing, bare, no match, unsupported effort); an unreadable snapshot is a no-match gap that names the file. Command character: `/` for `claudeAgent`, `$` for `opencode`, `/` otherwise.

### D6. Claim, guard, release

`look` re-reads the issue with today's re-read query (the `IssueFacts` and `RunFields` fragments, the issue's board items, the edit ids) and the board's readme and field ids, and checks: settings without gaps; `conductor` names this server; the item is on the board, open, keyed, not Outline, no open blocker, Status Ready with the payload's ready stamp; no overflow; not taken (assignee, Run thread, Attempt, Run phase, linked branch, closing pull request as today); trusted (today's trust rule); the project folder's `origin` remote is `github.com/<repo>`, case ignored; the plan model resolves; no thread is titled with the launch key in the project (`t3 thread list --project <folder> --json`). Any failure returns the reason and the run ends with `stop`, writing nothing.

Writes 1 to 5 of today's Claim are five steps in order, `claim-assign`, `claim-status`, `claim-attempt`, `claim-phase`, `claim-branch` (assign the agent; Status "In progress"; Attempt; Run phase plan; create and link the branch `<type>/<issue>-<slug>` from the default branch). Each step first records its intent (`assign`, `status`, `attempt`, `phase`, `branch`) in the run's claim log, then runs the guard on a fresh read, writes and reads back. A field that already holds its target is skipped only when `hadIntent` is true, that is when an earlier attempt of this step recorded the intent; with no earlier intent the field was changed by someone else after `look`, and the step returns `taken` and the run ends with `stop`. So a step re-run by the engine after a stop between the intent, the write and the read-back finishes its own half-made claim. Its state before each write is the expected state after the writes before it: a field that disagrees with both its target and its pre-claim value fails the guard.

`guard(expected)` (one code step, `guard-<turn>`) re-reads the item and the readme and checks: settings without gaps, the server's name, the item open and on the board, the agent assigned, Status "In progress", Attempt and Run phase as expected, the claimed branch linked, and Run thread as expected once written. It also returns the resolved models and the review cell and rounds for the phase that starts. Every later write step (`run-thread`, `phase-implement`, `phase-care`) runs the same guard inside its own step before writing.

`onEnd` releases only on `cancelled`, and only what the run's claim log proves is its own: it reads the log (`project-conductor/claim/<run id>`) and re-reads the item. Status is checked first: the release goes on only while Status is "In progress" with the `status` intent recorded, or still Ready with the payload's ready stamp; any other Status writes nothing. Each other field with a recorded intent must hold the run's value (agent assigned; Attempt the run's; Run phase `plan`; the claimed branch linked) or its value before the claim (an intent recorded before a write that never happened); a field holding anything else keeps the whole claim. Run thread must be empty and no thread of the project titled with the launch key (today's release decision: a claim whose thread exists is kept; a failed search keeps it too); a branch with its intent recorded must pass the branch checks of today's Release (no commit beyond the default branch, no pull request from the branch), all read without error. Then today's six release writes in order with read-backs, each limited to fields with a recorded intent and skipped when already done, except write 4: Status is always set anew, cleared and then set to Ready, each read back, so the released task shows a new ready stamp (`updatedAt`) and the next run a new key, also when the claim stopped before Status left Ready. Anything else writes nothing, and `onEnd` reports what it kept and why in the server log line of its step. At every outcome, once it has decided (and for `completed` and `stopped` at once), `onEnd` deletes the run's claim log; an `onEnd` that fails leaves it, and `t3 workflow store list project-conductor/claim/` shows it.

### D7. Turns and the result loop

`look` also lists the project's threads (`t3 thread list --project <folder> --json`, which includes a run's hidden threads) and fails closed on an error; a thread titled exactly with the launch key makes the task taken.

The plan turn is `agent` with `project` the folder, `workspace` the claimed branch's worktree, `model` the plan model, `title` the launch key, `timeout` an upper bound of 12 hours, and the brief rendered from `start.md` in `brief-1`. When it returns, `run-thread` writes "Run thread" with the thread id (write 7) before the result is routed, unless the result is `stopped`: then nothing more is written and the thread id stays in the journal and the run's result.

Every later turn continues `thread` with its brief and the same upper bound. Each turn `t` has its wait name `wait-<t>`, written into its result rules.

`result.mts` validates a value per turn: `kind` one of four; `done` needs `phase` equal to the turn's phase, and `head` (40 hex) for plan and implement, and `pullRequest` for implement; `question` needs `text`, with optional `parked`; `waiting` needs `for`; `stopped` needs `reason`. An agent step that failed, or a value that does not validate, ends the run with `stop` naming it.

Routes, each starting with a guard before the next turn:

- `question`: `ask-<n>` with the question as data and the choices `answer` (reason required: the answer) and `take over`. `answer` gives an answer turn (`answer.md`, next step "go on"). `take over` gives a record-only answer turn ("do no further task work"), then `stop` "taken over by the owner".
- `waiting` for `checks`: the pull request is read from the claimed branch (`gh pr list --head`); `pullRequests.wait` until checks; then a continue turn. Any other `waiting`: `wait(wait-<t>)` with an upper bound of 24 hours; a timeout asks the owner whether to go on waiting or stop. Then a continue turn (`continue.md`).
- `stopped`: `stop` with the reason. Nothing more is written.
- `done` plan: `check-<t>` (today's Advance: Attempt and Run phase plan on the board, Run thread is this thread, remote head of the claimed branch equals `head` (a 404 is a stop, another failure throws), exactly one added change folder in `compare/<default>...<head>`), then the switch, `phase-implement`, the apply turn (`apply.md`).
- `done` implement: `check-<t>` (Attempt, Run phase implement; `pullRequest` from the claimed branch of the issue's repository and closing the issue; open: its head and the branch's remote head equal `head`; closed unmerged: `stop`), `phase-care`, then the pull request wait (D9). A merged pull request takes a read-only terminal route instead: `check-<t>` reads only the pull request's metadata (base and head repository the issue's, head branch the claimed branch, `headRefOid` the reported head, the issue among `closingIssuesReferences`), then `settled` reads the issue's state and the run ends; no guard, no phase write and no wait, since the branch may be gone and the issue closed.

### D8. Switch

`switch-<k>` is a new agent thread: `project` the folder (root workspace; it changes no file), `model` the `model.switch` cell, `title` `<launch key> switch <k>`, brief `switcher.md` with the task thread id, the implement `modelSelection` (object form) and the rendered `fresh-session.md`. The switcher calls `t3_thread_configure` (set), `t3_thread_configure` (read back), `t3_thread_send` with `mode` "queue" and `freshContext` true, and `t3_thread_wait` on the task thread until its turn has ended, then returns `{configured, readBack, sent, ended, detail}`.

`confirm-<k>` reads `t3 thread show <thread> --json --messages 4` and accepts when: provider and model are the implement model's; `activeRunId` is null and no background task is pending; the newest message is the assistant's and reads `ready` (case and punctuation ignored), and the message before it is the fresh-session message of this run (its `Run:` id); and the switcher's `readBack` holds the effort option with its value (array or object form). The guard before the apply turn resolves the implement model again; when provider, model or effort differ from the confirmed ones, the switch runs again for the new model. A refusal, a half-done switch, a failed confirmation or a changed model repeats the switch (`k` + 1), up to 3 switches in all; then `stop` "the switch did not succeed: <detail>", the plan result staying in the journal.

### D9. After the apply turn

In rounds `n`: `checks-<n>` (`pullRequests.wait` until checks, upper bound 2 hours), then `pr-<n>` reads the pull request with `gh pr view` (state, `isDraft`, `mergeable`, `headRefOid`, `autoMergeRequest`, body, comments and reviews) and `gh pr checks --required`, and the permission of each new author. Merged: `settled` reads the issue's state and the run ends with the issue's state in its result. Closed unmerged: `stop`. A care-needed case not yet acknowledged: a failed required check; a conflict (`mergeable` `CONFLICTING`); a comment or review from an account with write access created after the implement turn ended; a draft; a current head, the reported one included, that no `Head review: ` line of the body names; auto-merge on for a head no `Head review: ` line names; auto-merge off for a head other than the reported one that a `Head review: ` line names. Auto-merge off for the reported head is not a case: arming was tried for it. Each case is keyed by its kind and the head, so an acknowledged case does not pause again. For such a case: `ask-<n>` "the pull request needs a care turn, which this run does not give" with choices `go on waiting` and `stop`; its answer acknowledges that case. Otherwise `merged-<n>` (`pullRequests.wait` until merged, upper bound 24 hours) and the next round.

### D10. Templates and renderer

The fifteen drafts move to `skills/project-conductor/templates/` with these changes: `switcher.md` gains the `t3_thread_wait` call and the `ended` field; `result.md` names the run mark hand-off to record before `t3_submit_output`; `answer.md` says to post no answer comment and change no label, without claiming the run did (task 2 brings the run's post); nothing else changes the lines `task-run` reads.

`render(template, values)` finds every `{{name}}` in the template, fails when one has no value or a value is not a string, and replaces all of them in one pass over the template, so no value is scanned again. Trusted fragments (the result rules, the restart paragraph, the review sentences) are rendered first and passed in as values; outside text (question, answer, reason, task text) is passed once as the value of a `…Quoted` placeholder, between the template's marker lines.

### D11. Install

`install(dir)` copies the built modules (everything in `assets/conductor/` but `cli.mjs`) and the templates into `<dir>/project-conductor/`, writes the entry `<dir>/project-conductor.mjs`:

```js
// Installed by project-conductor. Do not edit.
import { definition } from './project-conductor/conductor.mjs';
export default T3.workflow(definition.name, definition.options, definition.body);
```

and writes `<dir>/project-conductor/install.json` with the installed files and their SHA-256. A second install removes files the record lists that the new set does not hold. `check(dir)` reports a missing, differing or extra file against the skill's files; `remove(dir)` removes the entry, the folder and the record. `<dir>` defaults to `T3CODE_WORKFLOWS` or `<T3 home>/workflows`.

### D12. `task-run` on the workflow path

An instruction with a `Run:` line, and no `Conductor thread:` line, is a workflow run. Its run mark holds `run` in place of `conductorThread`. On that path the thread:

- ends every agent step with one step result by `t3_submit_output`, after recording the hand-off `step-<kind>` in the mark when a mark exists (a stop before the mark returns `stopped` and writes none); the turn that only signals a finished wait (`t3 workflow signal`) and the reply to the fresh-session message return none and record nothing;
- sends no phase report and no care report, makes no care entry, calls no pull request watch; to wait for checks it returns `waiting` for `checks`;
- asks the owner by returning `question` (with `parked` for a parked task); in this task it posts no question comment and adds no label; on the answer message it resets the hand-off to `null`, records the answer in the change's `brainstorm.md`, and goes on, or does no further task work after a takeover;
- returns a plain stop (before the mark, a failed worktree check, a failed follow-up write) as `stopped`;
- does task work only on a message of its run: a message whose `Run:` line is the mark's `run` and that the host shows as the run's (role `system`); a person's message gets one reply pointing to the board thread or the Workflows page;
- keeps one pull request (reuses an open closing pull request of its branch) and the follow-up order (follow-up created and verified before the pull request, blockers kept).

Every rule for a `Conductor thread:` run stays as written. The changes are additions in `SKILL.md` (a "Workflow run" section and a row in the field table) and in `run-mark.md`, `ask-owner-github.md` and `follow-up-github.md` (a paragraph each for the workflow path).

### D13. Stop hook

`src/hooked-rules/lib/run-mark.mts` accepts `step-done`, `step-question`, `step-waiting` and `step-stopped` as hand-off values; every non-null hand-off already passes the conductor-phase-open predicate, so no other code changes. `hooked-rules`' `tool.json` version is bumped once and `pnpm run harness:update` refreshes the repository's copy.

## Risks / Trade-offs

- [A restart between a guard step and its agent step, or the engine's retry of a turn that died in a restart, gives a turn without a fresh guard] → every new turn the run decides has its own guard and every write guards inside its own step; the real run checks the restart case (open question Restart); the known gap is reported to the owner before any pull request, by the task's "If it does not fit" rule (brainstorm 7a).
- [The provider snapshot in `caches/` can be stale] → the engine refuses an unknown model when the step starts, so a stale match fails the step, which the run reports; the gap wording names the snapshot.
- [A hand-started run takes the project folder on trust] → `look` checks the folder's `origin`; the tick (task 2) will find the folder itself.
- [Run thread is written after the plan turn] → the run's journal holds the thread from the start of the step; the engine is the only launcher; the board shows the thread once the turn returns.
- [No unit test runs the engine adapter] → it is small and straight-line; the real run exercises every operation it maps.
- [Effect `Schema` shapes vary across versions] → the result schema is one `Struct` with a `Literals` kind and optional fields; code validates the per-kind rules.

## Migration Plan

Nothing runs until a person installs the workflow (`node skills/project-conductor/assets/conductor/cli.mjs install`) and a board's settings block names this server. Live boards name the old conductor's thread and are untouched. Rollback: `cli.mjs remove`; a run in progress is cancelled first, which releases only empty work.

## Open Questions

- Restart during an agent step, Sender of a message in a task thread, Cost of one whole task: answered by the real run and recorded in the pull request.
