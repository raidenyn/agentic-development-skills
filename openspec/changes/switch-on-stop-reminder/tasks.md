## 1. Config and rule parsing

- [x] 1.1 Add `lib/stops-config.mts` with the known-predicate list `STOP_PREDICATES` (`superspec-finalize-pending`) and a `stopsConfig(section)` that returns the switched-on predicates or errors: unknown key, value that is not a list of strings, unknown predicate, duplicate. Use it in `cli.mts` `configErrors` for `install`, `update` and `check`. Make sure `update` keeps an existing `stops` list (spec: Stop predicates switched on by config; Config section and rules folder).
- [x] 1.2 Change `loadRules(repoRoot)` to `loadRules(repoRoot, { stops })`. Drop `stops` from `UNSUPPORTED_KEYS` and add `stops: string[]` to `Rule`. A rule entry is an error when the predicate is unknown, or not switched on (the message shows the config that switches it on). Keep `requires` and `exempt` unsupported. Pass the config's predicates from the handler (`ctx.config`) and from the CLI's `check` and `pointers` (spec: Stop entries; Keys not supported yet).
- [x] 1.3 Reject `opsx:` skill entries with the OpenSpec 2 name from the "Upgrade to 2.0" table, or the generic message for an unknown `opsx:` name (spec: OpenSpec 2 skill names).
- [x] 1.4 Grammar tests in `tests/agent-harness/hooked-rules-grammar.test.mjs` for 1.2 and 1.3. CLI tests in `hooked-rules-cli.test.mjs` for the config errors and for `update` keeping the switch.

## 2. Session state

- [x] 2.1 Add `lib/session.mts`: one `session.json` in the Git-common session directory, `<common git dir>/agent-harness/hooked-rules/sessions/<host>-<session>/`, found from the filesystem (never by running git; the checkout is the event root or its nearest ancestor with a `.git` link) and shared by every worktree; the per-agent ledgers stay in each checkout's `stateDir`. It holds `version`, `changes` (newest last, at most 20), `applied`, and `stops` (records `{change, iteration, verify, id}`, at most 40).
  - Extract the async `holdLock(dir, {live, lock})` primitive from `withLedgerLocked`, and rebuild `withLedger` on it with unchanged behaviour.
  - Add `readSession`, `writeSession` and `withSession` on top of `holdLock`.
  - A broken file reads as empty and is replaced (spec: Session state; Session lock).
- [x] 2.2 Record the session facts at `tool.after` and `prompt`:
  - the `--change` names of a successful `openspec` shell call;
  - the apply flag, set by a `skillVia: "call"` skill event or a `/openspec-apply-change` prompt, and not by a read.

  A namespaced call (`x:openspec-apply-change`) arms too. A namespaced `/x:openspec-apply-change` prompt arms too. An event that changes the session takes the session lock first and recomputes the session under it. It writes the session file before the ledger, so the session is never behind the ledger. If the session lock is lost, it writes neither file and rejects, so the runtime shows the manual notice and the rule is still delivered later.

  Keep the unlocked skip path for events that change neither the ledger nor the session (spec: Session change set; Arming by the apply skill).
- [x] 2.3 Tests for 2.1 and 2.2: a broken session file; a subagent's apply arming the main context; an apply in a linked worktree arming the main checkout with a `turn.end` there; a SKILL.md read not arming; the 64-character bound and the newest-20 trim; compaction leaving the session file alone.

## 3. Finalize-pending predicate

- [x] 3.1 In `lib/stops.mts`, export the filesystem-only `commonGitDir(repoRoot)` used by the session path, and port veles's `change_roots`: the repository root, the main working tree unless `core.bare`, and up to 32 linked worktrees from `<common-dir>/worktrees/*/gitdir`, deduplicated by real path. Read the common directory from the filesystem (`.git` file or directory), not by spawning git; resolve a nested event root to its nearest ancestor checkout first (spec: Searched checkouts).
- [x] 3.2 Port `finalize_pending`. It reads receipts non-blocking, with the 65,536-byte limit, using the `**Iteration**:` parse and the ticked FAIL and PASS patterns. An archive match is exact (`<YYYY-MM-DD>-<name>`). An unreadable file throws, so the turn end fails open (spec: Finalize-pending predicate).
- [x] 3.3 Predicate tests on throwaway git repos with a linked worktree cover:
  - applied and not finalized;
  - finalized elsewhere;
  - an archived exact name versus a longer name;
  - verify FAIL for the same iteration versus an older one;
  - PASS giving verify state `pass`;
  - an oversized receipt;
  - an unreadable receipt;
  - a bare main repository.

## 4. Turn-end block

- [x] 4.1 Add `turn.end` to the handler's events. Pass, with no write, on:
  - a non-main agent;
  - `background > 0`;
  - an unarmed session;
  - no switched-on predicate;
  - no rule that lists it.

  Otherwise, take the first pending change by name whose phase has no record. Return `{block}` with the stop line plus the capped rule texts (the stop line counts against `CONTEXT_CAP`). Write the record under the session lock before returning (spec: Once-per-phase block at turn end; Stop block text and record).
- [x] 4.2 Give the block a `release` that removes its record by id under the session lock, and no `ack`. The release is bounded by its own 1 s window from the moment it is called, not by the event's deadline or signal, because OpenCode releases a superseded block after the event has ended. The live window bounds the in-process queue turn (1 s), the local lock acquisition and the write; liveness is the last check after the final ownership read, so a release that cannot write in its window keeps the record and resolves. On confirmed delivery OpenCode settles (discards) a release-only worker callback without invoking `release` (spec: Undelivered block is not recorded; Release window).
- [x] 4.3 Make the handler fail open: a predicate or lock failure rejects, so the runtime shows the manual notice and does not block.
- [x] 4.4 Handler tests in the new `hooked-rules-stop-gate.test.mjs` cover:
  - the first stop blocks;
  - the same phase passes;
  - a verify pass blocks again;
  - a subagent, background work and an unarmed session pass;
  - `release` re-arms the phase;
  - a release held past its own window resolves within that window while the holder is still held and keeps the record, and an expired turn end passes without a block;
  - a held session lock at turn end rejects with no block and no record;
  - a stop-only rule is never delivered at moments;
  - the rules are not marked delivered by a block.
- [x] 4.5 A runtime test where the verify gate and hooked-rules both block one `turn.end`: the merged block holds both texts, hooked-rules first (spec: Coexists with other turn-end blocks).
- [x] 4.6 A supervisor test: `settle` discards a delivered release-only worker callback without invoking `release`, and a superseded block still calls `release`.

## 5. Release, docs and this repository

- [x] 5.1 Bump `src/hooked-rules/tool.json` to 0.2.0 and run `pnpm run harness:update`. Do not edit `skills/*/assets/` or `.agents/harness/` by hand.
- [x] 5.2 In `skills/agent-harness-hooked-rules/SKILL.md`:
  - replace "Keys not supported yet" so it lists only `requires` and `exempt`;
  - add a "Stop reminder" section covering the predicate, arming, the change set, phases, coexistence with the verify gate, and store-scoped changes not being seen;
  - document `stops` under Config;
  - in Onboard and Update, add the OpenSpec 2 names and the `opsx:` errors to fix.

  Keep `SKILL.md` under about 500 lines; move the predicate details to `references/` if needed.
- [x] 5.3 In this repository, set `.agents/harness.json` to `"hooked-rules": {"stops": ["superspec-finalize-pending"]}`. Add `.agents/hooked-rules/repo-superspec-finalize.md`: it lists `openspec-apply-change`, `openspec-verify-change` and `openspec-archive-change` and `stops: ["superspec-finalize-pending"]`, and its text says to run verify, then finalize, after the last apply task. Run `node .agents/harness/hooked-rules/cli.mjs pointers` (spec: This repository delivers hooked rules).
- [x] 5.4 Run `python3 scripts/skills.py validate`, `claude plugin validate .`, `python3 -m unittest discover -s scripts -p 'test_*.py'` and `pnpm run check`. All must pass.
- [ ] 5.5 Record the plan amendment, "`opsx:` names dropped, reported as rule errors", in a comment on #18, and in the issue bodies of #23 (the veles rules must list OpenSpec 2 names) and #10. Do this only after the owner confirms the wording.
