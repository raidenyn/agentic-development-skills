## Design Summary

Issue #17 (`agent-harness/m2-rule-delivery/2`): a hooked rule that gates a shell command can list
`requires: ["verify-pass"]`. The command then runs only when the verify command passed for the current
content of the working tree. The proof already exists (verify gate 0.2.4 registers `verify-pass`). The
rules engine already gates. This change connects them as veles's `scripts/agent_rules.py` does, and
closes every path by which a time limit or a failure would let a gated command through.

Owner's input during brainstorming: a gate capped by a time limit must never open when the limit is hit.
"If the command exceeds the cap, we allow agent to proceed. It looks like a wrong behavior as we can easily
bypass the gate." The owner chose to fail closed in the runtime as well as in the rules handler.

Facts found before designing:

- hooked-rules 0.1.0 rejects `requires`, `exempt` and `stops`. `stops` is #18 and stays rejected.
- veles semantics (`_gate`, `_required_segment`, `_proof_failure`, rule checks):
  - A `requires` rule applies when a shell segment (split at `;`, `&`, `|`, newline) matches a gate and
    no `exempt` pattern.
  - All proofs holding passes the command. Any failure denies with the rule text plus each failure text,
    and the denial repeats on every matching call until the proofs hold. There is no deny-once.
  - `requires` needs `gates`, `exempt` needs `requires`, and names must be known.
- Proof timing, measured with the built `contentKey` (three runs each):

  | Tree | Files | Private index absent | Private index present |
  |---|---|---|---|
  | veles | 3,708 | 7.8 s | 0.57–0.65 s |
  | this repo | — | 0.29 s | 0.11–0.12 s |

  A pass record exists only after a full run, and that run builds the private index. So a proof that can
  hold is normally the fast case.
- The bypass today: `context.proof(name)` runs under the requesting handler's own deadline. A proof that
  uses up that time makes the handler miss its deadline. The runtime then discards its result and fails
  open, so the command runs. Two more open paths exist:
  - Claude Code's 10 s `PreToolUse` hook timeout kills a slow hook, and the command runs.
  - The spec makes the rules handler fail open on any error.

## Alternatives Considered

### Alternative A: Fail closed in the rules handler only
- **Approach**: The proof gets a cutoff before the handler's deadline, and a late proof denies. Handler
  errors on a matched `requires` gate deny. The runtime is unchanged.
- **Pros**: The change stays inside hooked-rules. The runtime contract is untouched.
- **Cons**: When the handler itself misses its deadline, crashes or loses its worker, the runtime still
  discards it and the command runs.
- **Why not chosen**: The owner wants no bypass through the cap. A handler cannot deny after it has died.

### Alternative B: Arm fail-closed in the runtime (chosen)
- **Approach**: A handler handling `tool.before` can call `context.failClosed(text)` once it knows the
  command is gated. From then on, if that handler throws, rejects, returns an invalid value, misses its
  deadline or loses its worker, the runtime denies the command with `text` plus the failure reason, instead
  of passing it. The rules handler arms right after matching a `requires` gate (rule loading and regex
  matching are fast and synchronous), then awaits the proofs. The limits are nested so a deny is always
  delivered before the host gives up:

  > proof cutoff < handler deadline < runtime output deadline < host hook timeout

- **Pros**: A timeout, a crash or a worker loss after arming all deny. Handlers that never arm keep the
  fail-open contract, so a reminder rule or an edit-time handler cannot block work.
- **Cons**: It extends the provisional hook handler interface with one method, needs a new worker message,
  and bumps the runtime (0.3.0). hooked-rules must require that runtime.
- **Why chosen**: It is the only option where hitting the cap ends in a deny wherever the cap is hit, and
  the arming keeps fail-closed scoped to commands a rule actually gates.

### Alternative C: Runtime fails closed for every `tool.before` failure of the rules handler
- **Approach**: A handler declares `failClosed: ["tool.before"]` statically. Any failure on any shell
  command denies.
- **Pros**: Covers failures even before rules are read.
- **Cons**: A broken rules folder or ledger would deny every shell command in the repo, which turns a
  reminder tool into an outage. This contradicts the RFC's "a handler failure never blocks the host".
- **Why not chosen**: Too broad. Arming per event keeps the block to gated commands.

## Agreed Approach

Alternative B, with Claude Code's `PreToolUse` timeout raised so the nested limits fit. "Agreed" covers
what the owner approved. The rest is design calls listed in the next section.

- **Agreed by the owner:**
  - Support `requires` and `exempt` with veles's semantics.
  - Run proofs outside the ledger lock, and deny when a proof is too slow.
  - Fail closed in the runtime once a handler arms.
  - Gate only `git push` in this repository.
- **Design calls the owner can correct:**
  - Raise Claude Code `PreToolUse` from 10 s to 30 s.
  - Rules handler `tool.before` budget 20 s.
  - Proof cutoff 1.5 s before the handler deadline (raised from 1 s in review).

## Key Decisions

1. **Rule grammar.** Accept `requires` and `exempt`.
   - `requires` needs a non-empty `gates`. `exempt` needs a non-empty `requires`.
   - Proof names are not checked at load. They are registered at run time by other tools, so a check at
     load would break `pointers --check` in a repo without the verify gate. An unregistered proof resolves
     to the runtime's "not registered" text and denies.
   - `stops` stays rejected (#18).
2. **Gate semantics (veles).** A `requires` rule is checked per segment against `gates` and `exempt`.
   - It denies with the rule text, a blank line, and the failure texts in `requires` order.
   - It is recorded as delivered and repeats its denial while a proof fails.
   - It passes silently when every proof holds.
   - A rule without `requires` keeps deny-once.
3. **Proofs run outside the ledger lock.** The handler loads rules and matches `requires` gates. It arms
   fail-closed, then resolves each distinct proof name once, in parallel, with a cutoff at
   `deadline − 1500 ms`. A proof that has not answered by then is the failure text
   `<name>: proof timed out`. The results go into the pure `decide()` as a map. The lock is then taken
   only to record deny-once rules and `requires` deliveries.
4. **Runtime arming.**
   - `context.failClosed(text)` is honored at `tool.before` only and ignored elsewhere. A later call
     replaces the text.
   - Once armed, every failure path in `runHandler` (throw, reject, invalid value, deadline, worker exit)
     becomes `{deny: text + "\n\n" + failure notice}`.
   - A valid result, including null, still wins: arming only changes what a failure means.
   - In a worker, `failClosed` posts a `fail-closed` message that the supervisor forwards to the
     runtime context of the pending event.
5. **Lock failure on a requires gate.** A ledger lock that cannot be won does not open the gate. A
   `requires` denial needs no ledger, because it repeats anyway. So the handler returns the denial
   unrecorded. A proof that holds passes, also unrecorded.
6. **Nested limits.**
   - Claude Code `PreToolUse` timeout: 30 s (it was 10 s), written by `hook-runtime` install and update.
   - Rules handler `timeouts['tool.before']`: 20,000 ms. Today the Claude Code work deadline is host − 7 s, so a 10 s hook leaves every handler only 3 s; at 30 s the work deadline is 23 s and 20 s fits under it.
   - The runtime already caps the work deadline at `hostDeadline − HOST_MARGIN_MS` (hostDeadline comes from `CLAUDE_EVENTS`, so the settings file and the constant must agree). With the new
     timeout, the deny is printed before Claude Code kills the hook.
   - OpenCode runs in-process and has no hook timeout.
7. **This repository.** Add `.agents/hooked-rules/repo-push-verified.md`. It gates
   `\bgit\b[^;&|\n]*?\spush\b`, requires `verify-pass`, and exempts `--dry-run`. Its text tells the agent
   to run `node .agents/harness/verify-gate/cli.mjs run` and push after it passes. Commits stay
   ungated.
8. **Versions.**
   - hook-runtime 0.2.0 → 0.3.0.
   - hooked-rules 0.1.0 → 0.2.0, and its install and check require hook-runtime ≥ 0.3.0.
   - verify-gate is unchanged unless the build output changes.

## Open Questions

- **Residual open path:** a runtime crash before the rules handler reads its rules, or a Claude Code
  hook killed before the runtime starts. Neither can be closed from the hook. CI is the backstop, as the
  RFC states. This is documented, not solved.
- **Cold private index in veles (7.8 s):** it fits under the 20 s budget, so a proof run after the index
  was lost still answers. Measure again in veles when it onboards (M2 task 3).
