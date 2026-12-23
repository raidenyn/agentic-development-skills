# Rule engine setup

Installs, updates and removes the `rule-engine` tool: the harness handler that brings a repository's
rule files to the model at the moments each rule names, and loads the plug-in tools
([hooked-rules](hooked-rules.md), [conductor-guards](conductor-guards.md),
[superspec-guards](superspec-guards.md), [commits](commits.md)). The `agent-harness-rule-engine` skill
describes the rule format, the moments, the gates and proofs, the shipped rules and the pointer block;
read it before you write a rule or when a gate denies a command.

## Onboard

1. **Install the hook runtime first**, by [hook-runtime](hook-runtime.md), at 0.8.0 or newer (on an
   installed runtime, its Update first). The handler's `install`, `update` and `check` refuse an older
   runtime.
2. **Install the handler.** From this skill's folder, run
   `node <skill>/assets/rule-engine/cli.mjs install --repo <repo>`. Without `--repo` it uses the git
   checkout around the current directory. It copies the tool to `.agents/harness/rule-engine/`, writes
   its lock entry, adds `"rule-engine": {}` to `.agents/harness.json` and creates `.agents/hooked-rules/`.
   It does not touch the host configs: the runtime already routes every event.
3. **Write the rules.** One file per moment or topic, with a `pointer` you want to see in `AGENTS.md`.
   Keep each body short, because every delivered rule costs context.
   - Replace an `opsx:` skills entry with its OpenSpec 2 name from the
     [Upgrade to 2.0](https://openspec.dev/docs/upgrade-to-2) table; the parser reports an `opsx:` entry
     as a rule error naming that skill.
   - Ready-made rules and stops come from the plug-in tools. Install those the repository wants after the
     engine, then enable their rules and stops under `rule-engine`, as each tool's reference says.
4. **Write the pointer block.** Run `node .agents/harness/rule-engine/cli.mjs pointers`, then check it
   with `pointers --check`. Commit the generated block in `AGENTS.md`.
5. **CI.** Add `node .agents/harness/rule-engine/cli.mjs check` and
   `node .agents/harness/rule-engine/cli.mjs pointers --check` next to the runtime's `check`.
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

1. **Update.** From the newer skill folder, run `node <skill>/assets/rule-engine/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. There is no override flag.
   - `install` refuses when a different version is installed, so use `update` for that.
2. **Review** the diff of `.agents/`, the rule files and the `AGENTS.md` block.
   - Replace every `opsx:` skills entry with its OpenSpec 2 name from the
     [Upgrade to 2.0](https://openspec.dev/docs/upgrade-to-2) table; `check` reports it with the name to
     list.
   - Keep a `stops` entry only for a predicate an installed plug-in offers; `check` names one that none
     offers, and a rule whose predicate is not switched on fails with the config that switches it on.
3. **Check.** Run `node .agents/harness/rule-engine/cli.mjs check` and
   `node .agents/harness/rule-engine/cli.mjs pointers --check`.
4. **Restart the host**, not just start a new conversation: OpenCode loads the plugin and its handlers
   once per process, so an updated handler is not active until that process restarts. Claude Code loads
   the handler for each hook call.

## Remove

1. Remove the plug-in tools first; they do nothing without the engine.
2. Delete `.agents/harness/rule-engine/`, the `rule-engine` entry in `.agents/harness/lock.json` and the
   `rule-engine` key in `.agents/harness.json`.
3. Delete `.agents/hooked-rules/` and the `## Hook-delivered rules` block in `AGENTS.md`.
4. Delete both `check` steps from CI.
5. Delete local references too: any `rule-engine` `check` or `pointers --check` call in the repo's own
   verify command or scripts (for example `scripts/verify.mts`), and any `rule-engine` `update` step in an
   update script. Left behind, the first calls a deleted CLI and the second reinstalls the tool.
6. Restart OpenCode after the removal, since it loads the plugin and its handlers once per process.
7. Optionally, delete the `agent-harness/rule-engine/` folders: the session folder in the repository's
   git common directory and the ledger folders in each checkout's git directory.

The host configs belong to the hook runtime. Remove them with [hook-runtime](hook-runtime.md) if no
handler is left.
