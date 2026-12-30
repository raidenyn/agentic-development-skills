# Hook runtime setup

Installs, updates and removes the `hook-runtime` tool: the small Node runtime copied into
`.agents/harness/hook-runtime/` and wired to the hooks of every agent host the repository uses. The
`agent-harness-hook-runtime` skill describes the six events, the handler interface, the host adapters,
the settings and the notices an installed runtime prints; read it when you write a handler or meet a
`hook ... failed` or `was not loaded` notice.

## Onboard

1. **Install.** From this skill's folder, run `node <skill>/assets/hook-runtime/cli.mjs install --repo <repo>`.
   Without `--repo`, it uses the git checkout around the current directory.
   - It checks Node 24 and that the target is a git work tree. It copies the tool, merges the three host
     configs and writes the lock last.
   - It refuses before writing anything if `.claude/settings.json`, `.codex/hooks.json` or `opencode.json` is not plain JSON,
     for example with comments. In that case it prints the entries to add by hand.
   - Running it twice changes nothing.
2. **Config.** `"hook-runtime": {}` needs nothing. Add `deadlines` only if a handler without its own
   `timeouts` needs more than 5 s. The `agent-harness-hook-runtime` skill has the two keys.
3. **CI.** Add `node .agents/harness/hook-runtime/cli.mjs check` to CI, next to the other harness checks.
4. **Commit** `.agents/`, `.claude/settings.json`, `.codex/hooks.json` and `opencode.json`.
5. **Install the handlers.** Continue with the handlers the user picked among [verify-gate](verify-gate.md)
   and [rule-engine](rule-engine.md), which run on this runtime; the plug-ins of the engine come after it.
6. **Trust on Codex.** In a repository that uses Codex CLI, open Codex there, trust the project and trust
   the runtime's hooks in `/hooks`. See [Codex trust](#codex-trust).
7. **Verify live.** Start a new session on each host the repo uses, then:
   - make one edit and let one turn end;
   - run `node .agents/harness/hook-runtime/cli.mjs capabilities` and confirm the host's adapter meets
     every requirement;
   - confirm that the handlers' effects show up and that no `hook ... failed` or `was not loaded` notice
     appears.
   - For timings, set `AGENT_HARNESS_TRACE=1` and read `trace.jsonl` under
     `<git dir>/agent-harness/hook-runtime/`, as the `agent-harness-hook-runtime` skill describes.

## Codex trust

- Codex runs a project hook only in a trusted project, after it was trusted in `/hooks`. User hooks also
  load in untrusted projects, and `codex exec` says nothing about a skipped one.
- Trust is stored against a hash of the entry in `.codex/hooks.json`, so an install or update that changes
  an entry needs new trust. An update of only the scripts keeps it: review the diff of `.agents/harness/`.
- A linked worktree uses the main checkout's hook file and runs its own runtime.
- **Unattended runs.** Prefer a `CODEX_HOME` in which the hooks were trusted. Use
  `--dangerously-bypass-hook-trust` only in an isolated, disposable environment, and only when the checkout
  is at a revision a maintainer reviewed (not an outside contribution), `cli.mjs check` passes,
  `.codex/hooks.json` holds only reviewed entries, and no user or plugin hooks are present, because the flag
  trusts those too.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/hook-runtime/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has,
     rewrites the lock entry, merges the host configs again, and sets each of its own hook entries'
     `timeout` to the mapped value.
   - When it changed a timeout, it prints `restart Claude Code sessions, or review the hooks in /hooks, so
     the new timeouts apply`: a running session can keep the hook snapshot it started with, including an
     old timeout.
   - It refuses on an edited, missing or extra file, naming it; there is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/` and the host configs. When an entry of `.codex/hooks.json` changed,
   trust it again in `/hooks`.
3. **Check.** Run `node .agents/harness/hook-runtime/cli.mjs check`; it also fails on a runtime hook entry
   whose timeout is not the mapped one.
4. **Restart host sessions.** OpenCode reloads the hook-runtime plugin when files in its plugin folder
   change, at its next request (handler workers load again with it); if a session still runs the old copy,
   restart OpenCode. An update that changes only a handler tool (for example the verify gate alone) does
   not touch the plugin's files, so restart OpenCode for it. Claude Code loads the runtime for each hook
   call.

## Remove

1. Remove the handlers first, for example the verify gate. They do nothing without the runtime.
2. Delete `.agents/harness/hook-runtime/`, the `hook-runtime` entry in `.agents/harness/lock.json` and the
   `hook-runtime` key in `.agents/harness.json`.
3. Delete the hook entries in `.claude/settings.json` whose command is
   `node "$CLAUDE_PROJECT_DIR/.agents/harness/hook-runtime/claude.mjs"`, the entries in `.codex/hooks.json`
   whose command names `.agents/harness/hook-runtime/codex.mjs`, and
   `./.agents/harness/hook-runtime/opencode` from `plugins` in `opencode.json`.
4. Delete the `check` step from CI.
5. Optionally, delete `<git dir>/agent-harness/`.
