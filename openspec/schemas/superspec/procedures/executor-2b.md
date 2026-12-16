# Executor 2b — executing-plans

Use this only when subagent support is unavailable; on Claude Code subagents are available. Use the Skill tool to invoke **superpowers:executing-plans**, with the [executor task instructions](../references/executor-instructions.md) and the Reviews point: the executor's whole-branch review and its re-reviews follow the [apply reviews procedure](apply.md). If a required file cannot be loaded, stop and report it. It loads **superpowers:test-driven-development** for every task and ends with a whole-branch review, run as the apply reviews procedure says.
