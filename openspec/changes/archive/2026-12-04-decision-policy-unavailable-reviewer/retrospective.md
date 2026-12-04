# Retrospective — decision-policy-unavailable-reviewer

**Wins**

- The update-mode install is byte-identical to fork `749ba1c` apart from the local stamp; the report, the
  stamp and all three checks agree.
- The policy row is byte-identical in the template and this repository's policy, and the test fails before
  the row and passes after it (RED→GREEN).
- The retarget was handled as an artifact revision, not a patch on top of stale prose: the design, specs,
  tasks and plan all moved to `749ba1c` and the "Review rule" name.

**Misses**

- The original plan pinned `4b5cccd` and the old "Separate review" wording; the fork moved to `749ba1c`
  during apply, which forced a replan and a second Task 1 run.
- The first Task 1 check used `git grep` without `--untracked`, so it did not inspect the new `rules/`
  files before the commit. Opus re-ran it with `--untracked`; the result held.

**Plan deviations**

- Owner-approved retarget from `4b5cccd` to `749ba1c`, which installed fork PR #7 as well as PRs #5/#6.
- The policy row points to the schema's "Review rule" in `rules/review.md`, because PR #7 moved the rule
  there; the scope and placement are unchanged.

**Skill/workflow compliance**

- `openspec-ff-change` for the artifacts, `superspec-setup` update mode for the schema, and
  `subagent-driven-development` with TDD for the test edit.
- Opus reviewed both implementation tasks and the whole branch; both task reviews and the branch review
  approved the work (0 critical, 0 important; minor notes deferred).

**Surprises**

- The fork's `main` advanced between planning and apply. The owner chose the current main, which turned a
  three-file update into a seven-file schema refactor (rule files, schema delegation, Review mode).

**Promote candidates**

- When a plan pins a fork commit, state the retarget policy up front: either pin explicitly or plan for
  current `main`. The owner's choice here is a reasonable default for a stamped schema copy.
