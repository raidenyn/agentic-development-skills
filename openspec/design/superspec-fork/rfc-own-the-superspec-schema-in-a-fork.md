# RFC: Own the Superspec schema in a fork and let it ship each change through to merge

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

The `superspec` OpenSpec schema becomes ours: maintained in the fork `raidenyn/superspec` and installed
from there into every repository by `superspec-init`. The fork drops the obsolete `/opsx:*` commands and
changes the end of the workflow: after the last implementation task the agent verifies, merges the
worktree back, archives the change, opens the pull request (PR) and keeps it moving until it is merged,
without asking the owner to start any of those steps. Repository-specific rules leave the schema and
live in each repository's OpenSpec config and hooked rules, so an update never overwrites them. Now,
because upstream stopped changing six months ago while OpenSpec moved on, and repositories have started
patching their own copies. Seven points need the decider's call.

## Problem and context

Three repositories run `superspec`: this one, `line-mcp` and `veles-android` (measured, `schema:` in each
`openspec/config.yaml`, 2026-11-29). The schema gets in the way twice.

- **It names commands that no longer exist.** OpenSpec 2 replaced `/opsx:*` with skills such as
  `openspec-apply-change`, but upstream `e1c8f41` still says `/opsx:*` 22 times in `schema.yaml` and its
  templates (measured).
- **It hands procedural steps back to the owner.** Finalize step 11 "offers to open a code-review PR
  (interactive prompt)", verify says "proceed via `/opsx:continue`", archive is left to a later command
  (`openspec/schemas/superspec/schema.yaml`). The OpenSpec skills add "ask me to apply it"
  (`openspec-continue-change`) and "sync first?" / "proceed?" (`openspec-archive-change`).

Each stop costs an owner action per change and breaks unattended runs. Local fixes do not scale:
`veles-android` rewrote its copy into a private "v5" (918 lines, `597ee2c6`, 2026-11-20) mixing general
fixes with veles-only rules; this repository patches finalize with a hooked rule.

## How it works today

`superspec-init` (`~/.config/superspec/superspec-init`) runs `openspec init`, which writes the
`openspec-*` skills, then copies `openspec/schemas/superspec/` from upstream (`--force` replaces a copy).
Each skill calls `openspec instructions`, which returns the artifact's `instruction` plus the
repository's `openspec/config.yaml` `rules` and `operations`. There is no schema-wide instruction field.

```mermaid
---
title: Today
---
flowchart LR
  UP[danielhanold/superspec] -->|copied by superspec-init| R1[this repo]
  UP -->|copied| R2[line-mcp]
  UP -->|copied, hand-edited to v5| R3[veles-android]
  CLI[OpenSpec CLI] -->|writes| SK[openspec-* skills]
  SK -->|openspec instructions| AG[Agent]
  HR[hooked rules] -->|override finalize stops| AG
```

Legend: boxes are repositories, tools or the agent; arrows say how the source feeds the target.

Upstream is one author, 71 commits between 2026-05-03 and 2026-05-26, no open issues or PRs, MIT
(measured, GitHub API, 2026-11-29). The fork exists, even with upstream; `veles-android` alone differs.

**Prior art.** Veles's v5 already does most of the target flow, but is welded to veles
(`project_flow.py`, `tracker.md`, review-gate audit as verify check 6). This repository's hooked rule
cannot remove the schema's prompts. The [schema override ADR](../archive/2026-11-unattended-task-runs/adr-override-schema-stops-with-a-hooked-rule.md)
avoided editing the schema because updates would undo it; with a dormant upstream that reason is gone.

## Goals and non-goals

**Goals**

- After the last apply task, a change reaches an open PR with no owner action, and the agent handles
  checks, conflicts and review comments until merge. Baseline: at least two prompts per change (PR
  offer, archive), derived from `schema.yaml`.
- No `/opsx` in any repository's schema files (checked by `grep`).
- All three repositories install the same schema from the fork; none edits its copy.
- An OpenSpec or Superpowers release that breaks the schema fails the fork's CI within a week.
- Counter-metric: questions only the owner can answer (design approval, open decisions) still reach them.

**Non-goals:** changing the OpenSpec CLI, its skills or Superpowers; prescribing how a PR is watched.

## What changes

| Component | Today | Proposed | Change | Decision / milestone |
|---|---|---|---|---|
| Schema source | upstream | `raidenyn/superspec`, `superspec` v5 | CHANGED | [Schema source](#schema-source), M1 |
| `/opsx` references | 22 in schema and templates | OpenSpec 2 skill names | REMOVED | M1 |
| Finalize | merge back, push, offer PR, onboarding comment | merge back, archive, open PR, monitor to merge | CHANGED | [Ship flow](#ship-flow), M1 |
| Step endings | offers like "ask me to apply it" | go on to the next step | CHANGED | M1 |
| Reviewer orientation | separate PR comment | PR body | CHANGED | M1 |
| `superspec-init` | clones upstream | clones the fork | CHANGED | M1 |
| This repo's copy and ADR | upstream; "never edit the schema" | fork; schema is ours | CHANGED | M1 |
| Fork CI | none | validate, `/opsx` check, Superpowers skill check, upstream watch | NEW | M2 |
| `line-mcp` copy | upstream | fork | CHANGED | M3 |
| `veles-android` schema | hand-edited v5 | fork; veles rules in config and hooked rules | CHANGED | M4 |
| `openspec-*` skills | CLI-generated | unchanged | UNCHANGED | — |

```mermaid
---
title: Proposed
---
flowchart LR
  UP[danielhanold/superspec] -->|merged if it changes| FK[raidenyn/superspec]:::new
  CI[fork CI]:::new -->|checks weekly| FK
  FK -->|copied by superspec-init| R1[this repo]
  FK -->|copied| R2[line-mcp]
  FK -->|copied| R3[veles-android]:::changed
  CFG[config rules + hooked rules] -->|repo-specific additions| AG[Agent]
  SK[openspec-* skills] -->|openspec instructions| AG
  classDef new fill:#d4f4dd,stroke:#2b8a3e
  classDef changed fill:#fff3bf,stroke:#e67700
```

Legend: green is new, yellow is changed; arrows say how the source feeds the target.

## Proposal

**Remove `/opsx`.** Every `/opsx:<cmd>` in the schema, templates, README and `INTEGRATION.md` becomes
the OpenSpec 2 skill (`apply` → `openspec-apply-change`, `continue` → `openspec-continue-change`,
`verify` → `openspec-verify-change`, `archive` → `openspec-archive-change`, `sync` →
`openspec-sync-specs`). Routine: follows from the skill names, matches veles's renames. Upstream's
historical `docs/superpowers/` notes stay as they are.

**Ship the change** ([Ship flow](#ship-flow)). After the last apply task, in the same run: verify and
fix until it passes; merge the worktree back and write `finalize.md`; archive on the feature branch,
which syncs the delta specs into the main specs; open the PR with a Conventional Commits title inferred
from the proposal (an existing PR is updated, never duplicated); keep it moving to merge.

> **Needs your call: Archive order.** Archive before opening the PR, as you described: the PR shows the
> final specs from its first push, and archive comes before any approval, so it never dismisses one.
> Strongest alternative: archive once checks are green, as veles and the [PR flow ADR](../archive/2026-11-unattended-task-runs/adr-archive-before-review-and-watch-from-the-thread.md)
> do; it archives only code that passed CI but needs a second push. A repository can keep that through
> its own rule. Cost of changing later: one paragraph, then `--force` in each repository.

**Monitor by outcome.** The schema says what monitoring achieves, never how: react to failing checks,
conflicts and review comments; run the repository's verify before every push; use the host's PR
watching; never block the session or poll in a loop; if the host cannot watch, say so in the final
report with the PR link and state. Routine: agreed in chat, because watching is environment-specific.

> **Needs your call: Monitoring boundaries.** The agent never merges; the owner, or auto-merge the owner
> armed, does. It acts only on comments from accounts with write access and reports the rest.
> Alternative: merge once approved and green, saving a click but making the agent the last gate. Cost
> of changing later: one paragraph.

**No hand-back.** The instructions of `brainstorm`, `plan`, `apply`, `verify`, `finalize` and
`apply.instruction` each get one paragraph: when the step is done, go on; never end with an offer such
as "ask me to apply it"; stop only for a decision only the owner can make. Every `openspec-*` skill
fetches these instructions, so the paragraph reaches them unedited. In finalize, the agent answers the
archive skill's confirmations with yes. Routine: the agreed direction; whether it suffices is
[Instruction reach](#open-questions).

> **Needs your call: Reviewer orientation.** The onboarding comment's content (what changed,
> capabilities, reading order, summary) moves into the PR body; on an already existing PR it is still
> posted as a comment. Alternative: keep upstream's separate comment. Cost of changing later: one paragraph.

> **Needs your call: Veles migration.** Split veles's v5: its general changes (renames, always open the
> PR, mark a draft ready, confirm it is open, monitor to merge) go into the fork; its own rules
> (review-gate audit, `project_flow.py sync`, `tracker.md`, closing keyword) move to its
> `openspec/config.yaml` rules and `.agents/hooked-rules/`, which already carry its review gate and
> closeout. Alternative: veles keeps a schema forked from ours, preserving its wording but bringing back
> a hand-merged copy. Cost of changing later: high once its rules are spread out, so M4 lists every v5
> behavior and checks each survives.

## Contracts

### Schema source

- **What it is:** naming and configuration.
- **Shape:** `name: superspec`, `version: 5`, from the default branch of `raidenyn/superspec`, path
  `openspec/schemas/superspec/`, installed and upgraded only by `superspec-init [--force]`. The schema
  README has a "Fork" section: upstream URL, base commit `e1c8f41`, differences from upstream.
- **Produced by:** M1. **Consumed by:** M2, M3, M4.
- **Compatibility:** repositories keep `schema: superspec`; veles's private v5 is replaced in M4.
- **Stability:** frozen.
- **Needs your call:** keep the name. Alternative: a new name, which no upstream copy can clobber but
  needs a config edit in every repository. Cost later: one line per repository plus the installer.

### Ship flow

- **What it is:** workflow.
- **Shape:** verify (fix loop, iteration limit kept) → merge back, `finalize.md` → archive → push, ready
  PR with Conventional Commits title → monitor to merge. Stops only at the iteration limit, a fix that
  needs the owner, merge or close, or an owner-only question. Receipt outcomes `pr-created` /
  `pr-updated` and the escape hatch `superpowers:finishing-a-development-branch` stay.
- **Produced by:** M1. **Consumed by:** M3, M4.
- **Compatibility:** a repository rule may change a step (draft PR for unattended runs) but not drop one.
- **Stability:** provisional until M1 ships a real change this way.
- **Needs your call:** ready PR by default, drafts left to repository rules. Alternative: draft by
  default, which suits unattended runs but makes every hand-started change need "mark ready".

### Override seam

- **What it is:** configuration.
- **Shape:** a repository never edits `openspec/schemas/superspec/`. Its additions go in
  `openspec/config.yaml` (`rules`, `operations.apply`, `operations.archive`) and `.agents/hooked-rules/`.
  Where they disagree with the schema, the repository wins.
- **Produced by:** M1. **Consumed by:** M3, M4.
- **Compatibility:** additive.
- **Stability:** provisional until M4 shows veles fits.
- **Needs your call:** "repository wins". Alternative: schema wins and repositories may only add, which
  is simpler but would push veles back to its own schema.

### Left to implementation

Instruction wording; how `finalize.md` records a PR opened after archive; how CI builds its scratch
project; whether `INTEGRATION.md` is rewritten or trimmed.

## Alternatives

| Criterion | Fork (proposed) | Schema as skill asset here | Overrides only | Do nothing |
|---|---|---|---|---|
| One source for all repos | yes | yes | no | no |
| Removes `/opsx` text | yes | yes | no | no |
| Keeps upstream history | yes | no | yes | yes |
| New machinery | one CI workflow | build, release, skill wrapper | rules in every repo | none |

The deciding trade-off is one source with little machinery. The runner-up, shipping from this
repository, reuses its release pipeline, but the schema is not a skill and the installer lives elsewhere.

### Abandoned ideas

- Specifying in the schema how to watch a PR: host-specific, and the host already says how.

## Drawbacks and risks

- **Instruction reach.** Trigger: a model still ends with a skill's own offer. Mitigation: M1 checks
  on a real change; a repository adds a hooked rule where it persists.
- **Veles regression** (hardest to reverse). Trigger: a v5 behavior lost in the split. Mitigation: M4
  checks every v5 difference against its new home before replacing the copy.
- **Archive before CI.** Trigger: a post-archive fix changes the spec. Mitigation: edit the archived
  change and main specs directly.
- **We own the drift** from OpenSpec and Superpowers. Mitigation: weekly CI (M2).

## Cross-cutting concerns

- **Security:** the schema steers pushes everywhere; fork changes go through PRs and each repository
  reviews its `--force` diff. Write-access-only comments limit outside prompt injection.
- **Failure behavior and observability:** a failed step stops with a report in `finalize.md` or the PR.
- **Migration and rollback:** one PR per repository; revert to roll back.
- **Cost:** about 6 to 8 PRs across four repositories (estimated); then the weekly CI.

## Milestones

| Milestone | Outcome (what works when done) | Produces | Consumes | Depends on | Size |
|---|---|---|---|---|---|
| M1 Ship here from the fork | a change in this repository goes from last task to a monitored PR with no owner prompt, on the fork's v5 | Schema source, Ship flow, Override seam | — | — | ~3 PRs |
| M2 Drift fails CI | fork CI fails on a planted `/opsx` and an unknown Superpowers skill; runs weekly | — | Schema source | M1 | ~1 PR |
| M3 line-mcp on the fork | `line-mcp` installs the fork and ships a change the same way | — | all three | M1 | ~1 PR |
| M4 veles on the fork | `veles-android` installs the fork; every v5 behavior works from its config and hooked rules | — | all three | M1 | ~2–3 PRs |

M1 is the thinnest end-to-end path and tests the riskiest assumption, Instruction reach. M2, M3 and M4
run in parallel after M1; M4 is riskiest and starts first.

## Decisions to approve

| Decision | In one sentence | Needs your call? | Status | Reason (once agreed) | Argued in |
|---|---|---|---|---|---|
| Schema source | fork, name `superspec`, v5, via `superspec-init` | yes (frozen) | proposed | | [Schema source](#schema-source) |
| Ship flow | verify → merge back → archive → ready PR → monitor | yes | proposed | | [Ship flow](#ship-flow) |
| Override seam | repositories never edit the schema; their rules win | yes | proposed | | [Override seam](#override-seam) |
| Archive order | archive before opening the PR | yes | proposed | | [Proposal](#proposal) |
| Monitoring boundaries | never merge; act only on write-access comments | yes | proposed | | [Proposal](#proposal) |
| Reviewer orientation | onboarding content moves to the PR body | yes | proposed | | [Proposal](#proposal) |
| Veles migration | split v5 into the fork and veles's own rules | yes | proposed | | [Proposal](#proposal) |
| Fork over alternatives | GitHub fork, not a skill asset or overrides | routine (chat, 2026-11-29) | agreed | nothing repo-specific; installer lives elsewhere | [Alternatives](#alternatives) |
| Remove `/opsx` | OpenSpec 2 skill names | routine (skill names) | proposed | | [Proposal](#proposal) |
| No hand-back | one paragraph per step-ending instruction | routine (agreed direction) | proposed | | [Proposal](#proposal) |
| Monitor by outcome | outcome in schema, mechanism to the host | routine (chat, 2026-11-29) | agreed | watching is environment-specific | [Proposal](#proposal) |

## Open questions

| Question (short name) | Needs your call? | Blocks the decision? | Owner | Needed by | How it is checked |
|---|---|---|---|---|---|
| Instruction reach: does the schema paragraph stop the skills' own offers and confirmations? | no | no | agent | M1 | a real change here runs from last task to monitored PR with no prompt; transcript reviewed |
| Installer home: where are `superspec-init` and `superspec-setup` versioned? `~/.config` is not a git repository | yes | no | owner | M1 | owner names the repository |
| Other users: any repository besides the three on `superspec`? | no | no | owner | M3 | owner confirms; local scan of `~/repos` found three |

## Decision outcome

Pending review.

## Review log

- **2026-11-29, direction (chat).** Asked how to customize Superspec for all repositories. Agreed: fork
  the dormant upstream as `raidenyn/superspec` rather than ship it from this repository (no data of this
  repository) or rely on overrides; the flow ends with sync and archive, a Conventional Commits PR, and
  monitoring of checks, conflicts and comments, with fixes, until merge; the schema states monitoring's
  outcome and leaves the mechanism to the host. A short design doc recorded this; this RFC replaces it.
- **2026-11-29, draft.** Found `veles-android`'s hand-edited v5, which added Veles migration, M4 and the
  archive-order conflict.

## Appendix

**Inline spike: can CI validate the schema outside a real project?** Copied the schema into an empty git
repository with `schema: superspec`, OpenSpec CLI 2.2.0: `openspec schema validate superspec` printed
"Schema 'superspec' is valid", exit 0. Not tested: a GitHub runner, a newer CLI.

**Measurements (2026-11-29).** Upstream `schema.yaml` 776 lines, templates 396; `/opsx` 13 in
`schema.yaml`, 9 in templates, about 50 in README and `INTEGRATION.md`; 8 Superpowers skills named.
Veles v5: 918 lines, 11 naming `project_flow`, `tracker.md`, the review gate or `reviews/`.
