# Repository features

What this repository actually implements, read from the code (`modules/`, `scripts/`, `.github/workflows/`) and the skill texts, with a short description of how each feature works. Features are grouped by the module that owns them, in the order of the module map ([`modules.md`](modules.md)), then the repo group. A feature whose code sits in one module but belongs to another stays under the module that holds it and names its owner. The last section records where the docs disagreed with the code, and what became of each case.

This file names no counts or tool versions on purpose: those change with almost every pull request. Each tool's version is in `modules/<module>/src/<tool>/tool.json`, and lists such as checklist items or specs are in their own folders.

Skills are of two kinds:

- **Tool skills** ship a Node tool. Its strict TypeScript source is in `modules/<module>/src/<tool>/`, and it is built into `modules/<module>/skills/<skill>/assets/<tool>/*.mjs`.
- **Instruction skills** are Markdown only. They hold only as the text an agent follows, except where a test noted below checks them.

## 1. telemetry

Instruction skill `agent-harness-telemetry` plus the shared code every harness tool copies.

| Feature | How it works |
| --- | --- |
| Sending | `modules/telemetry/api/lib/telemetry.mts` reads the endpoint from `~/.config/agent-harness/telemetry.json` (http or https only) and POSTs OTLP JSON to `/v1/logs` with a short timeout, swallowing every error. |
| Event contract | `contracts/harness-events/contract.json` defines the events. `scripts/harness-contract.mts check` (part of `pnpm run check`) fails on an unacknowledged change, or on a removal without a raised `eventVersion`. A skill test keeps `references/events.md` in step with the contract. |
| Guidance | Host wiring, onboarding order, when nothing is sent, and what each metric means and where `agent-stats` shows it. |

## 2. hook-runtime

Tool skill `agent-harness-hook-runtime`. The module also offers the install, config and state code that every harness tool shares, so all harness tools share one install model and one config file:

- **Copy and lock.** `install`/`update` copy the tool to `.agents/harness/<tool>/` and record a SHA-256 per file in `.agents/harness/lock.json` (`modules/hook-runtime/api/lib/install.mts`).
- **Refusals.** They refuse before writing anything when the installed copy was edited, has missing or extra files, or `install` finds a different version installed.
- **`check`.** It compares the copy with the lock.
- **Settings.** Each tool reads its own section of `.agents/harness.json` (`modules/hook-runtime/api/lib/config.mts`), and unknown keys in that section are errors.
- **No `remove`.** No tool has a `remove` command; each SKILL.md lists the manual steps.

| Feature | How it works |
| --- | --- |
| Environment requirements | The runtime depends on no particular agent host. `modules/hook-runtime/src/hook-runtime/lib/requirements.mts` lists, host-neutrally, what any host must provide: deny a tool call, identify tool calls, add context after a tool, on a prompt and at session start, block a turn end, report and survive compaction, identify subagents, and track background work. Each adapter declares in its own module which requirements it meets. |
| `capabilities` | Prints the requirement list and, per adapter, which requirements are met. It reads only the declarations and starts no handler. At session start, a handler event that needs an unmet requirement adds a notice. |
| Host adapters | Two adapters exist. The Claude Code adapter (`claude.mjs`, `lib/claude-adapter.mts`) maps hook payloads to harness events and maps results back: deny → `permissionDecision`, text → `additionalContext`, a turn-end block → `decision: block`. Notices on `Stop` and `SubagentStop` go out as `systemMessage`, which reaches the user only. The OpenCode adapter (`opencode/index.mts`) throws to deny, appends text, and delivers turn-end blocks with `session.synthetic({resume: true})`. |
| Handler dispatch | Handlers are installed tools whose `tool.json` has `handler: true` and whose copy matches the lock. They run in name order, each with its own budget, and a failing handler fails open with a notice. Deny wins, and texts are joined. `failClosed` turns a later failure into a deny (`lib/runtime.mts`). On OpenCode an event's work deadline is the largest budget among the subscribed handlers, not their sum. |
| Worker supervisor | Each handler runs in a worker thread. Child processes start through a shell barrier, so their process group is recorded before the command runs, and at the deadline they are terminated, then killed (`lib/supervisor.mts`). |
| Cross-worktree follow | When the agent works in another worktree of the same repo, the Claude Code entry imports that worktree's copy. It stays silent in a foreign repo. |
| Crash-test seam | When a handler arms a deny, the runtime publishes `{handler, phase}` on the `node:diagnostics_channel` channel `agent-harness:hook-runtime:arm`, which costs nothing with no subscriber. Tests subscribe through the `tests/support/reject-after-arm.mts` preload to simulate a crash; no test switch ships in the tool. |
| `harness.versions` event | At a root session start the runtime reports the installed tools, the config, the skills and the `buildFiles` contents as OTLP logs (`lib/versions.mts`). |

## 3. verify-gate

Tool skill `agent-harness-verify-gate`.

| Feature | How it works |
| --- | --- |
| Three triggers | **Edit:** the command runs with `VERIFY_TRIGGER=edit VERIFY_FILE=<path>`, filtered by `editFiles`. **Ticked task:** `tool.before` saves the checkbox counts of `taskFiles`, and `tool.after` runs the command when a count went up (`-`, `*` or `+` bullets; `x` or `X`). **Turn end:** a full run. Shell calls are fingerprinted, so edits made through the shell count too. |
| Changed-file list | Each run passes `VERIFY_CHANGED_FILES`: the diff against `base`, plus untracked files, plus files changed since the last pass. |
| Pass cache | A full pass on content that did not change while it ran records a content key. A later run on the same content and the same effective settings is skipped. Settings are compared after defaults are filled in. |
| Blocking | A failing turn end blocks the agent with the tail of the output. Repeats of the same failure are limited by `maxBlocks`, and blocks per session are capped too. An agent that edited nothing, or a root turn end while subagents still run, gets a notice instead. |
| `verify-pass` proof | Lets other tools' gates require a pass on the current content, for example before a push. |
| `run` command | `cli.mjs run` is a manual full run. |
| `harness.verify_run` event | Sent once per run that started the command, with any phases the command reported. |

## 4. hooked-rules

Tool skill `agent-harness-hooked-rules`. It still holds stop and guard code that belongs to `execution` and `superspec-guards`; its manifest lists each part as `misplaced`.

| Feature | How it works |
| --- | --- |
| Rule files | `.agents/hooked-rules/*.md`, with frontmatter keys `pointer` (required), `skills`, `commands`, `gates`, `stops`, `requires` and `exempt`. Invalid rules are reported at session start (`lib/rules.mts`). |
| Delivery | A rule's text is added to the agent's context when a matching skill loads (a tool call, a SKILL.md read or a `/name` prompt), or after a matching shell command. The command is masked first, so quotes, comments and heredocs never match. A per-context ledger delivers each rule once until the next compaction. |
| Gates | A `gates` regex denies a matching command once, and a retry passes. With `requires`, it denies every time until the named proofs pass (`verify-pass`, `head-review`). |
| Pointer block | `cli.mjs pointers [--check]` writes or checks the generated `## Hook-delivered rules` list in `AGENTS.md`. |
| Head-review proof | Belongs to `execution`. Used by the `cli.mjs head-review` command, the built-in proof, and CI (`head-review.yml`). It applies only to a PR that changes `openspec/changes/`. The PR body must carry exactly one `Head review: …, head <sha>` line inside the Superspec orientation section: between the first two `<!-- superspec:orientation -->` lines and above `## Decided without you`. None fails with `no Head review line`, two or more fail with `several Head review lines`, and a `Head review stopped` line never counts. Every commit after that sha must only change `openspec/changes/`, or be a merge of the base with no hand-resolved conflict. Details: `modules/hooked-rules/skills/agent-harness-hooked-rules/references/head-review.md`. |
| Stop handlers | `superspec-finalize-pending` (belongs to `superspec-guards`) blocks a turn end once while an applied change has neither a finalize receipt nor an archive. `conductor-phase-open` (belongs to `execution`) blocks while the conductor run mark `<git dir>/agent-harness/conductor-run.json` has an open phase with no hand-off. |
| Writable-child guard | Belongs to `superspec-guards`. Classifies child agents as search, review or writer. It denies a second writer, a review while a writer runs, and children backgrounded with `&`. |
| Foreground check | Belongs to `execution`. In a conductor run, a Claude Code `Agent` call without `run_in_background: false` is denied. |

## 5. commits

Tool skill `agent-harness-commits`.

| Feature | How it works |
| --- | --- |
| `lint --file / --title / --range` | Checks a commit message file, a PR title, or every non-merge commit in a range. For a file it strips comment lines using git's comment character and cuts at the scissors line. Checks are the header pattern and length, the body rules and the config-conventional rules, each set to error, warning or off. Warnings never fail the run. |
| Settings | Types, scope, header and title limits, squash suffix, pass patterns and the conventional rules. |
| Wiring in this repo | `.githooks/commit-msg` runs `lint --file` (enabled by `skills.mts install-hooks`), and `pr-title.yml` runs `lint --title` from the base commit. |

## 6. instruction-files

Tool skill `agent-harness-instruction-files`.

| Feature | How it works |
| --- | --- |
| `lint` | Takes a git snapshot of tracked and untracked files and checks: legacy patterns, the root `AGENTS.md` cap and required lines, nested node files and the node map, the `CLAUDE.md` mode (`none` / `import` / `symlink`), scoped rules in `.agents/rules`, always-on and moved rules, and the `.claude/rules` / `.claude/skills` links. It exits 1 on any error. |
| Settings | The `instruction-files` section holds the caps and the `claudeMd` mode. Any settings error stops every check. |

## 7. superspec-guards

Owns the Superspec guards of an agent session: the finalize stop and the writable-child guard. It has no code of its own yet; both features are held by `hooked-rules` and listed there (section 4).

## 8. planning

Instruction skills, with no content tests. Each breakdown skill and `task-publishing` has an "In a conductor run" section, which belongs to `execution`.

| Skill | How it works |
| --- | --- |
| `feature-rfc` | A need check, code reading, spikes, a direction check, a draft from `references/rfc-template.md`, a self-review with `references/review-checklist.md`, a review with the person, then closing. An accepted RFC moves to `openspec/design/archive/YYYY-MM-<feature>/` and is frozen; a change is a new RFC. |
| `rfc-breakdown` | Sorts milestones into done, Ready and Later. It runs `milestone-breakdown` for the Ready ones and writes outline tasks plus a planning item for the Later ones. Then it checks contracts, blockers and coverage across milestones and writes a tasks folder. |
| `milestone-breakdown` | Break down: vertical slices with acceptance criteria and keys `<rfc>/<milestone>/<n>`, plus dependency and coverage checks. Reconcile each task with merged code before it starts. Close the milestone. In a conductor run, a Superspec review replaces the person's review. |
| `task-publishing` | Publishes task files to a GitHub Project: one board per RFC, tracker milestones, issues with blocked-by links, sub-issues, and Phase, Area and Status fields. A dry run with diffs comes first, it searches every key before creating anything, never deletes, and re-running a stopped run finishes it. |

## 9. execution

### 9.1 Conductor (`project-conductor`, `modules/execution/src/conductor/`, installed into T3 Code, not a harness tool)

| Feature | How it works |
| --- | --- |
| Install into T3 | `cli.mjs install [--project]` copies the modules and templates into `<T3 home>/workflows` and registers the task, tick and smoke workflows. It refuses while runs or claims are open. `check` and `remove` complete the set. |
| Tick workflow | Runs on a timer, a GitHub webhook (HMAC-checked, closed issue or PR events only, deduplicated by delivery id and coalesced) or a hand start. For each board, under a board lock, it goes: preflight → read → repair half-made claims → settle merged work → reconcile runs → detect stuck threads → refresh → start Ready tasks → sweep (`tick.mts`). |
| Pace by `reconcileMinutes` | A timer tick skips a board until `reconcileMinutes`, rounded up to whole 10-minute timer periods, have passed since the board's last full pass (`lib/pace.mts`, store key `project-conductor/pass/<board>`). The pass is stamped with the time it started, and a pass due within half a timer period counts as due, so the varying time a tick takes to reach the board doesn't push the board a period late. Webhook and hand ticks always conduct the board. |
| Admission | An item starts when it is open, keyed, has no open blocker, has Status Ready, has trusted authors, its repository has a T3 project, and a `maxParallel` slot is free (`lib/ready.mts`, `lib/admission.mts`). |
| Phase picks the handler, never blocks | One table, `RUN_KINDS` in `lib/run-kind.mts`, maps each item to its run, initial prompt template and branch type: a plan marker → close run (`close.md`); Phase Planning → planning run (`planning.md`); Phase Outline → outline run (`outline.md`); anything else, including a missing field or an unknown value → task run (`start.md`). From attempt 2 on, the matching `restart-*.md` template is used. No Phase value keeps an item from starting. |
| Task run | Claims the item (assignee, Status In progress, Attempt, Run phase `plan`, a `<type>/<n>-<slug>` branch). Then: a plan turn on the plan model → a check that exactly one change folder was pushed → a switch of the thread to the implement model, with a fresh session → an apply turn → a check of the PR → the care loop (`task-run.mts`). |
| Care loop | Each round reads the PR fresh and acts on the first case that holds: disarm auto-merge on an unreviewed head, a care turn for failed checks, conflicts, remarks or drafts, wait for checks, update the branch, arm auto-merge, request a reviewer, or wait (`care-run.mts`). |
| Item runs | Planning, close and outline items run one thread on the plan model, with no model switch, no commit and no PR. The run counts as done only once the issue reads as closed (`item-run.mts`). An outline run finishes "Replace outlines" for its one outline: it moves the blocker links to the replacing tasks, detaches the outline and closes it as not planned. When the milestone has not been broken down, or the replacement table leaves the outline out, it asks the owner instead. |
| Stuck and restart | A thread in `plan` or `implement` is dead when it is missing, archived, failed or idle too long. It gets one automatic restart per attempt, up to `maxAttempts`: `blocked` label and comment → cancel → interrupt → re-claim with the next Attempt → a new thread that resumes the same phase (`lib/stuck.mts`, `lib/restart*.mts`). |
| Owner questions | A thread's `question` result adds a comment and the `blocked` label, sends a board notice, and asks the owner on the Workflows page to answer or take over. Only task runs ask; the tick never does. |
| Owner commands | `cli.mjs status`, `tick`, `start --issue`, `answer`, `cancel`, `resume`, `restart … attempt N`, `smoke`, `secret` and `register-hook`. Each control command first checks that the board names this server. |
| Settings block | Read from the board readme: `conductor`, `boardThread`, `maxParallel`, `reviewRounds`, `reconcileMinutes`, `maxAttempts` and the `model.*` roles (`lib/settings.mts`). |
| Smoke test | Checks the settings, the models, the keeper folder, and the board fields and options the preflight needs (Status `Ready` and `In progress`, the run fields), using the same check as the preflight. Then a store round-trip, and two turns in one thread that must return the same random word. A board that passes smoke can start tasks. |
| Onboarding | Agent-run steps in SKILL.md and `references/onboarding-github.md`: fields, repositories, workflow files, settings block, secret, smoke, webhooks, activation. |

### 9.2 Task-run protocol (`task-run`, instruction skill)

What a task thread does inside a conductor run:

- It keeps the run mark and its step hand-offs, which the hooked-rules stop handler enforces.
- It reports each step as one of the defined result kinds, and never waits for the owner inside a turn.
- It parks a task that needs a device.
- It opens one PR with `Closes owner/repo#n`, and puts follow-up issues on the board in Backlog.
- It keeps a fix ledger with a limit per root cause.
- In a close run, it closes a milestone only after the owner says yes on the Workflows page.

## 10. onboarding

Instruction skills that set a repository up. `superspec-setup/references/decision-policy.md` has "In a conductor run" rows, which belong to `execution`.

| Skill | How it works |
| --- | --- |
| `superspec-setup` | **Onboard:** preflight → `openspec init` → clone the `raidenyn/superspec` fork and stamp `.superspec-source.yaml` → `schema: superspec` → register the lifecycle action → copy the decision policy and the reminder rule. **Update:** a three-way merge against the stamped commit. **Migrate:** moves an unstamped or hand-edited copy onto the fork, with an undo. Its marked shell blocks run for real in temporary repos in `modules/onboarding/tests/integration/`. |
| `harness-audit` | A read-only audit. It profiles the repo, rates each checklist item as Present, Partial, Missing or N/A with evidence, researches tool options for each gap, and returns a prioritized TODO table in phases. |

## Repo group

What belongs to no module: distribution, the repository's own scripts, tests and CI.

### Distribution

| Feature | How it works |
| --- | --- |
| One plugin per skill | `.claude-plugin/marketplace.json` has one entry per `modules/<module>/skills/<name>/` with `source: ./modules/<module>/skills/<name>`. `node scripts/skills.mts validate` enforces a one-to-one match. |
| Versioned Pages catalogs | `skills.mts build-pages --version X --out DIR` copies every skill to `opencode/<name>/` and stamps `metadata.agentic-development-skills-release` into its SKILL.md. It writes `opencode/index.json`, `claude/marketplace.json` (each plugin gets a `git-subdir` source pinned to `ref: v<version>`) and `index.html`. It builds in a temporary folder and renames it into place. |
| Manual release | `release.yml` runs on dispatch from `main`, one run at a time. semantic-release (`.releaserc.json`) takes the bump from Conventional Commits: breaking → major, `feat` → minor, anything else → patch. It refuses to tag unless `validate` and `build-pages` pass, then creates the GitHub release. The Pages job picks the newest published release with `scripts/pages-release.mts`, checks out its tag, builds and deploys. |
| Orphan-tag guard | `pages-release.mts` compares the tags merged into `origin/main` with `gh release list`. A stable tag that has no release fails the job with "See README → Releasing → Recovery". |

### Development tooling

| Feature | How it works |
| --- | --- |
| Module manifests | Each `modules/<module>/module.json` declares the module's layer, the modules it uses, what it offers (`api/` files, contracts, extension points), its specs, the tools it builds and its `misplaced` parts. `modules/repo.json` lists the specs of the repo group. |
| Module boundary check | `node scripts/modules.mts check` (`pnpm run check:modules`) fails on an import or skill-text crossing between modules that the manifests do not allow, on a link between skills that breaks in the published layout, on a `misplaced` entry whose text is gone, and on a crossing missing from, or stale in, `modules/crossings.json`. Against the verify base, that list and the `misplaced` entries may only shrink. |
| Module map | `node scripts/modules.mts map [--check]` writes or checks `docs/modules.md` and the generated block of every module's `AGENTS.md` from the manifests. |
| Skills CLI | `scripts/skills.mts` has these subcommands: `new --module <module> <name> <desc> [--category]` (template in that module plus marketplace entry), `validate`, `build-pages`, `check-commit-msg` (wraps the installed commits tool) and `install-hooks` (sets `core.hooksPath=.githooks`). |
| `validate` | Errors: name format and reserved names, the folder/name/entry match, a skill name found in two modules, a missing or over-long description, `<`/`>` in it, a description that does not start with "Use when", non-string metadata, a marketplace entry with a wrong `source`, no skill, a duplicate, or a `version` key. Warnings: non-spec frontmatter keys, and a SKILL.md over the line guideline (`scripts/skills/validate.mts`). |
| Build | `scripts/build.mts` reads the tools from the module manifests, type-strips `modules/<module>/src/<tool>/*.mts`, rewrites imports to `.mjs`, copies the `api/` files each tool lists in its manifest (and every `api/` file those import), formats with Biome and adds a "Generated from" header. `--check` reports drift. |
| Verify command | `scripts/verify.mts` is the gate's command. On an edit it runs only that file's checks. On a task tick or turn end it runs what `scripts/affected.mts` selects from `VERIFY_CHANGED_FILES` (an import graph for unit tests, plus path rules, including the module boundary check), or the full set when there is no list. It never runs integration tests. |
| Verify pass record | `scripts/verify-cache.mts` records passes per unit in `<git dir>/verify-cache/` and skips a unit that later changes would not select again. `VERIFY_NO_CACHE=1` turns it off. |
| Test runners | `scripts/unit-tests.mts` packs unit test files across cores, longest first. `tests/support/unit-preload.mts` makes every child-process start throw. Integration tests run with a temporary HOME and git config (`isolate-home.mts`), and time is injected (`clock.mts`, `test-clock.mts`). Each module keeps its tests under `modules/<module>/`; tests that span modules stay in `tests/`. |
| CI | `validate.yml` runs validate, the build check, the module boundary check, typecheck, lint, all tests, the contract check, each harness tool's `check`, `pointers --check`, the instruction lint and `claude plugin validate`, plus a job for the shipped tools on the oldest supported Node. The other workflows are `pr-title.yml`, `head-review.yml`, `project-ready.yml` and `release.yml`. |
| Self-hosted harness | The repo installs its own harness tools in `.agents/harness/`, wired through `.claude/settings.json` and `opencode.json`, with its rules in `.agents/hooked-rules/`. `pnpm run harness:update` rebuilds and updates them. |
| Code limits | Biome fails a function over the complexity or length limit. `tsconfig.json` is strict, with `erasableSyntaxOnly`. |
| OpenSpec | `openspec/config.yaml` uses the Superspec schema with a `change.apply.completed` lifecycle action. Capability specs are in `openspec/specs/`, the decision policy in `openspec/decision-policy.md`. |
| Backlog/Ready sync | `scripts/project-ready.mts`, run by `project-ready.yml` on issue close or reopen, nightly and by hand, moves items between Backlog and Ready depending on whether their blockers are closed as completed. It reads user-owned boards only: organization boards are not supported yet, even though the conductor itself supports them. |

## Reconciliation: docs vs code

Status after this branch: **fixed**, **open** (not addressed yet) or **answered**.

| # | Finding | Status |
| --- | --- | --- |
| 1 | The README stated an exact checklist count that had gone stale. | Fixed: the README and this file no longer state counts or versions. |
| 2 | The marketplace said `feature-rfc` can "amend" an RFC; the skill forbids amendments. | Fixed in `marketplace.json`. |
| 3 | The marketplace text for `milestone-breakdown` leaves out the reconcile-before-start mode. | Open. |
| 4 | The README listed implementation details: per-file layout, what each check runs, release internals. They went stale. | Fixed: the README now says what each part is for and why; how it works lives here and in each SKILL.md. AGENTS.md got the same treatment. |
| 5 | AGENTS.md said `validate` enforces all conventions, but "Use when" and "no `version`" were not checked. Double-checked in `scripts/skills/validate.mts`. | Fixed: `validate` now enforces both. AGENTS.md marks the two warning-only rules and points to the full list of reserved names. |
| 6 | The `hooked-rules-delivery` spec required hook-runtime 0.3.0; the code requires 0.8.0. A code comment said 0.2.0. | Fixed: spec and comment updated (hooked-rules patch bump). |
| 7 | The `conductor-rules` spec said a board is read in one query. | Fixed: the spec lists the reads the code makes. |
| 8 | The `task-run-thread` and `conductor-tick` specs had scenarios from the thread-based conductor. | Fixed: rewritten to current behaviour ("Instruction without a Run line", "Board does not name this server"). |
| 9 | `openspec/changes/publish-skills-releases` was fully done but never archived. | Fixed: archived, and its specs synced into `commit-message-convention`, `skill-distribution-catalogs` and `skill-release-pipeline`. |
| 10 | The head-review docs said only that the PR body needs a `Head review:` line. | Fixed: `references/head-review.md` now gives the exact placement rules and an example. The code (`parseRecord` in `modules/hooked-rules/src/hooked-rules/lib/head-review.mts`) requires: the section between the first two `<!-- superspec:orientation -->` lines, with fewer than two markers meaning no record; only lines above `## Decided without you`; a line starting `Head review: ` or `- Head review: ` (so `Head review stopped` never counts); exactly one such line; and a final `, head <7–40 hex chars>`. Each violation has its own failure text. The section is fixed so that a `Head review:` line quoted in a log or comment elsewhere in the body can never pass the check. |
| 11 | The capability table marked every capability supported on both hosts, so the "missing capability" notice could never appear, and the repo was written around concrete hosts. | Fixed: host-neutral environment requirements, declared per adapter (see section 2). |
| 12 | hook-runtime `check` never checks the plugin entry in `opencode.json`. | Open. |
| 13 | Installing the same version with different file hashes overwrites the copy instead of refusing. | Open. |
| 14 | A test-only fault switch (`HOOK_RUNTIME_TEST_REJECT_AFTER_ARM`) shipped in `claude.mts`. | Fixed: replaced by a diagnostics channel and a test preload. |
| 15 | The hook-runtime SKILL did not say that Claude Code `SubagentStop` notices go to the user only, or how the OpenCode deadline is computed. | Fixed in the SKILL. |
| 16 | The verify-gate SKILL said any settings change reruns; it compares effective settings. It also gave only one tick syntax. | Fixed in the SKILL. |
| 17 | A board without the `Phase` field, or with an unknown value, started nothing, and Outline items were refused. Smoke never checked the fields the preflight needs. | Fixed: Phase only picks the run and its initial template, never blocks a start, and Outline items get their own outline run. Smoke checks the preflight's field gaps. |
| 18 | `reconcileMinutes` was parsed but never used. | Fixed: it paces timer ticks per board (see 9.1). |
| 19 | The Run phase option `closeout` is created during onboarding, but no code reads or writes it. | Open. |
| 20 | `cli.mjs tick` and `restart` handle a tick that asks the owner (`tick … asks the owner; answer it with cli.mjs answer …`), which never happens. | Answered. The tick is designed with no owner step: the `conductor-tick` spec allows it no agent step beyond two helper turns. It runs inside the board lock, so a question there would stall every other board action, and it has no run record, so `cli.mjs answer` would refuse the answer anyway. Every owner question belongs to a task run (`turns.mts`, `care-run.mts`); `tick.mts` imports nothing that asks. The branch has been defensive dead code since the tick was introduced (#193) and can be removed. |
| 21 | The care loop asks `go on` / `stop`, but `board-thread.md` does not list `go on`. | Open. |
| 22 | `secret --stdin` is said to read "without echo"; it only reads stdin. | Open. |
| 23 | A plain `install` stores the current folder as the keeper; the docs mention only `--project`. | Open. |
| 24 | `scripts/project-ready.mts` reads only user boards, so organization boards are not synced, though the conductor supports them. | Deferred: documented as not supported yet (here, in the README, in task-publishing and in the `board-ready-sync` spec). |
| 25 | task-run thread rules (fix ledger, Head review guard, follow-up writes) are not checked by the conductor. | Expected: the conductor checks only the plan and implement facts and runs its own care loop. |
