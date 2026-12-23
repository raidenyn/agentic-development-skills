# Retrospective

**Wins**
- The cause came from tick runs and issue timelines, not from the agent's own account: the status changed two seconds after `gh pr ready`, and the tick had no step for the item from then on.
- The planning review found two unsafe races and one safety rule the first design broke, all before any code.

**Misses**
- The first design kept auto-merge on over the agent's update, against `project-checks.md`, because only the head review's clean-merge exception was read.
- The recovery paths were first written step by step; "start the whole care turn again" replaced three of them.

**Plan deviations**
- The predicate was renamed before the tests were written, so that they failed on behaviour and not on an import.
- The base branch's name is read from GitHub instead of filled into the script (apply review).

**Surprises**
- `scripts/verify.test.mts` fails on any Python file in the worktree, ignored folders included.

**Promote candidates**
- A documented command never takes a value from GitHub as text to fill into the script; it reads it into a variable.
