# Retrospective: stabilize-stalled-receiver-test

## Wins

- The rewritten test passes 10 of 10 with every core busy at one and at four busy processes
  per core, about 3 s per run instead of 29 s, and still fails on the two temporary changes
  (a file not run, a different context text). The evidence holds both runs.
- The old test's weak control (`stalled.seen()`, satisfied by the session-start report) and
  its empty context-text comparison were found while reading it, not by a flake; both are
  fixed.
- The README section gives a contributor the two commands and a table that matches the
  decision policy, and its repeat loop cleans up in bash and zsh and on a failure or an
  interrupt.

## Misses

- The first cleanup trap (`kill $(jobs -p)`) was not portable, and the first fix
  (`kill $pids`) was not either: zsh does not word-split an unquoted expansion. Two review
  rounds went into the trap.
- The iPhone gate (task 3.2) was never checked on a device: no iPhone was reachable, and the
  owner waived it after two asks.

## Plan deviations

- The README's repeat block sends its pids through `xargs`, which D5's "bash and Node only"
  did not name. A nested `bash <<'EOF'` was rejected because `timeout -s INT` on the outer
  script would leave the inner shell running. Listed under "Decided without you".
- Task 3.2 is ticked with the owner's waiver rather than with screenshots.

## Skill/workflow compliance

- `openspec-apply-change` through plan tasks, `openspec-verify-change` for the five checks,
  and the ship flow for the receipt and archive.
- Apply reviews ran as the Apply reviews section says: a separate `claude-fable-5-2` (medium)
  reviewer, three rounds (3 low, 1 low, clean), the two fix waves by the session; the head review
  found 0 critical, 0 high, 4 low.

## Surprises

- The zsh word-splitting rule: `$pids` is one word, so `kill $pids` silently killed nothing.
- With about ten busy processes per core the gate sometimes never starts the command; the
  design records it as runtime behaviour outside this change.

## Promote candidates

- A README convention for timing tests' cleanup traps: collect `$!` and split with `xargs`.
- The review rule's low-finding fix wave caught a real portability defect that a single
  round would have shipped; keep it.
