# Retrospective

**Wins**
- Reading the OpenCode `patch` input at `tool.before` covers a case the issue expected to stay open.
- The denial is one pure function with no state, so no lock or ledger failure can open the gate (whole-branch review).

**Misses**
- OpenCode's `~/` path form passes the gate and is not in the skill's open-path list (review, low, deferred).
- No integration case runs a `patch` call through the plugin to a thrown denial (review, low, deferred).

**Plan deviations**
- None.

**Skill/workflow compliance**
- Each task ran red before green; one whole-branch review, 0 critical, 0 high, 4 low.

**Surprises**
- This repository cannot use `protects` in its own rule file before the next pin, so it enables the shipped rule instead.

**Promote candidates**
- None.
