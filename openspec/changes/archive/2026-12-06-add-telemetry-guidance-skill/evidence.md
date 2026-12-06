# Evidence for add-telemetry-guidance-skill

All observations below were made on 2026-12-06, on branch
`feat/110-write-the-telemetry-guidance-skill` at HEAD `d1961749`, in the worktree
`feat-110-write-the-tele-3e241732a8732a19`.

## Checks

### `node scripts/skills.mts validate` — exit 0

```
warning: skills/harness-audit/SKILL.md: 509 lines; consider moving detail into references/ (guideline is under 500)
12 skill(s), 0 error(s), 1 warning(s)
```

The one warning is pre-existing: `skills/harness-audit/SKILL.md` is not changed on
this branch (`git diff <merge-base>..HEAD -- skills/harness-audit` is empty), so the
warning is not a failure and not caused by this change.

### `claude plugin validate .` — exit 0

```
Validating marketplace manifest: /home/dev/.t3/worktrees/agentic-development-skills/feat-110-write-the-tele-3e241732a8732a19/.claude-plugin/marketplace.json

✔ Validation passed
```

### `pnpm run check` — exit 0

```
$ pnpm run build:check && pnpm run typecheck && pnpm run lint && pnpm test && pnpm run contract:check
$ node scripts/build.mts --check
build: up to date
$ tsc -p tsconfig.json
$ biome check --error-on-warnings src scripts tests
Checked 219 files in 965ms. No fixes applied.
$ pnpm run test:unit && pnpm run test:integration
...
ℹ tests 967
ℹ suites 0
ℹ pass 967
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 136795.970345
$ node scripts/harness-contract.mts check
```

The `pnpm run check` chain ended with exit status 0. Its unit phase also ran
`scripts/skill-tests/agent-harness-telemetry.test.mts`, including the case
`removing trigger from the real reference fails the comparison`, which passed.

## Removed-field criterion

A copy of `skills/agent-harness-telemetry/references/events.md` was made outside the
worktree in a temporary directory, and its row starting with `` | `trigger` `` was
deleted:

```bash
TMP=$(mktemp -d /tmp/opencode/telemetry-evidence-XXXXXX)
cp skills/agent-harness-telemetry/references/events.md "$TMP/events.md"
sed -i '/^| `trigger` /d' "$TMP/events.md"
```

The comparison imported the repository's `scripts/skill-tests/telemetry-events.mts`
by absolute path, read `contracts/harness-events/contract.json` and the copy, printed
the differences and exited 1 when there were any:

```bash
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { compareEvents, contractView, parseEvents } from "<repo>/scripts/skill-tests/telemetry-events.mts";
const contract = JSON.parse(readFileSync("<repo>/contracts/harness-events/contract.json", "utf8"));
const markdown = readFileSync("<tmp>/events.md", "utf8");
const diffs = compareEvents(contractView(contract), parseEvents(markdown));
for (const diff of diffs) console.log(diff);
process.exit(diffs.length ? 1 : 0);
'
```

Output:

```
missing field harness.verify_run trigger
```

Exit status: **1**. This is the required failure on a removed field; the checked-in
reference still compares equal to the contract (see `pnpm run check` above).

## Host wiring comparison

The `dev` values were fetched from `raidenyn/server-config` on 2026-12-06 with the
commands below (all exit 0):

```bash
gh api repos/raidenyn/server-config/contents/dev/.claude/settings.json --jq .content | base64 -d
gh api repos/raidenyn/server-config/contents/dev/.config/opencode/opencode.jsonc --jq .content | base64 -d
gh api repos/raidenyn/server-config/contents/dev/.config/agent-harness/telemetry.json --jq .content | base64 -d
```

The table covers every key the **Host wiring** section of
`skills/agent-harness-telemetry/SKILL.md` tells a person to set, plus the settings
file's `endpoint`. The Claude Code settings file also holds keys outside this wiring
(`ANDROID_HOME`, `ANDROID_SDK_ROOT`, `JAVA_ROOT`, `permissions`, `model`, `hooks`,
`enabledPlugins`, `extraKnownMarketplaces`, `tui`, `skipDangerousModePermissionPrompt`,
`theme`, `agentPushNotifEnabled`); they are not telemetry keys and are not compared.
The OpenCode file also holds other plugins and unrelated top-level keys for the same
reason. Within the telemetry wiring the two key sets agree.

### Claude Code — `dev/.claude/settings.json`, under `env`

| Key | What the skill says it means | server-config value | Match |
|---|---|---|---|
| `CLAUDE_CODE_ENABLE_TELEMETRY` | Turns Claude Code's OpenTelemetry export on. | `"1"` | yes |
| `OTEL_LOGS_EXPORTER` | Sends logs, which carry the events. | `"otlp"` | yes |
| `OTEL_TRACES_EXPORTER` | Sends spans, which bound turns and carry call ids. | `"otlp"` | yes |
| `OTEL_METRICS_EXPORTER` | Sends no metrics; the receiver uses logs and traces. | `"none"` | yes |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | Uses OTLP/HTTP with JSON bodies, which the receiver reads. | `"http/json"` | yes |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Where every signal is posted; the receiver's base URL. | `"http://agent-stats:4318"` | yes |
| `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA` | Enables span tracing; without it `OTEL_TRACES_EXPORTER` sends nothing. | `"1"` | yes |
| `OTEL_LOGS_EXPORT_INTERVAL` | Batches logs for at most 5000 ms before sending. | `"5000"` | yes |
| `OTEL_TRACES_EXPORT_INTERVAL` | Batches spans for at most 5000 ms before sending. | `"5000"` | yes |
| `OTEL_METRICS_INCLUDE_SESSION_ID` | Includes `session.id` on metrics and events. | `"true"` | yes |
| `OTEL_METRICS_INCLUDE_REPOSITORY` | Includes the `vcs.*` repository attributes on metrics and events; the receiver names the repository by them. | `"true"` | yes |
| `OTEL_LOG_TOOL_DETAILS` | Includes Bash commands, MCP server and tool names, skill names and command names; the receiver reads tool names from this. | `"1"` | yes |

All 12 keys are present with the value and meaning the skill gives; the file has no
other telemetry key, so no key is absent and none is omitted.

### OpenCode — `dev/.config/opencode/opencode.jsonc`, the `plugins` entry

| Key | What the skill says it does | server-config value | Match |
|---|---|---|---|
| `package` | Pinned, not `@latest`, because the plugin sees all session content. | `"@devtheops/opencode-plugin-otel@2.1.0"` | yes |
| `options` | Holds the plugin options below. | object with the nine keys below | yes |
| `options.enabled` | Turns the plugin on. | `true` | yes |
| `options.endpoint` | The receiver's base URL. | `"http://agent-stats:4318"` | yes |
| `options.protocol` | `http/json` matches what the receiver reads. | `"http/json"` | yes |
| `options.combineReasoningTokens` | `false` reports reasoning tokens as their own type instead of folding them into output. | `false` | yes |
| `options.capturePromptInLogs` | Pinned `false`: an omitted capture option falls back to its `OPENCODE_*` environment variable, which could turn it on. | `false` | yes |
| `options.captureModelContext` | Pinned `false` for the same reason. | `false` | yes |
| `options.metricPrefix` | Sets the prefix of every metric name. | `"opencode."` | yes |
| `options.disabledTraces` | `["llm"]` drops only LLM spans; the session span bounds a turn and tool spans carry the call ids the receiver needs. | `["llm"]` | yes |
| `options.disabledMetrics` | Lists every metric suffix of plugin 2.1.0; the receiver uses logs and traces only. | `["session.count", "token.usage", "cost.usage", "commit.count", "tool.duration", "cache.count", "session.duration", "session.token.total", "session.cost.total", "model.usage", "retry.count", "message.count", "subtask.count"]` | yes |

The skill's entry and the server-config entry agree key for key; no option is absent
and no server-config option is omitted.

### Harness settings file

| Key | What the skill says it means | server-config value | Match |
|---|---|---|---|
| `endpoint` (`~/.config/agent-harness/telemetry.json`) | The receiver's base URL; adding it turns sending on and removing it turns it off, subject to the usable-endpoint rule of `contract.json`. | `dev/.config/agent-harness/telemetry.json` holds `{"endpoint": "http://agent-stats:4318"}` | yes |

The local `~/.config/agent-harness/telemetry.json` on this machine also holds
`{"endpoint": "http://agent-stats:4318"}`.

**Discrepancies: none.** Every key the skill names is present in server-config with
the same meaning and value, and server-config names no telemetry key the skill omits.

## Metric → skill section → `agent-stats` output

The commands below were run on the dev server on 2026-12-06 against
`raidenyn/agentic-development-skills`, all with exit status 0:

```bash
agent-stats report --repo raidenyn/agentic-development-skills --section versions --days 7
agent-stats report --repo raidenyn/agentic-development-skills --section verify --days 7
agent-stats check --repo raidenyn/agentic-development-skills
```

| Metric | Skill section | `agent-stats` command / section | Real output line (2026-12-06) |
|---|---|---|---|
| Any existing statistic by harness version | `references/metrics.md` § Any existing statistic by harness version; `SKILL.md` **Check it works** | `agent-stats report --section versions` (the `Versions` section: `tool versions`, `skill release`, `config hash`) | `== 6 Versions: raidenyn/agentic-development-skills (activity view: event repo; Claude: repo per session) ==` — e.g. `hook-runtime@0.8.0,hooked-rules@0.10.0,verify-gate@0.6.0        25     64   18995.6    26%   47%  21%          0%  16819.7      1281   196039770        98%   $66.72        100%         953        13` |
| Verify runs per turn and per branch | `references/metrics.md` § Verify runs per turn and per branch | `agent-stats report --section verify` | `Verify runs that ran the command, per instrumented turn: 1.51 (987 runs, 654 turns; a turn without a run counts as 0)`; branch table columns `branch  turns  runs  runs per turn  failed before first pass` |
| First-run pass rate | `references/metrics.md` § First-run pass rate | `agent-stats report --section verify` | `First-run pass rate (first task or turn-end run of a turn): 94.0% (202 of 215 turns); turns without a full run: 439` |
| Failed runs before the first pass | `references/metrics.md` § Failed runs before the first pass | `agent-stats report --section verify` (branch table `failed before first pass`, and `no pass yet:`) | `chore/run-project-conductor-board                   115     4           0.03                         0`; `no pass yet:` lists `chore/reconcile-close-issue-102            1` |
| Blocked turn ends | `references/metrics.md` § Blocked turn ends | `agent-stats report --section verify` | `blocked turn ends: 37; turn ends not blocked, limit reached: 0` |
| Verify time | `references/metrics.md` § Verify time | `agent-stats report --section verify` (trigger table) | `edit       642   1157.6       0.6                      0.01`; `task        51   2131.3       1.7                      0.01`; `turn-end   294   9602.9       0.9                      0.06` |
| Verify time by phase | `references/metrics.md` § Verify time by phase | `agent-stats report --section verify` (phase table, `runs without phases`) | `build       461    277.4                    51%`; `runs without phases: 322` |
| Share of sessions with versions | `references/metrics.md` § Any existing statistic by harness version (last paragraph); `SKILL.md` **Check it works** | `agent-stats check --repo <owner/name>` (the `Harness versions` block) | `claude              271  317    85%`; `opencode            155  155   100%` |

### Versions output (excerpt)

```
== 6 Versions: raidenyn/agentic-development-skills (activity view: event repo; Claude: repo per session) ==
tool versions                                             sessions  turns    wall s  model  tool  ask  permission   idle s  requests      tokens  cache hit     cost  cost known  tool calls  failures
hook-runtime@0.7.0,hooked-rules@0.7.0,verify-gate@0.5.0         77    172   39974.0    32%   35%   8%          0%  39982.7      3278   413286316        97%  $125.34         92%        2539        39
...
skill release  sessions  turns    wall s  model  tool  ask  permission   idle s  requests      tokens  cache hit     cost  cost known  tool calls  failures
1.1.1               341    530  119009.3    36%   44%   7%          0%  84494.5     11335  1296669042        96%  $347.33        100%        9158        88
...
config hash   sessions  turns    wall s  model  tool  ask  permission    idle s  requests      tokens  cache hit     cost  cost known  tool calls  failures
20685f9f7430       379    663  158707.5    34%   45%  10%          0%  137022.8     13891  1671029518        97%  $501.06         98%       10992       124
...
(none)             193    539  200979.4    17%   16%  29%          0%   83592.0     11039  1696716200        98%  $262.01        100%        5672        89
```

### Verify output (excerpt)

```
== 7 Verify runs (summary view: repo frozen at settlement; last 7 days) ==
Turns: instrumented 654, older 0, unknown 31. Runs not on a turn summary: late 0, unmatched 0, pending 0.
Verify runs that ran the command, per instrumented turn: 1.51 (987 runs, 654 turns; a turn without a run counts as 0)
First-run pass rate (first task or turn-end run of a turn): 94.0% (202 of 215 turns); turns without a full run: 439

branch                                            turns  runs  runs per turn  failed before first pass
chore/run-project-conductor-board                   115     4           0.03                         0
...
no pass yet:
branch                           failed runs
chore/reconcile-close-issue-102            1

blocked turn ends: 37; turn ends not blocked, limit reached: 0

trigger   runs  total s  median s  verify s per turn wall s
edit       642   1157.6       0.6                      0.01
task        51   2131.3       1.7                      0.01
turn-end   294   9602.9       0.9                      0.06

phase      runs  total s  runs with cached part
build       461    277.4                    51%
test        501  11453.1                    67%
lint        603    213.2                    42%
typecheck   341    246.2                    60%
other       468    148.0                    63%
runs without phases: 322
```

### Check output (Harness versions block)

```
== Harness versions ==
Share of root sessions with versions, in repos that sent a record, each from its own first record (plus older sessions with versions); not restricted by the version filters.
agent     with versions   of  share
claude              271  317    85%
opencode            155  155   100%
```

Note: `references/metrics.md` quotes figures captured earlier on the same day
(`instrumented 643`, `1.53 (987 runs, 643 turns)`, `turns without a full run: 428`).
The report is a moving 7-day window, so its counts advanced between that capture and
this run; the labels and definitions are unchanged. This is a data change, not a
wording discrepancy.
