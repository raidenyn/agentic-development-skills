# Amendments to open tasks for the Superspec fork RFC

Status: approved by review (Claude Fable 5.2, five rounds) and by the owner with the RFC on 2026-11-29; not yet applied. Applied only after the RFC is merged to `main` at
`openspec/design/archive/2026-11-superspec-fork/rfc-own-the-superspec-schema-in-a-fork.md` (below:
**SF RFC**; `…#anchor` links mean that file). The frozen-record links below are already in place. Frozen records gain only
links, per feature-rfc's after-acceptance step 3: the unattended-runs RFC (**UR RFC**) a "Partly
superseded by" header link plus a one-line "Superseded by" marker under each replaced part (Schema
override, PR flow, the Settings rule-file entry, the M2 and M5 rows);
`adr-override-schema-stops-with-a-hooked-rule.md` "Superseded by";
`adr-archive-before-review-and-watch-from-the-thread.md` "Partly superseded by". All point to the SF RFC.

**Order of publishing.** Restore the task files first (task-publishing), so bodies are republished from
files, not hand-edited. Then: 1. publish section C, because A uses its plan keys; 2. apply A and B;
3. set D's priorities; 4. read every changed issue and link back.

**Convention.** Dates in headings are the publishing date, written below as 2026-11-29 (the date of the
owner decisions) and replaced when applied. An outline or task gets an appended section "Partly
superseded by the SF RFC (2026-11-29)". A plan item gets a "Changes to the plan" section appended before "Replaced by" (precedent: #10). No existing text is
rewritten, except two titles that no longer fit (#38, #51); the plan tables that list them are
republished with the new titles. Each section links the SF RFC and the section it cites.

**Owner decisions (2026-11-29):** SF M2 comes before UR M2, and UR M2's breakdown starts by migrating
`line-mcp` with `superspec-setup`; the SF RFC's items go on the existing project 6 board, which
task-publishing allows as "an existing board the person names".

---

## A. Project 6, Automated Project Execution

### #29 Plan: M2 One task, unattended — new "Changes to the plan" section

> The SF RFC replaces the UR RFC's Schema override and changes its PR flow ([Supersedes](…#supersedes)):
> the `superspec` schema drives every task step in every session, the conductor orchestrates at project
> level, `task-run` keeps only the handshake ([One schema](…#one-schema)). #38, #39 and #41 shrink as their
> sections say; #40 is unchanged. Onboarding's approval check no longer gates arming
> auto-merge; the outcome's "merges after one approval" still holds in `line-mcp`. The breakdown (#37) waits for SF M1 and SF M2, and its first task migrates `line-mcp`
> with `superspec-setup`, since this milestone runs there ([Milestones](…#milestones)).

### #37 Break down M2 One task, unattended into tasks

> Break this milestone down from the UR RFC and the SF RFC; where they disagree, the SF RFC wins. Start
> from what SF M1 delivered: the ship flow, `openspec/decision-policy.md` and its template, the reminder.
> Settled by the SF RFC: a repository without a required approval does not stop the run; auto-merge is
> armed anyway ([Supersedes](…#supersedes)). Gone: the `config.yaml` pointer fallback of "Override on the
> coding model", since nothing is overridden. Still to assign: "Reviewer restriction", and the one real
> coding-model run of "Override on the coding model", now a check of Instruction reach on that model. First task of the
> breakdown: migrate `line-mcp` with `superspec-setup`, so the milestone runs on v6 ([Milestones](…#milestones)).

Blockers: add the SF M1 plan and the SF M2 plan.

### #38 Override the schema's owner stops in a conductor-started run

New title: **Mark conductor-started runs and hold their turns open**.

> The schema's procedural stops after brainstorm are gone in every session; only the decision policy's
> ask and stop rows remain. So there is no `repo-unattended-run.md` rule and no `config.yaml` pointer
> fallback; the Settings contract's entry for that file is retired and its name stays reserved
> ([Supersedes](…#supersedes)). In a conductor run, a task file from an accepted RFC counts as brainstorming's design
> approval ([One schema](…#one-schema)). Delivered by SF M1, consumed here: the schema's `plan` step ends
> with "go on to apply; in a conductor-started run, follow `task-run`'s phase report". What remains here:
> - the **run mark** in the worktree, which marks a conductor-started run;
> - the **stop check** that holds a turn open mid-phase in a conductor run; it only enforces;
> - `task-run` trimmed to the handshake (run mark, phase report, resume after the model switch), pointing
>   to the schema for the steps ([Single source](…#single-source)).

### #39 Decide by the policy and ask the owner in the thread

> SF M1 creates the policy file `openspec/decision-policy.md` from a generic template
> ([Policy home](…#policy-home), [template rows](…#policy-template)). This outline still completes the
> UR Decision policy contract, by adding to that template the rows only conductor runs need: slots, the
> `blocked` label with the phase to resume, and parking, plus how a question reaches the owner in the T3
> thread and is copied to the issue. Which other ADR rows return as conductor rows is the breakdown's call.

### #41 Archive before the pull request is ready and arm auto-merge

> The schema's ship flow now does this in every session: archive before the PR, a draft PR monitored from
> the start, ready once checks are green with no conflict and no unaddressed write-access comment, review
> requested, auto-merge armed ([Ship flow](…#ship-flow)). Changed from the UR RFC: archive moves before
> the PR, and auto-merge no longer waits for onboarding's required-approval check. What remains: the
> review of the head before ready, with #40 ([open tasks](…#open-tasks)); where that step lives is the
> breakdown's call.

### #43 Fix failed checks, conflicts and review comments from the task thread

> Fixing failed checks, resolving conflicts and addressing write-access comments are steps of the
> schema's ship flow in every session ([Ship flow](…#ship-flow)). What remains: waking the task thread
> and the UR RFC's bounded-fixing limits for conductor runs ([open tasks](…#open-tasks)).

### #30 Plan: M3 PR care and recovery — new "Changes to the plan" section

> #43 shrinks to waking the task thread and the UR bounded-fixing limits; the fixes are schema steps
> (SF RFC). #44 and #45 are unchanged.

### #51 Run veles's tasks unattended with its own override rule

New title: **Run veles's tasks unattended after migrating its Superspec**.

> There is no per-repository override rule. In scope here: migrating veles with `superspec-setup`
> (SF M2's migrate mode), which moves its v5 edits into its schema copy and policy file and turns its
> restating hooked rules into reminders; then running its tasks unattended on that setup
> ([open tasks](…#open-tasks)).

Blockers: add the SF M2 plan.

### #32 Plan: M5 Veles adoption — new "Changes to the plan" section

> #51 now migrates veles with `superspec-setup` instead of adding a veles override rule; it waits for SF M2.

### Unchanged in project 6

#31, #40, #42, #44, #45, #46, #47, #48, #49, #50. #28: all its tasks are Done; close it with `milestone-breakdown`.

---

## B. Project 5, Unified Agent Harness

### #23 Run veles-android's six rules from the copied code

Heading for this one: "Plan amendment (2026-11-29)", the issue's existing form, since the SF RFC
supersedes nothing of the harness RFC.

> Port veles's rules without turning them into reminders; the 2026-11-28 `opsx:` amendment still
> applies. Its Superspec rules restate schema steps; the later migration with `superspec-setup` turns
> them into reminders ([Single source](…#single-source)).

### Post-archive gap

Not published from this draft. The SF RFC lists it as a risk whose predicate change is outside that RFC
and leaves the stop UNCHANGED. It needs its own proposal (a harness follow-up) before it becomes an item.
(The RFC's appendix line "a new Rule engine task" is corrected to match.)

### Unchanged in project 5

#10, #11, #12, #19, #20, #21, #22, #24, #25.

---

## C. New items for the SF RFC (created by `rfc-breakdown` after acceptance), on project 6

- `plan: superspec-fork/m1-onboard-and-ship` with its tasks: the fork's v6 changes in
  `raidenyn/superspec`; `superspec-setup` onboard, policy template and reminder; the scratch run.
- `plan: superspec-fork/m2-migrate-without-loss` with an outline and a planning item.

---

## D. Priorities

| Priority | Items | Reason |
|---|---|---|
| P0 | SF M1 plan and its tasks | the base for #37–#43; blocked by nothing |
| P1 | close #28; harness M2 (#10, #23, #24) and #19, #20, #21 | #37 waits for #10; #23 waits for #21, which waits for #19 and #20 |
| P1 | SF M2 plan and its items | #37 waits for it |
| P1 | #29, #37, then UR M2's tasks (#38–#41 as amended) | next step of the loop |
| P2 | #11, #22; #31; UR M3–M5 (#30, #32, #42–#51); harness M4 (#12, #25) | later |

No status changes. No item moves to Ready until its blockers are Done.
