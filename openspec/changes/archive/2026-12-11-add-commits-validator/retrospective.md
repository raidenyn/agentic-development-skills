# Retrospective: add-commits-validator

**Wins.**
- One rule core under `src/commits/` (pure in-memory lint) with file, git and output at the edge, so
  every rule and every setting got its own in-memory unit test and the CLI only wires I/O.
- The compatibility layer is the default path: `message.mts` calls the same `lintMessage`, and the 28
  recorded cases of `tests/support/commit-cases.mts` plus a 20k-input differential fuzz against the old
  module proved the "defaults equal today's" criterion before the old code was deleted.
- Every task left the tree green; the verify gate ran from the first edit to the last.

**Misses.**
- Task 3.2 first pinned full finding arrays under a settings section that enables conventional rules the
  next task fills in, so the task review had to ask for a change; the header-only cases now pin the base
  finding.
- Task 4.2's leading-blank rules first trimmed the separator (`blank` instead of `empty`), which the
  review caught against commitlint and D6.
- The first draft of the CI range example let a PR weaken its own range check; the whole-branch review
  caught it and the skill now says the range step judges the checkout under test.

**Plan deviations.**
- `subject-case`'s empty/digit branch is unreachable behind the raw-first-character gate; it now returns
  fail per D7 and says so in a comment (the behaviour is the same).
- The tool ships at `0.1.0`; a per-PR `tool.json` bump was not needed for a tool that is new here.

**Skill/workflow compliance.**
- `subagent-driven-development` with one implementer per task and a separate reviewer per task; the run
  mark's reviewer (`claudeAgent/claude-opus-5-5#medium`) served the whole-branch and head-review rounds,
  and fell back to the session model for seven task rounds while its usage window was exhausted (listed
  in `brainstorm.md` under "Decided without you").
- Whole-branch review: round 1 at `1910565a` (0 critical, 0 high, 4 low), one fix wave at `0fd92d28`,
  round 2 clean (0 critical, 0 high, 1 low).

**Surprises.**
- The repository's own Conventional Commits gate blocks a literal `update stuff` command, so the
  recorded refusal ran from a script file in a scratch clone.
- `VERIFY_NO_CACHE=1 node scripts/verify.mts` fails four cache tests because the variable leaks into
  spawned verify runs — pre-existing, unrelated, worth its own issue.

**Promote candidates.**
- A short "do not pin a state a later task must change" note in the SDD task-review guidance.
- A helper for message-case tables that evaluates the current module and records its output, reusable by
  any port that must prove byte-compatible behaviour.
