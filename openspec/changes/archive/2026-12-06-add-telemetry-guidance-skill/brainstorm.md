## Design Summary

Input: task [#110](https://github.com/raidenyn/agentic-development-skills/issues/110) (`velocity-quality-metrics/guidance/1`), "Write the telemetry guidance skill". In this conductor run the task file is the design approval. Nothing was asked; open choices were decided by `openspec/decision-policy.md` ("An open design choice that adds no dependency": Decide).

**What and why.** An agent asked to set up harness telemetry in a repository or on a machine, or to explain a harness metric, has no single place to read today. The facts are split across the Telemetry sections of `agent-harness-hook-runtime` and `agent-harness-verify-gate`, the contract in `contracts/harness-events/`, the plan of Verify runs (#102) and agent-stats in `raidenyn/server-config`. The next task, "Onboard line-mcp by following the telemetry skill", proves the Guidance milestone by following this skill in a second repository. So the skill has to be complete enough to follow without other sources, and it must stay in step with `contract.json`.

**The skill `agent-harness-telemetry`** (folder, frontmatter `name` and marketplace plugin `name`), scaffolded with `node scripts/skills.mts new`, listed once in `.claude-plugin/marketplace.json` and in the README Skills table:

- `SKILL.md`: when to use; how telemetry flows (host records and harness records to one receiver); **host wiring** per machine (Claude Code's OTel `env` keys, the OpenCode OTel plugin entry and its options, the settings file `~/.config/agent-harness/telemetry.json` with `endpoint`); why a file and not a variable (OpenCode hooks see the background server's environment); the proxy note for OpenCode (`NO_PROXY`); **onboarding a repository** in order, by skill name (hook runtime, optionally verify gate, check the settings file, optionally `hook-runtime.buildFiles`, optionally phase reporting, confirm with `agent-stats check` and `agent-stats report --section versions`); when no record is sent; links to the two references and to the per-tool skills for detail.
- `references/events.md`: both events with every attribute (type, presence, fixed values or `free`), the envelope, what is never sent with the values that never appear, and the Verify phase report (variable, line format, phase names, `phase:ms:ok[:cached]`, limits, optional and provisional). Its tables follow a fixed shape that the unit test parses.
- `references/metrics.md`: the seven metrics of the RFC, each with what it counts (with the answers recorded in #102: first-run pass rate over full runs, `task` and `turn-end`, only; failed runs before the first pass per branch in time order, "no pass yet" apart; charged blocks counted as blocked turn ends, limit reached counted apart; instrumented, older and unknown turns kept apart) and the `agent-stats` command and section that shows it (`report --section versions`, `report --section verify`, `check` for the share of sessions with versions).

**The unit test** `scripts/skill-tests/agent-harness-telemetry.test.mts` reads `contracts/harness-events/contract.json` and `skills/agent-harness-telemetry/references/events.md` and compares, in both directions: the event names, each event's attributes with type, presence and fixed values, the values `notSent` names, and the phase names. A pure comparison function, exported from `scripts/skill-tests/telemetry-events.mts`, returns the differences; the test also runs it on a copy of the text with one field row removed and expects a difference, which proves the criterion "a run with one field removed from a copy of the skill fails".

**Test selection.** Today a changed `skills/**` file runs only `node scripts/skills.mts validate` in the verify command (`scripts/affected.mts`, requirement "Markdown and skill files" of `code-quality-checks`), so an edit of the skill would not run its test before CI. The planner gains one naming rule: a changed path under `skills/<name>/`, other than `assets/`, also runs `scripts/skill-tests/<name>.test.mts` when that file exists. A change under `contracts/harness-events/` falls back to every check in a full run (turn end, ticked task); an edit run there selects only the contract unit test, so the skill test then runs at the next turn end.

**Pointers.** One line in the Telemetry section of each of `agent-harness-hook-runtime` and `agent-harness-verify-gate` names the new skill. Nothing else in them changes.

## Alternatives Considered

### Alternative A: Everything in `SKILL.md`
- **Approach**: host wiring, onboarding, both events, the phase report and the metrics in one file.
- **Pros**: one file to read; the test parses one file.
- **Cons**: well over the repository's ~500-line guide once both events' attributes and seven metrics are written out; an agent setting up a machine loads the field reference it does not need.
- **Why not chosen**: `AGENTS.md` asks to move long material to `references/`; the field reference and the metrics are looked up, not followed.

### Alternative B: Generate the event tables from `contract.json` at build time
- **Approach**: a script writes `references/events.md` from the contract; a check fails when the file is stale.
- **Pros**: no drift by construction.
- **Cons**: a generator plus a staleness check is more code than a comparison test; prose rules in the contract are written for engineers, not as guidance; the task asks for a unit test that fails on a difference.
- **Why not chosen**: the task's assumption "One source for fields" is met by the test, and the skill's wording stays written for its reader.

### Alternative C: Two skills (machine setup, metrics)
- **Approach**: split guidance as the RFC's "Left to implementation" allowed.
- **Why not chosen**: settled by the person on 2026-12-06: one skill (task file, Design constraints).

## Agreed Approach

One skill with a short `SKILL.md` and two references (A rejected for length, B for cost, C settled by the owner), a contract comparison test in `scripts/skill-tests/`, and the naming rule in the verify planner so the test runs when the skill changes.

## Key Decisions

- **Structure**: `SKILL.md` + `references/events.md` + `references/metrics.md`. The task left this open.
- **What is machine-checked**: event names, attributes with type, presence and fixed values, `notSent` values, phase names. Prose rules (when a field is absent, hash inputs) are paraphrased from `contract.json` and not parsed; the contract stays authoritative and the skill says so.
- **Test home**: `scripts/skill-tests/<skill>.test.mts`, a unit test under `scripts/` (run by `pnpm run test:unit`, Node built-ins only, no outside program). The shipped tools are not touched, so `src/build.json` and the tool versions do not change. The new test is not one of the contract guard's fingerprinted files, so no acknowledgement is needed.
- **Planner rule** as above; it modifies the requirement "The verify gate runs related tests: Markdown and skill files" of `code-quality-checks`.
- **Host wiring keys** are the ones set on the dev server today (`~/.claude/settings.json` `env`, `~/.config/opencode/opencode.jsonc` plugin entry, `~/.config/agent-harness/telemetry.json`); the apply phase compares them with server-config `dev/.claude/settings.json` and `dev/.config/opencode/opencode.jsonc` for the pull request report.
- **Where the skill and contract differ from the older skill text**, the new skill follows `contract.json` (for example `exit_kind` `aborted` is never sent; the verify gate skill lists it as a value "not sent through a host today"). The older text is not rewritten here (out of scope); the difference goes into the PR report as a proposed follow-up.
- **Phase report status**: described as optional and provisional, as the contract and RFC say; #102's closing entry records the week of use completing about 2026-12-10.

## Review mode

Mode: batch
Source: criteria
- Scope (2 or fewer capabilities): holds — `telemetry-guidance` (new) and `code-quality-checks` (modified)
- No breaking spec change: holds — the modified requirement adds a test to the plan for one folder; nothing removed or renamed
- No migration: holds — a new skill and one planner rule; nothing to migrate or roll back
- Small work (8 or fewer checkboxes): holds — about 8 tasks expected
- No sensitive area: holds — documentation, a test and a test-selection rule; no dependency, no contract change, no security or data-loss path
Re-check: holds
Batched review: 1 rounds, clean

## Decided without you

- Review mode: `batch` (criteria).
- Re-check: holds
- Batched review: 1 rounds, clean
- Batched review round 1 (claude-opus-5-5, medium): 0 critical, 0 high, 7 low, all fixed: the removed-field evidence run exits 1 and is in tasks 3.1; the removed-row check also runs on the real reference; only level-2 headings end a parser section; the `ALL_UNIT` fixture list gains the demo test; a contract-folder edit run defers the skill test to the turn end; the "nothing is sent" summary covers every `notSent` rule; host keys come from server-config and the evidence tables go into the PR body.
- Reviewer: claudeAgent/claude-opus-5-5#medium for planning reviews (owner instruction: "Use claudeAgent/claude-opus-5-5#medium for review.")
- Skill structure: `SKILL.md` plus `references/events.md` and `references/metrics.md` (open choice in the task; policy row "An open design choice").
- Unit test at `scripts/skill-tests/agent-harness-telemetry.test.mts` with its comparison in `scripts/skill-tests/telemetry-events.mts`, reading the reference file's tables (open choice in the task).
- Verify planner rule: a changed `skills/<name>/` path (not `assets/`) also runs `scripts/skill-tests/<name>.test.mts` when it exists, so the skill's test runs on its edits; modifies `code-quality-checks` (policy row "An open design choice"; not named by the task, listed here).
- Reviewer: claudeAgent/claude-opus-5-5#medium for apply reviews, head review (owner instruction: "Use claudeAgent/claude-opus-5-5#medium for review.")
- Apply, task reviews (subagent-driven-development, plan tasks 1-6, each on claude-opus-5-5 medium): task 1 round 1, 0 critical, 0 high, 5 low; task 2 round 1, 0 critical, 0 high, 2 low; task 3 round 1, 0 critical, 0 high, 3 low; task 4 round 1, 0 critical, 0 high, 1 high and 1 low, then fix round 1 (1 addressed, 0 open) and a scoped re-review, 0 critical, 0 high, 0 low; task 5 round 1, 0 critical, 0 high, 4 low; task 6 round 1, 0 critical, 0 high, 6 low.
- Apply, whole-branch review (claude-opus-5-5 medium): round 1, 0 critical, 0 high, 5 low; one fix wave for four of them; round 2 re-review, all four addressed, 0 critical, 0 high, 1 new low.
- Apply, deferred minors (not fixed, triaged by the whole-branch review as not needed before merge): comparison module — untested error and edge branches, duplicate field rows and duplicate value tokens accepted silently, a row with a wrong cell count dropped without a message (it still shows as `missing field`), an empty never-sent value formats as `expected , found ...`, two unreachable `?? new Map()` fallbacks and one helper defined after its caller; planner — no `edit`-mode test for a skill file (the same `addSelected` runs in both modes); event reference — three Meanings that drop details (`build.config` file, `harness.skills` record paths and precedence, a phase file that cannot be created); metrics — the `(not sent)` claim observed in the skill-release table only; telemetry skill — "the rule of `contract.json`" without its full path and the settings-file behaviour repeated from the hook runtime skill; evidence — the conditional `NO_PROXY` step not compared, some meanings paraphrased, one quoted `agent-stats` row not in its excerpt, a unit-log claim the excerpt does not show, a local settings-file fact without a command, placeholder paths in the recorded script; parser — a three-backtick line inside a `~~~` or longer fence toggles the skip (unclosed fences fail loudly through the real-file test).
- Apply, Ruling: duplicate-row detection was not implemented — it adds a difference form the plan does not specify, the reference is hand-written and a wrong row is still reported when the correct one is absent; cost if wrong: a duplicated field row with a stale first copy stays invisible until the next contract change.
- Head review round 1 (claudeAgent/claude-opus-5-5#medium): 0 critical, 0 high, 4 low, outcome clean, head e2995d7d. Low findings (not fixed, none blocking merge): `references/events.md` does not say to write phase lines only when `VERIFY_PHASES_FILE` is set and non-empty; the `NO_PROXY` advice names OpenCode only, though a Claude Code machine with `NODE_USE_ENV_PROXY=1` would also proxy the harness POST; the verify gate skill still lists `aborted` (a pre-existing disagreement, planned as a follow-up); the endpoint normalisation is understated (every trailing slash and any fragment are dropped, a query is kept).

## Open Questions

None.
