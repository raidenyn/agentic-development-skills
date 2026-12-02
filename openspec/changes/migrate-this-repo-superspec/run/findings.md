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
