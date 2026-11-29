# RFC: Own the Superspec schema in a fork and install it with a superspec-setup skill

| Field | Value |
|---|---|
| Status | Accepted |
| Author | Claude, drafted with the decider |
| Decider | Repository owner (raidenyn) |
| Review by | 2026-12-06 |
| Created / Updated | 2026-11-29 / 2026-11-29 |
| Links | Fork: [raidenyn/superspec](https://github.com/raidenyn/superspec). Upstream: [danielhanold/superspec](https://github.com/danielhanold/superspec). Supersedes in part [RFC: Run the tasks of a project board unattended](../2026-11-unattended-task-runs/rfc-run-board-tasks-unattended.md) (Schema override, PR flow, Settings rule-file entry, M2 dependencies, M5 outcome) and replaces [ADR: Override the schema's owner stops with a hooked rule](../2026-11-unattended-task-runs/adr-override-schema-stops-with-a-hooked-rule.md). Supersedes in part [ADR: Archive before the pull request is ready](../2026-11-unattended-task-runs/adr-archive-before-review-and-watch-from-the-thread.md) (archive order, approval check). Builds on [ADR: Decide by a fixed policy](../2026-11-unattended-task-runs/adr-decide-by-policy-and-ask-in-the-thread.md) |

Reading order: [Summary](#summary) and [What changes](#what-changes) (2 min) · add [How it works today](#how-it-works-today), [Proposal](#proposal), [Contracts](#contracts), [Milestones](#milestones), [Drawbacks and risks](#drawbacks-and-risks) (10 min) · [Decisions to approve](#decisions-to-approve) last.

## Summary

The `superspec` OpenSpec schema becomes ours, maintained in the fork `raidenyn/superspec`, and a new
`superspec-setup` skill in this repository onboards a repository or migrates and updates an older or
hand-edited Superspec without losing its edits. The fork fits current OpenSpec (2.2.0, no `/opsx:*`) and
Superpowers (7.0.2). The owner's questions stay in brainstorm; after it, the agent decides by the
repository's decision policy file and carries the change through verify, archive and a pull request (PR)
until it merges. The same schema drives every task, started by hand or by the conductor, which keeps
orchestrating at project level. Every rule lives in one file; hooked rules only remind. Migrating the owner's
repositories is out of scope. No point is left open for the decider's call.

## Problem and context

Three repositories run `superspec`: this one, `line-mcp` and `veles-android` (measured, 2026-11-29).

- **It does not fit current OpenSpec.** OpenSpec 2 replaced `/opsx:*` with skills; upstream `e1c8f41`
  still uses it 26 times in `schema.yaml` and templates (measured).
- **Repository rules are scattered and duplicated.** `veles-android` rewrote its copy into a private "v5"
  (918 lines, `597ee2c6`) and states its closeout three times: in the schema, in a hooked rule and in
  `openspec/config.yaml`; `superspec-init --force` would erase the schema part. This repository restates
  a step in a hooked rule.
- **It hands procedural steps back to the owner.** Finalize "offers to open a code-review PR"; the
  OpenSpec skills add "ask me to apply it" and "sync first?", each an owner action.

## How it works today

Setup lives in `~/.config`: `superspec-init` and a `superspec-setup` skill. Each step skill calls `openspec instructions`, which returns the artifact's `instruction` from `schema.yaml`
plus `openspec/config.yaml` `context`, `rules` and `operations.<op>.guidance`; there is no schema-wide
instruction field.

```mermaid
---
title: Today
---
flowchart LR
  UP[danielhanold/superspec] -->|copied by superspec-init| R1[repo copy]
  UP -->|copied, then hand-edited| R3[veles-android copy]
  CLI[OpenSpec CLI] -->|writes| SK[openspec-* skills]
  R1 -->|instructions| SK
  SK -->|steer| AG[Agent]
  HR[hooked rules] -->|override schema stops| AG
```

Legend: boxes are repositories, tools or the agent; arrows say how the source feeds the target.

Upstream: one author, 71 commits in May 2026, MIT (measured); the fork is even with it.

**Prior art.** The [decision policy ADR](../2026-11-unattended-task-runs/adr-decide-by-policy-and-ask-in-the-thread.md)
covers only conductor runs. The [schema override ADR](../2026-11-unattended-task-runs/adr-override-schema-stops-with-a-hooked-rule.md)
avoided schema edits that updates would undo; a three-way update removes that reason.

## Goals and non-goals

**Goals**

- **Current versions.** The fork's schema names only OpenSpec 2 skills (no `/opsx`, checked by `grep`)
  and only Superpowers skills that exist in 7.0.2; `openspec schema validate superspec` passes on 2.2.0.
- **Per-repository customization.** Each repository rule lives in one file; an update keeps every edit
  or asks about a contradiction.
- **More automation.** Questions happen in brainstorm. After it, a change reaches a ready PR with green
  checks and no owner action, and the agent handles checks, conflicts and comments until merge.
  Baseline: at least two prompts per change (PR offer, archive confirmation) plus two fallback
  questions (`schema.yaml` lines 316-321).
- **Setup from this repository.** `superspec-setup` onboards, migrates and updates, losing nothing.
- Counter-metric: a question the decision policy marks "ask" still reaches the owner.

**Non-goals:** migrating the owner's repositories (later, with the skill); CI in the fork; changing
OpenSpec or Superpowers; prescribing how a PR is watched.

## What changes

| Component | Today | Proposed | Change | Decision / milestone |
|---|---|---|---|---|
| Schema source | upstream | `raidenyn/superspec`, `superspec` v6 | CHANGED | [Schema source](#schema-source), M1 |
| `/opsx` references | 26 in schema and templates | OpenSpec 2 skill names | REMOVED | M1 |
| Finalize | merge back, push, offer PR | merge back, archive, draft PR (monitored), green and addressed, ready, merge | CHANGED | [Ship flow](#ship-flow), M1 |
| Questions | asked at any step | brainstorm; later only where the policy says ask | CHANGED | M1 |
| Decision policy file | ADR, conductor runs only | one file per repository, from a template | NEW | [Policy home](#policy-home), M1 |
| `superspec-setup` skill | in `~/.config`, runs `superspec-init` | in this repo: onboard, migrate, update | NEW | M1, M2 |
| Repository rules | restated and overriding each other | each rule in one file | CHANGED | [Single source](#single-source), M2 |
| Superspec reminder | none | template the skill installs | NEW | [Single source](#single-source), M1 |
| `task-run`, unattended-runs M2 outlines | override stops; restate steps | handshake only; outlines shrink ([Appendix](#open-tasks)) | CHANGED | [Supersedes](#supersedes), unattended-runs M2 |
| `superspec-finalize-pending` stop | releases once `finalize.md` exists | unchanged | UNCHANGED | [Post-archive gap](#drawbacks-and-risks) |
| `superspec-init`, old setup skill | in `~/.config` | the owner removes `~/.config/opencode/skills/superspec-setup`, its `~/.claude/skills/` link and `~/.config/superspec/superspec-init` by hand before M1's test | REMOVED | M1 |
| Owner's repositories | upstream or edited copies | unchanged until migrated later | UNCHANGED | — |
| `openspec-*` skills, Superpowers | external | unchanged | UNCHANGED | — |

```mermaid
---
title: Proposed
---
flowchart LR
  UP[danielhanold/superspec] -->|merged if it changes| FK[raidenyn/superspec]:::new
  FK -->|three-way update| SC[repo schema copy]:::changed
  SS[superspec-setup skill]:::new -->|onboard, migrate, update| SC
  SS -->|creates from template| DP[decision policy file]:::new
  SC -->|instructions point to| DP
  SK[openspec-* skills] -->|fetch instructions| SC
  SK -->|steer| AG[Agent]
  classDef new fill:#d4f4dd,stroke:#2b8a3e
  classDef changed fill:#fff3bf,stroke:#e67700
```

Legend: green is new, yellow is changed; arrows say how the source feeds the target.

## Proposal

**Remove `/opsx`.** Every `/opsx:<cmd>` in the schema folder becomes the skill `openspec-<cmd>-change`;
the six in use are `apply`, `continue`, `verify`, `archive`, `new`, `ff` (measured). Routine.

**Ship the change** ([Ship flow](#ship-flow), agreed). The draft PR has a Conventional Commits title;
an existing PR is updated. Its body orients the reviewer and lists calls under "Decided without you".

**Monitor by outcome** (agreed): fix failed checks, resolve conflicts, address comments; how to watch is
the host's business. Only write-access comments count; the agent never merges.

**Question boundary: agreed.** Questions belong in brainstorm. After it, the agent decides by the
[decision policy](#policy-home) and lists its calls in the PR. Each later step's instruction gets one
paragraph: follow the policy; when done, go on, never offer it. The archive skill reads no schema step,
so finalize answers its confirmations: "sync first?" is "Sync now"; incomplete or sync-blocked work is a
failed step that reports, never "proceed".

<a id="one-schema"></a>**One schema, every session: agreed.** There is no unattended mode. Differences come
from what a task starts with, not from a switch or an overlay:

| Single source | Holds |
|---|---|
| `project-conductor` | the project level: Ready tasks, claims, slots, task threads, model switch, merged work, milestone close |
| `task-run` | only the conductor handshake: run mark, phase report, resume after the model switch; it points to the schema for the steps |
| schema copy | every task step from brainstorm to merge, including the overrides of OpenSpec and Superpowers skills, in the step that runs each skill |
| `openspec/decision-policy.md` | decide, ask or stop, including rows only conductor runs need (slots, `blocked`, parking) |
| hooked rules | reminders and stop checks |

A task file from an accepted RFC counts as Superpowers brainstorming's design approval, and the agent
decides what the task leaves open by the policy; only "ask" rows reach the owner, in the task thread.
`plan` ends with "go on to apply; in a conductor-started run, follow `task-run`'s phase report".

<a id="supersedes"></a>**Supersedes in part: agreed.** Of the unattended-runs RFC, this replaces Schema
override (a hooked rule overriding stops) with [One schema](#one-schema) and [Single source](#single-source),
and changes PR flow and its [ADR](../2026-11-unattended-task-runs/adr-archive-before-review-and-watch-from-the-thread.md): archive moves
before the PR, and auto-merge no longer waits for onboarding's approval check. The Settings contract's
rule file `repo-unattended-run.md` is retired, its name reserved. Its M2 also needs M1 and M2 here,
and its M5 migrates veles instead of adding an override rule. Other decisions stand; archived records
gain only links and "Superseded by" markers.

<a id="the-superspec-setup-skill"></a>**The `superspec-setup` skill.** A new skill in
`skills/superspec-setup/` (routine, `AGENTS.md`): concise instructions run with `git`, `openspec` and
`diff`, no tool (agreed). **Onboard** keeps every feature of `superspec-init` and the old skill
([Appendix](#onboard-inventory)), installs from the fork, creates the policy file from the skill's
template and the [reminder](#single-source), and checks that the schema validates and every Superpowers
skill named in `schema.yaml` and the templates is installed.

**Migrate and update: agreed.** One three-way procedure serves migration and every update: from the base
(install stamp, otherwise the closest upstream commit), a one-sided change is taken, and a contradiction
or a rule stated twice goes to the owner. A report lists every difference and where it went. Veles's v5
is the test case.

The generic policy template adapts the ADR's table to any change ([rows](#policy-template)). Its default
is "no row fits: ask", and a procedural question from a framework skill whose every option completes the
change takes the one that continues the ship flow, listed in the PR.

<a id="policy-home"></a>

**Policy home: agreed.** `openspec/decision-policy.md`, a path the schema names; it needs no harness.
Rejected: `.agents/decision-policy.md`, a lone folder in repositories without the harness.

## Contracts

### Schema source

- **What it is:** naming and configuration.
- **Shape:** folder `openspec/schemas/superspec/` (what `schema: superspec` names), `name: SuperSpec`
  unchanged, `version: 6` (veles's private copy already says 5), from the default branch of
  `raidenyn/superspec`, installed and updated only by `superspec-setup`. Alternative: keep 5 and rely on
  the stamp alone; cheap to change later, as the field is informational. The schema README has a
  "Fork" section: upstream URL, base commit `e1c8f41`, differences. Each installed copy carries an
  install stamp with the fork commit it came from.
- **Produced by:** M1. **Consumed by:** M2.
- **Compatibility:** repositories keep `schema: superspec`; updates are three-way, never a blind replace.
- **Stability:** frozen. Agreed in review: keep the name.

### Ship flow

- **What it is:** workflow.
- **Shape:** verify (fix loop, iteration limit kept) → merge back, `finalize.md` → sync and archive →
  draft PR, monitored from here → green checks, no conflict, no unaddressed write-access comment →
  ready, review requested, auto-merge armed → monitor to merge.
  "Green" means no failing check, so a repository without checks goes straight to ready. If auto-merge
  cannot be armed, the PR stays ready and the report says so. Stops only at the iteration limit, merge
  or close, or where the policy says ask or stop; a failed step reports. Receipt outcomes `pr-created` /
  `pr-updated` and the escape hatch `superpowers:finishing-a-development-branch` stay.
- **Produced by:** M1. **Consumed by:** M2.
- **Compatibility:** a repository changes a step by editing it in its schema copy; updates keep the edit.
- **Stability:** provisional until M1 ships a real change this way. Agreed in review.

### Single source

- **What it is:** configuration.
- **Shape:** every rule lives in exactly one file of the repository, and other files point to it without
  restating it. Workflow steps, generic or edited for the repository: the schema copy. When to decide and
  when to ask: the decision policy file. Context and additions that are not steps:
  `openspec/config.yaml`; a step it restates moves to the schema copy. Any other file holding a Superspec
  rule keeps it only as its single copy. No file
  overrides another. The only duplicate allowed is an override of an OpenSpec or Superpowers skill,
  which we cannot edit; it lives in the schema step that runs the skill.
- **Reminders:** a Superspec hooked rule says when to look again and where, never what: run `openspec
  instructions <step> --change <name>` (after archive, reread `finalize` in the schema copy) and decide
  by the policy. Without the harness, the reminder is one line in `AGENTS.md`.
- **Produced by:** M1 (documented by the skill). **Consumed by:** M2.
- **Compatibility:** additive.
- **Stability:** provisional until M2 places veles's rules this way.
- **Agreed in review.** Rejected: fixed extension points, where every new need waits for the fork.

### Left to implementation

Instruction wording; the install stamp's format; how `finalize.md` records a PR opened after archive; who
is requested for review (code owners, else the repository owner); trimming `INTEGRATION.md`.

## Alternatives

| Criterion | Fork + setup skill (proposed) | Schema shipped inside this repo | Overrides only | Do nothing |
|---|---|---|---|---|
| Fits current OpenSpec | yes | yes | no, `/opsx` stays | no |
| One file per rule | yes | yes | no, overrides restate | no |
| Keeps upstream history | yes | no | yes | yes |

Deciding trade-off: the setup skill is needed anyway, and a fork keeps upstream merges.

### Abandoned ideas

- Specifying how to watch a PR: host-specific.
- CI in the fork, migrating the owner's repositories here, a TypeScript installer: dropped in review.
- Repository rules that override the schema: replaced by [Single source](#single-source) in review.

## Drawbacks and risks

- **Instruction reach.** A model may follow a skill's own question or forget the schema late in a
  session. Mitigation: reminders; M1 checks it.
- **Lost customization** (hardest to reverse). Mitigation: the update report, owner answers, M2 on veles.
- **Post-archive gap.** `superspec-finalize-pending` releases once `finalize.md` exists, so the steps
  after it have no turn-end block. Mitigation: reminders at PR commands; a predicate change needs its own
  harness proposal.
- **Unreviewed merge** (accepted). Without a required approval, auto-merge merges on green checks; this
  repository requires 0, `line-mcp` 1 (measured, rules API, 2026-11-29). See [Supersedes](#supersedes).
- **Late correction.** A wrong call shows only in "Decided without you"; a post-archive spec fix edits
  the archived change.

## Cross-cutting concerns

- **Security:** installs show their diff; only write-access comments count.
- **Failure, rollback, observability:** a failed step reports; the PR and `finalize.md` record the run;
  an update is one revertible commit.
- **Cost:** about 4 PRs (estimated); no running cost.

## Milestones

| Milestone | Outcome (what works when done) | Produces | Consumes | Depends on | Size |
|---|---|---|---|---|---|
| M1 Onboard and ship | `superspec-setup` onboards a fresh scratch repository with the fork's v6 and a decision policy file, on GitHub with auto-merge allowed and one required check; a change there goes from brainstorm's end to merge with no question, except one planted "ask" case (a dependency the change does not name that duplicates a library in use) that reaches the owner, and the run handles a failing first check and a write-access comment posted while the PR is still a draft | Schema source, Ship flow, Single source | — | — | ~2 PRs (fork, skill) |
| M2 Migrate without loss | `superspec-setup` migrates a copy of `veles-android`'s setup; its report places every v5 difference and duplicate, each rule ends in one file, and veles's behaviors still work | — | Schema source, Ship flow, Single source | M1 | ~2 PRs |

M1 is the thinnest end-to-end path and tests the riskiest assumption, Instruction reach. M2 runs on a
scratch copy; the owner's repositories are migrated later, outside this RFC. The unattended-runs RFC's
M2 runs in `line-mcp`, so it needs M1 and M2 here and starts by migrating `line-mcp` (agreed). Both
RFCs share project 6.

## Decisions to approve

| Decision | In one sentence | Needs your call? | Status | Reason (once agreed) | Argued in |
|---|---|---|---|---|---|
| Single source | each rule in one file; repositories edit their schema copy; hooked rules only remind | yes | agreed | reminders keep long sessions on the schema without contradicting it (review) | [Single source](#single-source) |
| One schema, every session | no unattended mode; conductor per project, schema per task | yes | agreed | the agent follows the decision framework (review) | [One schema](#one-schema) |
| Supersedes in part | parts of the unattended-runs RFC, listed in its section | yes | agreed | reconciled with projects 5 and 6 (review) | [Supersedes](#supersedes) |
| Policy home | `openspec/decision-policy.md`, from the skill's template | yes | agreed | works without the harness (review) | [Policy home](#policy-home) |
| Schema source | fork, folder `superspec`, version 6, install stamp | yes (frozen) | agreed | keep the name; version 6 tells the fork from veles's 5 (review) | [Schema source](#schema-source) |
| Ship flow | archive, draft PR (monitored), green and addressed, ready with review and auto-merge (also unprotected), merge | yes | agreed | review only once green and conflict-free; auto-merge unprotected is fine (review) | [Ship flow](#ship-flow) |
| Question boundary | questions in brainstorm; later steps follow the decision policy | yes | agreed | brainstorm is the owner's main interaction (review) | [Proposal](#proposal) |
| Migrate and update | three-way, asks on contradictions and duplicates, report | yes | agreed | finds contradictions for the owner (review) | [Proposal](#proposal) |
| Scope | fork, setup skill here, instructions only, no CI, no repo migrations | routine (review) | agreed | no rationale given | [Goals and non-goals](#goals-and-non-goals) |
| Remove `/opsx`; monitor by outcome | skill names; outcome in schema, mechanism to the host | routine (skill names, chat) | agreed | watching is environment-specific | [Proposal](#proposal) |

## Open questions

| Question (short name) | Needs your call? | Blocks the decision? | Owner | Needed by | How it is checked |
|---|---|---|---|---|---|
| Instruction reach: does the schema paragraph stop the skills' own questions after brainstorm? | no | no | agent | M1 | the M1 run asks nothing except the planted "ask", including through archive's confirmations; transcript reviewed |

## Decision outcome

**Accepted** on 2026-11-29 by the repository owner (raidenyn), with no conditions, after five feature-rfc
review rounds and five rounds on the task amendments, all with Claude Fable 5.2. Results: the fork
`raidenyn/superspec`; milestones M1 and M2 to be broken down on project 6
(https://github.com/users/raidenyn/projects/6); the amendments to open tasks in
[task-amendments.md](task-amendments.md), applied after this RFC is on `main`. Marked as superseded:
the unattended-runs RFC in part (Schema override, PR flow, Settings rule-file entry, M2 dependencies, M5
outcome), the schema override ADR in full, the PR flow ADR in part.

## Review log

- **2026-11-29, direction (chat).** Agreed: fork the dormant upstream as `raidenyn/superspec`; the flow
  ends with sync and archive, a Conventional Commits PR, and monitoring until merge; the schema states
  monitoring's outcome and leaves the mechanism to the host. A short design doc recorded this; this RFC
  replaces it.
- **2026-11-29, draft.** Found `veles-android`'s hand-edited v5.
- **2026-11-29, review round 1.** Goals restated by the owner (current versions, per-repository
  customization, automation). Fork CI dropped; migrating the owner's repositories removed; replaced by a
  `superspec-setup` skill in this repository.
- **2026-11-29, review round 2.** Agreed: archive before the PR by default; short monitoring wording;
  auto-merge on every PR; reviewer orientation in the PR body; no tool, concise instructions; three-way
  migration asking on contradictions. Raised: auto-merge merges unreviewed where no approval is required.
- **2026-11-29, review round 3.** Agreed: auto-merge also without protection (Unreviewed merge accepted);
  questions only in brainstorm (Question boundary).
- **2026-11-29, review round 4.** "Follow by existing framework decision" meant the decision policy ADR;
  the policy becomes a file in each repository, created by `superspec-setup` from a generic template (new
  [Policy home](#policy-home)). Schema name `superspec` agreed. Ship flow changed: the PR waits for green
  checks and no conflict before review is requested (draft first, then ready with auto-merge). "Override
  seam" (repository rules win) replaced by [Single source](#single-source): every rule in one file, no
  duplicates and no overrides, OpenSpec and Superpowers the only exceptions; migration now also finds
  duplicated rules.
- **2026-11-29, review round 5.** Agreed: a repository changes a step by editing its schema copy (Single
  source). Hooked rules stay, to keep the agent on the schema in long sessions, but reuse the same files:
  a Superspec hooked rule only points the agent to `openspec instructions` and the policy file, so it
  cannot contradict the schema. `superspec-setup` creates the reminder; migration turns restating hooked
  rules into reminders.
- **2026-11-29, review round 6.** Agreed: the policy file lives at `openspec/decision-policy.md` (Policy
  home). Every decision is now agreed; no spike is pending; the open question Instruction reach does not
  block and is checked in M1.
- **2026-11-29, review round 7 (Fable review 1).** Fixed: reminders after archive reread `finalize` in
  the schema copy; finalize carries the archive skill's "sync first?" answer; the finalize stop's
  post-archive gap listed; version 6 proposed, since veles's copy already says 5, with `name: SuperSpec`
  kept; template rows listed; "green" with no checks and an unarmable auto-merge defined; M1 plants one
  "ask" case; `/opsx` mapping covers `new` and `ff`; other files holding Superspec rules placed; counts
  corrected to 26; onboard list completed; reminder row made NEW.
- **2026-11-29, review round 8 (Fable review 2).** Fixed: M1's scratch repository is on GitHub with one
  required check, so monitoring actually happens; finalize answers all three archive confirmations; the
  Instruction reach check allows the planted ask; appendix counts labelled; stops include the policy's
  "stop"; the post-archive gap includes sync and archive; the Superpowers check is scoped; an
  observability line, the version alternative and the departure from the PR flow ADR are stated.
- **2026-11-29, review round 9 (Fable review 3).** Fixed: M1's comment is posted while the PR is a draft,
  so it is handled before auto-merge; the planted ask is a duplicating unnamed dependency, which the
  policy really marks "ask"; the template gains a default "no row fits: ask" row, and the schema's two
  fallback questions become decisions; `config.yaml` `context` and `operations` are placed; removing the
  old skill and installer is a manual owner step.
- **2026-11-29, review round 10 (Fable review 4).** Fixed: the fallback decisions now work where the
  schema asks (main checkout's branch or `change/<change-name>`; the worktree holding the change's
  commits); a procedural framework question takes the option that continues the ship flow, so the
  default "ask" row does not stop M1; the ready gate also needs no unaddressed write-access comment, and
  monitoring starts at the draft; the template rows and onboard inventory moved to the Appendix.
- **2026-11-29, review round 11.** Agreed: `version: 6` (Schema source).
- **2026-11-29, review round 12 (Fable review 5).** Fixed: the procedural row only covers questions
  whose every option completes the change, and finalize's archive answers are named, so incomplete or
  sync-blocked work fails and reports instead of archiving and auto-merging; on the integration branch,
  finalize creates `change/<change-name>` instead of the escape hatch (author's call); fallback labels
  and the Ship flow summaries corrected.
- **2026-11-29, review round 13 (reconciliation with projects 5 and 6).** Agreed: the schema drives every
  task in every session with no unattended mode; the conductor orchestrates at project level and
  `task-run` keeps only the handshake; hooked rules remind; every rule has one source, the only
  duplicates being overrides of OpenSpec or Superpowers skills. In a conductor run, a task file from an
  accepted RFC counts as the design approval ("the agent follows the decision framework and doesn't find
  any questions to ask"). New: [One schema](#one-schema), [Supersedes](#supersedes), the open-task
  appendix.
- **2026-11-29, review round 14.** Agreed: this RFC's M2 comes before the unattended-runs M2, whose
  breakdown starts by migrating `line-mcp`; this RFC's items go on the existing project 6 board.
- **2026-11-29, review round 15 (amendments review 2).** Supersedes now names the PR flow ADR and the
  retired `repo-unattended-run.md` entry of the Settings contract; appendix lists say "all others".
- **2026-11-29, review round 16 (amendments reviews 3 and 4).** Supersedes and the Links row also name
  the UR M2 dependencies and the M5 outcome; the appendix names the plan items #29, #30 and #32 and
  says #51 migrates veles before running its tasks.
- **2026-11-29, acceptance.** The owner accepted the RFC ("I accept. Do all the steps").

## Appendix

**Inline spike: can the schema be validated outside a real project?** Copied the schema into an empty git
repository with `schema: superspec`, OpenSpec CLI 2.2.0: `openspec schema validate superspec` printed
"Schema 'superspec' is valid", exit 0. Adding an extra file (`.superspec-source.yaml`) to the schema
folder still validates and lists. Not tested: a newer CLI.

<a id="open-tasks"></a>**Effect on open tasks (2026-11-29).** Project 6, unattended runs: #37 waits for M1
and M2 here and starts with migrating `line-mcp`; its "Override on the coding model" loses the
`config.yaml` fallback and its coding-model run becomes an Instruction reach check; #38 shrinks to
the run mark, the stop check and `task-run`'s pointers; #39 adds the conductor rows to the policy
template; #41 keeps only the review of the head before ready; #43 keeps waking the task thread and the UR bounded-fixing limits;
#51 migrates veles with `superspec-setup` before running its tasks; the plan items #29, #30 and #32
record these changes; all others unchanged. Project 5,
agent harness: #23 ports veles's rules without making them reminders, and a later migration turns its Superspec rules into
reminders; all others unchanged; the post-archive gap needs its own harness proposal.

<a id="policy-template"></a>**Policy template rows.** From the ADR's table: open design choices, names, wording (decide); a
contradicted assumption with an in-scope fix, a named or non-overlapping maintained dependency, an
additive contract extension (decide, list in the PR); other dependencies (ask); an unrelated failing
check (retry twice, then fix or report); a breaking contract change (stop, propose a brainstorm); an
ambiguous PR comment (ask in the PR). Dropped: task size, real devices, parking. Added: "ask in the
session"; procedural framework questions whose every option completes the change (take the one that
continues the ship flow, list in the PR); no row fits (ask). The schema's two fallback questions become decisions. Feature branch: the main
checkout's current non-default branch; on the integration branch, finalize creates `change/<change-name>`
(which cannot collide with the worktree branch `<change-name>`) instead of sending the run to the escape
hatch, replacing that prerequisite (`schema.yaml` lines 288-290, 307-310). Worktree: the one whose branch holds the change's
commits, otherwise the escape hatch.

<a id="onboard-inventory"></a>**Onboard inventory.** From `superspec-init`: `openspec` installed and git root checks; `openspec
init --tools` (default `claude,opencode`), custom profile; schema install, keeping an existing one;
`schema: superspec` keeping other config keys; `openspec schemas` and `openspec validate --all`;
"commit `openspec/` and the skill folders". From the old skill: review the diff, never run upstream's
global setup script (it deletes `~/.config/openspec`), the workflow cheat sheet.

**Measurements (2026-11-29).** Upstream `schema.yaml` 776 lines, templates 396; `/opsx` on 13 lines of
`schema.yaml` and 9 of the templates (15 and 11 occurrences), about 50 in README and `INTEGRATION.md`; 8 Superpowers skills named.
Veles v5: 918 lines, 11 matching `grep 'project_flow\|tracker.md\|review-gate\|reviews/'`.
