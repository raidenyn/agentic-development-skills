# RFC: Own the Superspec schema in a fork and install it with a superspec-setup skill

| Field | Value |
|---|---|
| Status | In review |
| Author | Claude, drafted with the decider |
| Decider | Repository owner (raidenyn) |
| Review by | 2026-12-06 |
| Created / Updated | 2026-11-29 / 2026-11-29 |
| Links | Fork: [raidenyn/superspec](https://github.com/raidenyn/superspec). Upstream: [danielhanold/superspec](https://github.com/danielhanold/superspec). Revises the premise of [ADR: Override the schema's owner stops with a hooked rule](../archive/2026-11-unattended-task-runs/adr-override-schema-stops-with-a-hooked-rule.md). Related: [ADR: Archive before the pull request is ready](../archive/2026-11-unattended-task-runs/adr-archive-before-review-and-watch-from-the-thread.md) |

Reading order: [Summary](#summary) and [What changes](#what-changes) (2 min) · add [How it works today](#how-it-works-today), [Proposal](#proposal), [Contracts](#contracts), [Milestones](#milestones), [Drawbacks and risks](#drawbacks-and-risks) (10 min) · [Decisions to approve](#decisions-to-approve) last.

## Summary

The `superspec` OpenSpec schema becomes ours, maintained in the fork `raidenyn/superspec`, and a new
`superspec-setup` skill in this repository installs it: it onboards a repository that has no OpenSpec
yet, and migrates one that runs an older or hand-edited Superspec, moving that repository's own
customizations out of the schema into a place no update overwrites. The fork works with the current
OpenSpec (2.2.0, no `/opsx:*` commands) and Superpowers (7.0.2), and automates the end of the workflow:
after the last implementation task the agent verifies, merges the worktree back, archives the change,
opens the pull request (PR) with auto-merge and keeps it moving until it merges, without asking the owner
to start those steps. Migrating the owner's repositories is out of scope.
The three contracts still need the decider's call.

## Problem and context

Three repositories run `superspec`: this one, `line-mcp` and `veles-android` (measured, `schema:` in each
`openspec/config.yaml`, 2026-11-29). Three problems:

- **It does not fit current OpenSpec.** OpenSpec 2 replaced `/opsx:*` with skills such as
  `openspec-apply-change`; upstream `e1c8f41` still names `/opsx:*` 22 times in `schema.yaml` and its
  templates (measured).
- **Customizing it per repository means editing the copy.** `veles-android` rewrote its copy into a
  private "v5" (918 lines, `597ee2c6`) mixing general fixes with veles-only rules (`project_flow.py`,
  `tracker.md`, a review-gate audit); `superspec-init --force` would erase them.
- **It hands procedural steps back to the owner.** Finalize step 11 "offers to open a code-review PR
  (interactive prompt)", verify says "proceed via `/opsx:continue`", archive is a later command
  (`schema.yaml`). The OpenSpec skills add "ask me to apply it" (`openspec-continue-change`) and "sync
  first?" (`openspec-archive-change`). Each stop costs an owner action and breaks unattended runs.

## How it works today

Setup lives in the owner's container config: `superspec-init` (`~/.config/superspec/superspec-init`,
bash) and the `superspec-setup` skill that tells agents to run it
(`~/.config/opencode/skills/superspec-setup/SKILL.md`); the [Proposal](#the-superspec-setup-skill) lists
what they do. Each `openspec-*` skill calls `openspec instructions`, which returns the artifact's
`instruction` from `schema.yaml` plus the repository's `openspec/config.yaml` `rules` and `operations`.
There is no schema-wide instruction field.

```mermaid
---
title: Today
---
flowchart LR
  UP[danielhanold/superspec] -->|copied by superspec-init| R1[repo copy]
  UP -->|copied, then hand-edited| R3[veles-android copy]
  INIT[superspec-init in ~/.config] -->|runs| CLI[OpenSpec CLI]
  CLI -->|writes| SK[openspec-* skills]
  SK -->|openspec instructions| AG[Agent]
  R1 -->|instructions| SK
```

Legend: boxes are repositories, tools or the agent; arrows say how the source feeds the target.

Upstream: one author, 71 commits from 2026-05-03 to 2026-05-26, MIT (measured, 2026-11-29). The fork is
even with it.

**Prior art.** Veles's v5 does most of the target flow but is welded to veles. This repository's hooked
rule cannot remove the schema's prompts. The
[schema override ADR](../archive/2026-11-unattended-task-runs/adr-override-schema-stops-with-a-hooked-rule.md)
avoided editing the schema because updates would undo it; with a dormant upstream that reason is gone.

## Goals and non-goals

**Goals**

- **Current versions.** The fork's schema names only OpenSpec 2 skills (no `/opsx`, checked by `grep`)
  and only Superpowers skills that exist in 7.0.2; `openspec schema validate superspec` passes on
  OpenSpec 2.2.0.
- **Per-repository customization.** A repository customizes Superspec without editing the schema, and
  reinstalling the schema keeps every customization.
- **More automation.** After the last apply task a change reaches an open PR with no owner action, and
  the agent handles checks, conflicts and review comments until merge. Baseline: at least two prompts per
  change (PR offer, archive), derived from `schema.yaml`.
- **Setup from this repository.** `superspec-setup` onboards a repository with no OpenSpec and migrates
  one with an upstream or hand-edited copy, with no feature of today's `superspec-init` or setup skill lost.
- Counter-metric: a significant question the agent cannot decide still reaches the owner.

**Non-goals:** migrating `line-mcp`, `veles-android` or this repository (done later with the skill);
CI in the fork; changing the OpenSpec CLI, its skills or Superpowers; prescribing how a PR is watched.

## What changes

| Component | Today | Proposed | Change | Decision / milestone |
|---|---|---|---|---|
| Schema source | upstream | `raidenyn/superspec`, `superspec` v5 | CHANGED | [Schema source](#schema-source), M1 |
| `/opsx` references | 22 in schema and templates | OpenSpec 2 skill names | REMOVED | M1 |
| Finalize | merge back, push, offer PR, onboarding comment | merge back, archive, open PR, monitor to merge | CHANGED | [Ship flow](#ship-flow), M1 |
| Questions | asked at any step | only in brainstorm, unless significant | CHANGED | M1 |
| Reviewer orientation | separate PR comment | PR body | CHANGED | M1 |
| `superspec-setup` skill | in `~/.config`, runs `superspec-init` | in this repo, onboard mode | NEW | [Installer form](#installer-form), M1 |
| Migration | none; `--force` erases edits | migrate mode keeps customizations | NEW | [Migration](#migration), M2 |
| Repository customizations | inside the schema copy | config rules and hooked rules | CHANGED | [Override seam](#override-seam), M2 |
| `superspec-init`, old setup skill | in `~/.config` | retired by the owner after M1 | REMOVED | M1 |
| Owner's repositories | upstream or edited copies | unchanged until migrated later | UNCHANGED | — |
| `openspec-*` skills | CLI-generated | unchanged | UNCHANGED | — |

```mermaid
---
title: Proposed
---
flowchart LR
  UP[danielhanold/superspec] -->|merged if it changes| FK[raidenyn/superspec]:::new
  SS[superspec-setup skill in this repo]:::new -->|onboard or migrate| R1[any repo]
  FK -->|schema fetched by| SS
  SS -->|moves customizations to| CFG[config rules + hooked rules]:::changed
  SS -->|runs| CLI[OpenSpec CLI]
  CLI -->|writes| SK[openspec-* skills]
  SK -->|instructions + rules| AG[Agent]
  CFG -->|repo-specific additions| AG
  classDef new fill:#d4f4dd,stroke:#2b8a3e
  classDef changed fill:#fff3bf,stroke:#e67700
```

Legend: green is new, yellow is changed; arrows say how the source feeds the target.

## Proposal

**Remove `/opsx`.** Every `/opsx:<cmd>` in the schema, templates, README and `INTEGRATION.md` becomes
the OpenSpec 2 skill (`apply` → `openspec-apply-change`, `continue` → `openspec-continue-change`,
`verify` → `openspec-verify-change`, `archive` → `openspec-archive-change`, `sync` →
`openspec-sync-specs`). Routine: follows from the skill names, matches veles's renames.

**Ship the change** ([Ship flow](#ship-flow)). After the last apply task, in the same run: verify and fix
until it passes; merge the worktree back and write `finalize.md`; archive on the feature branch, which
syncs the delta specs into the main specs; open the PR with a Conventional Commits title inferred from
the proposal (an existing PR is updated, never duplicated); arm auto-merge on it; keep it moving to merge.

**Archive order: agreed.** Sync and archive come before the PR, as the default: the PR shows the final
specs from its first push, and archive comes before any approval, so it never dismisses one. A repository
that wants to archive once checks are green, as veles and the [PR flow ADR](../archive/2026-11-unattended-task-runs/adr-archive-before-review-and-watch-from-the-thread.md)
do, says so through the [Override seam](#override-seam).

**Monitor by outcome.** The schema says what monitoring achieves, in short: fix failed checks; resolve
merge conflicts; analyze and address comments. It does not say how; the host's PR watching decides. Routine:
agreed in chat.

**Monitoring boundaries: agreed.** Every PR the agent opens gets auto-merge armed (`--auto`), so it
merges once the repository's required checks and approvals pass; the agent never merges directly. It
acts only on comments from accounts with write access and reports the rest. Auto-merge is armed also
where the default branch requires no approval; there it merges on green checks alone, which the owner
accepts for unprotected repositories.

**Question boundary: agreed.** Brainstorm is where the owner and the agent talk: every question about
the change is asked there. After brainstorm, the steps from proposal to merge ask nothing; the agent
decides, and where a framework skill offers a choice (for example Superpowers' execution mode or the
archive skill's "sync first?"), it takes the default the framework already defines. It asks only about
something it judges significant and cannot decide itself. The instructions of `proposal`, `design`,
`specs`, `tasks`, `plan`, `apply`, `verify`, `finalize` and `apply.instruction` each get one paragraph
saying so, including: when the step is done, go on, never end with an offer such as "ask me to apply it".
Every `openspec-*` skill fetches these instructions, so the paragraph reaches them unedited. Whether it
suffices is [Instruction reach](#open-questions).

**Reviewer orientation: agreed.** The onboarding comment's content (what changed, capabilities, reading
order, summary) moves into the PR body; on an already existing PR it is still posted as a comment.

<a id="the-superspec-setup-skill"></a>**The `superspec-setup` skill.** A new skill in
`skills/superspec-setup/`, listed in the marketplace and README (routine, `AGENTS.md`). **Onboard** keeps
everything `superspec-init` does today: git root check; `openspec init --tools` (default
`claude,opencode`) with the custom profile; schema install, kept unless forced; `schema: superspec`
keeping other config keys; `openspec schemas` and `openspec validate --all`. It installs from the fork
and adds a version check: `openspec schema validate` passes and every Superpowers skill the schema names
is installed. It keeps the old skill's guidance: review the schema diff before committing, never run
upstream's global setup script (it deletes `~/.config/openspec`), the workflow cheat sheet.
**Migrate** is under [Migration](#migration).

<a id="installer-form"></a>**Installer form: agreed.** No tool for now. The skill gives concise
step-by-step instructions the agent runs with `git`, `openspec` and `diff`; the old bash `superspec-init`
is not carried over. A tool can come later if instructions prove unreliable.

<a id="migration"></a>**Migration: agreed.** Migrate is a three-way comparison. It finds the base the
installed copy came from (the [install stamp](#schema-source) when present, otherwise the closest of
upstream's 71 commits), then compares two sets of changes against that base: the repository's local
edits, and the changes in the new fork version. A change on one side only is taken: a fork change is
installed, a local change is moved to the [Override seam](#override-seam). Where both sides changed the
same behavior, or a local edit contradicts the new schema, the agent asks the owner which to keep, one
question per contradiction. It then installs the fork and writes a report listing every difference and
where it went. Veles's v5 is the test case. The same procedure serves every later update.

## Contracts

### Schema source

- **What it is:** naming and configuration.
- **Shape:** `name: superspec`, `version: 5`, from the default branch of `raidenyn/superspec`, path
  `openspec/schemas/superspec/`, installed only by `superspec-setup`. The schema README has a "Fork"
  section: upstream URL, base commit `e1c8f41`, differences from upstream. Each installed copy carries an
  install stamp with the fork commit it came from.
- **Produced by:** M1. **Consumed by:** M2.
- **Compatibility:** repositories keep `schema: superspec`; a later install replaces the copy whole.
- **Stability:** frozen.
- **Needs your call:** keep the name. Alternative: a new name, which no upstream copy can clobber but
  needs a config edit in every repository.

### Ship flow

- **What it is:** workflow.
- **Shape:** verify (fix loop, iteration limit kept) → merge back, `finalize.md` → archive → push, ready
  PR with Conventional Commits title → monitor to merge. Stops only at the iteration limit, a fix that
  needs the owner, merge or close, or an owner-only question. Receipt outcomes `pr-created` /
  `pr-updated` and the escape hatch `superpowers:finishing-a-development-branch` stay.
- **Produced by:** M1. **Consumed by:** M2 (customizations may change a step).
- **Compatibility:** a repository rule may change a step (draft PR for unattended runs) but not drop one.
- **Stability:** provisional until M1 ships a real change this way.
- **Needs your call:** ready PR by default, drafts left to repository rules. Alternative: draft by default.

### Override seam

- **What it is:** configuration.
- **Shape:** a repository never edits `openspec/schemas/superspec/`. Its customizations go in
  `openspec/config.yaml` (`rules` per artifact, `operations.apply`, `operations.archive`), and, where the
  repository has the agent harness, in `.agents/hooked-rules/`. Where they disagree with the schema, the
  repository wins.
- **Produced by:** M1 (documented by the skill). **Consumed by:** M2.
- **Compatibility:** additive.
- **Stability:** provisional until M2 migrates veles's v5 into it.
- **Needs your call:** "repository wins". Alternative: schema wins and repositories only add; simpler,
  but it cannot express veles's archive timing.

### Left to implementation

Instruction wording; the install stamp's file name and format; how `finalize.md` records a PR opened
after archive; whether `INTEGRATION.md` is rewritten or trimmed; the exact commands in the skill.

## Alternatives

| Criterion | Fork + setup skill (proposed) | Schema shipped inside this repo | Overrides only | Do nothing |
|---|---|---|---|---|
| Fits current OpenSpec | yes | yes | no, `/opsx` stays | no |
| Customizations survive updates | yes | yes | yes | no |
| Keeps upstream history | yes | no | yes | yes |

The deciding trade-off: the setup skill is needed either way, and a fork keeps `git merge` from upstream.

### Abandoned ideas

- Specifying in the schema how to watch a PR: host-specific, and the host already says how.
- CI in the fork, and migrating the owner's repositories here: dropped in review, 2026-11-29.
- A TypeScript installer tool: skipped for now in review, 2026-11-29.

## Drawbacks and risks

- **Instruction reach.** A model may still follow a skill's own question or offer. Mitigation: M1 checks
  it; a repository adds a hooked rule where it persists.
- **Lost customization** (hardest to reverse). Trigger: migrate misfiles a repository's rule. Mitigation:
  the report lists every difference and its destination, contradictions go to the owner, and M2 is shown
  on veles's v5.
- **Unreviewed merge** (accepted). Where no approval is required, a PR merges on green checks with no
  owner review. This repository requires 0 approvals, `line-mcp` 1 (measured, rules API, 2026-11-29). A
  repository that wants review adds branch protection.
- **Late correction.** A wrong call after brainstorm shows only in the PR, whose body names the agent's calls.
- **Two skills with one name.** The old `superspec-setup` in `~/.config` shadows the new one. Mitigation:
  the owner retires it and `superspec-init` after M1.
- **Archive before CI.** A post-archive spec fix edits the archived change and main specs directly.

## Cross-cutting concerns

- **Security:** every install shows its diff before commit; write-access-only comments limit prompt
  injection.
- **Failure, observability, rollback:** a failed step stops with a report; migrate's report records
  every move; migrate is one commit, reverted to roll back.
- **Cost:** about 5 PRs (estimated); no running cost.

## Milestones

| Milestone | Outcome (what works when done) | Produces | Consumes | Depends on | Size |
|---|---|---|---|---|---|
| M1 Onboard and ship | `superspec-setup` onboards a fresh scratch repository from the fork's v5, and a change there goes from last task to a monitored PR with no owner prompt | Schema source, Ship flow, Override seam | — | — | ~2 PRs (fork, skill) |
| M2 Migrate without loss | `superspec-setup` migrates a copy of `veles-android`'s setup to the fork; its report places every v5 difference, and veles's behaviors work from config and hooked rules | — | Schema source, Ship flow, Override seam | M1 | ~2 PRs |

M1 is the thinnest end-to-end path and tests the riskiest assumption, Instruction reach. M2 runs on a
scratch copy; the owner's repositories are migrated later, outside this RFC.

## Decisions to approve

| Decision | In one sentence | Needs your call? | Status | Reason (once agreed) | Argued in |
|---|---|---|---|---|---|
| Schema source | fork, name `superspec`, v5, install stamp | yes (frozen) | proposed | | [Schema source](#schema-source) |
| Ship flow | verify → merge back → archive → ready PR → monitor | yes | proposed | | [Ship flow](#ship-flow) |
| Override seam | repositories never edit the schema; their rules win | yes | proposed | | [Override seam](#override-seam) |
| Installer form | concise instructions, no tool for now | yes | agreed | tools skipped for now (review, 2026-11-29) | [Proposal](#installer-form) |
| Migration | three-way compare local and fork changes, ask on contradictions, report | yes | agreed | comparing both sides finds contradictions for the owner to settle (review, 2026-11-29) | [Proposal](#migration) |
| Archive order | sync and archive before opening the PR, by default | yes | agreed | default; repositories may override (review, 2026-11-29) | [Proposal](#proposal) |
| Monitoring boundaries | arm auto-merge on every PR; never merge directly; act only on write-access comments | yes | agreed | auto-merge requested by the owner (review, 2026-11-29); no rationale given | [Proposal](#proposal) |
| Reviewer orientation | onboarding content moves to the PR body | yes | agreed | "PR body is a good place" (review, 2026-11-29) | [Proposal](#proposal) |
| Fork, setup skill here, no CI, no repo migrations | the scope | routine (chat and review, 2026-11-29) | agreed | fork holds no repository data; no rationale given for the rest | [Goals and non-goals](#goals-and-non-goals) |
| Remove `/opsx` | OpenSpec 2 skill names | routine (skill names) | proposed | | [Proposal](#proposal) |
| Question boundary | questions only in brainstorm; later steps decide or take the framework default | yes | agreed | brainstorm is the owner's main interaction (review, 2026-11-29) | [Proposal](#proposal) |
| Monitor by outcome | outcome in schema, mechanism to the host | routine (chat, 2026-11-29) | agreed | watching is environment-specific | [Proposal](#proposal) |

## Open questions

| Question (short name) | Needs your call? | Blocks the decision? | Owner | Needed by | How it is checked |
|---|---|---|---|---|---|
| Instruction reach: does the schema paragraph stop the skills' own questions, offers and confirmations after brainstorm? | no | no | agent | M1 | a change in the scratch repository runs from brainstorm's end to monitored PR with no question; transcript reviewed |

## Decision outcome

Pending review.

## Review log

- **2026-11-29, direction (chat).** Asked how to customize Superspec for all repositories. Agreed: fork
  the dormant upstream as `raidenyn/superspec`; the flow ends with sync and archive, a Conventional
  Commits PR, and monitoring of checks, conflicts and comments, with fixes, until merge; the schema states
  monitoring's outcome and leaves the mechanism to the host. A short design doc recorded this; this RFC
  replaces it.
- **2026-11-29, draft.** Found `veles-android`'s hand-edited v5, which raised migration and the
  archive-order conflict.
- **2026-11-29, review comments.** Goals restated by the owner as: support current OpenSpec and
  Superpowers, allow per-repository customization, automate the workflow; Goals rewritten to match. Fork
  CI dropped ("no need for now"; old M2 removed). Migrating `line-mcp` and `veles-android` removed (old
  M3, M4, and the "Veles migration" decision); replaced by a `superspec-setup` skill in this repository
  that onboards and migrates (new [Installer form](#installer-form) and [Migration](#migration)
  decisions, new M1 and M2). The open question "Installer home" is answered: this repository.

- **2026-11-29, review comments (second round).** Agreed: sync and archive before the PR as the default
  (Archive order); short monitoring wording "fix failed checks, resolve merge conflicts, analyze and
  address comments" (Monitor by outcome); auto-merge armed on every PR (Monitoring boundaries); PR body
  for reviewer orientation; no tool for now, concise instructions instead (Installer form; M1 drops the
  tool PR); migration compares local edits with the fork's changes since the base and asks the owner on
  contradictions (Migration). Raised: auto-merge merges unreviewed where no approval is required, as in
  this repository; recorded as a risk and an open question.
- **2026-11-29, review comments (third round).** Agreed: auto-merge is armed also where no approval is
  required ("fine to merge automatically if the repo has no protection"); Unreviewed merge is now an
  accepted risk and its open question is closed. Agreed: brainstorm is the only place for questions;
  later steps decide, take the framework's default, and ask only about something significant they
  cannot decide (Question boundary, which replaces No hand-back). Interpretation of "follow by existing
  framework decision" as "take the default the framework already defines" awaits the owner's confirmation.

## Appendix

**Inline spike: can the schema be validated outside a real project?** Copied the schema into an empty git
repository with `schema: superspec`, OpenSpec CLI 2.2.0: `openspec schema validate superspec` printed
"Schema 'superspec' is valid", exit 0. Adding an extra file (`.superspec-source.yaml`) to the schema
folder still validates and lists. Not tested: a newer CLI.

**Measurements (2026-11-29).** Upstream `schema.yaml` 776 lines, templates 396; `/opsx` 13 in
`schema.yaml`, 9 in templates, about 50 in README and `INTEGRATION.md`; 8 Superpowers skills named.
Veles v5: 918 lines, 11 naming `project_flow`, `tracker.md`, the review gate or `reviews/`.
