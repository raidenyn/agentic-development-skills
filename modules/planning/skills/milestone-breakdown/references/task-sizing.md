# Task sizing

A task is a logically complete part of the milestone that can be tested as a whole inside one pull request: a capability someone can use end to end, together with everything it needs to exist: its contract, its migration, the refactoring that makes room for it, and its tests.

Agents write the change and agents review it, so the amount of code in a pull request is not what limits a task. What limits it is whether the result makes sense on its own: after the merge, something works that did not work before, and the checks of that one pull request prove it.

There is no default number for lines, files, acceptance criteria or tasks. A repository may set "Task size, lines of code", "Task size, files" and "Task overrun" in its own Settings table, and then [When the repository sets a size limit](#when-the-repository-sets-a-size-limit) applies.

## Start from one task

Begin with the whole milestone as one task. Its outcome is the milestone's outcome. Then look for reasons to split, and split only where you find one. A milestone with one capability, nothing that must be verified alone and nothing that could run in parallel stays one task.

This direction matters. Building a list up from the smallest pieces that could stand alone gives many thin tasks, each needing the next one before anything can be tested for real. Cutting down from the whole gives the few parts that mean something by themselves.

## Reasons to split

A split is right at a seam where both sides are complete and testable on their own, and the split buys one of these:

| Reason                                            | Example                                                                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| An order that unblocks other work                 | A contract that several later tasks consume lands first, with its first use, so those tasks can start                         |
| Parallel work in separate areas                   | Two capabilities that share no files and no open decision can be built at the same time                                       |
| A step that must be verified or rolled back alone | A migration of live data, a change to permissions, a rollout step. If it goes wrong, it is undone without undoing the feature |
| A limit the repository sets                       | See below                                                                                                                     |

The plan records the reason for every split, in the Order table. A split without one of these reasons is undone.

Related behaviors of one capability stay together: the happy path with its error cases, the write with the read that shows it, the setting with what it switches. They are tested through the same flow, and a reviewer judges them as one thing.

## Signs a split went too far

- The task cannot be tested for real without a sibling: its tests need stand-ins for work another task of this milestone delivers.
- It only enables one other task: a contract, a refactoring or scaffolding with a single consumer. That work belongs in the task that uses it, unless it must be verified or rolled back alone, as a migration of live data must.
- It adds an interface nothing uses yet.
- It exists because the split followed files or layers ("the schema", "the API", "the UI").
- Its outcome can only be stated as a step ("add the table") and not as something that works.

Merge it into the task that makes it meaningful.

## Signs a task is not one thing

- It holds capabilities that have nothing to do with each other, so its outcome is a list.
- A decision it depends on is not made.
- You cannot name, even roughly, where in the code it will work.
- It mixes a step that must be verified or rolled back alone with ordinary feature work.

Split it between the capabilities, never along a layer. A long list of acceptance criteria is not such a sign when the criteria all prove one capability.

Record a rough estimate of lines and files in the task, so the reviewer knows what is coming. It counts code and configuration, tests included, and leaves out documents, generated files and process files such as an OpenSpec change's own files, task notes and changelogs. It is not a limit unless the repository sets one.

## Mechanical changes

A change produced by a tool or script the team trusts (a codemod, a generated client, a lockfile, a formatter run) does not count against any size limit the repository sets. The task produces the script and runs it. Review covers the script and a sample of its output.

The task still lists the scope it covers and has a check that nothing was missed, for example a search that finds no remaining use of the old name. Agents tend to stop partway through a very wide change, so this check matters more than usual.

## Where "one task, one pull request, one session" does not fit

Keep the rule as the default. Break it on purpose in these cases, and say in the task which case applies.

| Case                                                  | Use instead                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| A migration of live data                              | Two or three sequential tasks (expand, then backfill or dual write, then contract), each its own pull request and deploy |
| A large mechanical refactor                           | One script-driven task as above                                                                                          |
| A spike the person chose to run as a task             | A task whose output is findings. Its pull request is optional or closed unmerged                                         |
| A change across repositories                          | A pull request for the contract in the owning repository first, then the consumers, then cleanup                         |
| UI or flows where passing tests do not prove it works | Allow two or three review rounds, or add an independent check that exercises the UI                                      |
| A first attempt that failed                           | A new session with a corrected task, not a continuation of the failed one                                                |

### Stacked pull requests only on request

A stack is a short chain of dependent pull requests behind one guard, each reviewable alone. Use a stack only when the person asks for it. This skill never asks whether to stack.

Before stacking, check whether a merged contract between the parts would decouple them. If it would, tell the person that a plain split works, and stack only if they still want it.

In a stack, each task names the task it sits on, and the checks treat that as a dependency on unmerged work that was allowed on purpose.

## When the repository sets a size limit

This applies only when the repository's Settings table sets "Task size, lines of code" or "Task size, files". Then:

- size tasks against those values, and treat the limit as one more reason to split;
- a task also stops at the "Task overrun" value: the repository's own, or about 1.5 times its estimate when it sets none;
- when a capability cannot be split into parts that are each complete and testable alone within the limit, first check whether a merged contract would decouple the parts. If it would, split there. Otherwise write one task that states the size exception, and do not ask about stacking.

## Running tasks in parallel

Two tasks may run at the same time only when all three hold:

- neither depends on the other;
- no decision they share is still open;
- they do not write to the same files, hotspot, migration sequence or local resource such as a port or a test database.

Overlapping files are the visible conflict. The harder one is two tasks that do not overlap in text but assume different things about a shared interface, which is why a seam between parallel tasks gets a contract first.

The list shows what could run in parallel. Every task that is not blocked may start, unless the person sets a cap.
