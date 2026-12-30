## ADDED Requirements

### Requirement: Held-out eval procedure
The skill SHALL hold, in `references/held-out-eval.md`, a procedure that measures a skill before its release on tasks it was not written for, and `SKILL.md` SHALL link it and say when to read it. The skill's description SHALL name measuring a skill as a trigger. The procedure SHALL need no program of this repository and SHALL name no single agent host as required.

The procedure SHALL tell the reader:

- to use a handful of repository tasks, grouped in buckets by the situations the skill's description names, each with a prompt, a starting commit and a check that is written before any run;
- to run every task in three arms that differ only in the skill: the new skill, its previous release and no skill; a skill with no previous release has two arms;
- to give each run a fresh copy of the repository that holds neither the eval files, the skill's source, the later history nor, in its path, a name that gives them away, and that can run the repository's verify command before the agent starts; and not to count a run that read any of these from elsewhere or that a fault outside the task ended, while a run that reached a limit set for every arm counts as failed;
- to score each run as passed or failed by the repository's own verify command or by a reviewer that does not know the arm, against a check that asks only for what the prompt or the repository states;
- to report, per bucket and in total, the score of each arm and the two differences, new minus previous and new minus none, in percentage points, and per run whether the skill was loaded.

#### Scenario: An agent is asked whether a skill helps
- **WHEN** an agent with the skill is asked to measure a skill before a release
- **THEN** `SKILL.md` sends it to `references/held-out-eval.md`, which names the three arms, the scoring and the two differences

#### Scenario: A skill with no earlier release
- **WHEN** a skill was never released
- **THEN** the procedure has it measured against no skill only

#### Scenario: A check that favours the skill
- **WHEN** a check asks for a convention that neither the prompt nor the repository states
- **THEN** the procedure has the check changed before any run

### Requirement: Held-out set and negative delta rules
The procedure SHALL state that a task touched while the skill was written, which includes the task that motivated it, its examples and any task its text was tried on, stays out of the held-out set; and that someone other than the skill's writer picks the set, without seeing the skill's changes.

It SHALL state that a negative difference in any bucket, in either comparison, blocks the release unless the owner accepts it, with the owner's words and the date in the result. It SHALL allow as remedies only: more runs of the whole set in every arm, dropping the change, or editing the skill. It SHALL state that a task whose result led to an edit is retired from the set and replaced by a fresh one before the skill is measured again, and that a task is never removed, replaced or rerun alone to change a result.

#### Scenario: A failing held-out task leads to an edit
- **WHEN** the skill is edited because of a held-out task's result
- **THEN** the procedure has that task retired, a fresh task picked for its bucket and the skill measured again

#### Scenario: A negative bucket with a positive total
- **WHEN** one bucket's difference is negative and the total is positive
- **THEN** the procedure blocks the release until the owner accepts the result or a remedy removes it

### Requirement: Checked-in eval results
The procedure SHALL keep a skill's eval files outside the skill's folder, in `agent-evals/skills/<skill>/`: `tasks.md` with the held-out set and its retired tasks, and `results.md` with one entry per eval, newest first. An entry SHALL name the date, the commit measured, the previous release, the host and model, the runs per arm, the differences per bucket, the last entry's differences, and the decision: none needed, release blocked, or accepted by the owner. An entry with fewer than three runs per task and arm SHALL say that its differences are only an indication. An entry SHALL NOT be rewritten to change its result.

This repository SHALL hold a first entry for `skill-authoring`, and its README's release steps SHALL say to read the newest entries before a release and that a blocked one stops it.

#### Scenario: The next eval
- **WHEN** a skill with an earlier entry is measured again
- **THEN** the new entry stands first and shows the earlier entry's differences

#### Scenario: The eval files are not published
- **WHEN** the build runs
- **THEN** no file under `dist/skills/` comes from `agent-evals/`

#### Scenario: Before a release
- **WHEN** the owner follows the release steps in the README
- **THEN** a step before starting the workflow has them read the newest eval entries, and says that no check does it for them
