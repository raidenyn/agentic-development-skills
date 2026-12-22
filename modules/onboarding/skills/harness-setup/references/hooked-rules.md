# Hooked rules setup

Installs, updates and removes the `hooked-rules` tool: the harness handler that brings a repository's
rule files to the model at the moments each rule names. The `agent-harness-hooked-rules` skill describes
the rule format, the moments, the gates and proofs, the shipped rules and the pointer block; read it
before you write a rule or when a gate denies a command.

## Onboard

1. **Install the hook runtime first**, by [hook-runtime](hook-runtime.md), at 0.8.0 or newer (on an
   installed runtime, its Update first). The handler's `install`, `update` and `check` refuse an older
   runtime.
2. **Install the handler.** From this skill's folder, run
   `node <skill>/assets/hooked-rules/cli.mjs install --repo <repo>`. Without `--repo` it uses the git
   checkout around the current directory. It copies the tool to `.agents/harness/hooked-rules/`, writes
   its lock entry, adds `"hooked-rules": {}` to `.agents/harness.json` and creates `.agents/hooked-rules/`.
   It does not touch the host configs: the runtime already routes every event.
3. **Write the rules.** One file per moment or topic, with a `pointer` you want to see in `AGENTS.md`.
   Keep each body short, because every delivered rule costs context.
   - Replace an `opsx:` skills entry with its OpenSpec 2 name from the
     [Upgrade to 2.0](https://openspec.dev/docs/upgrade-to-2) table; the parser reports an `opsx:` entry
     as a rule error naming that skill.
   - Switch the stop reminder on only where it applies: in a Superspec repository with
     `"hooked-rules": {"stops": ["superspec-finalize-pending"]}`, and list that predicate under `stops` in
     the rule that says when to verify and finalize. Where `task-run` runs, add `conductor-phase-open` and
     list it in a rule such as the one the `agent-harness-hooked-rules` skill quotes.
4. **Write the pointer block.** Run `node .agents/harness/hooked-rules/cli.mjs pointers`, then check it
   with `pointers --check`. Commit the generated block in `AGENTS.md`.
5. **CI.** Add `node .agents/harness/hooked-rules/cli.mjs check` and
   `node .agents/harness/hooked-rules/cli.mjs pointers --check` next to the runtime's `check`.
6. **Commit** `.agents/harness.json`, `.agents/harness/`, `.agents/hooked-rules/` and `AGENTS.md`.
7. **Verify live.** Restart the host after the first install or an update: OpenCode loads the plugin and
   its handlers once per process, and a new conversation alone does not reload them. Claude Code loads
   the handler for each hook call. Then, in a fresh session on each host the repo uses:
   - invoke a rule's skill and check that its text arrives once, and not a second time;
   - run a matching command and check that the rule arrives after the call;
   - in a separate fresh context where the rule is still undelivered (it has no ledger entry), run a
     gated command and check that the first call is denied with the rule's text and the retry passes. Do
     not invoke the rule's skill first: that delivers the rule, and its gate then passes.

## Update

1. **Update.** From the newer skill folder, run `node <skill>/assets/hooked-rules/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. There is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/`, the rule files and the `AGENTS.md` block.
   - Replace every `opsx:` skills entry with its OpenSpec 2 name from the
     [Upgrade to 2.0](https://openspec.dev/docs/upgrade-to-2) table; `check` reports it with the name to
     list.
   - Keep `stops` switched on only where it applies: `superspec-finalize-pending` only in a Superspec
     repository, and `conductor-phase-open` only where `task-run` runs. A `stops` entry on a predicate the
     config does not switch on fails `check` with the config that switches it on.
3. **Check.** Run `node .agents/harness/hooked-rules/cli.mjs check` and
   `node .agents/harness/hooked-rules/cli.mjs pointers --check`.
4. **Restart the host**, not just start a new conversation: OpenCode loads the plugin and its handlers
   once per process, so an updated handler is not active until that process restarts. Claude Code loads
   the handler for each hook call.

## Remove

1. Delete `.agents/harness/hooked-rules/`, the `hooked-rules` entry in `.agents/harness/lock.json` and the
   `hooked-rules` key in `.agents/harness.json`.
2. Delete `.agents/hooked-rules/` and the `## Hook-delivered rules` block in `AGENTS.md`.
3. Delete both `check` steps from CI.
4. Delete local references too: any `hooked-rules` `check` or `pointers --check` call in the repo's own
   verify command or scripts (for example `scripts/verify.mts`), and any `hooked-rules` `update` step in an
   update script. Left behind, the first calls a deleted CLI and the second reinstalls the tool.
5. Restart OpenCode after the removal, since it loads the plugin and its handlers once per process.
6. Optionally, delete the `agent-harness/hooked-rules/` folders: the session folder in the repository's
   git common directory and the ledger folders in each checkout's git directory.

The host configs belong to the hook runtime. Remove them with [hook-runtime](hook-runtime.md) if no
handler is left.
