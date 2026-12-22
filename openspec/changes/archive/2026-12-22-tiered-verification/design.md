## Context

The approved design at `docs/superpowers/specs/2026-12-22-tiered-verification-design.md` extends the
one-command CLI and hook runner. `gate.mts` currently checks one pass before resolving the base;
`handler.mts` assumes one failure and one charge. A branch diff alone cannot identify reversions.

## Goals / Non-Goals

Share incremental work across levels and entry points while preserving current installs. Keep test
discovery, remote validation, generated-output freshness and this repository's migration outside the
runner. Follow the module, dependency, size and test constraints in brainstorm.md.

## Decisions

1. Dispatch on presence of `gates` before legacy normalization, including in `check`, deadline
   calculation, handler labels and proofs. Strictly validate both named levels, ID uniqueness and
   dependency direction. Run argv directly. A repo-owned executable forwards to `run [level]`;
   keep `--repo`. Legacy `run` stays unchanged and refuses both explicit levels. Use the installed
   Node CLI in remediation text so a missing or conflicting wrapper never breaks the instructions.
2. Under one worktree lock, resolve symbolic branch (detached: HEAD SHA), HEAD, merge base and
   normalized config hash before lookup. Compare the private index tree and stat map with a
   versioned atomic manifest. Store full maps once per distinct referenced snapshot, prune
   unreferenced maps on publication. Compare path, index entry (mode and object ID) and stat digest
   across the union of keys. Use a fresh branch list only for first use. Retain a broad-required flag
   for each unrun ID on context reset; a fast run cannot clear it for deferred commands.
3. Give every command its own pending file and hook phase file. Clear inherited variables even on
   fallback. Schedule ready commands concurrently, settle independent branches, and flatten outcomes
   in declaration order. Pass the remaining deadline to Git and command spawns; use an abort signal
   and process-group cleanup for both CLI and supervisor. Check the deadline again before publishing.
4. Before running, atomically mark attempted work outstanding and revoke affected evidence. Preserve
   baselines. On stable completion publish successes together; failure retains retry status. An
   incomplete attempt cannot grant new proof. Re-read config, branch, HEAD, base and content before
   publication. Fast proof needs all fast successes; task proof additionally requires an explicit
   task-end pass at current HEAD and clean index and worktree, including nonignored untracked paths.
   A successful dirty task-end caches commands and exits 0 with a clean-rerun warning. Even a fully
   cached clean task-end binds HEAD. Proof lookup never refreshes state.
5. Charge one session ledger entry with eligible failure keys and one acknowledgement/refund token.
   Count membership per key, preserve old single-key entries and existing session limits. For one
   aggregate event use the first charged failure, otherwise first failure, and the same representative
   for block fields. Use wall time across commands and merge bounded phases in declaration order.
   Preserve the existing wire schema. For incomplete runs apply the cause precedence in the trigger
   spec. Discard all new successes; charge one synthetic failure for acquired deadline or unusable
   input; no charge on abort, contention or drift. Only timeout after command start emits a failed
   timeout event. Rebuild corrupt state in broad mode. Retry fast timeout with cumulative task-end.
   Retain ledger v1 `key` as the first eligible key and add optional `keys` for membership; older
   readers still count the entry once toward the session cap and see only its first identity.

6. Onboarding for tiered repos with hooked-rules copies this exact example to
   `.agents/hooked-rules/repo-pr-verified.md` and refreshes pointers. Scope is direct `gh pr create`
   segments including drafts, no exemptions. Aliases, wrappers, global options and API calls require
   explicit verification. Never install it globally or in legacy mode.

```markdown
---
pointer: "Verify the committed head before creating a PR"
gates: ["^\\s*gh\\s+pr\\s+create(?:\\s|$)"]
requires: ["verify-task-end-pass"]
---

Run node .agents/harness/verify-gate/cli.mjs run task-end on a clean checkout and confirm the remote head and target before opening a PR.
```

## Risks / Trade-offs

- Large maps or expensive broad runs → share snapshots, measure cold and warm runs, move slow checks
  into task-end or CI. A full fallback must remain safe within the configured scope.
- Concurrent writes → compare endpoints, discard unstable results; changes restored between reads
  can escape detection. Ignored files require repository checks.
- Proof lacks PR arguments → configure a local proof rule where supported; document explicit remote
  source and target confirmation, including API paths.

## Migration Plan

Release the versioned tool and guidance together. Existing installs retain `command`. Opt in by
replacing it with `gates`, adding the wrapper and PR rule and restarting hosts. Roll back by restoring
the old config and rule set before downgrading. On either transition check hook-runtime settings,
update if stale and restart hosts. Claude adapter timeouts are fixed independently of level budgets.
Keep state formats separate. Pin here in a later PR.

## Open Questions

None.
