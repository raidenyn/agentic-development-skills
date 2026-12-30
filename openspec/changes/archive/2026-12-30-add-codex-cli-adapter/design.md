## Context

`claude.mts` (758 lines) is the Claude Code entry: one process per hook call that reads a payload from stdin, runs the handlers in workers and prints hook JSON. About two thirds of it is not about Claude Code: deadlines, dispatch, failure results, signals, stdout and the telemetry sender. Codex CLI has the same model, one process per hook call with JSON in and out. The evidence for every host fact below is in `brainstorm.md`; the host version is Codex CLI 0.180.0.

Payload shapes (common fields: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`, `permission_mode`; `turn_id` on all but `SessionStart`; `agent_id` and `agent_type` only inside a subagent):

```json
{"hook_event_name":"SessionStart","source":"startup"}
{"hook_event_name":"UserPromptSubmit","prompt":"ROOT-PROMPT"}
{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"echo hi; exit 3"},"tool_use_id":"call1"}
{"hook_event_name":"PostToolUse","tool_name":"Bash","tool_input":{"command":"echo hi; exit 3"},"tool_response":"hi\n","tool_use_id":"call1"}
{"hook_event_name":"PreToolUse","tool_name":"apply_patch","tool_input":{"command":"*** Begin Patch\n*** Add File: a.txt\n+hi\n*** End Patch"},"tool_use_id":"call2","tool_target_is_remote":false}
{"hook_event_name":"SubagentStop","agent_id":"01a2…","agent_type":"default","agent_transcript_path":"/…/rollout-….jsonl","stop_hook_active":false,"last_assistant_message":"done"}
{"hook_event_name":"PreCompact","trigger":"auto"}
{"hook_event_name":"Stop","stop_hook_active":false,"last_assistant_message":"done"}
```

The transcript line that holds a shell call's result:

```json
{"timestamp":"…","ordinal":13,"type":"event_msg","payload":{"type":"item_completed","item":{"type":"CommandExecution","id":"call1","status":"failed","exit_code":3}}}
```

## Goals / Non-Goals

**Goals:**

- The installed handlers work on Codex unchanged.
- Claude Code behaviour stays byte for byte the same: its existing tests pass without edits to their expectations.
- An update that changes no hook entry does not make the user trust the hooks again.

**Non-Goals:**

- Windows commands, inline `[hooks]` in `config.toml`, managed hooks.
- `harness.usage` and `harness.skills` for Codex.
- The writable-child guard and background tracking for Codex subagents.
- A `PermissionRequest` event; Copilot CLI.
- Pinning the new release into this repository's `.agents/harness/`.

## Decisions

### D1. One shared entry, two hosts

`lib/hook-entry.mts` owns everything host-independent and exports:

```ts
export interface Delegate { entry: string; cwd: string; env: NodeJS.ProcessEnv }  // another worktree's own copy
export interface HookHost {
  host: string;
  adapter: AdapterDeclaration;
  events: Readonly<Record<string, number>>;            // host event -> mapped timeout, seconds
  toEvent(payload: unknown, repoRoot: string): AdaptedEvent | null;
  locate(payload: any, opts: { cwd: string; env: NodeJS.ProcessEnv; spawn: Spawn; resolved: boolean }):
    Promise<{ root: string; delegate?: Delegate } | { skip: true }>;
  configuredTimeout?(event: string, env: NodeJS.ProcessEnv): number | undefined;
  complete?(event: EventPayload, payload: Record<string, unknown>): void;
  usage?(turn: UsageTurn): (() => Report[]) | undefined;
}
export function createHookEntry(host: HookHost): {
  main(opts?: MainOptions): Promise<MainResult>;
  closeAll(opts?: CleanupOpts): Promise<void>;
  start(entryUrl: string): void;                        // runs as a script when entryUrl is argv[1]
};
```

`MainOptions` is the parameter object `main` has today. `UsageTurn` is today's `withUsage` option object. `complete` runs after the check that some handler wants the event and before the dispatch, so a call no handler wants reads no file. A `delegate` makes the entry import that file and call its `main` with that `cwd` and `env` and `resolved: true`; a missing file gives the empty result. Without a `delegate` this copy handles the event.

`claude.mts` keeps `configuredTimeout`, `resolveCheckout` and the delegation target, builds its `HookHost`, and still exports `main`, `closeAll`, `onSignal`, `defaultSpawn` and `ARM_CHANNEL_NAME`, because installed copies in other worktrees and the tests import them.

`toOutput` and `crashOutput` move to `lib/hook-output.mts`, which both adapters use: Codex accepts the same JSON for every event the runtime answers. `claude-adapter.mts` re-exports them. A moved function must fit the ordinary complexity limit, so `toOutput` is split per event group; the legacy override for `claude-adapter.mts` is lowered or removed to what is left.

### D2. The Codex adapter

`lib/codex-adapter.mts` exports `HOST` (`codex`), `ADAPTER`, `CODEX_EVENTS`, `toEvent`.

| Codex event | Normalized | Timeout (s) |
| --- | --- | --- |
| `PreToolUse` | `tool.before` | 30 |
| `PostToolUse` | `tool.after` | 1800 |
| `UserPromptSubmit` | `prompt` | 10 |
| `Stop`, `SubagentStop` | `turn.end` | 1800 |
| `PreCompact` | `compact` | 10 |
| `SessionStart` | `session.start` | 10 |

- Kinds: `Bash` is `shell`, `apply_patch` is `edit`, everything else is `other`.
- `files` of an `apply_patch` come from the patch text's file headers, relative to the payload's `cwd`. The header parser moves from `opencode-event.mts` to `lib/patch-paths.mts` and serves both hosts.
- `agentId` is `agent_id`, else `main`. `sessionId` is `session_id`, which is the root's on every event.
- `background` is 0 at every turn end; `backgroundIds`, `launch`, `finishedIds` and `waitingIds` are never set.
- A shell command with a word that ends in `SKILL.md` and resolves to `/skills/<name>/SKILL.md` sets `skill` and `skillVia: "read"`; the first such word wins. Words are split at white space, quotes and shell operators.

`ADAPTER.verified` is `0.180.0`. It meets every requirement except `track-background-work`.

### D3. Whether a call succeeded

`lib/codex-transcript.mts` exports `commandExitCode(transcript: unknown, callId: unknown): number | undefined`. It reads at most the last 4 MiB of a regular file, walks the lines from the end, and parses only lines that contain the call id. It never throws.

The host's `complete` sets `ok` on `tool.after`:

- shell: `exit === 0` when the exit code is known, otherwise `ok` is left out;
- a tool named `mcp__…` whose `tool_response.isError` is `true`: `false`;
- everything else: `true`, because Codex sends no `PostToolUse` for a call that failed.

Alternative: `ok: true` for every shell call. Rejected, because `ok` is what the conductor claim and rule delivery trust.

### D4. Finding the checkout

The command starts the copy of the session's checkout, because the process working directory is the session's. The payload `cwd` of a tool event is the call's own: a shell call with a `workdir` in another checkout keeps the process in the session's checkout and names the other folder in `cwd` (probed on 0.180.0). So `codex.mts` treats the two as `claude.mts` treats `CLAUDE_PROJECT_DIR` and `cwd`:

- same checkout: this copy handles the event;
- another worktree of the same repository: that worktree's own `codex.mjs` handles it, or nobody when it has none;
- another repository, a separate clone or no checkout: no output;
- git gives no answer within 2 s: the session's checkout, which without git is the nearest ancestor of the working directory that holds the runtime's `codex.mjs`.

`lib/checkout.mts` holds what both entries share: the git helpers, the spelling helper and `compareCheckouts`. The root keeps the spelling of the payload `cwd`. A delegated call passes the root as `cwd` with `resolved: true`, and `locate` then returns it without a git call.

Alternative: judge every call by the session's checkout. Rejected, because a push from another worktree would be checked against the wrong tree's proof.

### D5. The hook file

`install.mts` turns `planClaude` into `planHookFile({ file, command, events })`, used for `.claude/settings.json` and `.codex/hooks.json`; both files have the shape `{"hooks": {<event>: [{"hooks": [...]}]}}`. `DEFAULT_CODEX_COMMAND` is

```sh
test ! -f "$(git rev-parse --show-toplevel)/.agents/harness/hook-runtime/codex.mjs" || node "$(git rev-parse --show-toplevel)/.agents/harness/hook-runtime/codex.mjs"
```

`installHookRuntime` gains `codexEvents` and `codexCommand`; without `codexEvents` it leaves `.codex/` alone. New entries are appended, so foreign entries keep their positions and with them their trust. When `.codex/hooks.json` changed, the CLI prints that Codex skips the new or changed hooks until they are trusted in `/hooks`. `check` compares the timeouts in `.codex/hooks.json` as it does in `.claude/settings.json`; an absent file passes.

The work deadline on Codex uses the mapped timeouts and not the file: in a linked worktree the active file is the main checkout's, and `check` already reports a differing value.

### D6. Trust in the docs

The setup reference and the day-to-day skill say:

- Codex runs a project hook only when the project is trusted and the hook was trusted in `/hooks`; user hooks also load in untrusted projects. A skipped hook gives no message in `codex exec`.
- Trust is stored against a hash of the entry (event, matcher, command, timeout and other settings), under the path of the hook file and the entry's position. A release that changes an entry needs new trust; so does another clone, or a foreign entry inserted before the runtime's.
- An update that changes only scripts keeps the trust, and Codex does not ask about it. Review the diff of `.agents/harness/`.
- In a linked worktree Codex reads the main checkout's `.codex/hooks.json`, and the command runs the worktree's own runtime.
- An unattended run should use a `CODEX_HOME` in which the hooks were trusted. `--dangerously-bypass-hook-trust` is for an isolated, disposable environment only, and after these checks: the checkout is at a revision a maintainer reviewed, not an outside contribution; `cli.mjs check` passes; `.codex/hooks.json` holds only reviewed entries; and no user or plugin hooks are present, because the flag trusts those too.

### D7. The wire

`HostName` gains `codex`. In `contract.json`, `agent.host` of `harness.versions`, `harness.verify_run` and `harness.rule` gains the value `codex`. `harness.usage` is not sent from Codex and stays as it is. Each new value gets an example body and an index row, which the contract test requires. This is additive: `event.version` stays, and the change is acknowledged with the text under "Decided without you" in `brainstorm.md`.

## Risks / Trade-offs

- [The transcript format is not a documented interface] → an unknown shape leaves `ok` out, so rules tied to commands are not delivered; nothing is blocked wrongly. The live check in the tasks covers the verified version.
- [Without background tracking the verify gate can run and charge a block while a subagent still edits] → the session-start notice names the unmet requirement, and the skill says so.
- [Codex shortens hook text over about 2,500 tokens and saves the rest to a file] → the rule engine caps its text at 9,000 bytes, which is near that limit; the skill mentions it.
- [Moving the shared entry could change Claude Code behaviour] → the move is its own task, with the existing Claude Code tests unchanged as the proof.
- [Entries from the main checkout run in a worktree with an older runtime] → the command tests for the file first and exits quietly.
- [Codex runs no `SessionStart` hook after a subagent's compaction (source `core/src/hook_runtime.rs`)] → only `compact` arrives there. The rule engine clears its delivery record on `compact`, so its rules come again; other context returned at `session.start` does not. The skill says so.
- [`apply_patch` failures and commands still running give no `tool.after`] → documented; the turn-end check sees the tree anyway.

## Migration Plan

The next `update` in an onboarded repository adds `.codex/hooks.json`. Nothing runs from it until the hooks are trusted. To go back, delete the runtime's entries from that file.

## Open Questions

None.
