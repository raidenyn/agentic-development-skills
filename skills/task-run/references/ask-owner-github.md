# Ask the owner

An owner question of a conductor run is the step result `question` ([workflow-run.md](workflow-run.md#questions)): the run posts the comment on the issue, adds the label `blocked`, sends the answer back and posts the answer comment. The thread posts no comment, changes no label and waits in no turn. Without the run mark, ask in the thread plainly and wait.

## Record a question

The question's text holds the question, its options with the consequences of each and a recommendation. A question asked in care also holds the pull request number.

Record it in the mark ([workflow-run.md](workflow-run.md#questions)), and append `### <YYYY-MM-DD>: <title>` with the question under `## Questions to the owner` at the end of the change's `brainstorm.md`, the archived one once archived; add the heading when it is missing. Add the answer to the same entry when it arrives. From the time the pull request is ready, the entry is committed locally and pushed only with the next fix, never on its own. When no change folder exists yet (a reconcile question), write the entry right after the change is created. In an item run, write to the milestone's `00-plan.md` instead (carried into the full plan; before the folder exists, once it does).

No timeout is consent: the thread goes on only on the run's answer message.

## Park

For a criterion that needs a real device or account, in a conductor run, park it by the steps below. A close run never parks ([close-run.md](close-run.md)): a criterion that needs a device or account is a gap of its `Close check:`.

1. **Try the home devices.** Where the host lists a skill named `homepc`, also behind a plugin prefix such as `homepc:homepc`, load it and try to prove the criterion on a device, or with a signed-in app, that it offers. Proved: record the evidence and go on; nothing is parked. The criterion ran and failed because of the work: fix the work; that is not a reason to park. Only a device or account that is not there or cannot be reached goes to step 2. A host without the skill goes to step 2 at once.
2. **Ask:** return `question` with `"parked":"<reason>"` ([workflow-run.md](workflow-run.md#questions)). The run writes the reason as this line of the question comment:

   ```text
   Parked: <reason>.
   ```

   `<reason>` is one line that says what is missing and what was tried, without a full stop at its end, which the run adds. Two whole lines as the run writes them:

   ```text
   Parked: the T-Watch does not answer on the home PC.
   Parked: the criterion needs an Android phone, and this host has no homepc skill.
   ```

   The conductor reads this line and lists the task as parked.

The mark and the record are those of any question. No later try of the device ends the wait: the owner's answer does.
