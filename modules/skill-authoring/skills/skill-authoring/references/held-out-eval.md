# Measure a skill on held-out tasks

The task that motivated a skill cannot show that the skill helps on the others it will meet. This eval runs a few tasks the skill was not written for, with and without it, and reports the difference. It needs no tool of this skill: you, or an agent you instruct, run it by hand.

Run it before a release that changes what a skill tells an agent. It costs agent runs (tasks × arms × runs per arm), so ask the person who pays before you start, with that number.

## The files

Both live at the root of the repository that holds the skill, never in the skill's folder, so they are not published with it:

- `agent-evals/skills/<skill>/tasks.md`: the held-out set and its retired tasks. The skill's writer leaves it closed until the skill's text is final.
- `agent-evals/skills/<skill>/results.md`: one entry per eval, newest first. The writer may read it, so it names tasks by their id only.

## Pick the held-out set

- 3 to 10 tasks in buckets, one bucket per situation the skill's description names.
- A person or a separate agent that did not write the skill picks them. It gets the skill's description and this section, not the skill's changes.
- Take them from the history of real repositories. The starting commit is the one before the work was done. When the history has no task for a bucket, one written for a real starting commit will do, and its source line says so.
- Keep out of the set every task touched while the skill was written: the task that motivated the skill or the change, the skill's examples, and any task its text was tried on.
- Write each task's check before any run. It fails on the untouched starting copy, and it asks only for what the prompt or the repository states, never for a convention that only the skill teaches.
- Commit the set before the first run. A task from a private repository never goes into a public one.

```markdown
# Held-out tasks: <skill>

Picked by <who>, <date>. The writer of the skill does not read this file before its text is final.

## <task id>

- Bucket: <situation from the description>
- Source: <repository>, starting commit <sha>, from <pull request or issue, or "written for this set">
- Prompt: "<the exact prompt>"
- Check: <command and its expected result, or what a reviewer looks for>

## Retired tasks

- <task id>, <date>: <why>
```

## Run the arms

Run every task in three arms that differ only in the skill:

1. the new skill, as it will be published;
2. the previous release, as it was published;
3. no skill.

A skill with no previous release has two arms. Use the same host, model, effort, permissions and prompt in every arm, and do not name the skill in the prompt. Set a time limit and a cost limit before the first run, the same for every arm.

Give each run a fresh copy of the repository: the files of the starting commit with a new history, no remote, no eval files and no source of the skill, in a folder whose path names neither the repository, the skill nor the arm. Put the arm's skill in the copy before its first commit, so that the working tree is clean and looks the same in every arm: a check that lists changed files would otherwise fail only the arms that have the skill. Each copy can run the repository's verify command before the agent starts: install what it needs and run it once on the untouched copy, or every arm is scored on a broken copy. When it fails there, run it again with nothing else running before you call the copy broken: checks that depend on timing can fail under load.

A copy of the skill installed for the user or by a plugin would reach all arms. Switch off every user-level and plugin copy, and check the host's list of available skills: it shows the skill in the arms that have it and not in the third.

Read each run's transcript. A run that read the skill, the eval files, the original checkout or another run's files from outside its copy, or that a fault outside the task ended (an API or host error), is not counted: run it once more, and say so in the entry. A run that failed its task, or reached the time or cost limit, is counted as failed.

On Claude Code, one way to do this: put the arm's skill in the copy's `.claude/skills/`, then run in the copy `claude -p "<prompt>" --setting-sources project --strict-mcp-config --output-format stream-json --verbose`, with the model, permissions and limits you chose. The first event lists the available skills. When you start the runs from inside an agent session, remove that session's `CLAUDE*` variables from each run's environment.

## Score

Each counted run passed or failed. Use the repository's own verify command where the check can be one, and run it yourself after the agent has ended. Otherwise give a reviewer the prompt, the check and the outcome, with everything that names the arm removed.

Note for each run whether the skill was loaded: the transcript shows the agent opening it (on Claude Code, a `Skill` call or a read of its `SKILL.md`), and being listed as available is not enough. Write `no skill` for the arm without one. A skill that never loads fails by its description, not by its text, and it counts.

## Report

The score of a bucket in an arm is its passed runs divided by its counted runs. Report two differences in percentage points, per bucket and in total:

- `new − previous`: did this version get better?
- `new − none`: is the skill worth loading?

With no previous release, leave out the `previous` columns. With fewer than 3 runs per task and arm, write that the numbers are an indication, not a measurement. When all arms score the same, write that the set could not tell them apart.

```markdown
# Held-out results: <skill>

## <date>: <commit measured> against <previous release>

- Host and model: <host version, model, effort>
- Set: <commit of tasks.md>, <n> tasks, <n> run(s) per task and arm
- Last entry: <its differences, or "none">

| Bucket | New | Previous | None | new − previous | new − none |
| ------ | --- | -------- | ---- | -------------- | ---------- |

| Task | Arm | Passed | Skill loaded | Scored by |
| ---- | --- | ------ | ------------ | --------- |

Runs not counted: <none, or which and why>
Decision: <none needed | blocks the release | accepted by the owner, <date>: "<words>">
```

The newest entry goes first. Never rewrite an entry's result.

## When a difference is negative

A negative difference in any bucket, in either comparison, blocks the release, also when the total is positive. The only ways on:

- run the whole set again in every arm, more times, and report the new runs together with the first ones;
- drop the change;
- edit the skill;
- or the owner accepts it: write `accepted by the owner`, the date and the owner's words in the entry.

After an edit made because of a task's result, that task is one the skill was written for. Move it to "Retired tasks", have a fresh one picked for its bucket, and measure again in a new entry. Never remove, replace or rerun a single task to change a result.

An edit that changes what the skill tells an agent makes the newest entry outdated; a corrected typo does not.
