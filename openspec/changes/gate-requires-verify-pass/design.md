## Context

M2 task 2 of the agent-harness RFC (#17): "a gate can require `verify-pass`".

- **Rules handler.** hooked-rules 0.2.0 delivers rules, denies gated commands once, and runs the stop
  reminder (`stops`, #80).
  - It rejects `requires` and `exempt` at load (`src/hooked-rules/lib/rules.mts`,
    `UNSUPPORTED_KEYS`).
  - It fails open on any error (`hooked-rules-delivery` spec, "Rules handler fails open").
- **The proof.** verify-gate 0.2.4 registers the `verify-pass` proof (`src/verify-gate/lib/gate.mts`,
  `verifyPass`).
  - Under the gate lock (waits up to 2 s) it reads `pass.json`, compares the config hash and computes the
    content key.
  - Measured key time: 0.6 s warm and 7.8 s cold in veles (3,708 files). Warm is 0.1 s in this repo.
- **Proof lookup in the runtime.** `context.proof(name)` resolves through the runtime. In a worker it
  goes through the supervisor to the owner's worker. It runs under the requesting event's deadline
  (`src/hook-runtime/lib/runtime.mts` `proof`, `supervisor.mts` `onProofRequest`).
- **Deadlines and failures.** `runHandler` races the handler against its deadline. On a timeout, throw
  or invalid value it returns a failure notice and no result, so at `tool.before` the command runs
  (spec "Fail open", "Event deadline").
- **Claude Code limits.**
  - The `PreToolUse` hook timeout is 10 s: `CLAUDE_EVENTS` in `claude-adapter.mts` and
    `.claude/settings.json`.
  - The work deadline is `hostDeadline − 7000 ms` (`claude.mts` `HOST_MARGIN_MS`), so every
    `tool.before` handler gets at most 3 s today.

The owner's requirement from brainstorming: a time cap on the gate must never let the gated command
through.

## Goals / Non-Goals

**Goals:**
- A rule can name `requires` and `exempt` with veles's semantics. A gated command runs only while every
  required proof holds.
- Once the rules handler has armed for a command, no cap and no failure lets that command through:
  - the proof's cutoff,
  - the handler's deadline,
  - a worker loss,
  - a lost or abandoned ledger write,
  - the text cap.
  Paths that fail before the handler can arm are listed under Risks, with CI as the backstop.
- Fail-closed is scoped to commands a `requires` rule matched. Every other failure keeps failing open.
- This repository gates `git push` on `verify-pass`.

**Non-Goals:**
- Changing `stops` or the OpenSpec stop reminder (shipped in hooked-rules 0.2.0, #80).
- Onboarding veles or line-mcp (later M2 tasks).
- Checking proof names at rule load.
- Changing the verify gate's proof or content key.

## Decisions

### D1. Grammar: `requires` and `exempt` become supported
- `parseRule` accepts both keys.
  - `requires` holds names: non-empty strings, kept in order, no duplicates.
  - `exempt` holds regexes compiled with the `u` flag, like `gates`.
- Load errors:
  - `requires` without `gates` is an error.
  - `exempt` without `requires` is an error.
  - `UNSUPPORTED_KEYS` becomes empty, so no key is rejected as unsupported. `stops` keeps its 0.2.0
    rules (Stop entries).
- Proof names are **not** checked at load. veles checked them against a fixed registry. Here proofs come
  from other tools at run time, and `pointers --check` must not depend on which handlers are installed.
  An unknown name fails at the gate with the runtime's `proof <name> is not registered`, so the command
  is denied.

### D2. Gate semantics, ported from veles `_gate`
- **When a rule applies.** A `requires` rule applies when some segment of the command (split at `;`,
  `&`, `|`, `\n`) matches one of its `gates` and none of its `exempt` patterns.
- **When it denies.** It denies when any proof failed. The text is the rule text, a blank line, and the
  failure texts in `requires` order, joined by blank lines.
- **What it records.** The rule is recorded `delivered`, so its skill and command moments do not repeat
  the text. The denial still repeats on every matching call until the proofs hold.
- **When all proofs hold.** The rule passes silently and nothing is recorded.
- Rules without `requires` keep the deny-once logic unchanged.
- **The text cap never drops a `requires` denial.** If a `requires` denial does not fit in
  `CONTEXT_CAP`, its text is truncated to fit and ends with `…`. Deny-once rules can still be left out
  as before, but a decision with a failing `requires` rule is never `null`. Inclusion picks the failing
  `requires` rules first, then fits deny-once rules into the remaining budget. The included texts are
  then emitted in rule-name order, as today.
- `decide()` stays pure. It gets a `proofs: Map<name, string | null>` argument, and a missing entry
  counts as failed.

Alternative: call proofs inside `decide()` under the ledger lock. Rejected, because the lock would be held
for seconds and sibling shell calls would contend for it.

### D3. Proofs resolve before the lock, under a cutoff
At `tool.before` of kind `shell`, the handler proceeds in this order:
1. Load the rules and find the `requires` rules that apply (`requiredRules`), with no lock. This is fast
   and synchronous.
2. If none apply, continue exactly as 0.2.0 does.
3. Otherwise call `ctx.failClosed(text)` first (D4). `text` is the applying rules' texts joined, plus
   `hooked-rules could not check <names>; retry the command`. This text is not capped.
4. Resolve each distinct proof name once, in parallel, racing them against a timer at
   `ctx.deadline − PROOF_RESERVE_MS` (1500 ms). The reserve covers an uncontended `deliver` (well under 100 ms). Under contention `deliver` can wait up to about 4 s (the session lock, then `waitForTurn` and `acquireLock` for the ledger, 1 s each), so it may pass the deadline. The command is still denied, then with the armed text instead of the precise failure text; the precise text is best-effort.
   - A proof still pending at the cutoff becomes `<name>: proof timed out`.
   - A rejected `ctx.proof` becomes `<name>: <error>`.
   - Every `ctx.proof` promise gets both handlers attached, so a late settle can never reject unhandled.
   - The timer is cleared once the race settles.
5. Compute the `requires` denial (`requiresDenial(rules, proofs)`) **before** touching the ledger. It
   depends on the proofs only, as in veles `_gate`.
6. Run the whole 0.2.0 `deliver(stateDir, event, ctx, options)` call (`handler.mts:88-147`), with
   `decide()` given the step-1 rules (no reload) and the proof map, inside one `try`. It records the
   result and adds any deny-once rules.

The ledger and the session file are only a record for `requires` rules. While `denial !== null`, any
`deliver` outcome that is not a deny returns the precomputed `requires` denial, unrecorded. Wrapping the
whole call, not just `withLedger`, covers every path #80 added in front of the ledger:
- a `null` from any `expired(ctx)` return: the one before the locks (`handler.mts:122`), the one after
  the session write check (`:141`), and the ones inside `operation` and `skip`;
- a throw: `sessionDir` failing to find the git common directory, `readSession` on an error other than
  `ENOENT`, `SESSION_LOST` from a session lock that was not won or was taken over (`:132`, `:140`), the
  existing `LOST` on an unlocked deny inside `operation`, and `ENOTDIR` from `effectiveGeneration`
  reading `<dir>/compactions.log` inside `readLedgerState` when the state path is a file;
- a ledger lock taken over before the write: `runLedger` returns `null` when `!held.owned()`
  (`ledger.mts:477`). A lock that was never won calls `operation` with `locked = false`, which throws
  `LOST` on the deny.

A crash outside that `try` (a worker exit, a throw before step 5) is the runtime's armed failure (D4).

The returned denial then carries only the `requires` rules. A deny-once rule matched by the same command
is not shown and stays unrecorded, so it denies at the next matching call. No early return inside
`deliver` needs to change: the wrapper turns each into the denial.

When every proof held (`denial === null`) but a `requires` rule applied, the handler is still armed. A
`deliver` failure on that path (a throw, a lost ledger or session lock, `LOST`, `SESSION_LOST`) must not deny every push with the misleading
armed text. The handler catches it and returns `null`: the command runs, and a deny-once rule matched by
the same command stays unrecorded, so it denies at its next matching call. This is the same fail-open the
0.2.0 handler gives a deny-once rule, minus the notice, which a valid `null` cannot carry.

The handler returns the denial when `expired(ctx)` is already true, too. If the runtime still accepts the
result (`now() > deadline` is strict), it denies. If not, the armed text denies (D4).

### D4. Runtime: `context.failClosed(text)` (hook-runtime 0.3.0)
- **Interface.** `HandlerContext` gains `failClosed(text: string): void`. This extends the provisional
  hook handler interface; the owner approved it in brainstorming.
- **When it counts.** It is honored only for `tool.before`, and only while the handler's call is open.
  A non-string or empty text is ignored, and a later call replaces the text.
- **Effect.** In `runHandler`, once the handler has armed, the failure paths stop returning a failure
  notice. Instead they return a `deny` result whose text is the armed text, a blank line, and the usual
  `hook <name> failed on tool.before: <reason>` line. The failure paths are:
  - a throw,
  - a reject,
  - a validation failure,
  - the deadline passing,
  - an error the supervisor reports for a dead worker.
- A valid result, including null, is used as returned.
- **Worker path.**
  - `worker-entry.mts` builds `failClosed` to post `{type: 'fail-closed', requestId, text}`, only when
    `typeof text === 'string' && text !== ''`, so `undefined` never arms.
  - The supervisor forwards it to `pending.get('event:' + requestId).ctx.failClosed` while that event is
    busy, as it does for `trace`, and drops it otherwise (spec "Worker messages").
  - Node delivers the messages a worker posted before `process.exit` ahead of its `exit` event. An
    uncaught asynchronous exception in a worker (a throw inside a timer) may reach the supervisor's
    `error` first. To keep the order, `worker-entry.mts` installs an `uncaughtException` /
    `unhandledRejection` listener:
    - `runEvent` sets a module-level `current` requestId when an event starts and clears it when the
      event ends.
    - When `current` is set, the listener posts `{type: 'result', requestId: current, ok: false, error}`
      on the same port, after any `fail-closed` message. An exception raised during a proof running
      concurrently in the same worker is charged to the busy event.
    - The listener always ends with `process.exit(1)`, so the supervisor's crash and replace path still
      runs whether or not an event was busy.
  - `runProof` in `worker-entry.mts` and the runtime's proof context give `failClosed` a no-op, so a
    proof can never arm an event.
- **Merging.** Merging is unchanged: any `deny` among handlers denies.
- **A crash of the runtime process after arming.** `dispatch` takes an
  `onArm(handlerName, text | null, phase: 'arm' | 'result')` option. The runtime calls it with the text
  and `'arm'` when a handler arms, and with `'result'` when the armed call ends.
  - When the armed handler's call ends with a valid result **without** a deny (null or nothing to say),
    it calls `onArm(name, null)`, so an armed proof that held leaves nothing behind.
  - When the valid result is a deny, it calls `onArm(name, <that deny text>)`, so the slot keeps a deny
    until stdout is written. A crash in the rest of the dispatch, the cleanups, the trace or `release`
    still prints a deny.
  - The `main()` and OpenCode `run()` catches prefer the merged deny when one exists, then the armed
    text.
  - The test switch `HOOK_RUNTIME_TEST_REJECT_AFTER_ARM` fires only for a non-null text, and only in the
    phase it names: `arm` (on arming, while the handler still runs) or `result` (after the armed call
    returned a valid deny, before stdout is written). A code comment says it can only turn a call into a
    deny, never a pass.
  - The armed state lives in **one per-process slot**, `globalThis[Symbol.for('agent-harness.hook-output')]`
    = `{armed: Record<handlerName, string>, written: boolean}`, not in a module variable. It is keyed by
    handler, so a second handler's `onArm(name, null)` never clears the first handler's text; a crash
    joins the armed texts in handler-name order. A delegated checkout's
    `claude.mjs` is a separate module instance (`claude.mts:267` loads it with `import()`), and both
    instances share the slot.
  - Every stdout write in `claude.mts` goes through one `emit(text)` that sets `written`.
  - The `uncaughtException` / `unhandledRejection` listeners (today `process.exit(0)` with no output,
    `claude.mts:403-405`) write `toOutput('PreToolUse', {deny: armed + '\n\n' + 'hook-runtime failed on
    tool.before: <reason>'})` with `fs.writeSync(1, …)` only when `armed` is set and nothing was
    written, then exit 0. A deny already written is never followed by a second JSON object.
  - The listener body is exported as a pure `crashOutput({armed, written, reason}): string | null` and
    unit-tested.
  - The `catch` in `main()` (`claude.mts:337-341`) and in OpenCode's `run(sid, event, who, startedAt?, received?)` (`opencode-adapter.mts:714-746`, catch at `:731-732`)
    return the armed deny when the event armed, instead of a fail-open notice.
  - The supervisor's `replenish` catches a failing `new Worker()` (for example EMFILE) instead of
    leaving an unhandled rejection.
  - On OpenCode, `execute.before` throws a merged deny even when the plugin was disposed during the
    call. Today `!disposed` drops it (`opencode-adapter.mts:1105`). A dispose before the call started
    (the `disposed` check at `:1097`, just before `begin(sid, 'hook')` at `:1098`) still passes.
  - **Foreign sessions (#79) are an accepted exception.** `run()` returns `null` (`:734`) and
    `execute.before` returns early (`:1101`, `:1103`) or skips the throw (`:1108`) when `foreignNow(sid)` says the
    session belongs to another folder, even after arming. The main requirement "OpenCode serves only its
    own folder's sessions" forbids a foreign instance to deny a call, and the owning folder's instance
    gates that call itself. This is kept, and listed with the paths that can open: when the owning folder
    has no hook runtime or no push rule, nothing gates the call.

Alternatives:
- A static `failClosed` list per handler. Rejected: a broken rules folder would deny every shell call.
- Handler-only fail-closed. Rejected: a handler that died cannot deny.

### D5. Nested limits on Claude Code
- `CLAUDE_EVENTS.PreToolUse` goes 10 → 30. `hook-runtime` install and update write `"timeout": 30`
  for `PreToolUse`, and update replaces the runtime's own older entry in place.
- **The host deadline follows the real setting.** `claude.mts` derives `hostDeadline` from
  `base + min(CLAUDE_EVENTS[name], configured) s`.
  - `base` is `start`, or `Math.min(start, processStart)` when the script entry (`runAsScript`) passes
    `processStart: performance.timeOrigin`. Claude Code's timer starts at spawn, before Node boots. A
    long-lived process calling `main()` in-process (tests) passes nothing, so an old `timeOrigin` cannot
    put the deadline in the past.
  - `configured` comes from **the session project's** settings: `env.CLAUDE_PROJECT_DIR +
    '/.claude/settings.json'`. It is read synchronously, before checkout resolution. It is the smallest
    `timeout` among the hooks under that event whose `command` contains `claude.mjs` (any spelling),
    accepted only when it is a positive finite number. `.claude/settings.local.json` is read the same
    way, and the smaller value wins.
    - For `PreToolUse` only, a `claude.mjs` hook without a valid positive timeout counts as 10 s, the
      old mapped value. On every other event it counts as the mapped value, so turn-end verify keeps its
      1800 s.
    - A file with no `claude.mjs` hook under the event (for example a `settings.local.json` that holds
      only permissions), a file that does not parse, and a missing file give no value. When no file
      gives one, the mapped `CLAUDE_EVENTS` value is used.
    - Hooks registered outside the project settings (user or managed settings) are not read. A lower
      timeout there is a path that can open; it is documented.
  - **A delegated worktree** (`claude.mts:263-284`) must not reread its own settings, because Claude
    Code enforces the session project's file. `main()` gains a `hostDeadline` parameter (an epoch
    time) that the delegating entry passes, so the delegate keeps the delegator's `processStart`-based
    base. A delegate called with `resolved: true` and no `hostDeadline` (an older delegator) uses
    `start + 10 s` for `PreToolUse`, the oldest mapped value, and `start` plus the mapped value for every
    other event, so a 0.2.0 session delegating `Stop` to a 0.3.0 worktree keeps its 1800 s.
  - A non-delegated `main()` (`resolved` false) resets the per-process slot to `{armed: {}, written:
    false}` when it starts. That keeps in-process callers that run `main()` repeatedly independent.
  - `runAsScript`'s `catch` around `main()` writes `crashOutput(slot)` through `emit`, so a throw in the
    armed-deny catch itself still denies.
  - **After a signal** (MODIFIED "Exit after a signal"), the entry writes `crashOutput(slot)` when a
    deny is armed and nothing was written. Otherwise it still writes nothing.
  A stale 10 s setting then shrinks the work deadline to 3 s, so the proof times out and denies before
  Claude Code kills the hook. It does not run past the kill.
- The work deadline becomes `start + 23 s`, where `start` is when `claude.mjs` began. Each handler's
  deadline is `min(t0 + 20 s, start + 23 s)`, where `t0` is when that handler starts, after checkout
  resolution and handler loading (up to about 4 s).
- The order always holds: proof cutoff (handler deadline − 1.5 s) < handler deadline ≤ work deadline
  (23 s) < output deadline (29 s) < host kill (30 s). Measured from `start`, the cutoff falls between
  about 19 s and 22 s.
- When a slow proof uses the whole work deadline, the event's budget is spent. Handlers sorted after
  hooked-rules are skipped with a notice; today that is verify-gate's `tool.before` before-image
  (`writeBeforeImage`). That costs at most a less precise changed-file list for that one command, which
  is denied anyway.
- **Cost.** Only a slow hook can now hold a command for up to 30 s. Other events keep their timeouts.
- **OpenCode** is in-process, has no hook timeout, and uses the same per-handler budget.
- Today `planClaude` (`src/shared/lib/install.mts`) keeps an existing runtime entry as it is, and
  `check` reads no host config. Both change:
  - `install` and `update` set the `timeout` of the runtime's own entry (matched by its command) to the
    mapped value, and leave foreign entries alone.
  - hook-runtime `check` fails, naming the fix `update`, when an entry's timeout differs from
    `CLAUDE_EVENTS`. A 10 s settings file under code that assumes 30 s would have the host kill the hook
    before the deny prints. A repo without `.claude/settings.json` passes this check: there is no Claude
    Code entry to drift, and target repos that do not commit the file must not fail in CI.
- **Hook snapshot.** Claude Code can take a snapshot of the hooks at session start and keep it until the
  hooks are reviewed in `/hooks` or the session restarts. A session started before `harness:update` can
  then still kill `PreToolUse` at 10 s while `claude.mjs` reads 30 s from the file. A proof that takes
  longer than about 9 s in such a session lets the push run. `update` prints "restart Claude Code
  sessions, or review the hooks in /hooks, so the new timeouts apply", the path is in the documented list,
  and the end-to-end check runs in a session started after the update. Normal proofs take under 1 s.

### D6. Versions and prerequisites
- hook-runtime 0.2.2 → 0.3.0.
- hooked-rules 0.2.0 → 0.3.0, with `MIN_RUNTIME = '0.3.0'` for install, update and check.
- `harness:update` refreshes this repo's copies, `.claude/settings.json` and the lock.
- verify-gate 0.2.4 → 0.2.5. Its build bundles the shared `lib/install.mts` (`src/build.json`), which D5
  changes. hooked-rules bundles it too; its 0.3.0 bump covers that. Type-only edits to the shared handler types are erased and change no output.

### D7. This repository's rule
`.agents/hooked-rules/repo-push-verified.md`:
- `pointer: "Push only after verify passed for the current tree"`
- `gates: ["^\\s*(?:\\(\\s*)?(?:(?:[A-Za-z_]\\w*=\\S*|env|command|sudo|time|nohup|exec|nice(?:\\s+-n\\s*[^-\\s]\\S*|\\s+-\\d+)?|then|do|else|\\{|!|timeout\\s+\\S+)\\s+)*(?:\\S*/)?git(?:\\s+(?:-[Cc]\\s+(?:\"[^\"]*\"|'[^']*'|[^-\\s\"']\\S*)|--(?:git-dir|work-tree|namespace)\\s+[^-\\s]\\S*|--?\\w[\\w-]*(?:=\\S+)?))*\\s+push\\b"]`. The subcommand is anchored per segment (`requiredRules` tests each
  segment), so `git commit -m "… push …"`, `git stash push` and `git log --grep push` are not gated.
  Allowed before `git`: a `(`, `VAR=value` assignments, `env`, `command`, `sudo`, `time`, `nohup`,
  `exec`, and a path such as `/usr/bin/`. Allowed before `push`: global options, including quoted
  `-C`/`-c` values and `--git-dir`/`--work-tree`/`--namespace` with a separate value. Segments ignore
  quotes, so `git commit -m "x; git push"` is gated, a false positive that denies.
- `requires: ["verify-pass"]`
- `exempt: ["^(?:(?!\\bpush\\b).)*\\bpush\\b.*\\s(?:--dry-run|-n)(?:\\s|=|$)"]`. It is anchored to the first `push` word (linear: 400 KB in under 10 ms; an unanchored `\bpush\b.*?` form rescans per `push` word and grows with the square of the length). Only a whole-word `--dry-run` or `-n`
  after `push` counts, so `nice -n 10 git push` is not exempt. `-o --dry-run` still matches as an option
  value, which is accepted. Shell comments are not parsed: `git push # --dry-run` is exempt. The patterns
  are a reminder, not a security boundary. The gate prefix also allows the shell keywords `then`, `do`,
  `else`, `{` and `!`, plus `nice` (bare, `-n <n>` or `-<n>`) and `timeout <n>`.
- **No backtracking blow-up.** The prefix is `^\s*(?:\(\s*)?`, so leading whitespace is matched one way (the earlier `^\s*\(?\s*` took 5.7 s on 20,000 spaces). The option alternatives are disjoint: a separate option value never starts
  with `-`, the generic option is `--?\w[\w-]*(?:=\S+)?` (one way to match `--x`), and
  `--git-dir=…` is matched only by the generic form. The earlier form took 50 s on
  `git --git-dir=a … status` with 26 repetitions, which would hang the worker before it arms; the new one
  takes 1 ms there and on random option mixes (measured with node). Task 3 adds a timing test.
- **Known misses:** wrapper options (`sudo -E git push`), command substitution (`$(git push)`), git
  aliases, `xargs`/`sh -c` wrappers, a newline inside the git options, scripts that push, `if git push;
  then …; fi`, `while ! git push; do …; done`, `elif`/`until` forms, a quoted assignment such as
  `GIT_SSH_COMMAND="ssh -i k" git push`, and pushes by other tools (`gh`, MCP pull-request tools). A
  push of another checkout (`git -C ../wt push`, or `cd ../wt && git push`) is gated, but the proof
  checks the hook's checkout, not the pushed one. CI is the backstop.
- Its body says to run `node .agents/harness/verify-gate/cli.mjs run`, fix any failure, then push again.

Then `pointers` regenerates the AGENTS.md block, and the SKILL.md docs describe `requires`, `exempt`,
the repeat-deny and fail-closed.

## Risks / Trade-offs

- [A cold private index in a large tree takes about 8 s] → It fits under the 20 s budget. If a tree
  exceeds it, the push is denied with "proof timed out", never allowed. Running `verify-gate run`
  warms the index.
- [Failures before the handler can arm still let a gated command run] → These paths stay open. CI is the
  backstop (RFC, Proof owner). Each one is listed in SKILL.md and the spec:
  - the runtime crashes, or Claude Code kills the hook before `claude.mjs` starts;
  - a broken `.agents/harness.json` (`configError`) skips handlers with a notice;
  - an earlier-sorted handler used up the event's budget (`spent`);
  - the hooked-rules copy differs from the lock, or its worker load passes 2 s (it is not loaded);
  - on OpenCode, no worker is free before the deadline (four busy), or the plugin is disposed;
  - an unreadable rules folder: the handler throws before it can know a rule applies;
  - an invalid `requires` rule file: it is skipped at load, reported at session start, and `check` fails
    in CI;
  - a `git rev-parse` timeout while resolving the checkout ("Bounded checkout resolution" passes);
  - a command in a linked worktree whose own copy has no hook runtime, or only an older one ("Other
    checkouts pass silently");
  - a session project whose runtime is older than 0.3.0 delegating to a 0.3.0 worktree: the old
    entry's crash and signal listeners print nothing;
  - a `.claude/settings.json` timeout lower than the mapped one. The work deadline shrinks to timeout −
    7 s. The gated command then denies, or the rules handler is skipped before it arms when checkout
    resolution and handler loading pass that budget (3 s at 10 s). `check` reports the mismatch;
  - a session started before `harness:update` whose hook snapshot still has the 10 s timeout, with a
    proof slower than about 9 s (D5, Hook snapshot);
  - a runtime hook registered in user or managed settings with a lower timeout, which `claude.mjs` does
    not read;
  - the runtime cannot create the handler's state folder (`stateDirFor` throws before `handle`);
  - the push forms the gate misses (D7);
  - on OpenCode, a session another folder owns (#79): this instance drops even an armed deny, and only
    the owning folder's instance gates the call (D4, Foreign sessions).

  `check` for every tool already fails on a broken `harness.json` and an edited copy, and verify runs
  `check`. These are also reported at the failure.
- [A push whose proofs held is denied after lock contention] → When `deliver` waits on its locks past the
  deadline (up to about 4 s), the armed text "hooked-rules could not check …" denies even though every
  proof held. This fails closed; the text and SKILL.md say to retry the push.
- [A proof that missed the cutoff keeps running] → The runtime aborts `ctx.signal` only at the deadline,
  so a late `verify-pass` keeps computing and holds the gate lock until then. On Claude Code the process
  exits; on OpenCode a following verify-gate event can wait for that lock. Accepted: it is bounded by the
  hooked-rules deadline.
- [A gated command can wait up to 30 s on Claude Code] → This happens only when the proof is slow.
  Normal proofs take under 1 s.
- [Settings file and `CLAUDE_EVENTS` drift] → `check` fails, and verify runs `check`.
- [Fail-closed misused by other handlers to block any command] → Arming is honored only at
  `tool.before`, only while the call is open, and only for that one event.
- [The provisional interface changes] → The change is additive. Handlers that never call `failClosed`
  behave exactly as before.

## Migration Plan

1. Build hook-runtime 0.3.0 and hooked-rules 0.3.0, then run `pnpm run harness:update`. This rewrites
   the `PreToolUse` timeout and the lock.
2. Add the push rule and run `pointers`.
3. Rollback: revert the PR and run `harness:update`. A 0.2.0 rules handler would reject the new rule
   file as unsupported, so the rule must be reverted with it.

## Open Questions

- None blocking. Re-measure the proof time in veles when it onboards (M2 task 3) and record it there.
