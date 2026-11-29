## Why

The RFC's M2 says "a gate can require `verify-pass`" (#17). hooked-rules 0.2.0 rejects `requires` and
`exempt`, so no rule can make `git push` wait for a passing verify run. A cap on the gate must not
become a bypass, either: today a proof that outruns the handler's deadline, a handler error, or Claude
Code's 10 s hook kill all let the gated command run.

## What Changes

**Rule grammar**
- From: `requires` and `exempt` are errors ("`<key>` is not supported by this hooked-rules version"); `stops` shipped in 0.2.0 (#80).
- To: `requires` (proof names; needs `gates`) and `exempt` (regexes; needs `requires`) are supported.
  No key is rejected as unsupported any more.
- Reason / Impact: this is the RFC's rule grammar. It is non-breaking, because no valid 0.2.0 rule used
  these keys.

**Gate with a proof**
- From: every gate denies once, then passes.
- To: a rule with `requires` applies when a shell segment matches a gate and no `exempt` pattern.
  - It runs its proofs.
  - It passes when all hold.
  - Otherwise it denies with the rule text and the failure reasons, on every try, until they hold.
- Proofs resolve outside the ledger lock, with a cutoff 1.5 s before the handler's deadline. A late
  proof denies.

**Fail-closed once armed**
- From: any handler failure at `tool.before` lets the command run.
- To: a handler may call `context.failClosed(text)`. After that, its throw, reject, invalid value,
  missed deadline or lost worker denies the command with `text` and the failure reason.
- The rules handler arms as soon as a `requires` gate matched. When a proof failed, a lost ledger or
  session lock or a broken state file on that path still denies; when every proof held, it passes.
- Impact: the provisional hook handler interface grows one optional method. Handlers that do not call it
  are unchanged.

**Claude Code hook time**
- From: the `PreToolUse` timeout is 10 s, which leaves each handler 3 s of work. Install never updates
  an existing entry's timeout, and check ignores host config.
- To: `PreToolUse` is 30 s. The rules handler's `tool.before` budget is 20 s. Install and update correct
  the runtime entry's timeout, and `check` fails on a mismatch.

**This repository**
- Add `.agents/hooked-rules/repo-push-verified.md`: `git push` requires `verify-pass`, and `--dry-run`
  is exempt.
- Regenerate the AGENTS.md pointers and document the keys in the hooked-rules skill.
- Bump hook-runtime 0.2.2 → 0.3.0, hooked-rules 0.2.0 → 0.3.0 (needs runtime ≥ 0.3.0) and verify-gate 0.2.4 → 0.2.5
  (shared install code).

## Capabilities

### New Capabilities
- (none)

### Modified Capabilities
- `hooked-rules-delivery`: changes to the rule file format, unsupported keys, a new gate with proofs,
  fail-open scoped away from `requires` gates, a handler budget, the runtime prerequisite and this
  repository's push rule.
- `agent-hook-runtime`: changes to the handler context (`failClosed`), the fail-open exception, the event
  deadline, a `fail-closed` worker message, and Claude Code's `PreToolUse` timeout.
- `harness-tool-install`: changes to the host config merge (it corrects the runtime entry's timeout) and
  the hook-runtime check of host timeouts.

## Impact

- **Code:**
  - `src/hooked-rules/` (rules, deliver, handler, cli).
  - `src/hook-runtime/lib/` (runtime, worker-entry, supervisor, claude-adapter, opencode-adapter),
    `src/hook-runtime/claude.mts` and `src/hook-runtime/cli.mts`.
  - `src/hooked-rules/lib/ledger.mts` (a test seam only).
  - `src/shared/lib/handler.types.mts` and `src/shared/lib/install.mts`.
- **Generated:** `skills/agent-harness-*/assets/`, `.agents/harness/`, `.agents/harness/lock.json`, and
  `.claude/settings.json` (via `pnpm run harness:update`).
- **Tests** in `tests/agent-harness/`:
  - `hooked-rules-grammar`, `hooked-rules-delivery`
  - `hooked-rules-cli`
  - `runtime`, `supervisor`, `claude-adapter`, `opencode-adapter`, `failure`, `claude-signals`
  - `install`, `host-config`
- **Docs:** `skills/agent-harness-hooked-rules/SKILL.md` and the hook-runtime skill's handler interface
  docs.
- **Hosts:** Claude Code and OpenCode. No new dependencies.
