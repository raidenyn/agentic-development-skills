# Instruction-file check setup

Installs, updates and removes the `instruction-files` tool: the checker for a repository's agent
instruction files — the root file and the node files, the root node map, the `CLAUDE.md` mode, the scoped
rules under `.agents/rules/` and the `.claude/` links. It is a checker, not a hook handler: it writes no
host config, needs no other harness tool, and never edits a file. The settings table, the findings and the
lint output are in the `agent-harness-instruction-files` skill, section Config.

## Onboard

1. **Install.** From this skill's folder, run
   `node <skill>/assets/instruction-files/cli.mjs install --repo <repo>`. Without `--repo` it uses the git
   checkout around the current directory, or the repository three levels above a copied tool folder. It
   copies the tool to `.agents/harness/instruction-files/`, writes its lock entry and adds
   `"instruction-files": {}` when the section is absent; a repeated install changes nothing. It refuses
   outside a git work tree, on Node older than 24, on an unreadable `.agents/harness.json` and on an error
   inside an existing section, naming `.agents/harness.json`, before writing anything. It writes no host
   config and needs no other tool.
2. **Choose the settings** in `.agents/harness.json`; `{}` checks that `AGENTS.md` exists and is at most 40
   lines, and that no `CLAUDE.md` exists. Start with the cap, then switch on what the repository has. The
   `agent-harness-instruction-files` skill has each key, its default and its validation. In short:
   - `root.cap` is the line budget of the root file; `nodes.cap` defaults to it.
   - `root.lines` and `nodes.lines` are the notices every root or nested file must carry as whole lines.
   - `nodes.paths` lists the folders that must have their own `<folder>/AGENTS.md`; each nested file also
     needs a line in the root node map.
   - `claudeMd` is `none`, `import` or `symlink` for the `CLAUDE.md` files next to the checked files.
   - `legacy` names the files that must not exist, with the hint each finding prints.
   - `rules` and `links` are optional; set `rules` before `links.rules`, which needs the `rules` section.
3. **Make the files meet the settings**: add the required lines, the node files and their node-map lines,
   the `CLAUDE.md` imports or links, and a mention of each rule in its scope's file.
4. **Run `lint`** with `node .agents/harness/instruction-files/cli.mjs lint` and fix what it reports;
   `lint --repo <repo>` checks another checkout.
5. **CI.** Add `node .agents/harness/instruction-files/cli.mjs check` and
   `node .agents/harness/instruction-files/cli.mjs lint` next to the other harness checks. A repository
   whose verify command selects checks by changed path can run `lint` there for instruction paths instead,
   so an edited `AGENTS.md` or rule is checked before CI.
6. **Commit** `.agents/harness.json` and `.agents/harness/`.

## Update

1. **Update.** From the newer skill folder, run
   `node <skill>/assets/instruction-files/cli.mjs update --repo <repo>`.
   - It replaces a copy whose files all match its lock, removes files the new version no longer has and
     rewrites the lock entry.
   - It refuses on an edited, missing or extra file, naming it. There is no override flag.
   - `install` refuses when a different version is installed; use `update` for that.
   - The settings are untouched. A key the new version does not know is a config error, so reread Config
     in the `agent-harness-instruction-files` skill and fix the section before `lint`.
2. **Review the diff** of `.agents/`. A new version can check a group it did not check before, so review
   the findings that appear on the same files.
3. **Check.** Run `node .agents/harness/instruction-files/cli.mjs check` and
   `node .agents/harness/instruction-files/cli.mjs lint`.

## Remove

1. Delete `.agents/harness/instruction-files/`, the `instruction-files` entry in `.agents/harness/lock.json`
   and the `instruction-files` key in `.agents/harness.json`.
2. Delete both `check` and `lint` steps from CI.
3. Delete local references too: any `instruction-files` `check` or `lint` call in the repository's own
   verify command or scripts, and any `instruction-files` `update` step in an update script. Left behind,
   the first calls a deleted CLI and the second reinstalls the tool.
4. Keep the files it checked: `AGENTS.md`, the node files, the `CLAUDE.md` files, `.agents/rules/` and the
   `.claude/` links belong to the repository, not to this tool. Removing the check only stops checking
   them.
