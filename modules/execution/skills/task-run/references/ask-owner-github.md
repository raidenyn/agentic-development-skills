# Ask the owner

How a question of [Ask the owner](../SKILL.md#ask-the-owner) is recorded, and what to do when a criterion needs a device. The question lives in the thread; the record is for the reader of the change. Nothing is copied to the issue.

## Record a question

Append `### <YYYY-MM-DD>: <title>` with the question under `## Questions to the owner` at the end of the change's `brainstorm.md`, and add the heading when it is missing. Add the answer to the same entry when it arrives.

- **No change folder yet** (a reconcile question): write the entry right after the change is created.
- **After the change is archived:** write it in the archived `brainstorm.md`.
- **From the time the pull request is ready:** commit the entry locally and push it only with the next fix, never on its own. The question also names the pull request number.
- **An item run** has no change folder: it records them in the file its skill's section names ([item-run.md](item-run.md) step 6).

## Park

For a criterion of a task, or of an item run unless its skill's section says the run never parks, that needs a real device or account.

1. **Try the home devices.** Where the host lists a skill named `homepc`, also behind a plugin prefix such as `homepc:homepc`, load it and try to prove the criterion on a device, or with a signed-in app, that it offers. Proved: record the evidence and go on. It ran and failed because of the work: fix the work; that is no reason to park. Only a device or account that is not there or cannot be reached goes to step 2. A host without the skill goes to step 2 at once.
2. **Ask** as any question, with this first line, which says on one line what is missing and what was tried:

   ```text
   Parked: the T-Watch does not answer on the home PC.
   ```

   On a host without the skill the reason says so: `Parked: the criterion needs an Android phone, and this host has no homepc skill.`

The task keeps its slot. No later try of the device ends the wait: the owner's answer does.
