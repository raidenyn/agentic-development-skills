## Context

`modules/hooked-rules/src/hooked-rules/` holds one installed tool with one handler. Three owners share it: the
rules framework, `execution` (conductor stop, run mark, foreground check, `head-review`) and
`superspec-guards` (finalize stop, writable-child guard). The build adds every module's `rules/*.md` to it.
`modules/planning` and `modules/execution` have no code in common, but their texts name each other: the
conductor's instruction templates start `rfc-breakdown`, `milestone-breakdown` and `task-publishing`,
`task-run` describes their steps, and each of the three has an "In a conductor run" section.

What stays true through the change, so that nothing is lost:

- a turn end gives one block with the parts in stop-name order, and one release;
- the foreground check denies before the child guard, and a gate that denies undoes a recorded start;
- the session is locked before the ledger, and the unlocked read skips both locks for most shell calls;
- a `requires` gate fails closed, everything else fails open.

Constraints are those listed in `brainstorm.md` › Outcome.

## Goals / Non-Goals

**Goals:**

- One engine with a written plug-in contract, and no name of a plug-in, a stop, a proof or Superspec in it.
- Each guard, its rules, its texts and its tests in the module that owns it.
- `planning` and `execution` usable without each other, checked by a test against one contract file.
- Both lists empty.

**Non-Goals:**

- Installing the new tools in this repository or in any other. This repository keeps its pinned release.
- New guards, new rules, or a change of what an existing one denies.
- Skills for planning other than today's, or a second runner beside the conductor.
- Plug-ins from outside `.agents/harness/`.

## Decisions

### D1. Modules and tools

| Module | Layer | Uses | Tool, version | `tool.json` |
| --- | --- | --- | --- | --- |
| `rule-engine` | checks | `hook-runtime` | `rule-engine` 0.1.0 | `"handler": true, "tools": ["shell","skill","other"]` |
| `hooked-rules` | checks | `rule-engine`, `hook-runtime` | `hooked-rules` 0.19.0 | `"plugin": 1` |
| `superspec-guards` | workflow | `rule-engine`, `hook-runtime` | `superspec-guards` 0.1.0 | `"plugin": 1` |
| `execution` | workflow | `superspec-guards`, `rule-engine`, `hook-runtime` | `conductor-guards` 0.1.0, `conductor` | `"plugin": 1` |
| `commits` | checks | `rule-engine`, `hook-runtime` | `commits` 0.2.0 | `"plugin": 1` |

`harness-setup` ships all five, so `onboarding` adds `rule-engine` to its `uses`. `plugin` is the version of the plug-in contract the tool was written for; the
engine supports version 1. A tool is a handler or a plug-in, never both: `readTools` in `scripts/build.mts`
refuses a `tool.json` with both, and any `plugin` that is not a positive integer.

`rule-engine` offers one extension point, `plugins`, and these files of its `api/`: `lib/plugin.types.mts`
(D3), `lib/clock.types.mts`, `lib/mask.mts` with its types, `lib/git-layout.mts` (`StopError`, `checkoutRoot`,
`readLayout`, `commonGitDir`, taken out of `stops.mts`), `lib/prompt.mts` (`promptSkill`) and
`lib/plugin-cli.mts` (D8). `superspec-guards` offers `lib/child-tool.mts` (`isChildTool`), which the foreground
check imports.

### D2. Finding plug-ins

`modules/rule-engine/src/rule-engine/lib/plugins.mts`:

```ts
export interface LoadedPlugin {
  tool: string;            // folder and lock name
  rules: { name: string; text: string }[]; // <tool>/rules/*.md, read when the set is loaded
  plugin: RulePlugin | null; // the default export of <tool>/plugin.mjs, null for a content-only tool
}
export interface PluginSet { plugins: LoadedPlugin[]; issues: RuleIssue[] }
export function loadPlugins(harnessDir: string, repoRoot: string): Promise<PluginSet>;
```

- The candidates are the tools of `<harnessDir>/lock.json` whose own `tool.json` has a `plugin` key, in tool
  name order. The handler passes the folder above its own (`dirname(import.meta.dirname)`); the CLI passes
  `<repo>/.agents/harness`.
- A candidate is loaded only when `checkTool` finds its files equal to the lock and `plugin` is `1`. Then
  `plugin.mjs`, when there is one, is imported.
- The set, rule texts included, is loaded once per worker process, at the first event, and kept, also when a tool is updated in
  between: the engine and its plug-ins then stay on the versions they were loaded with, as a handler does
  today on OpenCode. A module cache cannot be refreshed in part, because relative imports of a re-imported
  file still come from it. An update takes effect at the next event on Claude Code, and on
  OpenCode after a restart of OpenCode; a new session alone does not load it.
- A candidate that fails any step is left out and gives one issue, `<tool>: <reason>`. The others load. The
  issue is shown with the invalid rules at session start and by `check`.
- `createRuleEngineHandler({ plugins })` takes a fixed set in tests.

A wrong or missing plug-in opens the gates of the rules it ships and drops its guards and stops, as a damaged
`hooked-rules` copy does today. A repository rule stays: one that lists the plug-in's stop keeps the rest, and
one that requires its proof denies the command (D6). The engine reports
the plug-in at session start and, for a session that was open when it broke, with the next prompt, call result or
denial (not the denial of an edit of a protected path, which reads no ledger), once per context; that report and the CI `check` are what catches it. The guide's list of open paths says so.

### D3. The plug-in contract, version 1

`modules/rule-engine/api/lib/plugin.types.mts`:

```ts
export interface PluginContext<S = unknown> {
  repoRoot: string;
  host: string;
  sessionId?: string;
  agentId: string;                       // 'main' for the root context
  deadline: number;
  receivedAt?: number;                   // the runtime's value, passed on unchanged
  signal: AbortSignal;
  spawn?: WorkerContext['spawn'];
  clock: Clock;
  live(): boolean;                       // not aborted and before the deadline
  stopOn(name: string): boolean;         // the settings switch the stop on
  stopListed(name: string): boolean;     // stopOn, and a valid enabled rule lists it
  session: SessionSlot<S>;
}
export interface SessionSlot<S> {
  read(): S;                             // unlocked
  update<T>(                             // under the session lock
    fn: (state: S, owned: boolean) => { state: S; value: T } | null,
    options?: { live?: () => boolean },
  ): Promise<T | null>;
}
export interface SessionPart<S> {
  empty(): S;
  parse(value: unknown): S | null;       // null: not this plug-in's data
  record?(state: S, event: EventPayload): S; // pure; the same object when nothing changes
}
export interface Stop<S, P = unknown> {
  peek(ctx: PluginContext<S>): P | null; // unlocked and read-only; null: cannot block
  next(ctx: PluginContext<S>, peeked: P, state: S, seen: ReadonlySet<string>): { key: string; line: string } | null;
}
export interface GatedSegment { gates: readonly RegExp[]; masked: string; original: string }
export interface Proof<S> {
  check(ctx: PluginContext<S>, segments: readonly GatedSegment[], cutoff: number): Promise<string | null>;
  timedOut?: string;                     // default `<name>: proof timed out`
}
export interface Guard<S> {
  before?(ctx: PluginContext<S>, event: EventPayload): Promise<{ deny: string } | null>;
  denied?(ctx: PluginContext<S>, event: EventPayload): Promise<void>;
  undo?(ctx: PluginContext<S>, event: EventPayload): Promise<void>;
  after?(ctx: PluginContext<S>, event: EventPayload): Promise<{ context: string } | null>;
  close?(ctx: PluginContext<S>, event: EventPayload): Promise<void>;
}
export interface RulePlugin<S = any> {
  session?: SessionPart<S>;
  stops?: Record<string, Stop<S>>;
  proofs?: Record<string, Proof<S>>;
  guard?: Guard<S>;
}
```

`SessionSlot.update` keeps the results of today's `withSession`: it resolves null and writes nothing when `fn`
returns null or `live()` is false at the write; it rejects with the lost-lock error when `fn` returned a state
and the lock was not won or was taken over; `fn` still runs, with `owned` false, when the lock was not won.

Two plug-ins that offer the same stop or proof name are both kept out of that name, with an issue that names
both tools.

### D4. How the engine calls them

| Event | Order |
| --- | --- |
| `tool.before` | each `guard.before` in tool order; the first deny ends it: `undo` for the plug-ins before it, `denied` for those after it, then the deny is returned. For a shell call the gates follow; a gate that denies calls `undo` on every guard |
| `tool.after` | each `guard.after`, whatever the outcome; when the call succeeded, delivery; notices are appended as `withNotice` does today |
| `prompt`, `turn.end`, `session.start` | each `guard.close` first, then today's handling |
| `compact` | the ledger only |

Every delivery step (a prompt, a successful `tool.after`, the gates of a shell `tool.before`) also calls each
plug-in's `session.record`, where `recordSession` runs today, on an unlocked read. The locks stay as they are:

- no slot and no ledger entry would change: no lock;
- only the ledger would change: the ledger lock alone, with its own lost-lock behavior (a moment still returns
  its context, and the session lock is not asked for);
- a slot would change or the session file is damaged: the session lock, `record` again on the fresh state, the
  write, then the ledger lock. A lost session lock rejects.

Tool order puts `conductor-guards` before `superspec-guards`, which is today's order: the foreground deny
comes first, and the child guard then makes its best-effort `finishedIds` and `waitingIds` update in
`denied`. The owner claim runs in `conductor-guards`' `after`, on a successful shell call only.

A guard hook that throws counts as no answer and does not stop the other plug-ins. A `peek` or `next` that
throws fails the turn end open with the handler's notice, as a damaged run mark does today.

**Turn end.** For the root context with `background` 0, the engine takes the stops that are switched on and
listed by a valid enabled rule, in stop-name order, and calls `peek`. With no non-null answer it takes no
lock. Under the session lock it calls `next` with the fresh slot and the keys already recorded for that stop,
builds each part as today's `blockText` (the line, a blank line, the rule texts that fit 9000 bytes), adds
one record per part and returns one block with one release that removes exactly those records.

**Proofs.** For each proof name of the applying rules: a plug-in's proof when one offers it, else
`ctx.proof(name)`. So a name a plug-in offers is never asked of the runtime, which is today's rule for
`head-review`. A plug-in's proof is called once per event with the gated segments of every rule that requires
it. All proofs race the cutoff 1500 ms before the deadline, the `cutoff` the check is given. `head-review` sets
`timedOut` to today's text with its recovery line.

### D5. Session file and state folders

```json
{ "version": 1,
  "stops": [{ "stop": "<name>", "key": "<opaque>", "id": "<unique>" }],
  "plugins": { "superspec-guards": { "changes": [], "applied": false } } }
```

- At `<git common dir>/agent-harness/rule-engine/sessions/<host>-<session>/session.json`. The ledgers are in
  the handler's own state folder, which the runtime names after the handler. Nothing is read from the old
  `hooked-rules` folders, so an open session may see a rule or a stop once more after the update.
- The 40 newest records are kept per stop. The keys are today's: `<launchKey>\0<phase>` and
  `<change>\0<iteration>\0<verify>`.
- A slot its plug-in cannot parse is empty and is replaced by the next locked write; the other slots and the
  records stay. The slot of a tool that is not loaded is kept as it is. A file that is not valid JSON or has a
  bad `stops` list is replaced whole, as today.
- `superspec-guards` keeps `changes`, `applied`, `children`, `known` and `ended` in its slot, with today's
  limits. `conductor-guards` has no slot: its owner record stays beside the run mark.

### D6. Settings and rules

```json
{ "rule-engine": { "rules": ["push-verified", "conductor-run"], "stops": ["conductor-phase-open"] } }
```

- A wrongly shaped section (unknown key, not a list of strings, a repeated name) switches nothing on and is
  refused by the engine's `install` and `update`, as today.
- A name that no loaded plug-in ships or offers is an issue for `check` and the session-start report. The
  other names stay on. `install` and `update` accept it, because plug-ins are installed after the engine.
- A repository rule that lists a stop which is not switched on is invalid as a whole, as today. A stop that is
  switched on but that no loaded plug-in offers is an issue naming the rule and the stop, and only that stop is
  dropped: the rule's skills, commands and gates keep working, and `check` still fails. So a lost
  `superspec-guards` costs the finalize stop, not the Superspec reminder and its gate.
- A proof name never makes a rule invalid, as today. A name no loaded plug-in offers is asked of the runtime
  (`verify-pass` is the verify gate's), and one nobody registered denies the command with
  `proof <name> is not registered`.
- A rule name that two plug-ins ship is an issue and neither is read. The build refuses it for this
  repository's modules.
- A repository file `.agents/hooked-rules/<name>.md` wins over a shipped rule of that name, as today.
- A shipped rule is shown as `.agents/harness/<tool>/rules/<name>.md`. The heading `## Hook-delivered rules`
  and the two `hooked-rules` markers in `AGENTS.md` stay, so an existing block is updated in place.
- `pointers` and `pointers --check` are commands of the engine's CLI.

### D7. Where the code goes

| From `modules/hooked-rules/src/hooked-rules/` | To |
| --- | --- |
| `handler.mts` (delivery, gates, turn end), `cli.mts`, `lib/{ledger,rules,pointers,deliver,session,stops-config}.mts` | `modules/rule-engine/src/rule-engine/` |
| `lib/mask.mts`, `lib/clock.types.mts`, layout helpers of `lib/stops.mts`, `promptSkill` | `modules/rule-engine/api/lib/` |
| `changeRoots`, `finalizePending`, `STOP_LINE`, `finalizePart`, change names and arming of `lib/session.mts` | `modules/superspec-guards/src/superspec-guards/lib/{finalize,session}.mts` |
| `lib/children*.mts` | `modules/superspec-guards/src/superspec-guards/lib/`; `isChildTool` to `api/lib/child-tool.mts` |
| `lib/{run-mark,foreground,head-review,head-review-proof,selector,exec-runner}.mts`, `CONDUCTOR_LINE`, `conductorPart`, `claimRun`, `ownedElsewhere` | `modules/execution/src/conductor-guards/lib/` |
| CLI `head-review` | `modules/execution/src/conductor-guards/cli.mts` |

Files move with `git mv`, so the review can follow them. Texts that begin `hooked-rules:` get the name of the
tool that now says them (`rule-engine:`, `conductor-guards:`, `superspec-guards:`); no other word of a deny,
a stop line or a failure text changes. The module `hooked-rules` keeps `src/hooked-rules/{tool.json,cli.mts}`
and `rules/`.

**Tests.** A unit test of one file moves with it. A test that drives the engine's handler with a real plug-in
imports private code of two modules, so by `module-structure` it is a cross-module test: those go to
`tests/unit/rule-engine/`, and the ones that load built tools to `tests/integrations/rule-engine/`. The engine's
own tests use small fake plug-ins and prove the contract of D3 to D5 without naming a real one.

### D8. Install, update and check

`lib/plugin-cli.mts` gives the three engine-dependent plug-ins one implementation:

```ts
export function runPluginCli(argv: string[], options: {
  toolDir: string; tool: string; minEngine: string;
  legacySection?: string;
  commands?: Record<string, (rest: string[], repoRoot: string, io: Io) => number | Promise<number>>;
}): Promise<number>;
```

- `install` and `update` refuse, changing nothing: on the checks every tool makes, when `rule-engine` is not
  in the lock or is older than `minEngine` (the message names the version and `harness-setup`), and, for
  `hooked-rules`, while `.agents/harness.json` still has `rules` or `stops` in a `hooked-rules` section (the
  message says to move them to `rule-engine`).
- `check` fails for the same reasons and on a copy that differs from the lock.
- They add no section to `.agents/harness.json`.
- `commits` keeps its own CLI. It needs no engine, and says nothing about one.

The engine's own `install` and `update` are those of `hooked-rules` today with `MIN_RUNTIME` 0.8.0. They add
an empty `rule-engine` section and create `.agents/hooked-rules/`.

### D9. The head-review command and its workflow

`node .agents/harness/conductor-guards/cli.mjs head-review [--pr X] [--ci]` behaves as today's command. The
workflow, here and in the guide, picks the first of
`conductor-guards/lib/head-review.mjs` and `hooked-rules/lib/head-review.mjs` that the base commit has and runs
that folder's CLI. With neither, it reads the base commit's `.agents/harness/lock.json`: when that lists `rule-engine` or
`conductor-guards`, the repository has the engine without the check. The job then fetches
`refs/pull/<n>/head` (after `gh auth setup-git`) and reads, never runs, that commit's tree: when its lock lists
`conductor-guards` and it has `conductor-guards/lib/head-review.mjs`, the pull request brings the check, and
the job passes with a notice. Else it fails and names `conductor-guards` as the tool to install. So a repair and
a first adoption can merge. When the base lock lists neither tool, or there is none, the job passes with
today's notice. A `hooked-rules` that no
longer has the check needs the engine, so no migrated repository reaches the notice.

### D10. Build, pin and verify

- `collectRules` maps `modules/<module>/rules/<name>.md` into the module's own plug-in tool. It fails, naming
  the file, when the module has no plug-in tool or more than one, when the module does not reach
  `rule-engine` through `uses`, on a name two modules use, and on the name and file-kind problems of today.
- `toolOrder` in `scripts/harness-pin.mts` puts `hook-runtime` first and `rule-engine` second.
- `scripts/affected.mts` maps the new source, rule and contract paths. CI, `scripts/verify.mts` and the parts
  of `affected.mts` that name the *installed* copy keep `.agents/harness/hooked-rules/`: they describe the
  pinned release and change with the pin that migrates this repository.
- `MODULE_ORDER` lists `rule-engine` after `verify-gate`, before `hooked-rules`.

### D11. The board task contract

`contracts/board-tasks/README.md` explains the contract and `contracts/board-tasks/contract.json` holds what a
test can compare. Both manifests list `contracts/board-tasks/` in `offers.contracts`. The contents:

| Part | Content |
| --- | --- |
| Task key | first line `<!-- task: <rfc-slug>/<milestone-slug>/<number> -->` |
| Plan marker | first line `<!-- plan: <rfc-slug>/<milestone-slug> -->` |
| Run line | second line `<!-- run: <skill> -->`; `<skill>` is `[a-z0-9-]+(:[a-z0-9-]+)?`, at most 128 characters |
| Item kinds | plan marker: the plan item; Phase `Planning`: a planning item; Phase `Outline`: an outline; else a task |
| Which carry a run line | plan item, planning item, outline; never a task |
| Status names | `Backlog`, `Ready`, `In progress`, `Done` |
| Start conditions | the bold label `Ready to start when:` and the words that mean none |
| Unattended mode | the section heading `## Unattended mode`, and the two sides' duties below |
| Needed skills | the first line of that section, `Needs: <skill>, <skill>` or `Needs: none` |
| Question record | `conductor-questions.md` beside the plan of the milestone; the name is kept so that runs under way go on |

Unattended mode, what the runner gives: the words `in unattended mode` in the instruction that starts the
skill; the item; the board; the attempt and, from attempt 2, the earlier worktree; the review model and the
number of review rounds; a way to ask the owner that waits for the answer; which accounts' text it trusts; and
a worktree that is on the default branch's head.
What the skill gives: a section `## Unattended mode` that names each point at which the skill would wait for a
person and what happens instead, the writes it makes, when the item is done, and how a later attempt goes on.
It asks only through the runner and makes no commit. It closes its own item last, and before that only what
its section lists among its writes: the outlines a breakdown replaces, and the tracker's milestone at a close. The owner's yes is never
replaced where the section asks for one.

The mode covers the whole run: a skill that runs in unattended mode runs every other skill it uses in
unattended mode too, and says so when it starts one, a child agent included. Its section names those skills on
its first line, `Needs:`, so that the runner can check, before it writes anything, that each can be loaded and
has the section.

A shipped skill cannot read `contracts/`, so each side states the lines it writes or reads in its own words.
The Status names are compared exactly, as the conductor reads them. `task-publishing` therefore names the option
of a new board `In progress` (it renames GitHub's `In Progress` by its id, which keeps the items' values). On an
existing board it keeps the spelling it finds, as today, and board onboarding reports the gap, as today.

`tests/unit/board-tasks.test.mts` compares both with `contract.json`: the regular expressions of the
conductor, the templates and tables of the planning skills, and the section heading in each planning skill and
in `task-run`.

### D12. The conductor starts the skill an item names

- `runLine(body)` in `modules/execution/src/conductor/lib/run-kind.mts` returns the skill of the second line,
  or null. A carriage return at the line's end is dropped, as for the first line.
- The run kinds stay (`planning`, `close`, `outline`): they still decide that the run stays in `plan`, has no
  pull request and gets a `chore/` branch. Their three templates become one, `item.md`, and the three restart
  paragraphs one, `restart-item.md`. Its first line is
  `<c><skill> within <c>task-run: run the board item of the issue below in unattended mode, by the skill's
  "Unattended mode" section.` plus the reviewer sentence. Its body holds the lines every instruction has, says
  that the run commits and pushes nothing, that an approval the skill asks for is given only by the owner's
  own answer in this thread, and that the run is done when its item is closed.
- The skill is a claim fact (`ClaimFacts.skill`, set for item runs only). `judgeLook` refuses an item run
  without it, so a line that is removed between the tick and the claim starts nothing.
- In Start, an item run that passes the trust check and has no run line is reported as `no-run-line`, takes no
  slot, and sends one notice through `tellOwner`: the reason, the line to add as the second line, and that the
  next tick then starts it. An untrusted item is reported as untrusted and sends nothing, as today.
- A restart that would open a new thread for such an item refuses before any write, with the same reason. A
  restart that only continues a live thread needs no skill and goes on.

The body is trusted text (`trustReason`), and the name pattern admits no space, slash or `$`, so the line
cannot add anything to the instruction but a skill's name.

### D13. `task-run` and the planning skills

`task-run` keeps one reference for all item runs, `references/item-run.md`: branch check; the named skill can
be loaded, also behind a plugin prefix, and has `## Unattended mode`, and so can every skill of its `Needs:` line, else a
plain stop before the mark that names the skill; mark;
default branch; run the skill by that section; ask by "Ask the owner"; which accounts' text is trusted, stated
there in full instead of the link into `project-conductor`; no commit, push or pull request; the item's state
before the first tracker write and after the close; `item-closed`. `close-run.md` and `outline-run.md` go.
`follow-up-github.md` names no planning skill and covers tasks only.

What those references said about milestones moves, unchanged in meaning, to the planning skills:

| Content | New home |
| --- | --- |
| Running a planning item: tasks folder, exclude file, restored items, dry run, questions, restart | `rfc-breakdown` › Unattended mode and `references/unattended-run.md` |
| The close: question, answers, close, end, restart, follow-up the owner asks for | `milestone-breakdown` › Unattended mode and `references/unattended-close.md` |
| A follow-up task of a close: its commands, the numbering and the key check of today's `follow-up-github.md` | `milestone-breakdown` › `references/unattended-close.md` |
| An outline: replace it or ask | `task-publishing` › Unattended mode and `references/unattended-outline.md` |
| The points of today's three "In a conductor run" sections | the same skill's Unattended mode section |

The `Needs:` lines are `milestone-breakdown, task-publishing` in `rfc-breakdown`, `task-publishing` in
`milestone-breakdown`, and `none` in `task-publishing`. The sections apply when the instruction that started
the skill, or the skill that runs it, says `in unattended mode`, not when a run mark exists. Without those words every owner point is as before. `task-publishing` writes the run line when it
publishes, updates or replaces a plan item, planning item or outline: the plan item gets
`milestone-breakdown`, a planning item `rfc-breakdown`, an outline `task-publishing`; the templates of
`rfc-breakdown` hold the last two. Restore keeps the line. An item published
before this change lacks the line: a missing run line never counts as an edit by someone else, in the close's
body comparison or in Restore. Adding only that line to an open plan item, planning item or outline is an
allowed change of an unattended publish, listed in its dry run; a publish by hand shows it as any difference.

An old copy on either side stops safely: an old conductor looks for "In a conductor run", a new one for
"Unattended mode", and both end with a plain stop that names the skill to update.

### D14. Decision policy rows

The preamble sentence about conductor runs and the nine rows move from the `superspec-setup` template to
`project-conductor/references/decision-policy-rows.md`. Board onboarding checks each repository's
`openspec/decision-policy.md` for them and, when they are missing, shows the rows and adds them by a pull
request the owner agrees to, before "No row fits". A repository without the file is reported as not set up for
Superspec. `superspec-setup` keeps rows it does not know, so an update or a migration leaves them in place.
Two rows change their wording: the one on a breakdown's owner points names the skill's Unattended mode section,
and the one on an unasked publish also allows adding only the run line to an open item (D13). Board onboarding
compares each row as a whole: for these two it knows the earlier wording and offers the new one in the same pull
request; a row that differs in any other way is the owner's and is only reported. This repository's policy keeps
all rows and gets the two new wordings.

### D15. Lists, specs and docs

- `crossings.json` becomes `{"crossings": []}` and every `misplaced` is `[]`. The checks and the manifest
  format do not change.
- `hooked-rules-delivery` keeps its name and moves to `rule-engine`: it describes the delivery, not the tool.
  Requirements that leave a spec are removed there and added, with their scenarios, in the owner's spec.
- Three new day-to-day skills take their part of `agent-harness-hooked-rules`: the engine (rule format,
  settings, pointer block, masking, open paths, function-size template), the conductor's guards (run mark,
  foreground, head review) and Superspec's guards (finalize stop, writable child). `agent-harness-hooked-rules`
  keeps the generic rules and what each needs. The rule `harness-read-only` lists the three new skills among
  its triggers, plain and behind a plugin prefix, as it lists the others.
- `harness-setup` gets one reference per new tool and `references/migrate-hooked-rules.md` (below).

### D16. Superspec onboarding with the split tools

`superspec-setup` picks the tool that delivers rules once, where it tests for `hooked-rules/cli.mjs` today (the
reminder step of onboard and migrate):

| What the repository has | Tool | What the skill does |
| --- | --- | --- |
| `.agents/harness/rule-engine/cli.mjs` | `rule-engine` | see below |
| else `hooked-rules` whose `tool.json` has `"handler": true` | `hooked-rules` | the steps of today, with that section and CLI: 0.18 and older hold the stop themselves |
| neither | none | the reminder line in `AGENTS.md`, as today |

The steps are the same text with the tool's name in a shell variable, for the section and the CLI. With
`rule-engine` one step comes first: when `.agents/harness/superspec-guards/cli.mjs` is missing, install it by
`harness-setup`'s reference for that tool, before the stop is switched on; stop and name `harness-setup` when
that skill cannot be loaded or the install fails. What that install writes (`.agents/harness/superspec-guards/`,
`.agents/harness/lock.json`) joins the files that onboard shows and that migrate commits and its undo restores.
Migrate's test for a repository's own rule runtime becomes "neither `rule-engine/cli.mjs` nor
`hooked-rules/cli.mjs`". The reminder template keeps its content. A migrated
repository's `hooked-rules` is never given a section again.

## Risks / Trade-offs

- [A plug-in is missing after a migration and a gate is silently open] → session-start report, `check` in CI,
  the refusal of `hooked-rules` while the old section has names, and the workflow's failure in D9.
- [The contract is wrong and has to change] → `plugin` is versioned; the engine names an unsupported version
  instead of guessing. The first version has exactly what the two real plug-ins need.
- [Loading four folders at every hook call costs time] → the experiment took 143 ms for a whole dispatch with
  one plug-in; files are small, and the set is read once per worker. The existing timing tests of the
  handler run against the full set.
- [An update has no effect in a running OpenCode] → the same as for every handler
  today; the migration ends with a restart of OpenCode.
- [A move hides a behavior change] → files move in their own commits, tests move with them unchanged except
  for imports and tool names, and the cross-module tests cover the order of D4 end to end.
- [Published board items are held] → chosen by the owner; one notice per item says what to add, and
  publishing the plan again adds it.
- [One large pull request] → chosen by the owner; the tasks keep both parts and each move separate.

## Migration Plan

Documented in `harness-setup` › `references/migrate-hooked-rules.md`, for a repository with `hooked-rules`
0.18 or older:

1. Update the repository's head-review workflow to the documented one, and merge that first.
2. Update `hook-runtime` when it is older than 0.8.0. Install `rule-engine`.
3. Move `rules` and `stops` from the `hooked-rules` section to `rule-engine` and remove the old section.
4. Update `hooked-rules`; install `conductor-guards` where the conductor runs or the head-review
   rule or workflow is used, `superspec-guards` where
   Superspec is used or not (it holds the writable-child guard), and install or update `commits` where the rule `commit-types` is enabled (the single tool shipped it
   without that tool).
5. Run `node .agents/harness/rule-engine/cli.mjs pointers`, change CI and verify paths from `hooked-rules` to
   `rule-engine` for `check` and `pointers --check`, and run each tool's `check`.
6. Restart OpenCode where it is used, then start a new agent session on each host.

Between steps 2 and 4 the old handler and the engine both deliver repository rules; a rule may show twice.
Rollback is reverting that commit. Rolling back this change is reverting its pull request: no installed copy
depends on it until a release is made.

For board items: publish the plan again, or add the line the notice names.

## Open Questions

None. The migration of this repository is a follow-up that needs the release of this change.
