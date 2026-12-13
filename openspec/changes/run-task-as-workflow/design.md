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
  lib/claim.mts          look before claiming, the claim facts, the owned-write checks, guard
  lib/ledger.mts         the ledger shape, release decision and release resume from recorded steps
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
| `{op: "step", name, run}` | `step(name, {returns: Schema.Unknown}, Effect.tryPromise(run))` | the JSON value `run` resolved to |
| `{op: "owned", name, intent, check, write}` | one `step(name, …)` that reads the run's ledger, runs `check(ledger)`, and, when the check answers `write`, adds `intent` to the ledger and then runs `write()` (D6) | `{action: "write" \| "skip" \| "stop", detail}` |
| `{op: "agent", name, kind: "task" \| "switch", brief, project?, thread?, model?, workspace?, title?, timeout}` | `agent.try(name, {…, returns: kind === "task" ? StepResultSchema : SwitchResultSchema})` | `{outcome, value?, reason?, threadId?}` |
| `{op: "ask", name, title, choices, data}` | `ask(name, …)` | `{choice, reason?, answeredBy?}` or `null` (timeout or withdrawn) |
| `{op: "wait", name, channel, timeout}` | `wait(name, {returns: Schema.Unknown, channel: {workflow, channel}, timeout})` | the signal value or `null` |
| `{op: "prWait", name, project, url, until, timeout}` | `pullRequests.wait(name, {project, url}, {until, timeout})` | the standing or `null` |
| `{op: "sleep", name, duration}` | `sleep(name, duration)` | none |
| `{op: "stop", reason}` | `stop(reason)` | ends the run |

`engine.mts` drives the generator: `for (;;) { const {value, done} = it.next(last); if (done) return value; last = yield* perform(value); }`. Because the generator depends only on its input and earlier results, a replay walks it the same way. All I/O, the clock, the ledger and template reads happen inside `step` and `owned` operations, never in the generator.

A command's outcome is decoded per command (`github.mts` holds one decoder per call): an exit code or output that is a business state (a missing branch, a pull request with failed or pending checks, no required checks) is returned as data; only a transport failure (cannot start, time limit, an unparseable answer, an unexpected exit) throws, so the engine retries the step. A step that reads fine but finds a fact that stops the run returns that fact, and the generator yields `stop`.

The two agent kinds have their own schemas: `StepResultSchema` (D7) for task turns and `SwitchResultSchema` (`{configured: boolean, readBack: unknown, sent: boolean, ended: boolean, detail: string}`) for the switcher. A failed task turn ends the run with `stop`; a failed switcher turn is a failed switch attempt (D8).

Step names are journal keys, unique in the run; every counter lives in the generator, and every repeat of a primitive gets its own number: `look`, `claim-facts`, `claim-assign`, `claim-status`, `claim-attempt`, `claim-phase`, `claim-branch`, `guard-<t>` (before task turn `t`), `turn-<t>` (agent), `run-thread`, `check-<t>`, `guard-switch-<k>`, `switch-<k>` (agent), `idle-<k>-<i>` and `idle-sleep-<k>-<i>`, `confirm-<k>`, `phase-implement`, `phase-care`, `ask-<n>`, `wait-<t>-<r>` (renewal `r` of turn `t`'s wait), `pr-find-<t>-<r>`, `turn-checks-<t>-<r>`, `ended-<t>`, `checks-<n>`, `pr-<n>`, `merged-<n>`, `settled`.

Tests drive `taskRun` with a fake driver that answers each operation from a script and records it, and with a fake GitHub caller and a fake ledger. "Nothing more is sent or written" is asserted on the recorded operations and the fake caller's calls.

### D3. Input, Run key, naming

Payload: `{board, repo, issue, attempt, ready, project}`: the board URL, `owner/name`, the issue number, the attempt (1 here), the ready stamp, and the T3 project folder of the repository.

- Run key `<repo>#<issue> attempt <n> ready <stamp>`; `<stamp>` is the `updatedAt` of the item's Status value read Ready. Launch key `<repo>#<issue> attempt <n>`.
- The run's `subject` is `https://github.com/<repo>/issues/<issue>`, its `tags` hold the board URL, its `title` is the launch key. The task thread's title is the launch key.
- `cli.mts start --board <url> --issue <owner/name#n> --project <folder>` reads the item, builds the key and the payload, and runs `t3 workflow start project-conductor-task --input <json> --key <key>`. Starting it twice prints the same run.

### D4. Board registration and settings

`settings.mts` ports today's parser exactly (marker, fence, `key: value` lines, defaults, gaps) and adds two known keys, `boardThread` (optional, a thread id) and `model.switch` (a cell), and one value format of the existing `conductor` key: it names this server when it equals `server:<id>`, `<id>` being the contents of `<T3 home>/userdata/environment-id`, trimmed; `<T3 home>` is `T3CODE_HOME` or `~/.t3`. A settings gap stops the run before any write. The block is read again in every guard, so a model edited between phases applies to the next phase.

### D5. Models

`models.mts` splits a cell at the first `/` and the last `#` as today, checks the instance name against `^[A-Za-z0-9_-]+$` (anything else is a no-match gap), reads `<T3 home>/caches/<instance>.json`, takes the model whose `slug` equals the model id exactly, and takes the one `select` option of `capabilities.optionDescriptors` whose `options[].id` include the effort (`t3:default` never matches). It returns `{instanceId, model, options: [{id, value}]}` for the engine and `{instanceId, model, options: {[id]: value}}` for the switcher's `t3_thread_configure`. The four gaps keep today's wording (missing, bare, no match, unsupported effort); an unreadable snapshot is a no-match gap that names the file. Command character: `/` for `claudeAgent`, `$` for `opencode`, `/` otherwise.

### D6. Look, claim, guard, release

**Look.** `look` re-reads the issue with today's re-read query (the `IssueFacts` and `RunFields` fragments, the issue's board items, the edit ids), extended to select the Status value's `updatedAt` (`... on ProjectV2ItemFieldSingleSelectValue { name updatedAt }`), and the board's readme and field ids. It checks:
- settings without gaps, and `conductor` names this server;
- the item is on the board, not archived, open and keyed;
- it is an ordinary task: not Outline, not Phase Planning, not a plan item (item runs are task 3);
- no open blocker, and Status is Ready with the payload's ready stamp;
- no overflow;
- not taken, as today: assignee, Run thread, Attempt, Run phase, linked branch, closing pull request;
- trusted, by today's trust rule;
- the repository checks of today's Preflight, Repositories: the default branch exists and the agent has push permission;
- the project folder's `origin` remote names `github.com/<repo>`, case ignored. Only the host and path are compared and kept; the URL itself is never journaled;
- the plan model resolves;
- no thread of the project is titled with the launch key (`t3 thread list --project <folder> --json`). A failed search fails closed.

Any failure returns the reason, and the run ends with `stop`, writing nothing. On success `look` returns the claim facts: item id, issue node id, agent login, default branch, the branch name `<type>/<issue>-<slug>` computed once here, the field and option ids, and the item's values before the claim (assignees, Status with its stamp, Attempt, Run phase, Run thread, linked branches).

**Ledger.** The run's ledger is the store entry `project-conductor/claim/<run id>`: `{facts, intents: string[], release: {steps: string[], stamp?: string}}`. Only this run writes it. `claim-facts` (an `owned` step with intent `facts` and no board write) stores the facts from `look` before any board write, so every later decision, `onEnd`'s included, compares the board with these facts and never recomputes a value from mutable issue data.

**Owned writes.** Every board write of the run is an `owned` step: the claim writes, `run-thread`, `phase-implement` and `phase-care`. Inside its one step it does this, in order:
1. Read the ledger, then the guard on a fresh read (below). A read failure throws before anything is recorded, so a retry starts clean.
2. `check(ledger)` compares the field with its expected before-state and its target:
   - Before-state: answer `write`.
   - Target, with the intent already in the ledger: an earlier attempt of this step wrote it. Answer `skip`.
   - Target without the intent: someone else made it. Answer `stop`, "taken: <field> changed by someone else".
   - Anything else: answer `stop`.
3. On `write`, add the intent to the ledger, then write and read back.

So authorisation is recorded only after a passing guard and immediately before the write. The remaining window, between recording the intent and the write's read-back, is the only one in which another actor's identical change would be taken for the run's own. It is named in Risks.

Transitions, with their before-state and target:

| Step | Field | Before | Target |
|---|---|---|---|
| `claim-assign` | assignees | without the agent | with the agent |
| `claim-status` | Status | Ready, with the facts' stamp | In progress |
| `claim-attempt` | Attempt | empty | `<n>` |
| `claim-phase` | Run phase | empty | plan |
| `claim-branch` | linked branch | none | the facts' branch, from the default branch |
| `run-thread` | Run thread | empty | the plan turn's thread id |
| `phase-implement` | Run phase | plan | implement |
| `phase-care` | Run phase | implement | care |

**Guard.** `guard(expected)` re-reads the item and the readme and checks:
- the facts' item and issue, open and on the board;
- settings without gaps, and the server's name;
- the agent assigned, Status "In progress";
- Attempt, Run phase and Run thread exactly as expected, with Run thread empty before `run-thread`;
- the facts' branch linked.

`guard-<t>` and `guard-switch-<k>` are code steps of their own. They also resolve the models, and `guard-<t>` renders the turn's brief from the templates with the values it has just read (models, command character, review cell and rounds). So the brief always matches the guard that precedes its turn, and no other step comes between the guard and the agent step. An owned step runs the same guard inside itself.

**Release on cancel.** `onEnd` ends on `completed` and `stopped` by deleting the ledger. On `cancelled` it reads the ledger and decides:
- No ledger, or no intent but `facts`: nothing was claimed. Nothing is written, and the ledger is deleted. The task stays Ready with the same stamp, so a new start needs a new stamp. A person sets the task Ready again; the run never resets a task it did not claim.
- Otherwise it re-reads the board and releases only when all of these hold, all read without error:
  - the server's name and the facts' item;
  - every claim field holds either its target, with its intent recorded, or its before-state;
  - Run thread is empty, and no thread of the project is titled with the launch key;
  - for a recorded `branch` intent, the facts' branch has no commit beyond the default branch and no pull request.

  The release is today's six writes in order, limited to fields with a recorded intent, each read back. Status is always set anew: cleared, then set to Ready. Before each release write, its step name is added to `release.steps`. After Ready is read back, the new stamp is stored in `release.stamp`. A re-run of `onEnd` accepts the intermediate states its recorded steps explain: Status empty after `status-clear`, or Ready with `release.stamp`. It goes on from there. Any state its record does not explain keeps the claim, and it writes nothing more. The ledger is deleted only when the release has finished or `onEnd` has decided to keep the claim; a failed `onEnd` leaves it, listed by `t3 workflow store list project-conductor/claim/`.

### D7. Turns and the result loop

**Plan turn.** It is `agent` of kind `task`, with:
- `project`: the folder;
- `workspace`: the claimed branch's worktree;
- `model`: the plan model from `guard-1`;
- `title`: the launch key;
- `timeout`: an upper bound of 12 hours;
- the brief that `guard-1` rendered from `start.md`.

When it returns, `run-thread` first checks the thread with `t3 thread show --json`: its title is the launch key, its branch the claimed branch, and it is not archived. A mismatch stops the run. Then it writes "Run thread" (write 7) as an owned step, before the result is routed, unless the result is `stopped`. In that case nothing more is written, and the thread id stays in the journal and in the run's result.

**Later turns.** Each continues `thread`, with the brief its guard rendered and the same upper bound. Turn `t`'s waits listen on the channel `<run id>/turn-<t>` of workflow `project-conductor-task`. The result rules name that channel, so an agent signals with `t3 workflow signal --workflow project-conductor-task --channel <run id>/turn-<t> '<json>'`. The channel stays the same however often the run renews the wait.

**Result.** `result.mts` validates a value per turn:
- `kind` is one of four;
- `done` needs `phase` equal to the turn's phase, `head` (40 hex) for plan and implement, and `pullRequest` for implement;
- `question` needs `text`, with an optional `parked`;
- `waiting` needs `for`;
- `stopped` needs `reason`.

An agent step that failed, or a value that does not validate, ends the run with `stop` naming it.

Routes. Each route reaches its next turn through a fresh `guard-<t+1>`:

- `question`: `ask-<n>` with the question as data, and the choices `answer` (a reason is required: it is the answer) and `take over`.
  - `answer` gives an answer turn (`answer.md`, next step "go on").
  - `take over` gives a record-only answer turn ("do no further task work"), then `stop` "taken over by the owner".
  - A timeout or a withdrawn question (`null`) ends the run with `stop` "question not answered".
- `waiting` for `checks`:
  1. `pr-find-<t>-<r>` reads the pull request of the claimed branch (`gh pr list --head`). None is a stop.
  2. `turn-checks-<t>-<r>` (`pullRequests.wait` until checks, upper bound 2 hours).
  3. A continue turn.
  4. A timeout asks `ask-<n>` "go on waiting" or "stop". "Go on waiting" renews with `r + 1`; anything else, `null` included, stops.
- Any other `waiting`: `wait-<t>-<r>` on the turn's channel, upper bound 24 hours, then a continue turn (`continue.md`). A timeout asks as above; only the choice "go on waiting" renews (`r + 1`, same channel), and anything else, `null` included, stops. A timeout alone never continues.
- `stopped`: `stop` with the reason. Nothing more is written.
- `done` plan: `check-<t>`, which is today's Advance:
  - Attempt and Run phase plan on the board, and Run thread is this thread;
  - the remote head of the claimed branch equals `head`. A 404 is a stop; another failure throws;
  - exactly one added change folder in `compare/<default>...<head>`.

  Then the switch (D8), `phase-implement`, `guard-<t+1>`, and the apply turn (`apply.md`).
- `done` implement: `check-<t>`:
  - Attempt and Run phase implement;
  - `pullRequest` is from the facts' branch of the issue's repository and closes the issue;
  - open: its head and the branch's remote head equal `head`;
  - closed unmerged: `stop`.

  Then `ended-<t>` journals the clock as the cut-off for new comments, then `phase-care`, then the pull request wait (D9).

  A merged pull request takes a read-only terminal route instead. `check-<t>` reads only the pull request's metadata:
  - the base and head repository are the issue's;
  - the head branch is the facts' branch;
  - `headRefOid` is the reported head;
  - the issue is among `closingIssuesReferences`.

  Then `settled` reads the issue's state, and the run ends. There is no guard, no phase write and no wait, since the branch may be gone and the issue closed.

**Answers and continuations.** An answer turn and a continue turn are task work. Their templates tell the thread to reset the hand-off to `null` before any work (D12).

### D8. Switch

Each switch attempt `k` has the id `<run id> switch <k>`.

1. **`guard-switch-<k>`.** Run phase is `plan` and the claim holds. The step resolves the implement model and renders `switcher.md` and `fresh-session.md`. `fresh-session.md` carries a `Switch: <run id> switch <k>` line beside its `Run:` line.
2. **`switch-<k>`.** A new agent thread of kind `switch`, with:
   - `project`: the folder. It uses the root workspace and changes no file;
   - `model`: the `model.switch` cell;
   - `title`: `<launch key> switch <k>`.

   The switcher does this, in order:
   1. calls `t3_thread_configure` to set the implement `modelSelection` (object form);
   2. calls `t3_thread_configure` again to read it back;
   3. calls `t3_thread_send` with `mode` "queue", `freshContext` true and the rendered message;
   4. calls `t3_thread_wait` until the task thread's turn has ended. One call is bounded, so it calls again until the turn ends, or for 30 minutes in all.

   It returns `{configured, readBack, sent, ended, detail}`. `detail` is at most 500 characters and holds no tool output beyond the model fields.
3. **Idle check.** When `ended` is false but `configured` and `sent` are true, the run checks the thread itself. `idle-<k>-<i>` reads `t3 thread show`, and `idle-sleep-<k>-<i>` sleeps 1 minute, up to 30 times.
4. **`confirm-<k>`.** It reads `t3 thread show <thread> --json --messages 4` and accepts only when all of these hold:
   - `configured`, `sent` and `ended` are true, or the idle check ended idle;
   - the read-back holds the implement provider, model and effort option with its value (array or object form);
   - provider and model in thread show are the implement model's;
   - `activeRunId` is null, and no background task is pending;
   - the newest message is the assistant's and reads `ready` (case and punctuation ignored);
   - the message before it is the fresh-session message with this attempt's exact `Switch:` line.

The guard before the apply turn resolves the implement model again. When provider, model or effort differ from the confirmed ones, the switch runs again for the new model as attempt `k + 1`.

A failed switcher turn, a refusal, a half-done switch, a failed confirmation or a changed model all repeat the switch as attempt `k + 1`, up to 3 switches in all. After that the run stops with "the switch did not succeed: <detail>", and the plan result stays in the journal.

### D9. After the apply turn

The run waits in rounds `n`:

1. **`checks-<n>`.** `pullRequests.wait` until checks, with an upper bound of 2 hours.
2. **`pr-<n>`.** It reads the pull request with `gh pr view`: `state`, `isDraft`, `mergeable`, `headRefOid`, `autoMergeRequest`, body, comments and reviews. It decides on the terminal states first:
   - merged: `settled` reads the issue's state, and the run ends with the issue's state in its result;
   - closed unmerged: `stop`.
3. **Open pull request.** The step also reads:
   - the required checks with `gh pr checks --required --json name,state,bucket`, through its decoder: exit 0 means all passed, exit 1 with JSON means failed checks, exit 8 means pending, and the message for no required checks means none. Any other exit throws;
   - the inline review comments, with `gh api --paginate repos/<repo>/pulls/<n>/comments`;
   - the permission of each new author.

   A comment or review is new when it was created after the cut-off `ended-<t>` journaled.
4. **Care-needed cases.** Each case is keyed by its kind and the head, so a case already acknowledged does not pause again:
   - a failed required check;
   - a conflict (`mergeable` `CONFLICTING`);
   - a new comment, inline comment or review from an account with write access;
   - a draft;
   - a current head, the reported one included, that no `Head review: ` line of the body names;
   - auto-merge on for a head that no `Head review: ` line names;
   - auto-merge off for a head other than the reported one that a `Head review: ` line names.

   Auto-merge off for the reported head is not a case: arming was tried for it.
5. **A case not yet acknowledged.** `ask-<n>` "the pull request needs a care turn, which this run does not give", with the choices `go on waiting` and `stop`. `go on waiting` acknowledges that case; `stop` or `null` stops the run.
6. **Otherwise.** `merged-<n>` waits with `pullRequests.wait` until merged, upper bound 24 hours, and the next round starts.

### D10. Templates and renderer

The fifteen drafts move to `skills/project-conductor/templates/` with these changes: `switcher.md` gains the `t3_thread_wait` call and the `ended` field; `result.md` names the run mark hand-off to record before `t3_submit_output`; `answer.md` says to post no answer comment and change no label, without claiming the run did (task 2 brings the run's post); `answer.md` and `continue.md` open with the reset of the hand-off to `null`; `fresh-session.md` gains a `Switch: {{switchId}}` line; the result rules name the turn's wait channel (`{{waitChannel}}`) and the signal command `t3 workflow signal --workflow project-conductor-task --channel {{waitChannel}} '<json>'` in place of `--run`/`--wait`; nothing else changes the lines `task-run` reads.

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
- asks the owner by returning `question` (with `parked` for a parked task); in this task it posts no question comment and adds no label; on every message that resumes task work (an answer, a continue message, the apply message) it first resets the hand-off to `null`, then records an answer in the change's `brainstorm.md`, and goes on, or does no further task work after a takeover;
- returns a plain stop (before the mark, a failed worktree check, a failed follow-up write) as `stopped`;
- does task work only on a message of its run: a message whose `Run:` line is the mark's `run` and that the host shows as the run's (role `system`); a person's message gets one reply pointing to the board thread or the Workflows page;
- keeps one pull request (reuses an open closing pull request of its branch) and the follow-up order (follow-up created and verified before the pull request, blockers kept).

Every rule for a `Conductor thread:` run stays as written. The changes are additions in `SKILL.md` (a "Workflow run" section and a row in the field table) and in `run-mark.md`, `ask-owner-github.md` and `follow-up-github.md` (a paragraph each for the workflow path).

### D13. Stop hook

`src/hooked-rules/lib/run-mark.mts` accepts `step-done`, `step-question`, `step-waiting` and `step-stopped` as hand-off values; every non-null hand-off already passes the conductor-phase-open predicate, so no other code changes. `hooked-rules`' `tool.json` version is bumped once and `pnpm run harness:update` refreshes the repository's copy.

### D14. What the journal and the ledger hold

Step results, the ledger, `ask` data and the run's result hold only allowlisted values: ids, names, numbers, states, the step result's fields, rendered briefs and short reasons. A thrown error carries the command name, its exit code and at most 300 characters of stderr with anything matching a URL with credentials, a token prefix (`gh[pousr]_`, `github_pat_`) or an `Authorization` line replaced by `[redacted]`. `gh` and `git` use the environment's existing authentication; no step reads, passes or stores a token. The `origin` URL and provider snapshots are read inside a step and only the compared or selected fields leave it.

## Risks / Trade-offs

- [An owned write: another actor's identical change made between the run recording its intent and the write's read-back is taken for the run's own] → the window is one step's write and read-back, after a passing guard; `look` and the guard before it see the field at its before-state; the release still checks every other field and Status.
- [A cancel before the first board write leaves the task Ready with the same stamp, so the same run key] → a person sets the task Ready again; the run never resets a task it did not claim.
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
