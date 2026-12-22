## Design Summary

Two cuts, one pull request. After them `modules/crossings.json` holds no crossing and no manifest holds
a `misplaced` entry.

**Part A, the rule engine.** Today `hooked-rules` is both the framework that delivers rules through hooks
and the home of code that belongs to `execution` and `superspec-guards`. The framework becomes a module of
its own, `rule-engine`, with its own installed tool on top of `hook-runtime`. It offers an extension point:
an installed tool can be a *plug-in* that ships rule files and, optionally, stops, proofs, a tool-call
guard and a slot in the session state. The engine finds plug-ins in `.agents/harness/lock.json` at run
time and names none of them.

| Module | Tool | What it ships after the change |
| --- | --- | --- |
| `rule-engine` (new) | `rule-engine` (new, the only handler) | rule grammar, delivery, ledger, session state, gates, turn-end stops, pointer block, repository rules |
| `hooked-rules` | `hooked-rules` | generic rules only: `push-verified`, `search-first`, `harness-read-only` |
| `execution` | `conductor-guards` (new) | rules `conductor-run`, `head-review-ready`; the conductor stop, run mark and owner claim, the foreground check, the `head-review` proof and its CI command |
| `superspec-guards` | `superspec-guards` (new) | rule `superspec-finalize`; the finalize stop, its arming and change set, the writable-child guard |
| `commits` | `commits` | rule `commit-types` beside the checker, which still works without the engine |

A plug-in's install and update refuse, changing nothing, when the engine is missing or too old. `commits`
is the exception: its checker needs no engine, so it installs alone and its rule waits for one.

**Part B, the board task contract.** `planning` and `execution` stop naming each other. They meet at
`contracts/board-tasks/`: the marker lines of an issue body, the fields the conductor reads, the line that
names the skill that runs an item, and what an unattended run promises to the skill it starts. The
planning skills write `<!-- run: <skill> -->` as the second line of planning, plan and outline items. The
conductor starts whichever skill that line names. The planning skills get a generic `Unattended mode`
section that any runner can invoke, and the run steps that are about milestones move into them; `task-run`
keeps only the protocol. An item without the line is held, and the board thread is told which line to add.

Two small leftovers go with it: the conductor rows of the decision-policy template move from
`superspec-setup` to `project-conductor`, and the telemetry guide stops naming the verify gate's skill.

## Outcome

Outcome: ready
Authority: the task file (issue #208, from the accepted module restructure) and the owner's decisions of
2026-12-21 and 2026-12-22 under Key Decisions.
Assumptions:
- A handler can load an installed sibling tool at run time. Experiment, 2026-12-22, scratch repository,
  removed afterwards: with a handler tool `eng` and a non-handler tool `pack` in the lock, the real
  `loadHandlers` and `createRuntime` of `modules/hook-runtime/src/hook-runtime/lib/runtime.mts` ran the
  handler in its worker; it imported `../pack/plugin.mjs` and ran `git` through the supervisor's `spawn`
  on the plug-in's behalf. The dispatch returned the plug-in's deny, with no problem reported, in 143 ms.
- Only tools whose `tool.json` has `"handler": true` are loaded by the runtime, so a plug-in tool without
  it is never dispatched twice — `loadHandlers`, same file, same experiment.
- A session's state is already one file under one lock with separate lists for the conductor stop
  (`runStops`), the finalize stop (`stops`, `changes`, `applied`) and the child guard (`children`, `known`,
  `ended`) — `modules/hooked-rules/src/hooked-rules/lib/session.mts`. No list is read by two owners.
- The two stops share only the block text helper, the 40-record cap and the release —
  `conductorPart`, `finalizePart` and `stopWrite` in `handler.mts`. Predicate-name order gives
  `conductor-phase-open` before `superspec-finalize-pending`, which is today's order.
- The only code one new plug-in needs from the other is `isChildTool` (`lib/foreground.mts` imports it from
  `lib/children.mts`); `execution` already uses `superspec-guards`.
- `node scripts/harness-pin.mts` works in a temporary checkout and copies nothing when a tool's update
  fails (`install`, `apply`), so a plug-in that refuses without the engine cannot half-update a repository.
- `.github/workflows/head-review.yml` passes with a notice when
  `.agents/harness/hooked-rules/lib/head-review.mjs` is absent on the base commit. Moving the check without
  changing the workflow would therefore switch the check off silently.
- The conductor chooses an item's run kind from the plan marker and the Phase
  (`modules/execution/src/conductor/lib/run-kind.mts`) and writes the skill name from the template file, so
  the skill can come from the item body without changing the kind table. The body is already read, and
  `trustReason` already limits who may have written it.
- `offers.contracts` in a manifest is a list of paths under `contracts/`, with no single-owner rule
  (`module-structure`, Requirement: Module manifest), so both modules can declare the same contract.
Constraints:
- `openspec/decision-policy.md`: a change that is not backward compatible needs the owner; the owner
  settled the migration below. No new dependency is added.
- `AGENTS.md`: source in `modules/<module>/src/<tool>/`, shared code in `api/`; one `tool.json` bump per
  tool per pull request; `dist/` and `.agents/harness/` are never edited by hand; function limits of the
  linter are not raised; tests assert on no wall-clock time; shipped tools use Node built-ins only.
- `modules/crossings.json` and `misplaced` may only shrink (`module-boundary-checks`).
- `.agents/hooked-rules/repo-harness-event-contract.md`: the event contract is not touched.
- No existing check, rule text, guard or guide is dropped by the move; each one is found again in its new
  home (owner's standing preference for replacements).
- `openspec archive` runs in the same pull request.

## Approach and alternatives

Chosen: an engine that discovers installed plug-ins, and a written contract with the skill named in the
item.

Considered for part A:

- **Compile the plug-ins into one tool at build time.** One installed tool and no migration, but
  `hooked-rules` would still ship code that belongs to others, and installing `execution` would not mean
  anything in the target repository. Rejected by the owner: the rules belong to their modules, and those
  modules need the engine installed.
- **Put the engine inside `hook-runtime`.** One tool fewer. Rejected with the owner: the runtime is the
  host adapter that `verify-gate` needs too, with a slow-moving contract; a rule grammar, a ledger and
  session state would be forced on repositories that want only the verify gate.
- **Each plug-in is a handler of its own.** No engine contract, but every tool would need its own session
  lock and stop records, two blocks at one turn end would no longer merge into one, and a deny by one
  handler could not undo a start another one recorded.

Considered for part B:

- **`execution` declares that it uses `planning`.** The crossings would vanish from the list and stay in
  the text. Contradicts the owner's decision that the two work without each other.
- **A setting on the board that maps a kind to a skill.** Works, but the item no longer says how it runs,
  and every board needs the setting. The owner chose the item.

## Key Decisions

- 2026-12-21, owner (archived change `modularize-project`), on the glue rule "when module A uses module B,
  the glue lives in A, and B offers a named extension point. B never names A": "Agree".
- 2026-12-21, owner, same record, on planning and execution: "RFC skills should be able to work
  independently from the Project executions and vice versa." On the shared task file and board format, the
  generic unattended mode and "execution runs whichever skill the board item names": "Sounds like exactly
  as a contract between the modules".
- 2026-12-21, owner, same record, on the head-review proof: "It requires deterministic scripts, so it
  blongs to executions."
- 2026-12-22, owner, on the size of the change: "Both parts in one PR".
- 2026-12-22, owner, on the shape of the cut: "Let's clarify the structure first. The rules should belong
  to executor and superspec-guard modules. The modules should depend on hooked rule engine, not
  hooked-rules module (the module is about generic rules). Installing any of the 2 modules should also
  require installation of the hooked rule engine."
- 2026-12-22, owner, on the engine and `hook-runtime` (own question: "Do we need to separate hook-runtime
  and rule-engine? What would you suggest?"): chose "Separate engine (Recommended)". The option said that
  repositories using hooked-rules today must migrate, and that the migration is documented but not done
  here.
- 2026-12-22, owner, on board items that name no skill: "Hold it and tell you (Recommended)".

## Work decisions

Design: detailed — two implementers could choose incompatible plug-in contracts, session layouts and marker formats from the summary alone.
Planning: detailed — the opt-in row for tasks-only planning is absent, and the moves have an order and intermediate states a checklist cannot express.
Execution: direct — each task builds on the files the one before moved, so no two deliverables have separate write scopes.

## Review mode

Mode: per-artifact
Source: criteria
- Downstream cost: fails — the plug-in contract decides four tools, their tests and most of the spec deltas.
- Reversible: fails — requirements are removed or renamed, and installed repositories need a config and install migration.
- No staged review required: holds — the incompatible change was put to the owner in this brainstorm, and the planned work reaches no other Ask or Stop row.

## Decided without you

- Review mode: per-artifact, by the criteria.
- Reviewer: claude-opus-5-6 at medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Reviewer: claude-opus-5-6 at medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Names: module and tool `rule-engine`, tool `conductor-guards` in `execution`, tool `superspec-guards` in
  the module of that name. The `hooked-rules` module, tool and skill keep their names.
- Settings: one section `rule-engine` with `rules` and `stops`, in place of the `hooked-rules` section.
  Plug-ins have no section.
- Session state and ledgers move to `agent-harness/rule-engine/` and start empty; a session that is open
  during an update may see one rule or reminder a second time.
- Unchanged on purpose: repository rules stay in `.agents/hooked-rules/`, and the pointer block in
  `AGENTS.md` keeps its heading and its markers, so no repository rewrites its rules.
- A plug-in that cannot be loaded is skipped and reported at session start and by `check`; it does not
  stop the other rules.
- The skill line is `<!-- run: <skill> -->`, the second line of the item body, directly below the key.
- The three new `agent-harness-*` skills join the marketplace group `harness-daily`, also the one in `execution`: they
  document an installed tool, as the rest of that group does.
- Ordinary tasks carry no skill line: the conductor plans and implements them with OpenSpec, as before.
- `contracts/board-tasks/` belongs to neither module; both list it under `offers.contracts`.
- This repository's own `.agents/harness/` stays on its pinned release. Its migration needs a release that
  holds the new tools, so it is a follow-up.
- The instruction of every board item, also of a close and an outline, holds the reviewer sentence.
- The question record of an unattended run keeps the name `conductor-questions.md`, so runs under way go on.
- `superspec-setup` keeps working with `hooked-rules` 0.17 and older.
- Board onboarding rewords two policy rows only where they hold a wording shipped earlier.
- The specs are validated without `--strict`: it warns about long requirements, as it does for most current specs.
- The Purpose texts of five current specs are corrected by hand, because a delta cannot change them.
- Apply: `origin/main` (#218, protected paths) was merged in; protected paths now live in `rule-engine`, a denial
  starts with `rule-engine:`, `hooked-rules` is 0.19.0 and the deltas carry #218's requirements.
- Apply: the harness lock is read beside the harness folder, so a worktree whose harness differs uses its own.
- Apply: a shipped rule's stop that is off fails `check`, not install; `hooked-rules pointers` fails on an enabled
  rule that no installed plug-in ships.
- Apply: the breakdown skills' three unattended references each state the tasks-folder and trust rules, because a
  skill installs alone.
- Deferred minor: the documents say a broken plug-in is not reported on the denial of a protected-path edit; the
  code leaves the report off every denied edit call.
- Finalize: `main` (#219, tiered verification) was merged in; its pre-PR rule example, its test and the reference
  test now use the `rule-engine` tool, which is what delivers a repository's own rules.

## Open Questions

None.

## Questions to the owner

### 2026-12-22: One pull request or two

Question: "Issue #208 (remove the module crossings and misplaced code) says it is probably several changes,
but a conductor run opens one pull request. How much should this one hold?" Options: part A (hooked-rules)
now and part B (planning and execution) as a follow-up, both parts in one pull request, or part B now.

Answer: "Both parts in one PR"

### 2026-12-22: Where the plug-ins live

Question: "How should `execution` and `superspec-guards` plug their stops, proofs and guards into
hooked-rules?" Options: collected at build time into the one hooked-rules tool, or separate installed tools.

Answer: "Let's clarify the structure first. The rules should belong to executor and superspec-guard
modules. The modules should depend on hooked rule engine, not hooked-rules module (the module is about
generic rules). Installing any of the 2 modules should also require installation of the hooked rule
engine."

### 2026-12-22: Is the engine separate from hook-runtime

Question: "Is this the structure you mean? A new `rule-engine` module and tool delivers rules and runs
gates and stops, but contains no rules. `hooked-rules` keeps only the generic rules. `execution` and
`superspec-guards` own their rules and code, ship as small separately installed tools, and refuse to install
without the engine. Repositories that use hooked-rules today must migrate, which I would document but not do
here."

Answer: "Do we need to separate hook-runtime and rule-engine? What would you suggest?"

Question: "Which structure should I plan?" Options: a separate engine tool on top of `hook-runtime`, the
engine merged into `hook-runtime`, or two modules built into one tool.

Answer: "Separate engine (Recommended)"

### 2026-12-22: Board items that name no skill

Question: "The conductor will run the skill that a board item names, but planning, plan and outline items
already published name none. What should happen when such an item becomes Ready?" Options: hold the item and
tell the owner in the board thread, or use a default skill per kind from the board settings.

Answer: "Hold it and tell you (Recommended)"
