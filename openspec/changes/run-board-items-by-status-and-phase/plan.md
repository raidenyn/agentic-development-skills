Planning: detailed

# Run board items by Status and Phase: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans, as the `Execution:` line of `brainstorm.md` says. Every task follows superpowers:test-driven-development. Tick the boxes of `tasks.md`, whose numbers the tasks below use.

**Goal:** The conductor starts an issue by its board Status alone, tells planning, outline and close items by Phase, and takes their skills from the board settings.

**Architecture:** The settings parser and the kind table change first; Start, claim, repair and restart then drop the key and read the skill from the settings through one hold function in `admission.mts`. The contract, the board automation, the planning skills and the execution skills follow the code. Each task leaves typecheck and unit tests passing.

**Tech Stack:** Strict TypeScript with erasable syntax run by Node, `node:test`, Markdown skills with fenced `bash`/`jq` that tests run, Biome.

**Spec:** `design.md` (D1–D11) and `specs/**/spec.md` in this folder.

## Global Constraints

- Conductor code is in `modules/execution/src/conductor/`; below, `lib/` stands for its `lib/`. Never edit `dist/` or `.agents/harness/`. No version bump.
- Functions have at most 80 lines and complexity 15; never suppress or raise a limit. Types go to `lib/conductor.types.mts`.
- `planning` and `execution` name no skill of each other. A planning skill does not use the word "conductor" outside `conductor-questions.md`. The conductor names no planning skill.
- Unit tests sit next to the source and start no outside program.
- Skill grammar: `[a-z0-9-]+(:[a-z0-9-]+)?`, at most 128 characters. Settings keys: `skill.Planning`, `skill.Outline`, `skill.Close`. Phase options are compared exactly, case included.
- Reasons in reports: `phase-not-close`, `no-skill`; gap: `not-a-skill:<key>`.
- Checks after each task: `pnpm run typecheck`, `pnpm run test:unit`, `pnpm exec biome check <changed files>`; for a task that changes a skill also its module's integration tests, `node --test modules/<module>/tests/integration/<file>`.
- Commit after each task with a Conventional Commit; the first behaviour commit carries `!`.

## Review Focus

- An issue with an empty body in Ready: it starts as a task (2.1).
- Phase `close` or `CLOSE`: it is no close item; with a plan marker it is held, without one it is a task (1.2).
- A `Ready` issue assigned to the agent and to a person: repair takes off only the agent, and the person's assignment still keeps it from starting (3.1).
- A skill line removed between the tick and the look: the claim is refused and nothing is written (2.2).
- A run line in the body that names another skill than the settings: the settings win (2.2).

## Order and intermediate states

1.1 and 1.2 only add: nothing calls the hold yet. 2.1, 2.2 and 3.2 each remove one caller of `runLine`, and 2.1, 3.1 and 3.2 one of `keyed`; so `keyed` goes in 3.2 and `runLine` in 3.3 with the contract that pins it. Between 2.1 and 2.2 Start admits an issue without a key that the look still refuses: safe, and never released. 4.1, 5.x and 6.x depend on the code only through the contract test. 6.1 to 6.3 change the same files and go in order.

---

## Task 1.1: Skills in the settings

**Files:** Modify `lib/settings.mts`, `lib/conductor.types.mts` (`Settings`); Test `lib/settings.test.mts`. Fixtures that build a `Settings` literal get `skill: { planning: null, outline: null, close: null }`.

**Produces:** `Settings.skill: Readonly<Record<ItemKind, string | null>>`; exported `SKILL_KEYS: Readonly<Record<ItemKind, string>> = { planning: 'skill.Planning', outline: 'skill.Outline', close: 'skill.Close' }`.

- [ ] Tests: a block with the three lines gives `{ planning: 'a', outline: 'b:c', close: 'd' }` and no gap; a block without them gives three nulls and no gap; for each of the values empty, `My-Skill`, `a b`, `a:b:c`, `/a` and 129 characters the skill is null and `gaps` equals `['not-a-skill:skill.Close']`, and 128 characters pass; a repeated line gives `repeated-key:skill.Close` and null; `skill.Feature: x` gives `unknown-key:skill.Feature`; `gapMessage('not-a-skill:skill.Close')` is "Write `skill.Close` in the board readme block as one skill name, such as `my-skill` or `my-plugin:my-skill`, or remove the line."; the unknown-key message names the three keys.
- [ ] Run `node --test modules/execution/src/conductor/lib/settings.test.mts`: the new tests fail.
- [ ] Implement in `settings.mts`; the gap is given once per key, only for a key that appears once.
- [ ] Run the checks; commit `feat(execution): read the skills of item runs from the board settings`.

## Task 1.2: Kind and hold

**Files:** Modify `lib/run-kind.mts`, `lib/admission.mts`; Test `lib/run-kind.test.mts`, `lib/admission.test.mts` (create when missing).

**Produces:** `runKind(phase: string | null, body: string): RunKind` (same signature); in `admission.mts` `type ItemHold = 'phase-not-close' | 'no-skill'` (declared in the types file) and `itemHold(item: BoardItem, settings: Settings): ItemHold | null`.

- [ ] Tests: `runKind('Close', '')` and `runKind('Close', '<!-- task: a/b/1 -->')` are `close`; a plan marker is `close` with Phase null, `Planning`, `Outline`, `Feature`; `runKind('close', '')` is `task`. `itemHold`: null for a task; `no-skill` for a Planning item without the line and null with it; `phase-not-close` for a plan marker with Phase null, `Planning` and `close`, also when `skill.Close` is missing; `no-skill` for Phase `Close` without the line; an empty body with Phase `Close` and the line is null.
- [ ] Watch them fail, implement, run the checks; commit `feat(execution): tell a close item by its Phase`.

## Task 2.1: Ready rule, Start and the end of the board

**Files:** Modify `lib/ready.mts`, `lib/notices.mts`, `lib/triggers.mts`; Test `lib/ready.test.mts`, `lib/triggers.test.mts`, `tick.test.mts` (its plan items get Phase `Close`), `tests/support/conductor/fake-driver.mts` (its `README` gets `skill.Planning: my-planning`, `skill.Outline: my-outline`, `skill.Close: my-close`; `itemWorld('close')` sets Phase `Close`; run lines go once 2.2 is done).

**Interfaces:** Consumes `itemHold`, `SKILL_KEYS`. Produces `holdNotice(hold: ItemHold, kind: ItemKind): { reason: string; need: string }` in `notices.mts`, replacing `runLineNeed` for Start; `runLineNeed` stays for restart until 3.2.

- `no-skill`: reason "the board names no skill for the item"; need "add the line `skill.<Phase>: <skill>` to the settings block of the board readme, with the skill that runs a <name of the kind>; the next tick then starts it".
- `phase-not-close`: reason "the item has a plan marker and its Phase is not Close"; need "set its Phase to `Close`, or remove the marker when it is an ordinary task; the next tick then starts it".
- The key of the notice and the report's reason are the hold. `NO_RUN_LINE` goes.

- [ ] Tests: an open Ready issue with an empty body and one with a hand-written body are in `start`; an archived one is `not-task`; each hold is reported, tells the board thread once over two ticks, and takes no slot (a task after it still starts); settings with the line start the item. `boardEnded` is false with all milestones closed and an open `Ready` issue without a milestone, and true with an archived or closed one, or one in Backlog.
- [ ] Watch them fail; `notReadyReason` loses the `keyed` check, `unnamedReason` becomes `heldReason` and reads `ctx.settings`; run the checks; commit `feat(execution)!: start board items by Status without a task key`.

## Task 2.2: Look and claim

**Files:** Modify `lib/claim.mts`, `tests/support/board-tasks.mts` (the `claim.mts` entry of `written` goes); Test `lib/claim-look.test.mts` and the claim tests beside it, `lib/snapshot.test.mts`, `start-run.test.mts`, `tick.test.mts`, `fake-driver.mts`.

- `checkItemKind` keeps only on-the-board, archived and open. `checkRunLine` becomes `checkHold`: "the item has a plan marker and its Phase is not Close" and "the board names no skill for its Phase".
- `factsOf` sets `skill` from `r.settings.settings.skill[kind]`.
- `ORDER = ['assign', 'attempt', 'status', 'phase', 'branch']`.

- [ ] Tests: the look admits a body without a key; refuses each hold; gives the settings' skill when the body holds `<!-- run: other -->`; a line removed after the tick refuses with no write. The writes come in the new order; for a failure at each of the five writes, the board state left has "Attempt" or "Run phase" set, or only the assignment with Status `Ready`.
- [ ] Watch them fail, implement, remove the run lines of `itemWorld`, run the checks; commit `feat(execution): claim without a key and mark the attempt first`.

## Task 3.1: Repair

**Files:** Modify `lib/repair.mts`, `lib/items.mts`; Test `lib/repair.test.mts`.

**Produces:** in `items.mts` `hasTraces(item: BoardItem): boolean`: "Attempt" or "Run phase" holds a value.

- In `repair`, the `keyed` check goes. An item with `thread === null` and no traces goes to a new `untraced(ctx, item)` before any thread search.
- `untraced`: Status `Ready`, no named linked branch (a node whose ref is gone is none, a cut list counts as one), no closing pull request of the same repository and the closing list not cut: one guarded write, the unassign entry, whose fresh read must also still be `Ready`, without traces, branch or pull request; result `released`, detail "the agent was taken off the assignees". Otherwise `{ action: 'report-only', detail: 'the item has no trace of a run' }`, no write, no notice.
- `releaseWrites` order: delete branch, Status Ready, clear Run phase, clear Attempt, unassign. "Run thread" is empty in every release, so it needs no write; where the live spec names it, the code checks that it is unchanged.

- [ ] Tests: hand-written issue in progress assigned to the agent: report only, no write, no `t3` call, no notice; the same in `In review` and `Backlog`; `Ready` and only assigned: only the unassign call; `Ready` with a linked branch, with a same-repository pull request, and with a cut closing list: report only; `Ready` with a second assignee: only the agent goes; the item gets an Attempt between the decision and the write: no write. The release order of a traced claim; after a failure at each write, the next repair finishes the release or, for an item with only the assignment, takes the agent off.
- [ ] Watch them fail, implement, run the checks; commit `feat(execution): repair keeps away from items without a trace of a run`.

## Task 3.2: Restart

**Files:** Modify `lib/restart-read.mts`, `lib/items.mts` (`keyed`, `ITEM_KEY` go), `lib/notices.mts` (`runLineNeed` goes); Test `lib/restart*.test.mts`, `switch-run.test.mts`, `cli.test.mts`.

- `planReplace` takes `skill` from the tick's settings by `kind` and refuses with "the board names no skill for its Phase: " and the need of `holdNotice('no-skill', kind)`. It does not refuse for `phase-not-close`.

- [ ] Tests: a task without a key restarts; a plan item with a marker and Phase null restarts with `skill.Close`; a missing line refuses with the text and writes nothing; a run line in the body is ignored.
- [ ] Watch them fail, implement, `grep -rn "keyed\|ITEM_KEY\|runLineNeed" modules/execution/src/conductor` prints nothing that means them; run the checks; commit `feat(execution): restart item runs with the skill of the settings`.

## Task 3.3: Contract version 2

**Files:** Modify `contracts/board-tasks/contract.json`, `contracts/board-tasks/README.md`, `tests/support/board-tasks.mts`, `tests/unit/board-tasks.test.mts`, `lib/run-kind.mts` (`runLine`, `RUN_LINE`, `SKILL_MAX` go), `lib/run-kind.test.mts`.

**Produces:** `kinds: [{ kind, phase, setting }]` with `Close`/`skill.Close`, `Planning`/`skill.Planning`, `Outline`/`skill.Outline`, `null`/`null` for `task`; `skillPattern: "^[a-z0-9-]+(:[a-z0-9-]+)?$"`; `runLine` and the examples' `skill` go; `skillMaxLength`, `taskKey`, `planMarker`, `runs` stay. Examples: the present ones without run lines and with Phase `Close` for the plan item, plus "plan item without its Phase" (marker, Phase null, `close`), "close item without a marker" and "issue without a marker" (Phase null, `task`).
`Runner = { runKind; parseSettings: (readme: string) => { settings: { skill: Record<string, string | null> }; gaps: string[] } }`.

- [ ] Tests: every example's kind; a readme whose block has `conductor: held` and the three lines with the skills of `runs` gives each skill and no gap; an unknown setting name in the contract is reported as `runner: …/settings.mts: <key>`; the run line checks of the planning templates stay as they are until 5.1, built from `runs`.
- [ ] Watch them fail, implement, rewrite the README ("Lines of an item" becomes "Kind and skill" and "Lines the planning side writes for itself"), run the checks; commit `feat!: board task contract 2 tells the kind by Phase`.

## Task 4.1: Board automation

**Files:** Modify `scripts/project-ready.mts` and its header comment; Test `scripts/project-ready.test.mts`.

- [ ] Tests: `decide` for Backlog with `blockers: []` gives `{ status: 'Backlog', reason: 'no blocker: a person sets it Ready' }`, with and without a start condition's text; Ready with `[]` gives Ready; Backlog with one completed blocker still gives Ready; the present test "an item with no blockers and no condition becomes Ready" becomes the first one, and the two `applyDecisions` tests that expect `Backlog -> Ready` get a completed blocker.
- [ ] Watch them fail, implement, run the checks; commit `feat: the board sync leaves items without a blocker to a person`.

## Task 5.1: Publishing

**Files:** Modify `modules/planning/skills/task-publishing/SKILL.md`, `references/github-project.md`, `references/unattended-outline.md` when it names the line, `modules/planning/skills/rfc-breakdown/references/outline-template.md`, `tests/support/board-tasks.mts`, `tests/unit/board-tasks.test.mts`; Test also `modules/planning/tests/integration/`.

- `planningProblems`: a template with a second line `<!-- run:` is a problem; `task-publishing/SKILL.md` must hold `skill.Planning: rfc-breakdown`, `skill.Outline: task-publishing`, `skill.Close: milestone-breakdown`; `github-project.md`'s Phase `field-create` options must include every `phase` of `kinds`.
- Texts, by requirement "Published items carry their Phase" of `specs/unattended-breakdown-runs`: "The run line" becomes "The Phase of a plan item"; the item table loses its second-line row; the fields table's Phase row gets Close; the Phase option is created when missing with the complete option list, also unattended, and a name that differs only in case is asked about; a leftover run line is no edit by someone else and no difference, and is dropped when the body is next written and by Restore; Replace outlines sets Phase `Close` on the plan item; Update sets Ready by hand on a Backlog item whose last blocker it removes, and only names it unattended; the unattended allowance "Adding only the run line" goes.
- [ ] Tests first in `board-tasks.test.mts`: drift of the option name to `Closing`, of a template with a run line, of a settings line; then the texts; run the unit and planning integration tests; commit `feat(planning)!: publish plan items with Phase Close and no run line`.

## Task 5.2: Follow-up of the close run

**Files:** Modify `modules/planning/skills/milestone-breakdown/references/unattended-close.md`, `SKILL.md` where it names Backlog; Test `modules/planning/tests/integration/unattended.test.mts`.

- The order becomes: keys, create, board item, links, key check and renumber, then `# follow-up:status` with Ready, then the record. It is written only when the item is new, has no Status or is in Backlog. "Copy no Phase or Area: the plan item's Phase would make the follow-up a close item."
- [ ] Tests: the fences come in the order create, board, links, collision, status; the status text names Ready and the three conditions; the present command tests pass. Commit `feat(planning): a close run releases its follow-up`.

## Task 6.1: Conductor and task-run texts

**Files:** Modify `modules/execution/skills/project-conductor/SKILL.md` (frontmatter, "How an item is run", names), `references/board-thread.md`, `modules/execution/skills/task-run/references/follow-up-github.md`, `references/item-run.md` and any text that `grep -rn "run line\|task key\|plan marker" modules/execution/skills` prints outside onboarding; Test `modules/execution/tests/integration/` of those files.

- `follow-up-github.md`: a first step reads the current task's first line and its milestone; with a key the steps are as today; without one the key read, the collision check and the plan item are skipped, `--milestone` is left out when there is none, and only the issues the task already blocks are blocked.
- [ ] Tests first: the follow-up's fences run with and without a key; the table row of each Phase; the settings lines in the example block; then the texts; commit `docs(execution): describe item runs by Phase and settings`.

## Task 6.2: Onboarding without keys

**Files:** Modify `project-conductor/SKILL.md` (steps 3 and 6, rules), `references/onboarding-github.md`; Test `modules/execution/tests/integration/onboarding.test.mts`.

- "Read the board's issues" and the trust rule move to a section `## Items of the board`; `## Keys` and `## Items without a run line` go with their report lines and the keying sentences.
- `settings.jq`: `skill: {planning, outline, close}` in `settings`, the keys in `known`, the gap `not-a-skill:<key>` with its table row; `order` of `readme-new.jq` ends with the three keys.
- [ ] Tests first: `HELD_BLOCK` with the three lines passes and gives them; `skill.Close: A b` prints `gap not-a-skill:skill.Close`; `LIST_1` loses 'Task keys' and its trust row's phrase follows the new text; no paragraph holds `keyless`; then the texts; commit `feat(execution)!: onboarding writes no task keys`.

## Task 6.3: Phase, skills and the items that will start

**Files:** as 6.2.

One board read gives one JSON line per open, unarchived issue in `<work>/items.jsonl`: `repo, owner, number, itemId, title, body, phase, status, attempt, runPhase, runThread, assignees, branches, closing, blockers, author, edits`, with each cut list as `null`. Four fences read it, each with its marker comment:

- `# onboard:trusted` marks each line `trusted: true|false` by the conductor's rule, into `<work>/items-trusted.jsonl`; the others read this file.
- `# onboard:plan-items`: plan marker on the first line and Phase not `Close`: `<repo>#<n>\t<itemId>\t<phase or none>`.
- `# onboard:skills`: per kind without a settings line, `<kind>\t<skill>` when the run lines of its open trusted items agree, `<kind>\task` when they differ, are missing or the kind has no open item: the owner is asked for every kind without a line, and an unanswered one is reported.
- `# onboard:will-start`: open, `Ready`, trusted, no open blocker, no list cut, and not taken or taken only by the agent: `<repo>#<n>\t<phase or none>\t<starts|released|held: phase-not-close|held: no-skill>`, `released` for an item that is held now and starts with the planned state. It takes the planned state as arguments: the planned `skill` object and the item ids that get Phase `Close`, so that the items this run releases print `starts`. For another board it takes that board's own settings, unchanged.
- `# onboard:old-claims`: in work, assigned to the agent, "Attempt", "Run phase" and "Run thread" empty.

The Phase write, in a section `## Phase of plan items`: `# onboard:phase-options` builds the mutation's complete option list from the field's read, every option with its id, name, color and description, and `Close` without an id at the end; it prints an owner step instead for no field Phase, a field of another type, or an option that differs from `Close` only in case. Before each item's write the item is read again and skipped when its first line or Phase changed; each write is read back.

The boards of this server: `# onboard:boards` runs `gh project list --owner <login> --format json --limit 1000` for each line of `discovery-owners.txt` and keeps the open ones whose settings block, read by `settings.jq`, names `server:<env id>`. An owner or a board that cannot be read is named with the reason and counts as a list that is not empty. Each found board gets the same read in its own folder. The discovery's owners are therefore read before step 3's lists.

The skill lines are planned in step 6 and written after step 5's install. The owner confirms each proposal, also when told to proceed without asking; so does a list for another board that is not empty.

- [ ] Tests first, one per fence, `# onboard:phase-options` included (every id kept, `Close` added once, the three owner steps), over a hand-made `items.jsonl` (each reason above once; CRLF bodies; a run line of an untrusted item ignored), `# onboard:boards` with a stub `gh`, one owner's read failing; the plan and the report template name the lists; then the texts; commit `feat(execution): onboarding sets Phase Close and lists what will start`.

## Task 7.1: Whole change

- [ ] `grep -rniE "run line|task key|plan marker|run-line|keyless|issue keys" --include=*.md --include=*.mts --include=*.json . ` outside `openspec/`, `node_modules/`, `dist/`, `.agents/harness/` and changelogs: every hit is the planning side's own use, the fallback of the kind, or the leftover rule. The policy row "a run line added to an open item" stays (design, "Decided without you").
- [ ] `node scripts/modules.mts map` changes nothing it should not; `pnpm run format`; then `pnpm run check`, `node scripts/skills.mts validate`, `claude plugin validate .` pass; commit.
