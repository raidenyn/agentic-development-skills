# Gate inventory

For item C17. A green gate says that its form holds. It does not say that the work is right: in one study of injected faults (own research, arXiv 2612.40769), the gates caught 3 of 2,862 faults of meaning and 629 of 691 faults of form. The inventory makes each gate say what it compares, and a negative control proves that it can fail.

## The table

One row for each gate: hooks, rules that stop a command or a turn, the verify command, CI jobs, release checks and commit hooks. Ids that run the same check share a row.

| Gate       | Compares                                     | Effect | When | Goes red in                                 | Passes without seeing                           |
| ---------- | -------------------------------------------- | ------ | ---- | ------------------------------------------- | ----------------------------------------------- |
| push check | the last full test pass for the current tree | blocks | step | `push.test`: `denies a push without a pass` | a push made by a script the check does not read |

- `Effect`: `blocks` (until the state is right), `once` (stops one time, then lets go) or `advisory` (tells only).
- `When`: `step` (judges an action as it happens, so it sees the path) or `end state` (judges only what is there at the end).
- `Goes red in`: the test that feeds the gate a known-bad input, or `unverified:` with the reason. A gate without one is listed as unverified, never as passing.
- `Passes without seeing`: how the gate can be green while the fault is there.

Parts that compare nothing, such as a step that installs packages or a rule that only delivers text, go in a second list with the reason. A third list holds the faults that no gate catches.

## What a gate compares

Read the gate's code or settings, not its name. Find the exact state or field it reads and what it is held against: a tree against the pass recorded for it, a description line against the head commit, a file list against a set of patterns. "Runs the tests" is not an answer; "the exit code of this command" is.

## Ways to pass without looking

- The allow-list it checks against contains the artefact under check, or is written by the same agent.
- It confirms that a step ran and not what the step found.
- It is skipped, or selects nothing, and exits 0.
- It falls back to a pass when its input is missing or cannot be read.
- It is a `step` gate and the same state can be reached another way, or an `end state` gate and the forbidden step was undone.

## Negative controls

A negative control gives the gate an input that must fail and asserts that it does. Good ones are the faults that agents make:

- a weakened test, for a gate that trusts the test run;
- a scenario or a document that was not updated with the code, for a gate that compares the two;
- a skill or a package without a licence, for a gate on metadata;
- a run that reaches the right end over a forbidden step, such as a protected file changed and restored: the step gate must be red and the end-state gate may be green.

A test that only shows the gate passing good input is no control.

## Wording

A report says "form checked" for a green run, and names what was not judged. It does not say that the result is right, correct or done because the gates passed.

## Meaning audit

Gates do not judge whether a conclusion follows from its sources. Where that matters, have a separate reader get the sources and the result, not the writer's account of them, on a budget of its own of about 1% of the run it audits. The audit is advisory: confirm each finding by a second look before anyone acts on it.
