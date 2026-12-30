---
name: harness-setup
description: "Use when onboarding, updating or removing the agent harness in a repository: the hook runtime, the verify gate, the rule engine, hooked rules, the conductor guards, the Superspec guards, the commits checker, the instruction-file check or harness telemetry; when harness-audit hands over the modules a user picked; or when a harness tool says that the hook runtime is missing or too old."
license: MIT
metadata:
  capabilities: "process, network, write"
---

# Harness setup

The harness tools are copied into a repository under `.agents/harness/`, recorded in
`.agents/harness/lock.json` and configured under one key each in `.agents/harness.json`. This skill
installs, updates and removes them. The text an agent needs while it works with an installed tool is in
that tool's own `agent-harness-*` skill, which the references here name where the settings or the checks
belong.

Before starting an agent in a clone you do not trust, read its `.claude/settings.json`, `.codex/hooks.json`, `opencode.json`,
`.agents/harness.json` and `.agents/harness/`, its `.agents/hooked-rules/`, and the scripts the
`verify-gate.command` in `.agents/harness.json` runs: these hooks run code on every tool call, that
command runs on the first edit in scope and at every turn end, and rule text is injected into the model's
context.

## When to use

- A repository should get the harness: the hook runtime, and any of the verify gate, the rule engine with
  hooked rules, the conductor guards or the Superspec guards, the commits checker, the instruction-file
  check or telemetry.
- An installed tool should be updated or removed, alone or with the rest.
- `harness-audit` reported TODOs and hands over the modules the user picked.
- A harness tool reports that the hook runtime is missing or too old.

## Install order

Install `hook-runtime` first when any of `verify-gate`, `rule-engine` or telemetry is wanted:
`verify-gate` and `rule-engine` are handlers of it, and the telemetry settings file it creates is read by
every tool. Install `rule-engine` before `hooked-rules`, `conductor-guards` and `superspec-guards`: they are
its plug-ins, and each refuses without it. Then install the other picked tools in the order the user
picked. A setup of only `commits`, only `instruction-files`, or both skips the hook runtime entirely:
`commits` and `instruction-files` need no other tool.
Delivering the rule of `commits` needs `rule-engine`. Telemetry comes after `hook-runtime`, since it is per machine, not per repository.

For every tool, `<skill>` is this skill's installed folder and `<repo>` is the repository to set up;
without `--repo`, a command uses the git checkout around the current directory.

## Install, update and remove

- **Install** copies the tool into `.agents/harness/<tool>/`, writes its lock entry and adds its section
  to `.agents/harness.json`. A repeated install changes nothing. Every tool refuses outside a git work
  tree, on Node older than 24 and on an unreadable or invalid `.agents/harness.json`, naming that file,
  before it writes anything.
- **Update** replaces a copy whose files all match its lock, removes the files the new version no longer
  has and rewrites the lock entry. It refuses on an edited, missing or extra file, naming it: restore
  that file with `git checkout -- .agents/harness/<tool>/<file>`, or delete the tool folder and its lock
  entry and install again. There is no override flag.
- **Install refuses a different version** when one is installed; use `update` for that.
- **Remove** deletes `.agents/harness/<tool>/`, the tool's entry in `.agents/harness/lock.json` and its
  key in `.agents/harness.json`, then the tool's CI steps and the local references that its reference
  lists. The host configs belong to the runtime.
- **Every install and update** creates `~/.config/agent-harness/telemetry.json` holding `{}` when it is
  missing and prints its path. An existing file is left byte for byte as it was; adding `endpoint` there
  turns sending on, and nothing else can.
- **Only the runtime writes host configs.** `.claude/settings.json`, `.codex/hooks.json` and `opencode.json` are the runtime's;
  remove them with it when no handler is left.

## References

- [hook-runtime](references/hook-runtime.md): the runtime, its host wiring, its check and its traces.
- [verify-gate](references/verify-gate.md): the gate, its command and its config keys.
- [rule-engine](references/rule-engine.md): the handler, the repository's rules and their pointer block.
- [hooked-rules](references/hooked-rules.md): the ready-made generic rules.
- [conductor-guards](references/conductor-guards.md): the conductor stop, the foreground check and the head review.
- [superspec-guards](references/superspec-guards.md): the finalize reminder and the writable-child guard.
- [migrate-hooked-rules](references/migrate-hooked-rules.md): the move from `hooked-rules` 0.18 or older.
- [commits](references/commits.md): the commits checker, its git hook, its PR-title workflow and its CI range.
- [instruction-files](references/instruction-files.md): the instruction-file check and its settings.
- [telemetry](references/telemetry.md): the harness events and the machine that receives them.
