# Retrospective

## Wins
- Moving the scratch board first showed each step before a live board was touched (`move-record.md` 4.1–4.7).
- Task and whole-branch reviews found real defects: a lost move-back record line (task 4), a claim reset before the
  old worktree was checked (task 7). Verify found an owner-step name missing from hook findings.

## Misses
- Repository hooks are not registered, so two acceptance criteria of issue #190 are not fully met.
- The scratch board's short timer kept running while a question to the owner was open, about 38 model wakes, and the
  local model then reported its weekly usage limit.

## Plan deviations
- The old webhook was skipped, so the draining-timer case was covered by an integration fixture, not live.
- `move-record.md` lists the other deviations of the board moves.

## Skill and workflow compliance
- A commit hook blocked a combined command and a record line was lost with it; review caught it.
- Verify ran twice: its own fix changed the checked tree (`apply.md` iteration 2).

## Surprises
- One tick costs about 250 of the 5,000 GraphQL points an hour; two ticks stopped on the rate limit on 2026-12-20,
  and the cause of the rest of the spend is not known.

## Promote candidates
- Read a multi-step shell command as all-or-nothing under commit hooks: write records in a command of their own.
