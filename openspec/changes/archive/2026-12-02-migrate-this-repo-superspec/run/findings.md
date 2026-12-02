# Findings

Findings of the migration run, with the evidence that proved each and where it went.

## F1 – The reminder template states what to do (fixed in `superspec-setup`)

- **Step:** migrate "Find Superspec rules", attempt 1, after the plan block (`fork: 1469308`, exact match `e1c8f41`).
- **Evidence:** `skills/superspec-setup/references/superspec-reminder.md:12` "Never offer the next step; ask or stop only
  where the policy says to." names no place to look; it rewords v6 `schema.yaml` "When this step is done, go on to the
  next one: do not offer it or ask whether to" and the policy. #113: "Every Superspec hooked rule left in the repository
  says when to look again and where, never what." M1 installed it unchanged
  (`openspec/changes/archive/2026-12-01-migrate-unstamped-superspec/run/commands.md`).
- **Owner's answer:** Q4 "Drop the line (Recommended)".
- **Exit:** before `apply`, so `rm -rf "$work"`; the tree stayed clean.
- **Fix:** delete the line; `tests/integrations/superspec-setup/reminder.test.mts` "reminder only points" now requires
  every body line to name a place (the policy, the step instructions, finalize or the schema). The test failed on the
  old template ("the line points to a place: Never offer the next step; …") and passes on the fixed one.

## Skill used for the final attempt

- `<skill>` = `/home/dev/.t3/worktrees/agentic-development-skills/t3-a51cce97-8eb517e87316b2a9/skills/superspec-setup` (this worktree; never the Skill tool, whose
  `~/.claude/skills/superspec-setup` links to the main checkout's `main` copy).
- Last commit touching `skills/superspec-setup` before the migration commit: `7d6b030b4b479243f1f230db0ac8395a8a076d1a`
  (`7d6b030b fix(superspec-setup): keep the reminder to pointers only`), so the migration commit `b1ddea85` was made with
  the fixed skill. Attempt 1 left before `apply`; attempt 2 ran prepare to commit with no `stop:`.

## F2 – The finalize stop line restates verify-then-finalize (proposed task, no change here)

- **Evidence:** `src/hooked-rules/lib/deliver.mts:58` "Run verify if it has not run, then finalize now", specified by
  `openspec/specs/openspec-stop-reminder/spec.md:153` and pinned by `tests/integrations/hooked-rules/worktree.test.mts:24`.
  v6 `schema.yaml` states the same step.
- **Owner's answer:** Q2 "Stays: tool text (Recommended)".
- **Proposed task:** make the hooked-rules stop line point (for example "run `openspec instructions apply --change
  <name>` and follow it") instead of restating the step, with the spec, the tests, a `tool.json` bump and
  `harness:update`.

## F3 – migrate gives W steps and B items no report row of their own (no change)

- **Evidence:** migrate's report has rows only for plan entries and rules; the four W steps sit inside the
  `schema.yaml` `replaced` row and B-archive-in-pr is in no file. This run added rows by hand (`schema.yaml (W-…)`,
  `(owner preference, no file) B-archive-in-pr`), with migrate's kinds.
- **Sorting:** no action in the skill; the issue's list W is specific to a v4 copy. Recorded for #51 and #37, which have
  their own lists.

## Verdict: Single source

The contract held on this repository. After the migration every Superspec rule's text is in one file among list F,
the schema copy, the policy and the reminder (`single-source.md`); both Superspec hooked rules left only point; the one
second copy found, the stop line of the shipped hooked-rules tool (F2), is the tool's fixed text by the owner's ruling
(Q2), not a Superspec rule in this repository's files. Verdict: Single source can leave "provisional"; F2 is a
proposed task for the hooked-rules tool, not a contract change, so no follow-up RFC is needed.

## Check: Lost customization

- Exact match `e1c8f41`: the copy equalled that fork commit byte for byte, so it held no local edit.
- `dropped.diff` holds only the fork's own v4 → v6 changes; nothing of this repository was dropped.
- Every `kept` and `placement` row has a home: the four repository rules, `.agents/harness.json`, `openspec/config.yaml`
  and the skill specs stay where they are; the finalize rule stays as a pointer (Q1); B-archive-in-pr lives in the
  schema's finalize steps 6–7 (Q3); the stop line stays as tool text (Q2).

Result: no customization was lost.
