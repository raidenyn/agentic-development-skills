## Design Summary

`skill-authoring` gets a procedure, not a program: a reference file, `references/held-out-eval.md`, that an agent or the owner follows by hand before a release. It measures a skill on repository tasks the skill was not written for, in three arms (the new skill, its previous release, no skill), and reports the difference per bucket.

Two files per skill are checked in, outside the skill's folder so they are never published with it:

- `agent-evals/skills/<skill>/tasks.md`: the held-out set, each task with its bucket, source, prompt and check.
- `agent-evals/skills/<skill>/results.md`: one entry per eval, newest first, so the next eval sees the last delta.

The rules that keep the number honest are part of the procedure: a task touched while the skill was written stays out of the set, someone other than the skill's writer picks the set, and a negative delta blocks the release unless the owner accepts it in writing. Nothing enforces this in CI.

This pull request also runs the procedure once, as a pilot on `skill-authoring` itself: 3 tasks, 3 arms, 1 run each.

## Outcome

Outcome: ready
Authority: issue #247, which the owner's start instruction names as the design approval, and the owner's two answers of 2026-12-30, quoted in Key Decisions.
Assumptions:
- A headless run can be limited to one arm's skill. Observed 2026-12-30 with Claude Code 2.1.358 in three scratch repositories: `claude -p --setting-sources project --strict-mcp-config`, with the arm's skill in the copy's `.claude/skills/`. The init event listed `skill-authoring` in the new and previous arms and not in the none arm, and both arms that had it loaded it.
- The previous release can be installed as published. Observed: the tag `dist-v7.1.1` holds `skills/skill-authoring/` with its tool.
- An arm's copy need not hold the skill's source. Observed: no file at commit `eabe990f`, the last before the skill was added, names `skill-authoring`, and that tree has its own skills, `new` and `validate`.
- A run looks outside its copy when the path invites it. Observed: in the probe the none arm read this checkout's name from its folder path and searched for it. So a copy's path names neither the repository, the skill nor the arm, and a run that read the skill or the eval set from elsewhere is not counted.
- A check can favour the skill by asking for a convention only the skill states. Observed: the none arm failed `check` on "Use when", which its prompt never asked for. So a check asks only for what the prompt or the repository states.
- A new top-level folder `agent-evals/` breaks no check. Read: `scripts/modules/structure.mts` looks only at `modules/` and `openspec/`, and the lint paths of `package.json` name their folders.
Constraints:
- The skill's files name no `modules/` or `scripts/` path (`openspec/specs/skill-authoring/spec.md`, "Skill text"; `modules/skill-authoring/tests/unit/skill-authoring.test.mts`).
- `SKILL.md` stays short and long material goes to `references/`; the description starts with "Use when", has at most 1024 characters and no angle brackets (`AGENTS.md`, Conventions).
- A changed `module.json` needs `node scripts/modules.mts map` (`AGENTS.md`).
- No tool source changes, so `tool.json` keeps its version (`AGENTS.md`, Node code).
- Unit tests start no outside program (`AGENTS.md`).
- `node scripts/skills.mts validate`, `claude plugin validate .` and `pnpm run check` pass (`AGENTS.md`, Workflow).
- The repository is public: no private repository's content goes into the task set or the results.

## Approach and alternatives

- **Chosen: guidance and a checked-in result file.** Works in any repository and on any host, and needs no code. The cost: nothing makes anyone run it, and the person or agent running it does the arithmetic.
- **A script under `scripts/`.** More repeatable, and a release check could follow. It ties the eval to one host's CLI and to this repository, while the skill serves any repository.
- **Telemetry from real sessions, as in #225.** No runs to pay for, but it reports after a release, has no arm without the skill and so cannot answer the issue's question.

## Key Decisions

- **2026-12-30, owner: guidance and a result file.** To "Which form should it take?" the owner chose "Guidance + result file (Recommended)", described as: a reference in the skill, run by hand before a release, a checked-in result the next eval compares with, and no check in the Release workflow.
- **2026-12-30, owner: a pilot in this pull request.** To "Should this pull request also include one real eval of a skill?" the owner chose "Yes, one small pilot (Recommended)", described as: one skill, 3 held-out tasks, 3 arms, 1 run each, 9 agent runs on the owner's account.
- The pilot measures `skill-authoring`, the only skill this change edits, so its new and previous arms differ.
- Both differences count: new minus previous says whether the release made the skill better, new minus none whether the skill is worth loading.
- A negative delta blocks the release, not the merge: users get a skill only from a release.
- A task whose result led to an edit of the skill has become a task the skill was written for. It is retired, and a fresh one takes its place before the next measurement.

## Work decisions

Design: inline — the files, the arms, the scoring and the rules are settled here and in the spec.
Planning: detailed — the opt-in row for tasks-only planning is absent.
Execution: direct — the pilot needs the finished text, so the tasks follow each other.

## Review mode

Mode: batch
Source: criteria
- Downstream cost: holds — the form is the owner's choice and the rest is one text and one pilot.
- Reversible: holds — only additions; no requirement is removed or renamed and nothing is migrated.
- No staged review required: holds — no Ask or Stop row covers the planned work, and the owner named a reviewer, not staged review.
Re-check: holds
Batched review: 2 rounds, clean

## Decided without you

- Review mode: batch, by the criteria.
- Re-check: holds
- Batched review: 2 rounds, clean
- The batched review's findings were all accepted and fixed: one high (the pilot's copies could not run the repository's verify command) and four low.
- Reviewer: claudeAgent/claude-opus-5-6#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- The issue has no Start section, so there was no reconcile step to run.
- The eval files live in `agent-evals/skills/<skill>/`, the folder name the harness audit already looks for (item H1).
- The three feasibility probe runs (Haiku, about $0.02 together) came before the pilot and are not part of its 9 runs.
- Apply, the pilot: all 9 runs passed, so both differences are 0 points in every bucket; with 1 run per task and arm the set could not tell the arms apart. Decision: none needed. Cost about 10 USD.
- Apply, corrections from the pilot (c47d167d): run an untouched copy's check alone before calling it broken; a run that read another run's files is not counted; remove the parent session's CLAUDE variables; write `no skill` in the loaded column. The entry is marked outdated by that commit.
- Apply: the module list in the root AGENTS.md is written by hand, so it was updated by hand.
- Apply, whole-branch review round 1: 0 critical, 2 high, 5 low; both high findings fixed (0be9beac): the skill goes into a copy before its first commit, and "loaded" means the agent opened it. Low findings deferred.
- Reviewer: claudeAgent/claude-opus-5-6#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-6#medium for review.")
- Head review round 1: 0 critical, 0 high, 2 low, both fixed in the results file (the entry says where its commits live; the table is formatted). `agent-evals/` stays outside the lint paths.

## Questions to the owner

### 2026-12-30: The form of the eval

Question: should the procedure be guidance with a checked-in result file, a script under `scripts/`, or telemetry from real sessions as in #225? Recommendation: guidance with a result file.

Answer: "Guidance + result file (Recommended)".

### 2026-12-30: A first run in this pull request

Question: should this pull request include one real eval, or ship the procedure only? Recommendation: one small pilot of 9 runs, whose result file says that one run per arm is too few to trust the delta.

Answer: "Yes, one small pilot (Recommended)".

## Open Questions

None.
