# Migrate from the single hooked-rules tool

For a repository with `hooked-rules` 0.18 or older. That one tool held the rule engine, every shipped
rule and the guards; they are now the rule engine and its plug-ins. Do the steps in order, in one commit.
Run each block from anywhere, with `<skill>` this skill's installed folder and `<repo>` the repository.

Between the second and the fourth step the old handler and the engine both deliver the repository's rules,
so a rule may show twice. To roll back, revert the migration's commit.

## 1. The head-review workflow

Where the repository has a copy of the head-review workflow, update it to
the one the `agent-harness-conductor-guards` skill documents, and merge that first: it finds the check
under the old and the new folder.

## 2. The engine

Update `hook-runtime` when it is older than 0.8.0, then install `rule-engine`:

```bash
# migrate: engine
node "<skill>/assets/hook-runtime/cli.mjs" update --repo "<repo>"
node "<skill>/assets/rule-engine/cli.mjs" install --repo "<repo>"
```

## 3. The settings

Move `rules` and `stops` from the `hooked-rules` section to `rule-engine`, and remove
the old section:

```bash
# migrate: settings
node -e '
const fs = require("node:fs");
const path = process.argv[1] + "/.agents/harness.json";
const config = JSON.parse(fs.readFileSync(path, "utf8"));
const { rules, stops, ...rest } = config["hooked-rules"] ?? {};
config["rule-engine"] = { ...config["rule-engine"], ...(rules && { rules }), ...(stops && { stops }) };
if (Object.keys(rest).length === 0) delete config["hooked-rules"];
else config["hooked-rules"] = rest;
fs.writeFileSync(path, JSON.stringify(config, null, 2) + "\n");
' "<repo>"
```

## 4. The plug-ins

Update `hooked-rules`:

```bash
# migrate: hooked-rules
node "<skill>/assets/hooked-rules/cli.mjs" update --repo "<repo>"
```

Where the conductor runs, or the rule `head-review-ready` or the head-review workflow is used, install
`conductor-guards`:

```bash
# migrate: conductor-guards
node "<skill>/assets/conductor-guards/cli.mjs" install --repo "<repo>"
```

Install `superspec-guards`, with or without Superspec: it holds the writable-child guard, which the single
tool always had. Its finalize rule and stop act only where the settings enable them:

```bash
# migrate: superspec-guards
node "<skill>/assets/superspec-guards/cli.mjs" install --repo "<repo>"
```

Where the rule `commit-types` is enabled, install `commits`, or update it when it is installed: the single
tool shipped that rule without the tool.

```bash
# migrate: commits
if [ -f "<repo>/.agents/harness/commits/cli.mjs" ]; then verb=update; else verb=install; fi
node "<skill>/assets/commits/cli.mjs" "$verb" --repo "<repo>"
```

## 5. The pointer block and the checks

Regenerate the block with the engine, change the CI and verify
paths of `check` and `pointers --check` from `hooked-rules` to `rule-engine`, and run each installed
tool's `check`:

```bash
# migrate: checks
node "<repo>/.agents/harness/rule-engine/cli.mjs" pointers --repo "<repo>"
for tool in hook-runtime rule-engine hooked-rules conductor-guards superspec-guards commits; do
  if [ -f "<repo>/.agents/harness/$tool/cli.mjs" ]; then
    node "<repo>/.agents/harness/$tool/cli.mjs" check --repo "<repo>"
  fi
done
```

## 6. Restart

Restart OpenCode where it is used, then start a new agent session on each host.
