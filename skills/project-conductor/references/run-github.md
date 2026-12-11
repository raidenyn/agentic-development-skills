# Run a wake: GitHub commands

The commands of one wake of the conductor, one section per step. Everything goes through the `gh` command line tool, `jq` and the T3 MCP tools. The commands below were checked against GitHub with `gh` 2.105. If a flag is missing in your version, check `gh <command> --help` before changing the approach.

A wake is a message to the conductor thread that ends with "Run one wake of the project-conductor skill for this board." The old sentence "Run one wake of the project-conductor skill for this repository." is accepted the same way, so threads started before the change keep reporting. The message may start with one `Trigger: webhook.` or `Trigger: timer.` line, or with one phase report line. The board is never taken from the wake message: it comes from the conductor thread's launch line, the first line of its first message (see [Identity](#identity)).

A wake has no served repository. The conductor serves one board, and the board's issues may belong to several repositories. Each item names its own repository, and every command for that item uses it.

Placeholders:

| Placeholder | Meaning |
|---|---|
| `<board URL>` | The board's URL, from the conductor thread's launch line: `https://github.com/users/<board owner>/projects/<n>` or `https://github.com/orgs/<board owner>/projects/<n>`. |
| `<board owner>`, `<n>` | The board's owner and number, from `<board URL>`. |
| `<root>` | `user` when `<board URL>` has `/users/`, `organization` when it has `/orgs/`. |
| `<agent>` | The agent's login, from Preflight. |
| `<conductor id>` | The conductor thread's own id, from Preflight. |
| `<project id>` | The board's node id, from Preflight. |
| `<repo>` | **This item's** repository as `owner/name`: its `content.repository.nameWithOwner` in `<work>/board.json`. Never the conductor's checkout. |
| `<owner>`, `<name>` | The two halves of `<repo>`. `<owner>` is the repository owner's login. |
| `<default>` | `<repo>`'s default branch, from `<work>/repos.json`. |
| `<project of repo>` | The T3 `projectId` for `<repo>`, from `<work>/repos.json`. |
| `<issue>` | The number of one issue on the board. An issue is named by `<repo>#<issue>`, never by its number alone: two repositories of the board may both have an issue 5. |
| `maxParallel`, `maxAttempts` | The numbers of `<work>/settings.json`, from the [settings block](#settings-block). |
| `<plan model>`, `<implement model>` | A `modelSelection` object `{instanceId, model, options}`, from Models. |
| `<work>` | A folder of this wake in the scratchpad, such as `<scratchpad>/wake`. Every saved file goes here. A file of one item is named with `<owner>-<name>-<issue>`, such as `claim-<owner>-<name>-<issue>.json`. |

Always pass `--repo <repo>` to `gh issue`, `gh pr` and `gh label`, with the item's own `<repo>`. Without it, `gh` resolves against the current checkout, which may be another repository, or none.

## Preflight

Read all of this before Repair, Settle, Advance, Stuck, Refresh and Start. Run the parts in this order: [Identity](#identity), [The board](#the-board) (its fields), the [Board](#board) read, the [Settings block](#settings-block) with the second half of the identity check, then [Repositories](#repositories). The [Ready filter](#ready-filter) runs last, on the board read and `<work>/repos.json`. Anchor: `#preflight`.

- **An identity failure** means the wake writes nothing at all: no Repair, no Settle, no Advance, no Stuck, no Refresh, no Start. The report names the fix.
- **A wake-wide gap** means Advance, Stuck, Refresh and Start write nothing in this wake, and the report names the gap and its owner step. The wake-wide gaps are: `gh` not logged in or without the `project` scope, a missing or misnamed board field or option, a failed board read, and any `gap` line of the [settings block](#settings-block).
- **A repository finding** of [Repositories](#repositories) (a repository that cannot be read, no push permission, no T3 project or several) is not wake-wide. It stops only the starts of that repository's items: they are reported, and the items of other repositories go on. Advance, Repair and Settle follow their own rules for them.
- **A failed `t3_project_list`** is a gap for Start only: no task can be launched without a project, so Start writes nothing in this wake. Advance needs no project and goes on.

Run every read anyway, so one report lists all gaps. Preflight writes nothing.

### Identity

The conductor is named by two things: the **launch line**, the first line of its thread's first message, `<c>project-conductor <board URL>`, where `<c>` is the host's command character, such as `/` or `$`, and the `conductor` key of the board readme's [settings block](#settings-block). The board comes from the launch line. The thread's title, `<board title> Conductor`, is a label for the owner, and a wrong title is a gap, not an identity failure. **This read happens on every wake, a repeat included. Never take the board from the wake message, from the thread's later messages, from the onboarding or from memory: call the T3 tools below now.** Anchor: `#identity`.

```bash
gh auth status                                   # logged in, and the token scopes include "project"
gh api user --jq .login                          # <agent>
```

Then read the conductor's own thread:

1. Call the T3 tool `t3_thread_configure` with no arguments. Its `threadId` is `<conductor id>`.
2. Call `t3_thread_read` with `threadId` `<conductor id>` and `limit` 1. Write its `thread.title` to `<work>/title.txt`, as is.
3. Call `t3_thread_read` with `threadId` `<conductor id>`, `view` `"messages"`, `afterPosition` -1, `limit` 1 and `maxCharsPerItem` 2000. The one item is the thread's first message, and the answer's `earlierPosition` is null. Write its `text` to `<work>/first.txt`, as is; join a `textTruncated` item as [Collect](#collect) does. No item is an identity failure.

Take the board from the launch line:

```bash
mkdir -p <work>
# "<root> <board owner> <n>"; no output: the first line is not a launch line
head -n 1 <work>/first.txt | tr -d '\r' \
  | sed -nE 's#^[^[:space:]](project-conductor:)?project-conductor[[:space:]]+https://github\.com/(users|orgs)/([^/ ]+)/projects/([0-9]+)/?([[:space:]].*)?$#\2 \3 \4#p' \
  | sed -e 's/^users /user /' -e 's/^orgs /organization /'
```

The first line must start with one command character, such as `/` in Claude Code or `$` in OpenCode, then `project-conductor` (or the plugin form `project-conductor:project-conductor`), then the board URL, which may be followed by a space and more text. `<board URL>` is `https://github.com/<users|orgs>/<board owner>/projects/<n>`, with an optional trailing slash.

Then compare the title with `<board title> Conductor`, where `<board title>` is the board's `title` from [The board](#the-board):

```bash
gh project view <n> --owner <board owner> --format json --jq '.title + " Conductor"'   # the expected title
```

| Result | Owner step |
|---|---|
| `gh auth status` fails, or lacks the `project` scope | Gap: "Log the agent account in to `gh` with the `project` scope (`gh auth refresh -s project`)." |
| a `t3_thread_configure` or `t3_thread_read` call fails | Identity failure: "The conductor could not read its own thread: <error>." |
| the `sed` prints nothing | Identity failure: "This thread's first message is not a launch line, `/project-conductor <board URL>` or the same with the host's command character. Archive this thread and delete its two triggers with `delete_scheduled_task`, then run the onboarding of the board in a new thread that starts with `/project-conductor <board URL>` (or the host's command character, such as `$project-conductor` in OpenCode). That onboarding creates new triggers, so every repository's webhook must be registered again with the new URL." Name the first line as read. Fill `<board URL>` from the title when it has the old form `project-conductor <board URL>`; otherwise leave the placeholder and say the board is unknown. A conductor onboarded before 2026-11-27 from a later message of its thread is such a case. |
| the title differs from `<board title> Conductor`, such as the old form `project-conductor <board URL>` or a board renamed since onboarding | Gap, and the wake goes on: "Rename this thread to `<board title> Conductor`, or run the onboarding again in it." |

An identity failure stops the wake here, except for the report. The other half of the check, the readme block's `conductor`, is in [Settings block](#settings-block).

### The board

Read the board's fields with their options, then check the names exactly, case included:

```bash
gh project view <n> --owner <board owner> --format json --jq .id      # <project id>
gh project field-list <n> --owner <board owner> --limit 100 --format json > <work>/fields.json
```

```bash
# any output line is a gap; no output: the board passes
jq -r '
  .fields as $f
  | ( [["Status","Ready"], ["Status","In progress"], ["Run phase","plan"], ["Run phase","implement"]][]
      | . as [$n, $o]
      | select(([$f[] | select(.name == $n) | .options[]?.name] | index($o)) == null)
      | "missing option \($n) / \($o)" ),
    ( ["Phase", "Attempt", "Run thread"][] | . as $n
      | select(([$f[].name] | index($n)) == null) | "missing field \($n)" )' <work>/fields.json
```

`index` compares strings exactly, so "ready", "Run Phase" and "In Progress" do not match. The check does not look at other options: a board with more options than these passes.

| Output line | Gap, owner step |
|---|---|
| `missing option Status / Ready` or `Status / In progress` | "Add the option `<name>` to the board's Status field, spelled exactly so." |
| `missing option Run phase / plan` or `/ implement` | "Add the option to the board's field `Run phase`, or run the onboarding procedure of project-conductor." |
| `missing field Phase` | "Add the single select field `Phase` to the board." |
| `missing field Attempt` or `Run thread` | "Add the field to the board, or run the onboarding procedure of project-conductor." |

When `gh project field-list` fails, the whole board is a gap: "Give the agent account access to the board, with the `project` token scope." A field that exists under another case is reported the same way, as a missing one.

### Settings block

The conductor's settings are one fenced `text` block after the line `<!-- project-conductor -->` in the board readme, as onboarding writes it. The [Board](#board) read saves the readme to `<work>/readme.json`. Anchor: `#settings-block`.

````markdown
<!-- project-conductor -->
```text
conductor: <conductor thread id>
maxParallel: 2
reviewRounds: 5
reconcileMinutes: 30
maxAttempts: 2
model.plan: claudeAgent/claude-opus-5-5#medium
model.review: opencode/openai/gpt-6.2-sol#medium
model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high
```
````

The parser splits the readme on `\n`, with one `\r` at each line's end removed. It finds the line that is the marker, trimmed. After it, it takes the first line that starts with ```` ``` ```` as the opening fence, and the next line that is ```` ``` ```` alone as the closing one. Every non-empty line between them, trimmed, is split at its first `: `: before it the key, after it the value. A line that ends in `:` has an empty value. Text before the marker and after the block is never read.

````bash
cat > <work>/settings.jq <<'EOF'
def strip: gsub("^\\s+|\\s+$"; "");
def defaults: {"maxParallel": 2, "reviewRounds": 5, "reconcileMinutes": 30, "maxAttempts": 2};
def known: ["conductor", "model.plan", "model.review", "model.implement"] + (defaults | keys_unsorted);
((.readme // "") | split("\n") | map(rtrimstr("\r"))) as $lines
| [range(0; $lines | length) | select($lines[.] | strip == "<!-- project-conductor -->")] as $marks
| (if ($marks | length) == 1 then $marks[0] else null end) as $m
| (if $m == null then null
   else first(range($m + 1; $lines | length) | select($lines[.] | strip | startswith("```"))) // null end) as $open
| (if $open == null then null
   else first(range($open + 1; $lines | length) | select($lines[.] | strip == "```")) // null end) as $close
| (if $close == null then []
   else $lines[$open + 1:$close] | map(strip | select(. != "") | (. + " ") as $l | ($l | index(": ")) as $i
     | if $i == null then {key: ., value: null} else {key: ($l[:$i] | strip), value: ($l[$i + 2:] | strip)} end) end) as $e
| def values($k): [$e[] | select(.key == $k) | .value];
  def one($k): values($k) | if length == 1 and .[0] != "" then .[0] else null end;
  def num($k): values($k)
    | if length == 0 then defaults[$k]
      elif length == 1 and (.[0] | test("^[1-9][0-9]*$"))
           and ($k != "reconcileMinutes" or (.[0] | tonumber) <= 1440) then .[0] | tonumber
      else null end;
  { settings: {conductor: one("conductor"),
               maxParallel: num("maxParallel"), reviewRounds: num("reviewRounds"),
               reconcileMinutes: num("reconcileMinutes"), maxAttempts: num("maxAttempts"),
               model: {plan: one("model.plan"), review: one("model.review"), implement: one("model.implement")}},
    gaps: [ (select(($marks | length) == 0) | "missing-marker"),
            (select(($marks | length) > 1) | "two-markers"),
            (select($m != null and $close == null) | "missing-block"),
            ($e[] | select(.key | IN(known[]) | not) | "unknown-key:\(.key)"),
            ($e | group_by(.key)[] | select(length > 1 and (.[0].key | IN(known[]))) | "repeated-key:\(.[0].key)"),
            ($e[] | select(.key | IN(defaults | keys_unsorted[])) | (.value // "") as $v
              | if ($v | test("^[1-9][0-9]*$") | not) then "not-a-positive-integer:\(.key)=\($v)"
                elif .key == "reconcileMinutes" and ($v | tonumber) > 1440 then "out-of-range:reconcileMinutes=\($v) (1 to 1440)"
                else empty end),
            (select($close != null and one("conductor") == null and (values("conductor") | length) < 2) | "missing-conductor") ] }
EOF
jq -f <work>/settings.jq <work>/readme.json > <work>/settings-parsed.json
jq .settings <work>/settings-parsed.json > <work>/settings.json
jq -r '.gaps[] | "gap \(.)"' <work>/settings-parsed.json            # any line is a gap; no output: the block passes
````

`<work>/settings.json` holds `{conductor, maxParallel, reviewRounds, reconcileMinutes, maxAttempts, model: {plan, review, implement}}`:

- **A missing number** takes its default: `maxParallel` 2, `reviewRounds` 5, `reconcileMinutes` 30, `maxAttempts` 2.
- **A repeated or invalid key** is `null`, never its default. A malformed block is never read as defaults.
- **A missing model line** is `null`. It is resolved, or reported, in [Models](#models), only for the role a step uses.
- **`conductor`** is written whenever it appears exactly once with a value, even when the block has other gaps, so that the identity check, Repair and Settle can run. With two markers no block is read, and `conductor` is `null`.

| Output line | Gap, owner step |
|---|---|
| `gap missing-marker` | "Add the line `<!-- project-conductor -->` and its settings block to the board readme: run the onboarding procedure of project-conductor." |
| `gap missing-block` | "Add a fenced `text` block after `<!-- project-conductor -->` in the board readme, opened with ```` ```text ```` and closed with ```` ``` ````." |
| `gap two-markers` | "The board readme holds `<!-- project-conductor -->` more than once: keep one marker and its block." |
| `gap unknown-key:<key>` | "Remove or correct the line `<key>` in the board readme block. The keys are `conductor`, `maxParallel`, `reviewRounds`, `reconcileMinutes`, `maxAttempts`, `model.plan`, `model.review` and `model.implement`." |
| `gap repeated-key:<key>` | "The board readme block holds `<key>` more than once: keep one line." |
| `gap not-a-positive-integer:<key>=<value>` | "Set `<key>` in the board readme block to a whole number of 1 or more." |
| `gap out-of-range:reconcileMinutes=<value> (1 to 1440)` | "Set `reconcileMinutes` in the board readme block to a whole number from 1 to 1440." |
| `gap missing-conductor` | "Add `conductor: <conductor id>` to the board readme block, or run the onboarding procedure of project-conductor in this thread." |

Every `gap` line is a settings gap: Advance, Stuck and Start write nothing in this wake.

**The second half of the identity check.** The block's `conductor` must equal this thread's own id:

```bash
jq -r --arg me <conductor id> 'if .conductor == $me then "identity ok" else "identity: conductor is \(.conductor // "missing")" end' <work>/settings.json
```

Any line other than `identity ok` is an identity failure: the wake writes nothing, and Repair and Settle do not run either, because another thread may own the board. When `conductor` names another thread, the report names that thread and gives the fix: correct the block to `conductor: <conductor id>`, or wake the thread it names instead. When it is missing, the report gives the owner step of `gap missing-conductor`, or of the block's own gap.

### Repositories

The board's items may belong to several repositories. For each repository of an issue on the board, read its default branch, the agent's permission and its T3 project, once per wake, into `<work>/repos.json`. Anchor: `#repositories`.

```bash
set -o pipefail
jq -r '[.[] | select(.content.__typename == "Issue") | .content.repository.nameWithOwner] | unique[]' \
  <work>/board.json > <work>/repos.txt
for r in $(cat <work>/repos.txt); do
  gh api "repos/$r" --jq '{default: .default_branch, admin: .permissions.admin, push: .permissions.push, owner: .owner.login}' \
    | jq -c --arg r "$r" '{repo: $r} + .' \
    || { echo "unreadable repository $r" >&2; jq -nc --arg r "$r" '{repo: $r, default: null, admin: null, push: null, owner: null}'; }
done | jq -s . > <work>/repos-gh.json
```

Then list every T3 project: call the T3 tool `t3_project_list` with `limit` 100, and again with `cursor` set to the answer's `nextCursor` while it is not null. Write each answer to `<work>/t3-projects-<k>.json`, with `<k>` 1, 2, …, as is. A failed call, on any page, is a gap for Start only: "The T3 projects could not be listed: <error>." Start writes nothing in this wake; Advance goes on. Then replace the saved pages with one empty list (`echo '{"projects": []}' > <work>/t3-projects-1.json`, after removing the other pages), so that a partial list is never matched and the filter still runs. Then build `<work>/repos.json`:

```bash
jq -s '[.[].projects[] | select(.deletedAt == null)]' <work>/t3-projects-*.json > <work>/t3-projects.json
jq -n --slurpfile gh <work>/repos-gh.json --slurpfile p <work>/t3-projects.json '
  [ $gh[0][] | .repo as $r | ("github.com/" + $r | ascii_downcase) as $k
    | [$p[0][] | select((.repositoryIdentity.canonicalKey // "" | ascii_downcase) == $k) | .id] as $ids
    | {key: $r, value: (del(.repo) + {projectId: (if ($ids | length) == 1 then $ids[0] else null end), projectIds: $ids})} ]
  | from_entries' > <work>/repos.json
```

`<work>/repos.json` is `{"<repo>": {default, admin, push, owner, projectId, projectIds}}`. `<project of repo>` is its `projectId`, and `<default>` its `default`.

- **The T3 project** of `<repo>` is the one whose `repositoryIdentity.canonicalKey` equals `github.com/<repo>`, compared after `ascii_downcase`, because GitHub names ignore case. A project with no `repositoryIdentity`, or a deleted one, never matches.
- **No such project:** `projectId` is `null` and `projectIds` is empty. The Ready filter prints `skip no-project:<repo>` for the repository's Ready items. Repair and Settle still cover them, because they need no checkout.
- **Several such projects:** `projectId` is `null`, and `projectIds` lists them. This is a gap for that repository only: the Ready filter prints `skip gap:projects:<repo>` for its Ready items.

These findings are per repository, never wake-wide: each stops only the starts of that repository's items, which are reported with the owner step below, while the items of other repositories go on.

| Result | Repository finding, owner step |
|---|---|
| `unreadable repository <repo>` | "Give the agent account read access to `<repo>`." Its items are not started: [Claim](#look-before-claiming) skips them before any write. |
| `push` is not `true` | "Give the agent account write access to `<repo>`." Its items are not started: Claim skips them before any write. |
| `projectIds` is empty | Not a gap of the wake. Report each `no-project:<repo>` item with: "Add a T3 project for a checkout of `<repo>`." |
| `projectIds` has more than one id | "`<repo>` has several T3 projects: <ids>. Keep one." Its Ready items print `skip gap:projects:<repo>`. |

The label `blocked` is not read here. It is created per repository, the first time a stop there needs it: see [The label `blocked`](#the-label-blocked).

## Models

Resolve a model line of the [settings block](#settings-block) into the `modelSelection` that `t3_thread_launch` and `t3_thread_configure` take. Resolve only the roles the step uses: plan for Start, implement for Advance, and for a restart that may launch a thread the role of its [resume phase](#resume-phase). Never resolve review in a wake. Anchor: `#models`.

The cell of a role is `.model.<role>` in `<work>/settings.json`: the value of the line `model.<role>` of the board readme block. It is `<providerInstanceId>/<model id>#<effort>`.

1. **Split.** Split the cell at the first `/` and at the last `#`: before the `/` `<providerInstanceId>`, between them `<model id>`, after the `#` `<effort>`. A model id may hold more `/`, and more `#`. `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` is instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, effort `high`. A cell with no `/`, no `#` after the `/`, or an empty part is a bare name: do not call the host. `Opus-5.5` is bare.

   ```bash
   # "<providerInstanceId><TAB><model id><TAB><effort>", or "missing" or "bare <cell>"
   jq -r --arg role plan '.model[$role] as $c
     | if $c == null then "missing"
       else ($c | index("/")) as $s | ($c | rindex("#")) as $h
       | if $s == null or $h == null or $h < $s then "bare \($c)"
         else [$c[:$s], $c[$s + 1:$h], $c[$h + 1:]]
         | if any(.[]; . == "") then "bare \($c)" else join("\t") end end end' <work>/settings.json
   ```

2. **Search.** Call the T3 tool `orchestrator_capabilities` with `search` set to `<model id>`. Without `search`, every provider lists no models. The search is a substring search: the answer for `gpt-6.2-sol` also holds `gpt-6.2-sol-fast`.
3. **Match exactly.** In the answer, take the provider whose `providerInstanceId` equals the cell's, and in its `models` the one whose `id` equals `<model id>`, character for character. A label is never compared. No such provider, or no such model: no match.
4. **Pick the effort option.** Of the model's `options`, take the one option whose `values` include `<effort>`. The id of that option differs by provider: `effort` (Claude), `variant` (OpenCode), `thought_level` (Antigravity). Take the id from the answer, never from this list. Options with boolean values, such as `fastMode`, never include an effort string. No option includes it, or more than one does: unsupported effort.
5. **Build.** The result is:

   ```json
   {"instanceId": "<providerInstanceId>", "model": "<model id>", "options": {"<option id>": "<effort>"}}
   ```

   Nothing else is put in `options`.

   `t3_thread_launch` and `t3_thread_configure` both take `options` as an object keyed by option id and reject the array form (`modelSelection.options: Expected object`). A `t3_thread_configure` read lists `options` as an array of `{id, value}` entries, which the switch read-back accepts along with the object form (see [Act](#5-act), step 2).

The three model lines of the scratch board resolve like this:

| Cell | `modelSelection` |
|---|---|
| `claudeAgent/claude-opus-5-5#medium` | `{"instanceId": "claudeAgent", "model": "claude-opus-5-5", "options": {"effort": "medium"}}` |
| `opencode/openai/gpt-6.2-sol#medium` | `{"instanceId": "opencode", "model": "openai/gpt-6.2-sol", "options": {"variant": "medium"}}` |
| `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` | `{"instanceId": "opencode", "model": "ollama-cloud/deepseek-v4.1-flash:1017", "options": {"variant": "high"}}` |

The model `ollama-cloud/deepseek-v4.1-flash:1017` offers `variant` with `low`, `high` and `max`, so the effort `xhigh` would be an unsupported effort.

When a step is not taken, the report has one line for it, with the role and the cell as written in the block. A model is never substituted: no other model of the provider, no model of the conductor's own thread, no other effort.

| Case | Report line, owner step |
|---|---|
| missing | "The `model.<role>` line of the board readme block is missing: add `model.<role>: <providerInstanceId>/<model id>#<effort>`." |
| bare name | "The `model.<role>` line of the board readme block, `<cell>`, is not provider-qualified: write it as `<providerInstanceId>/<model id>#<effort>`." |
| no match | "The `model.<role>` line of the board readme block, `<cell>`, names a model that instance `<providerInstanceId>` does not offer: change it to a model the host lists." |
| unsupported effort | "The `model.<role>` line of the board readme block, `<cell>`, asks for the effort `<effort>`; the model offers `<values of its options>`: change the effort." |

A role that is not resolved stops its step: a plan model gap stops Start, an implement model gap stops Advance. The other step goes on. A model gap is not a settings gap: it stops only its step.

## Board

Read every page of the board once, before the steps. The read gives the board readme to the [Settings block](#settings-block) and the repositories to [Repositories](#repositories). Then run the [Ready filter](#ready-filter) on it once, before Advance: the [Judge](#judge) script reads `<work>/filter.txt` and `<work>/board.json`. Every later step judges this read; Claim reads one issue again just before its first write. Anchor: `#board`.

Save the shared fragments. The Claim re-read uses the same ones, so both reads return an item in the same shape:

```bash
cat > <work>/fragments.graphql <<'EOF'
fragment Value on ProjectV2ItemFieldValue {
  ... on ProjectV2ItemFieldSingleSelectValue { name }
  ... on ProjectV2ItemFieldTextValue { text }
  ... on ProjectV2ItemFieldNumberValue { number }
}
fragment RunFields on ProjectV2Item {
  id type isArchived
  status: fieldValueByName(name: "Status") { ...Value }
  phase: fieldValueByName(name: "Phase") { ...Value }
  runPhase: fieldValueByName(name: "Run phase") { ...Value }
  attempt: fieldValueByName(name: "Attempt") { ...Value }
  runThread: fieldValueByName(name: "Run thread") { ...Value }
}
fragment IssueFacts on Issue {
  number title state closedAt body
  repository { nameWithOwner owner { login } }
  milestone { number state }
  author { login }
  assignees(first: 10) { totalCount nodes { login } }
  labels(first: 20) { totalCount nodes { name } }
  blockedBy(first: 50) { totalCount nodes { number state stateReason } }
  linkedBranches(first: 10) { totalCount nodes { ref { name } } }
  closedByPullRequestsReferences(first: 10, includeClosedPrs: true) {
    totalCount nodes { number isCrossRepository headRefName headRepository { nameWithOwner } authorAssociation author { login } mergedAt } }
  userContentEdits(first: 100) { totalCount nodes { editor { login } deletedAt } }
}
EOF
```

Save the board query. Replace `<root>` with `user` when `<board URL>` has `/users/`, and with `organization` when it has `/orgs/`, as [Identity](#identity) prints it. The alias `owner` keeps the path of the answer the same for both:

```bash
cat > <work>/board.graphql <<'EOF'
query($login: String!, $number: Int!, $cursor: String) {
  owner: <root>(login: $login) { projectV2(number: $number) {
    readme
    items(first: 50, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { ...RunFields
        content { __typename
          ... on Issue { ...IssueFacts }
          ... on PullRequest { number repository { nameWithOwner } } } }
    } } }
}
EOF
```

Read page by page while `hasNextPage` is true, then join the pages into `<work>/board.json`, an array of items. The readme of the first page goes to `<work>/readme.json`:

```bash
set -o pipefail
: > <work>/board.jsonl; : > <work>/readme.json; cursor=""; ok=1
while :; do
  gh api graphql -f query="$(cat <work>/board.graphql <work>/fragments.graphql)" \
    -f login=<board owner> -F number=<n> ${cursor:+-f cursor="$cursor"} > <work>/page.json \
    && jq -e '.errors == null and .data.owner.projectV2 != null' <work>/page.json > /dev/null \
    || { ok=0; cat <work>/page.json; break; }
  [ -s <work>/readme.json ] || jq '{readme: .data.owner.projectV2.readme}' <work>/page.json > <work>/readme.json
  jq -c '.data.owner.projectV2.items.nodes[]' <work>/page.json >> <work>/board.jsonl
  cursor=$(jq -r '.data.owner.projectV2.items.pageInfo | if .hasNextPage then .endCursor else "" end' <work>/page.json)
  [ -n "$cursor" ] || break
done
[ "$ok" = 1 ] && jq -s . <work>/board.jsonl > <work>/board.json && echo "board read"
```

No `board read` line: the read failed. Advance, Stuck and Start write nothing in this wake, and the report names the error as a gap. A partial board is never judged. Without the readme there is no `conductor` either, so the identity check fails and the wake writes nothing.

Each item holds its `id` (the item id that `gh project item-edit --id` takes), its `type`, `isArchived` (true for an item archived on the board; a missing value counts as false), the five field values (`status`, `phase`, `runPhase`, `attempt`, `runThread`; `null` when unset) and its `content`. An issue's `content.repository.nameWithOwner` is its `<repo>`, and `content.repository.owner.login` its `<owner>`. A draft item has `content.__typename` `DraftIssue` and no number. Every nested list has `totalCount` beside its `nodes`, so a list longer than its page is seen.

Blockers are read with their `stateReason`, but the reason is not used: a blocker closed as not planned counts as closed, like one closed as completed.

## Ready filter

The filter prints one line per board item: `<repo>#<issue> start` or `<repo>#<issue> skip <reason>`, such as `a/x#5 start`. An item is always named with its repository, because two repositories of the board may both have an issue 5. An item without a repository and number (a draft item) prints its item id in place of `<repo>#<issue>`. Anchor: `#ready-filter`.

It decides **Ready** first, from exactly three conditions: the item is a task in the monitored project, it has no open blocker, and its Status is "Ready". Only on a Ready item does it check the item's repository in `<work>/repos.json` (`no-project`, `gap:projects`) and then apply the start guards, in this order: overflow, taken, trust. Nothing else decides readiness. The filter never reads the label `blocked`, a blocker's close reason or the "Ready to start when" text; that text is read only to word the reason `waiting-for-ready`, on an item that is not Ready anyway.

```bash
cat > <work>/filter.jq <<'EOF'
def val: if . == null then null else .name // .text // .number end;
def set: val | . != null and tostring != "";
def firstline: (.body // "") | (split("\n")[0] // "") | rtrimstr("\r");
def condition:
  [(.body // "") | match("\\*\\*Ready to start when:\\*\\*([^\\n]*(?:\\n(?!\\n)[^\\n]*)*)")]
  | if length == 0 then false
    else .[0].captures[0].string | gsub("^\\s+|\\s+$"; "") | ascii_downcase | sub("[.\\s]+$"; "")
         | . != "" and . != "no conditions" and . != "none" end;
def not_ready:
  .content as $c
  | if .isArchived == true then "not-task"
    elif $c == null or $c.__typename != "Issue" then "not-task"
    elif $c.state != "OPEN" then "closed"
    elif ($c | firstline | (test("^<!-- task: [a-z0-9-]+/[a-z0-9-]+/[0-9]+ -->$") or test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) | not) then "not-task"
    elif (.phase | val) == "Outline" then "outline"
    elif any($c.blockedBy.nodes[]; .state == "OPEN") then "blocker-open"
    elif (.status | val) == "Ready" then null
    elif (.status | val) == "Backlog" and ($c | condition) then "waiting-for-ready"
    else "not-ready" end;
def project:
  .content.repository.nameWithOwner as $r | ($repos[0][$r].projectIds // []) as $ids
  | if ($ids | length) == 0 then "no-project:\($r)" elif ($ids | length) > 1 then "gap:projects:\($r)" else null end;
def overflow:
  .content as $c
  | [ "assignees", "labels", "blockedBy", "linkedBranches", "closedByPullRequestsReferences"
      | select($c[.].totalCount > ($c[.].nodes | length)) ];
def taken:
  [ (select(.content.assignees.totalCount > 0) | "assignee"),
    (select(.runThread | set) | "run-thread"),
    (select(.attempt | set) | "attempt"),
    (select(.runPhase | set) | "run-phase"),
    (select(.content.linkedBranches.totalCount > 0) | "branch"),
    (select(any(.content.closedByPullRequestsReferences.nodes[];
                .isCrossRepository == false
                or (.authorAssociation | IN("OWNER", "MEMBER", "COLLABORATOR")))) | "pr") ];
def trusted($agent):
  .content.repository.owner.login as $owner
  | .content | ([.author.login] + [.userContentEdits.nodes[].editor.login]) as $logins
  | .userContentEdits.totalCount == (.userContentEdits.nodes | length)
    and all(.userContentEdits.nodes[]; .deletedAt == null)
    and all($logins[]; . != null and (. == $agent or . == $owner));
.[] | (if .content.repository.nameWithOwner != null and .content.number != null
         then "\(.content.repository.nameWithOwner)#\(.content.number)" else .id end) + " " + (
  if not_ready != null then "skip \(not_ready)"
  elif project != null then "skip \(project)"
  elif (overflow | length) > 0 then "skip overflow:\(overflow | join(","))"
  elif (taken | length) > 0 then "skip taken:\(taken | join(","))"
  elif trusted($agent) | not then "skip untrusted"
  else "start" end)
EOF
rm -rf <work>/filter.tmp <work>/filter.txt || exit 1
jq -r --arg agent <agent> --slurpfile repos <work>/repos.json -f <work>/filter.jq <work>/board.json > <work>/filter.tmp \
  && mv <work>/filter.tmp <work>/filter.txt
```

The filter publishes its result only on success: it removes any older `<work>/filter.txt`, a directory included, writes `<work>/filter.tmp`, and moves that onto `<work>/filter.txt` only when `jq` succeeds. A cleanup that cannot remove the old path, or a failed run, fails the fence without publishing a new result, so the steps that read the file know the filter did not finish, and a path that cannot be removed stays as it was; it is a gap, reported as a failed board read is.

- **Task key.** The first line is the body up to the first `\n`, with one `\r` at its end removed, matched whole, as in [onboarding, Markers](onboarding-github.md#markers). A malformed key line is `not-task`, like a missing one.
- **Start condition.** `condition` is the `hasStartCondition` pattern of `scripts/project-ready.mts`: a `**Ready to start when:**` paragraph whose text, trimmed, lower-cased and without trailing dots, is not empty, `no conditions` or `none`.
- **Overflow.** A nested list whose `totalCount` is larger than its `nodes` holds facts the read did not return, so the item is not started. Its reason lists the lists, such as `overflow:blockedBy`. An edit history longer than its page is `untrusted` instead, by the trust rule.
- **Taken by a pull request.** A closing pull request makes the item taken when `isCrossRepository` is false, or its `authorAssociation` is `OWNER`, `MEMBER` or `COLLABORATOR`. A fork pull request by anyone else is ignored. A thread titled with the launch key also makes an item taken; the filter cannot see threads, so [Claim](#claim) checks it.
- **Repository.** The filter reads `<work>/repos.json` of [Repositories](#repositories). A Ready item whose repository has no T3 project is `no-project:<repo>`; one whose repository has several is `gap:projects:<repo>`. Both are printed even when no slot is free, so the report names them. A repository missing from `repos.json` counts as one with no project.
- **Trust** is the rule of [onboarding, Trust](onboarding-github.md#trust): the author and every editor of the body are `<agent>` or `<owner>`, the owner of **that issue's** repository (`content.repository.owner.login`), and the edit history is complete, with no deleted edit and no editor that cannot be identified. The board read gives `totalCount` in place of `hasNextPage`: a history with more edits than it returned is untrusted.

Reasons, and what the report says for each:

| Reason | Report |
|---|---|
| `not-task` | Not a task: an item archived on the board (`isArchived` true; say "archived"), a pull request, a draft item, or an issue without a task key or plan marker. Not handled. |
| `outline` | Phase Outline: an outline is never started. |
| `closed` | The issue is closed. |
| `blocker-open` | Blocked by the open issues the details command below names. |
| `not-ready` | Status is not "Ready". |
| `waiting-for-ready` | In Backlog with a "Ready to start when" condition: waiting for a person to set Ready. |
| `no-project:<repo>` | Ready, but `<repo>` has no T3 project. Not started: "Add a T3 project for a checkout of `<repo>`." |
| `gap:projects:<repo>` | Ready, but `<repo>` has several T3 projects; name their ids from `<work>/repos.json`. Not started until one is kept. |
| `overflow:<list>` | Ready, but these lists have more entries than the read returned. Not started. |
| `taken:<what>` | Ready, but taken: `assignee`, `run-thread`, `attempt`, `run-phase`, `branch` or `pr`, or `thread` from [Claim](#claim). Name them with the details command, or the thread id. |
| `untrusted` | Ready, but untrusted. Name the reason with the wording of [onboarding, Trust](onboarding-github.md#trust), from the author and editors the details command prints. |

The details of one item, for the report:

```bash
jq -r --arg r <repo> --argjson n <issue> '.[] | select(.content.repository.nameWithOwner == $r and .content.number == $n) | .content
  | "open blockers: \([.blockedBy.nodes[] | select(.state == "OPEN") | "#\(.number)"] | join(" "))",
    "assignees: \([.assignees.nodes[].login] | join(" "))",
    "branches: \([.linkedBranches.nodes[].ref.name] | join(" "))",
    "pull requests: \([.closedByPullRequestsReferences.nodes[] | "#\(.number) \(.author.login // "?") \(.authorAssociation) cross=\(.isCrossRepository)"] | join(", "))",
    "author: \(.author.login // "unknown"); editors: \([.userContentEdits.nodes[] | (.editor.login // "unknown") + (if .deletedAt then " (deleted)" else "" end)] | join(" ")); edits \(.userContentEdits.totalCount)"' <work>/board.json
```

A Ready task whose only blocker was closed as not planned prints `start`, when nothing else stops it. On the scratch board (project 5 of `raidenyn-shadow`), `raidenyn-shadow/task-run-scratch#17` is such a task.

The fixtures in `openspec/changes/conductor-owns-the-board/evidence/fixtures/` pin the per-repository keys: on `board-two-repos.json` with `repos-two.json`, the filter prints exactly `a/x#5 start` and `b/y#5 skip not-ready`.

## Repair

Repair finds claims that a wake left half-made, and finishes or undoes them. It runs first, in every wake that passes the identity check of [Preflight](#preflight), also when the [settings block](#settings-block) or a board field has a gap: Repair's other items need no setting, but a dead item needs the settings block and is only reported when the block has a gap. It needs the board read whole, so a failed board read skips it. It starts by emptying the three lists that [Advance](#reports) and [Slots](#slots) read by item, `<work>/dead.txt`, `<work>/restarted.txt` and `<work>/stopped.txt`, one `<repo>#<issue>` per line: `: > <work>/dead.txt; : > <work>/restarted.txt; : > <work>/stopped.txt`. Anchor: `#repair`.

Every line of Repair goes to `<work>/repair.tsv`, one per item, as `<repo>#<issue>\t<action>\t<detail>`. `<f>` is `<owner>-<name>-<issue>`. Every write that succeeds also runs `touch <work>/wrote`. Save the re-read query and `reread` of [Look before claiming](#look-before-claiming) first: Repair uses them too.

### Repair scope

Repair covers each open board issue that is not archived on the board, whose whole first line is a task key or a plan marker, and that is assigned to `<agent>` or has a non-empty "Run thread". An issue with neither a task key nor a plan marker is never touched. An issue labelled `blocked` is not repaired, but it is listed:

```bash
cat > <work>/repair-scope.jq <<'EOF'
def firstline: (.body // "") | (split("\n")[0] // "") | rtrimstr("\r");
.[] | select(.isArchived != true and .content.__typename == "Issue" and .content.state == "OPEN")
| select(.content | firstline | (test("^<!-- task: [a-z0-9-]+/[a-z0-9-]+/[0-9]+ -->$") or test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")))
| (any(.content.assignees.nodes[]; .login == $agent)) as $mine
| ((.runThread.text // "") != "") as $run
| select($mine or $run or .content.assignees.totalCount > (.content.assignees.nodes | length))
| "\(.content.repository.nameWithOwner)#\(.content.number) " + (
    if .content.labels.totalCount > (.content.labels.nodes | length) then "skip overflow:labels"
    elif any(.content.labels.nodes[]; (.name | ascii_downcase) == "blocked") then "skip blocked"
    elif ($mine or $run) | not then "skip overflow:assignees"
    else "repair" end)
EOF
jq -r --arg agent <agent> -f <work>/repair-scope.jq <work>/board.json > <work>/repair-scope.txt
```

Only the `repair` lines are repaired. A `skip blocked` item gets no record, no release and no stop: write `<repo>#<issue>\tskip\tblocked, waiting for the owner` to `repair.tsv`. A `skip overflow:<list>` item is unknown: its labels or assignees have more entries than the read returned, so it is skipped and reported.

The fixture `openspec/changes/conductor-owns-the-board/evidence/fixtures/board-repair.json` holds four items. With `--arg agent raidenyn-shadow`, the scope prints exactly `a/x#1 repair`, `a/x#3 skip blocked` and `a/x#4 repair`: `a/x#1` is keyed and assigned, `a/x#2` is assigned without a key, `a/x#3` is keyed, assigned and `blocked`, and `a/x#4` is keyed with a "Run thread" and no assignee.

### The facts of one item

```bash
jq -r --arg r <repo> --argjson n <issue> '.[] | select(.content.repository.nameWithOwner == $r and .content.number == $n)
  | "item=\(.id) run-thread=\(.runThread.text // "") attempt=\(.attempt.number | if . == null then "" else floor end) status=\(.status.name // "")",
    "launch-key=\($r)#\($n) attempt \(.attempt.number // 1 | floor)",
    "branches=\(.content.linkedBranches.totalCount) \([.content.linkedBranches.nodes[].ref.name] | join(" "))",
    "pull-requests=\([.content.closedByPullRequestsReferences.nodes[] | select(.isCrossRepository == false) | "#\(.number)"] | join(" "))"' <work>/board.json
```

The launch key is `<repo>#<issue> attempt <Attempt, or 1 when empty>`, as the second line prints it.

### Decide

Take the first row that applies. The thread lookups:

- **"Run thread" set.** Call `t3_thread_read` with `threadId` the "Run thread" and `limit` 1. Only the error code `thread_not_found` means the thread is missing. Any other error is unknown. On an answer, read `thread.archived` and `thread.title`.
- **"Run thread" empty.** Call `t3_thread_search` with `query` the launch key, `projectId` `<project of repo>` and `limit` 50. An error is unknown. An answer with 50 `matches` is unknown too, because more may exist. The exact matches are the `matches[]` whose `title` equals the launch key, character for character.

When "Run thread" is set, save the answer of `t3_thread_read` as `<work>/run-thread-<f>.json`, or, for an error, `{"error": "<code>"}`, and one fence decides rows 2, 3 and 4 to 6a, reading the item's `linkedBranches` from `<work>/board.json`:

```bash
jq -r --arg id '<run thread>' --arg key '<launch key>' --arg repo '<repo>' --argjson issue <issue> \
  --slurpfile board <work>/board.json '
  ([$board[0][] | select(.content.repository.nameWithOwner == $repo and .content.number == $issue)][0]
    // {content: {linkedBranches: {totalCount: 0, nodes: []}}}) as $item
  | $item.content.linkedBranches as $b
  | if $b.totalCount > ($b.nodes | length) then "unknown linked branches overflow"
  elif $b.totalCount > 1 then "stopped several linked branches: \([ $b.nodes[].ref.name ] | join(" "))"
  elif .error == "thread_not_found" then "dead Run thread \($id) is missing"
  elif .error != null then "unknown \(.error)"
  elif .thread.title != $key then "stopped Run thread \($id) is titled \(.thread.title), not \($key)"
  elif .thread.archived then "dead Run thread \($id) is archived"
  else "ok" end' <work>/run-thread-<f>.json
```

`ok` needs nothing. A `dead` item, from this fence or from row 10 or 12, is appended to `<work>/dead.txt` before the gate, then goes through [Automatic restart](#automatic-restart) with its why, the reason `dead` and Step `Repair`; its action is `restarted` when the gate starts it. A `stopped` line of this fence is [Stop without a report](#stop-without-a-report), with its `<title>` normalized as that section says, and an `unknown` line is `unknown`, with the error.

**A set thread is decided first.** When "Run thread" is set, run the fence and decide its liveness before the repository gate of row 1. The fence applies rows 2 and 3 first, so a linked-branch overflow is `unknown` and several linked branches are `stopped` before any dead classification: incomplete branch data never triggers a `blocked` stop. Only then is a `dead` verdict appended to `<work>/dead.txt` and handed to [Automatic restart](#automatic-restart) whatever the repository facts, so Advance still answers its reports "its thread is gone"; the gate's own repository row then makes that restart `report-only`. A `stopped` or `unknown` verdict from a repository without a project or with several is still only reported, never written, so a set thread is never searched without a `projectId`. Only an `ok` verdict meets row 1, and only an empty "Run thread" reaches rows 7 to 12.

| # | Found | Action in `repair.tsv` |
|---|---|---|
| 1 | after the set-thread liveness verdict, `<project of repo>` is `null`: the repository has no T3 project, or several | `report-only`, "no T3 project for `<repo>`" or "several T3 projects for `<repo>`: <ids>". Never searched without a `projectId`, never released, never stopped. When `t3_project_list` failed, the detail is "the T3 projects could not be listed". A repository whose `default` is `null` (it cannot be read) is `report-only` too |
| 2 | linked branches overflow their page, whatever "Run thread" holds | `unknown`, "linked branches overflow" |
| 3 | more than one linked branch, whatever "Run thread" holds | `stopped`, reason "several linked branches: <names>" |
| 4 | "Run thread" set; the read fails with another error than `thread_not_found` | `unknown`, with the error |
| 5 | "Run thread" set; the thread exists, `archived` is false, and its title is the launch key | `ok`: nothing is written. A live thread whose branch has no commit yet is left alone |
| 6 | "Run thread" set; `thread_not_found`, or archived with the launch key as its title | `dead`, why "Run thread <id> is missing" or "Run thread <id> is archived": [Automatic restart](#automatic-restart), with the reason `dead` and Step `Repair`. Its action is `restarted` when the gate starts it |
| 6a | "Run thread" set; another title, archived or not | `stopped`: [Stop without a report](#stop-without-a-report), reason "Run thread <id> is titled <title>, not <launch key>" |
| 7 | "Run thread" empty; the search fails or returns 50 matches | `unknown`, with the error or "50 matches" |
| 8 | "Run thread" empty; more than one exact match | `stopped`, reason "several threads have the launch key <launch key>: <ids>" |
| 9 | "Run thread" empty; one exact match | `recorded`: [Record the thread](#record-the-thread) |
| 10 | "Run thread" empty; no exact match; no linked branch, and a closing pull request that is not cross-repository | `dead`, why "work without a thread": [Automatic restart](#automatic-restart) |
| 11 | "Run thread" empty; no exact match; no linked branch and no such pull request | `released`: [Release](#release), without its first write |
| 12 | "Run thread" empty; no exact match; one linked branch | run the two [branch checks](#release). Both print `0`: `released`. Either prints more: `dead`, why "work without a thread": [Automatic restart](#automatic-restart). Either fails: `unknown`, with the error |

"No match" can still be wrong, because the search is not exhaustive. A release is safe anyway: Start launches with `clientRequestId` set to the launch key, which returns the existing thread instead of a second one, and the launch's read-back then records it.

**Look before the first write.** Before the first write of a `recorded`, `released`, `stopped` or `dead` item, read it again with `reread <owner> <name> <issue> <work>/repair-<owner>-<name>-<issue>.json`. The scope must still print `repair` for it, and these facts must equal the board read: "Run thread", "Attempt", "Run phase", Status, the assignees and the linked branches:

```bash
facts='map({runThread, attempt, runPhase, status, a: [.content.assignees.nodes[].login], b: [.content.linkedBranches.nodes[].ref.name]})'
diff <(jq -S --arg r <repo> --argjson n <issue> "[.[] | select(.content.repository.nameWithOwner == \$r and .content.number == \$n)] | $facts" <work>/board.json) \
     <(jq -S "$facts" <work>/repair-<owner>-<name>-<issue>.json)                    # must print nothing
jq -r --arg agent <agent> -f <work>/repair-scope.jq <work>/repair-<owner>-<name>-<issue>.json   # must print "<repo>#<issue> repair"
```

A failed read, a difference, or another line: `unknown`, "changed during the wake". Nothing is written.

A failed write or read-back stops that item, never the wake: write `failed` with the writes that completed and the one that failed, and go on with the next item. The writes that completed stay, and the next wake's Repair continues from them.

### Record the thread

Write the one exact match's `threadId` into "Run thread", with the field id of [Writes](#writes):

```bash
gh project item-edit --id <item id> --project-id <project id> --field-id <run thread field> --text <threadId>
```

Read back with `reread` and the state print of [Writes](#writes): `run-thread=<threadId>`. No thread is launched.

### Release

A release undoes a claim that has no thread. Anchor: `#release`.

**The branch checks** come first, for the one linked branch `<branch>`. Both must print `0`:

```bash
gh api repos/<repo>/compare/<default>...<branch> --jq .ahead_by                  # commits beyond its base
gh api "repos/<repo>/pulls?state=all&head=<owner>:<branch>" --jq length          # pull requests from it
```

Then make the six writes in this order. Read each one back before the next; the read-back runs `reread <owner> <name> <issue> <work>/after-<owner>-<name>-<issue>.json` and the state print of [Writes](#writes). A write whose field already holds its target is skipped, so a release that a wake left part-way is finished by the next one. The ids come from `<work>/fields.json`, as in [Writes](#writes), and `<ready>` is:

```bash
jq -r '.fields[] | select(.name == "Status") | .options[] | select(.name == "Ready") | .id' <work>/fields.json   # <ready>
```

1. Delete the empty branch, which drops its link. Only after both branch checks printed `0`, and only when the item has a linked branch. Read back: `gh api repos/<repo>/git/ref/heads/<branch>` fails with `HTTP 404`, and `branches=` no longer holds `<branch>`.

   ```bash
   gh api -X DELETE repos/<repo>/git/refs/heads/<branch>
   ```

2. Clear "Run phase". Read back: `run-phase=null`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <run phase field> --clear
   ```

3. Clear "Attempt". Read back: `attempt=null`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <attempt field> --clear
   ```

4. Status "Ready", only when it is "In progress". Read back: `status=Ready`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <status field> --single-select-option-id <ready>
   ```

5. Clear "Run thread". Read back: `run-thread=null`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <run thread field> --clear
   ```

6. Remove the agent from the assignees, last. Read back: `assignees=` no longer holds `<agent>`.

   ```bash
   gh issue edit <issue> --repo <repo> --remove-assignee <agent>
   ```

A wake that dies part-way leaves the agent assigned, so the issue stays in the scope, and the next wake's Repair finishes the release. A released item that is Ready is judged by Start in the same wake, on the [board read again](#read-again).

When the board has a gap of [The board](#the-board), such as a missing Status option "Ready" or a missing run field, a write that needs it is not made: the item is `failed`, with that gap.

## Settle

Settle finds a task whose pull request has merged, and settles its thread. It runs after Repair, under the same identity check, also when the settings block or a board field has a gap. A failed board read skips it, as it skips Repair. Anchor: `#settle`.

Every line of Settle goes to `<work>/settle.tsv`, one per item, as `<repo>#<issue>\t<action>\t<detail>`. Every write that succeeds also runs `touch <work>/wrote`.

### Settle scope

Settle covers each board issue with a non-empty "Run thread" that is open, or that was closed in the last 7 days:

```bash
jq -r '(now - 7 * 86400) as $since
  | .[] | select(.content.__typename == "Issue" and ((.runThread.text // "") != ""))
  | select(.content.state == "OPEN"
           or (.content.closedAt != null and (.content.closedAt | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) >= $since))
  | "\(.content.repository.nameWithOwner) \(.content.number) \(.runThread.text)"' <work>/board.json > <work>/settle-scope.txt
```

### Per item

Take the items one at a time. `<run thread>` is the third column.

1. **The thread.** Call `t3_thread_read` with `threadId` `<run thread>` and `limit` 1. An error is `unknown`, with the error; `thread_not_found` is `skip`, "Run thread <id> is missing" (Repair handles an open item for it). `<branch>` is `thread.branch`, and `<settled>` is `thread.settled`. An empty or missing `branch` is `skip`, "the thread has no branch": the API ignores an empty `head` filter, so it would return every pull request.
2. **The merged pull request.** Look on GitHub, by the branch:

   ```bash
   f=<owner>-<name>-<issue>
   gh api "repos/<repo>/pulls?state=closed&head=<owner>:<branch>" --jq '[.[] | select(.merged_at != null and .head.repo.full_name == "<repo>" and .head.ref == "<branch>")]' \
     > <work>/merged-$f.json; echo "exit $?"
   ```

   Then look at the thread's `pullRequests`: for each entry that names a pull request of `<repo>`, read it with `gh api repos/<repo>/pulls/<number> --jq '[.] | map(select(.merged_at != null and .head.repo.full_name == "<repo>" and .head.ref == "<branch>"))'`, and add the answer to the same file (`jq -s add`). An exit other than 0, on any lookup, is `unknown`, "the pull requests could not be read": skip the item, never read it as none. Keep only the pull requests whose author is the agent or has the association `OWNER`, `MEMBER` or `COLLABORATOR`:

   ```bash
   jq -r --arg agent <agent> '[.[] | select(.user.login == $agent or (.author_association | IN("OWNER", "MEMBER", "COLLABORATOR")))]
     | unique_by(.number) | if length == 0 then "none" else "merged \(map(.merged_at) | max) \(map("#\(.number)") | join(" "))" end' <work>/merged-$f.json
   ```

   `none`: write `none` to `settle.tsv` and nothing else, unless the board item is a planning item or a plan item: then `<Phase>` is read from the board item, the issue is read again and its own fence decides, since a closed item run has no pull request. Any other item keeps `none` with no extra call. A pull request without `Closes` is found too. `<Phase>` is `Planning` for a plan item, else the item's Phase, from the board read with no extra call:

```bash
jq -r --arg r '<repo>' --argjson n <issue> '.[] | select(.content.repository.nameWithOwner == $r and .content.number == $n)  # Settle kind
  | if ((.content.body // "") | (split("\n")[0] // "") | rtrimstr("\r") | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) then "Planning"
    else (.phase.name // "") end' <work>/board.json   # prints the Phase that the verdict fence takes
```

```bash
gh issue view <issue> --repo <repo> --json state,stateReason > <work>/settle-issue-<f>.json; echo "exit $?"
```

   `<f>` is `<owner>-<name>-<issue>`, as in the first fence. An exit other than 0 is `unknown`, "the issue could not be read": skip the item, and never read it as closed. Then:

```bash
jq -r --arg phase '<Phase>' 'if $phase != "Planning" then "none"
  elif .state == "CLOSED" then "item-closed \(.stateReason // "")"
  else "none" end' <work>/settle-issue-<f>.json
```

   `item-closed <reason>` goes on to step 4, with the detail "item run closed without a pull request (<reason>)": step 3 does not apply, since there is no merge, and every close reason settles, `COMPLETED` when the run ended itself and any other when the owner ended it. `none`: write `none` to `settle.tsv`, as above; nothing is written. The `<branch>` is not deleted.
3. **Read the issue again,** and decide by its state:

   ```bash
   gh issue view <issue> --repo <repo> --json state,labels \
     --jq '"state=\(.state) blocked=\(any(.labels[]; (.name | ascii_downcase) == "blocked"))"'
   ```

   A failed read is `unknown`. Then:
   - **Closed:** go on to step 4.
   - **Open, merged less than 5 minutes ago** (the newest `merged_at` against `date -u +%s`): `wait`. Nothing is written; the next wake looks again, since GitHub may not have closed the issue yet.
   - **Open, merged earlier:** one task, one issue, one pull request was broken. Unless `blocked=true`, write [Stop without a report](#stop-without-a-report) with `Step: Settle.` and the reason "merged without closing its issue". A failed stop write ends the item here: the thread is not settled, so the next wake tries again. Then go on to step 4.
4. **Settle the thread,** unless `<settled>` is already true: call `t3_thread_organize` with `action` `settle` and `threadId` `<run thread>`. Read back with `t3_thread_read`: `thread.settled` is true.

Step 3 runs whatever the thread's state, so a wake that died between settling and labelling is finished by the next one. Nothing else on the board changes. The actions are `settled`, `already-settled`, `labelled` (with the settle that followed), `wait`, `none`, `skip`, `unknown` and `failed`; the `settled` or `already-settled` of an item run carries the detail "item run closed without a pull request (<reason>)".

## Read again

When `<work>/wrote` exists, Repair or Settle changed the board. Read the board again, as in [Board](#board), into the same `<work>/board.json`, and run the [Ready filter](#ready-filter) again into `<work>/filter.txt`, before the end-of-board check, Advance, Stuck and Start. `<work>/repos.json` is kept. A failed read again is a failed board read: Advance, Stuck and Start write nothing in this wake. Without `<work>/wrote`, the first read stands. Anchor: `#read-again`.

## Claim

Claim the `start` lines of the filter in the order of [Slots](#slots), while a slot is free. Before the first write of each item, check its repository, read it again and search for its thread. Every command of one item uses that item's `<repo>`, `<owner>`, `<name>`, `<default>` and `<project of repo>`. Anchor: `#claim`.

### Slots

In use is every open board issue that is not archived on the board and is assigned to `<agent>` or has a non-empty "Run thread", whatever its Status and repository, and every open, non-archived board issue whose `<repo>#<issue>` is in `<work>/restarted.txt`, whatever its labels, assignees and "Run thread": a restart takes no new slot, and its item stays in use also when the restart failed and left `blocked`; the refreshed board is the scope, so a restarted item it no longer holds open and unarchived adds nothing. A confirmed stop in this wake puts its `<repo>#<issue>` in `<work>/stopped.txt`; that item is out of use, since a blocked item waits for the owner, unless its restart reached write 1 and `restarted.txt` also names it. The count is by item, so an item in both counts once. An issue whose assignees overflow their page counts as in use:

```bash
jq -r --arg agent <agent> --rawfile restarted <work>/restarted.txt --rawfile stopped <work>/stopped.txt '[.[]
  | select(.isArchived != true and .content.__typename == "Issue" and .content.state == "OPEN")
  | ("\(.content.repository.nameWithOwner)#\(.content.number)") as $k
  | select(($k | IN($restarted | split("\n")[]))
      or ((($k | IN($stopped | split("\n")[])) | not)
          and ((any(.content.assignees.nodes[]; .login == $agent)
                or .content.assignees.totalCount > (.content.assignees.nodes | length)
                or ((.runThread.text // "") != ""))
               and ((.content.labels.totalCount == (.content.labels.nodes | length)
                     and any(.content.labels.nodes[]; (.name | ascii_downcase) == "blocked")) | not))))
] | length' <work>/board.json      # <in use>
grep ' start$' <work>/filter.txt | cut -d' ' -f1 | LC_ALL=C sort -t'#' -k1,1f -k2,2n   # the candidates, in order
```

An issue labelled `blocked` is not in use, whoever added the label: it waits for the owner, unless its restart reached write 1. An item this wake stopped is not in use even when the pre-stop board read still shows it assigned or with a "Run thread", unless its restart reached write 1. An issue whose labels overflow their page stays in use. On `board-slots.json` of the change `ask-owner-in-task-thread` (its evidence), with `--arg agent raidenyn-shadow` and empty `restarted.txt` and `stopped.txt`, the count is `1`: the item labelled `Blocked` is not in use; on `board-slots-overflow.json`, where the `Blocked` label sits on an overflowing page (`totalCount` 2, one node), it is `2`.

The candidates are taken in ascending order of repository `nameWithOwner`, compared without case, then issue number: `a/x#7` comes before `b/y#1`, and `a/x#7` before `a/x#12`.

Free slots are `maxParallel` minus `<in use>`. Claim the candidates in order until no slot is free. An item uses a slot from its first claim write, even when a later write fails. An item skipped before any write uses none. Each candidate left over stays Ready and is reported: "Ready, not started: no free slot (`<in use>` of `maxParallel` in use)."

### Look before claiming

Save the re-read query. It is the board's fragments for one issue, plus the edit ids and the issue's board items:

```bash
cat > <work>/reread.graphql <<'EOF'
query($owner: String!, $name: String!, $n: Int!) {
  repository(owner: $owner, name: $name) { issue(number: $n) {
    __typename ...IssueFacts
    userContentEdits(first: 100) { nodes { id } }
    projectItems(first: 20) { totalCount nodes { project { id } ...RunFields } }
  } }
}
EOF

reread() {   # reread <owner> <name> <issue> <out>: the issue's item on this board, in the shape of board.json
  gh api graphql -f query="$(cat <work>/reread.graphql <work>/fragments.graphql)" \
    -f owner="$1" -f name="$2" -F n="$3" > "$4.raw" \
  && jq -e '.errors == null and (.data.repository.issue.projectItems | .totalCount == (.nodes | length))' "$4.raw" > /dev/null \
  && jq --arg p <project id> '.data.repository.issue as $i
       | [$i.projectItems.nodes[] | select(.project.id == $p) | del(.project) + {content: ($i | del(.projectItems))}]' \
       "$4.raw" > "$4"
}
```

First check the item's repository, the one guard Claim keeps from [Repositories](#repositories). Its entry in `<work>/repos.json` must have a `default` and `push` `true`, and its `projectId` must still exist: call the T3 tool `t3_project_read` with `projectId` `<project of repo>`. A `null` `projectId`, or an answer that says the project is not found or is deleted, skips the item as `no-project:<repo>`, before any write. A missing `default` or `push` skips it with the gap of [Repositories](#repositories). Any other error of `t3_project_read` skips it too, as "the T3 project of `<repo>` could not be read", with the error.

Then read the item again and compare it with the board read, leaving out the labels (they do not decide readiness) and the edit ids (the board read has none). Then run the filter on it:

```bash
reread <owner> <name> <issue> <work>/claim-<owner>-<name>-<issue>.json
diff <(jq -S --arg r <repo> --argjson n <issue> '[.[] | select(.content.repository.nameWithOwner == $r and .content.number == $n)
                                                   | del(.content.labels)]' <work>/board.json) \
     <(jq -S 'map(del(.content.labels) | del(.content.userContentEdits.nodes[].id))' <work>/claim-<owner>-<name>-<issue>.json)   # must print nothing
jq -r --arg agent <agent> --slurpfile repos <work>/repos.json -f <work>/filter.jq \
  <work>/claim-<owner>-<name>-<issue>.json                                    # must print "<repo>#<issue> start"
```

The comparison covers Status, the run fields, assignees, blockers, linked branches, closing pull requests, the body with its task key, and the edit history. A failed read, any difference, or a line other than `start` skips the item: "changed during the wake", with the difference. Keep the edit ids of `claim-<owner>-<name>-<issue>.json`: they name the body that was claimed.

Then search for the item's thread. The launch key is `<repo>#<issue> attempt 1`, such as `raidenyn-shadow/task-run-scratch#15 attempt 1`. Call the T3 tool `t3_thread_search` with `query` set to the launch key and `projectId` set to `<project of repo>`, the T3 project of the item's own repository. The search matches titles by word prefix, so `#1 attempt 1` also finds `#15 attempt 1`, and a longer title holding the key is found too: compare every `matches[].title` with the launch key exactly. A match whose title equals the launch key makes the item taken: skip it as `taken:thread`, with the thread id. Pass `limit` 50: an answer with 50 `matches` and no exact match is unknown, because more may exist, so skip the item as `unknown:thread-search` for this wake, as Repair treats a full page. A failed search skips it the same way, with the error. The search skips archived threads.

### Writes

Write in this order, and read each write back before the next. A failed write or read-back stops this item's claim. Report it as a half-made claim, with the writes that completed; they stay for Repair. Then go on with the next candidate.

The field and option ids come from `<work>/fields.json` of Preflight:

```bash
jq -r '.fields[] | select(.name == "Status") | .id, (.options[] | select(.name == "In progress") | .id)' <work>/fields.json   # <status field>, <in progress>
jq -r '.fields[] | select(.name == "Run phase") | .id, (.options[] | select(.name == "plan") | .id)' <work>/fields.json      # <run phase field>, <plan>
jq -r '.fields[] | select(.name == "Attempt" or .name == "Run thread") | "\(.name)\t\(.id)"' <work>/fields.json             # <attempt field>, <run thread field>
```

The branch is `<type>/<issue>-<slug>`. `<type>` is `feat` for Phase Feature, Foundation, Migration or an empty Phase, `refactor` for Refactor, `fix` for Hardening and `chore` for Spike, Planning or a plan item. The slug is the issue title lower-cased, every run of characters outside `a-z0-9` replaced by `-`, cut to 40 characters, with `-` trimmed at both ends. An empty slug gives `<type>/<issue>`:

```bash
jq -r '.[0] | ((.phase.name // "") as $p
    | ((.content.body // "") | (split("\n")[0] // "") | rtrimstr("\r") | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) as $planitem
    | if $planitem then "chore"
      elif $p == "Refactor" then "refactor" elif $p == "Hardening" then "fix" elif $p == "Spike" or $p == "Planning" then "chore"
      elif $p == "" or $p == "Feature" or $p == "Foundation" or $p == "Migration" then "feat" else null end) as $type
  | (.content.title | ascii_downcase | gsub("[^a-z0-9]+"; "-") | .[0:40] | gsub("^-+|-+$"; "")) as $slug
  | if $type == null then error("no branch type for Phase \(.phase.name)") else
    "\($type)/\(.content.number)" + (if $slug == "" then "" else "-\($slug)" end) end' <work>/claim-<owner>-<name>-<issue>.json   # <branch>
```

`R1: add a greeting function` (#15, Phase Feature) gives `feat/15-r1-add-a-greeting-function`. A title made only of symbols or non-Latin text gives `feat/15`.

Each read-back runs `reread <owner> <name> <issue> <work>/after-<owner>-<name>-<issue>.json` and prints the claim's state:

```bash
jq -r '.[0] | "assignees=\([.content.assignees.nodes[].login] | join(",")) status=\(.status.name)",
  "attempt=\(.attempt.number | if . == null then . else floor end) run-phase=\(.runPhase.name) run-thread=\(.runThread.text)",
  "branches=\([.content.linkedBranches.nodes[].ref.name] | join(","))"' <work>/after-<owner>-<name>-<issue>.json
```

1. Assign the agent. Read back: `assignees` holds `<agent>`.

   ```bash
   gh issue edit <issue> --repo <repo> --add-assignee <agent>
   ```

2. Status "In progress". Read back: `status=In progress`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <status field> --single-select-option-id <in progress>
   ```

3. "Attempt" 1. Read back: `attempt=1`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <attempt field> --number 1
   ```

4. "Run phase" plan. Read back: `run-phase=plan`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <run phase field> --single-select-option-id <plan>
   ```

5. Create and link the branch from `<repo>`'s default branch, `<default>` from `<work>/repos.json`. Read back: `branches` holds `<branch>`, and the remote branch has a head.

   ```bash
   gh issue develop <issue> --repo <repo> --name <branch> --base <default>
   gh api repos/<repo>/git/ref/heads/<branch> --jq .object.sha
   ```

6. Launch the thread with the T3 tool `t3_thread_launch`, on the branch just created, in `<project of repo>`, the T3 project of the item's repository:

   ```json
   {"title": "<repo>#<issue> attempt 1",
    "message": "<the close instruction for a plan item; else the planning instruction when Phase is Planning; else the start instruction>",
    "projectId": "<project of repo>",
    "modelSelection": <plan model>,
    "workspaceStrategy": {"type": "worktree", "baseRef": "origin/<branch>", "branch": "<branch>", "startFromOrigin": true},
    "clientRequestId": "<repo>#<issue> attempt 1"}
   ```

   The start, planning or close instruction is in [Instructions](#instructions). `<c>` is the plan model's command character. `clientRequestId` is the launch key as is: a repeated launch with the same key returns the same thread, so after an error or a lost answer, launch again with the same arguments. The answer holds `threadId`. Read back with `t3_thread_read` on that id: `title` is the launch key and `branch` is `<branch>`.

7. "Run thread". Read back: `run-thread=<threadId>`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <run thread field> --text <threadId>
   ```

`<item id>` is the item's `id` in `claim-<owner>-<name>-<issue>.json`. A claimed item ends with the agent as assignee, Status "In progress", "Attempt" 1, "Run phase" plan, a linked branch, and the thread id in "Run thread". Its thread's title is the launch key, and its project is the repository's T3 project. The report lists it with its thread id.

## Restart

The owner's command `restart <repo>#<issue> attempt <n>` in the conductor thread, such as `restart raidenyn-shadow/task-run-scratch#15 attempt 2`, or [Automatic restart](#automatic-restart) in a wake, starts a restart of a claimed task as a new attempt. The restart stops the old thread, resets the claim, so its claim time is new, and launches a thread titled `<repo>#<issue> attempt <n>` on the claimed branch. Naming `<n>` makes the command idempotent: the same command after a failure resumes, and a typo cannot jump two attempts. Every restart resumes in the item's "Run phase". To plan again, the owner sets "Run phase" to `plan` first, while the change is not archived. Anchor: `#restart`.

`<n>` is the attempt of the command, and `<new key>` is `<repo>#<issue> attempt <n>`. `<work>` is a folder of this restart in the scratchpad, such as `<scratchpad>/restart`. `<f>` is `<owner>-<name>-<issue>`.

### Restart preflight

Run [Identity](#identity), [The board](#the-board), the [Board](#board) read, the [Settings block](#settings-block) with the second half of the identity check and [Repositories](#repositories), as "Check the triggers" does. An identity failure or a [wake-wide gap](#preflight) stops the restart before any write: the report names the gap with its owner step. Nothing else of a wake runs. Then run the [Ready filter](#ready-filter) on `<work>/board.json` into `<work>/filter.txt`. This preflight resolves no model: [Restart mode](#restart-mode) first decides whether the restart may launch a thread, and only then does a [resume phase](#resume-phase) and its model come in.

Read the item again with `reread <owner> <name> <issue> <work>/restart-<f>.json`, saving `reread` first as in [Look before claiming](#look-before-claiming). A failed read stops the restart. Read the agent's comments on the issue:

```bash
set -o pipefail
gh api repos/<repo>/issues/<issue>/comments --paginate \
  --jq '.[] | select(.user.login == "<agent>") | {at: .created_at, body: (.body | gsub("\r"; ""))}' \
  | jq -s '.' > <work>/restart-comments.json
jq -r --arg n "<n>" '.[] | select(.body | startswith("Run restarted by the conductor.\nAttempt: \($n)\n")) | .body' <work>/restart-comments.json
jq -r --arg n "<n>" '.[] | select(.body | startswith("Run restart complete.\nAttempt: \($n)\n")) | .body' <work>/restart-comments.json
```

The second command prints the restart comment, the third the completion comment (write 13), when they exist. A non-zero exit of the first pipeline stops the restart: an empty list must never read as "no restart comment". This block is run again wherever this section says "read the comments".

Read the claim time, the newest `assigned` event by `<agent>` that assigned `<agent>`, as in [The items in a run](#the-items-in-a-run). A failed read stops the restart; no such event gives an empty time:

```bash
set -o pipefail
gh api "repos/<repo>/issues/<issue>/timeline" --paginate \
  --jq '.[] | select(.event == "assigned" and .actor.login == "<agent>" and .assignee.login == "<agent>") | .created_at' \
  | sort | tail -n 1      # <claim time>
```

Print the item's facts and its claimed branch, by the Judge's rule (the one linked branch, else the single head branch of the same-repository closing pull requests, since GitHub unlinks the branch once a pull request closes the issue):

```bash
jq -r --arg agent <agent> '.[0] | .content as $c
  | "attempt=\(.attempt.number | if . == null then "" elif (. | type) != "number" or . <= 0 or . != (. | floor) then "invalid" else floor end) run-thread=\(.runThread.text // "") run-phase=\(.runPhase.name // "") status=\(.status.name // "")",
    "state=\($c.state) assigned=\(any($c.assignees.nodes[]; .login == $agent))",
    "blocked=\(any($c.labels.nodes[]; (.name | ascii_downcase) == "blocked"))",
    (if $c.linkedBranches.totalCount > ($c.linkedBranches.nodes | length)
        or $c.closedByPullRequestsReferences.totalCount > ($c.closedByPullRequestsReferences.nodes | length) then "branch-stop overflow"
     elif $c.linkedBranches.totalCount > 1 then "branch-stop several linked branches: \([$c.linkedBranches.nodes[].ref.name] | join(" "))"
     elif $c.linkedBranches.totalCount == 1 then "branch=\($c.linkedBranches.nodes[0].ref.name)"
     else [$c.closedByPullRequestsReferences.nodes[]
           | select(.isCrossRepository == false and .headRepository.nameWithOwner == $c.repository.nameWithOwner) | .headRefName] | unique
       | if length == 0 then "branch=" elif length == 1 then "branch=\(.[0])"
         else "branch-stop several pull request heads: \(join(" "))" end end)' <work>/restart-<f>.json
```

`branch=` with a name is `<branch>`, the branch write 3 and write 10 use; `branch=` alone means the item has no claimed branch, so write 3 looks up no worktree and write 10 creates one. A `branch-stop` line stops the restart.

### Restart mode

Before any [Resume phase](#resume-phase) read or model check, decide the mode, by the first row that applies:

| # | Found | Mode |
|---|---|---|
| 1 | A completion comment for `<n>`, the label `blocked`, "Attempt" `<n>`, "Run thread" equal to the completion comment's `Thread:` line, no agent comment newer than the completion comment that starts with `Run stopped by the conductor.`, and no unanswered question (write 14's check prints `remove`) | **finish**: the restart died between write 13 and write 14. Only write 14 runs |
| 2 | A completion comment for `<n>`, otherwise | not restartable: "attempt `<n>` already restarted", with "Attempt" and "Run thread". When an agent comment that starts with `Run stopped by the conductor.` is newer than the completion comment, or an unanswered question newer than the claim time holds `blocked`, name that comment; only for a stop add "to restart again: `restart <repo>#<issue> attempt <n + 1>`" |
| 3 | A restart comment for `<n>`, and "Attempt" `<n>` − 1 or `<n>` | **resume**, even when the fresh conditions also hold. `blocked` is not required: write 1 adds it again when the owner or an answered question removed it |
| 4 | No restart comment for `<n>`, "Attempt" `<n>` − 1, and the agent assigned | **fresh**. "Run thread" may be set or empty; an empty one is the case of Repair's "work without a thread" stop. The issue need not be `blocked` |
| 5 | Anything else | not restartable, with the facts: "Attempt", "Run thread", the assignees and the comments found |

A restart that stopped before its restart comment was written meets row 4 and runs as a fresh one. A not restartable item gets no write.

An `attempt=invalid` facts line means "Attempt" is not a positive whole number. The restart is not restartable, with the gate's reason "Attempt is not a positive whole number"; `1.0` still prints `attempt=1` and restarts normally. The owner's command shares this validation with the [gate](#automatic-restart), so a recorded fractional attempt never qualifies for the next one.

A **finish** retry launches nothing: it runs only write 14, so it reads no [Resume phase](#resume-phase) and resolves no model. A **fresh** restart launches a thread. A **resume** reuses a thread when "Run thread" names one that `t3_thread_read` shows not archived with exactly the title `<new key>`, or when [Find the replacement](#find-the-replacement) finds exactly one live thread titled `<new key>` even though "Run thread" does not name it; that search runs before the Resume phase and before any launch-only precondition, and a found replacement is recorded and reused with no launch-only check. A missing, archived or differently titled thread with no such search match is no reuse; only then may a launch follow, and only then does the [Resume phase](#resume-phase) run and its model resolve. An archived thread keeps write 11's archived-thread handling.

**The old thread.** On a fresh restart it is the thread "Run thread" names, none when it is empty. On a resume it is only the restart comment's `Previous thread:` line, none when it says `none`:

```bash
jq -r --arg n "<n>" 'first(.[] | select(.body | startswith("Run restarted by the conductor.\nAttempt: \($n)\n"))) | .body
  | split("\n")[2] | ltrimstr("Previous thread: ")' <work>/restart-comments.json     # <old thread>, or none
```

It is never a thread whose title is `<new key>`, so a resume never stops the new thread.

### Find the replacement

A resume at "Attempt" `<n>` whose "Run thread" does not name a live thread titled `<new key>` searches for one before the [Resume phase](#resume-phase) and before any launch-only precondition, but after the first list of [Restart preconditions](#restart-preconditions), which holds for every restart. Use [Look before claiming](#look-before-claiming)'s search: `t3_thread_search` with `query` `<new key>`, `projectId` `<project of repo>` and `limit` 50, titles compared exactly, saved as `<work>/replacement-<f>.json`. A failed search, 50 matches, or several exact matches stop the restart: add `blocked` as write 1 does, then stop with the reason and write nothing else. One exact match is the replacement: reuse it, record it in "Run thread" (write 12), and run no [Resume phase](#resume-phase) read and no model check. None means no live replacement: a launch may follow, and only then do the [Resume phase](#resume-phase) and its model resolve. The search skips archived threads, so an archived launch is never reused; write 11's archived-thread read-back still applies.

### Resume phase

The resume phase decides what this restart is: `plan` plans the task again, while `implement` and `care` resume the change the branch holds. Run these reads only for a fresh restart, for a resume at "Attempt" `<n>` − 1, or for a resume at `<n>` for which [Find the replacement](#find-the-replacement) found none; the phase's model is the plan model for `plan` and the implement model otherwise. A finish retry reads nothing here and resolves no model: it only runs write 14. A resume whose "Run thread" names a thread that `t3_thread_read` shows not archived under exactly `<new key>` reads nothing here and resolves no model either: write 11 reuses it. A resume whose early search found one reads nothing here too: write 12 records it. Any other thread with no search match is no reuse; a launch may follow and these reads run.

Read the branch's pull requests, when there is a claimed branch; with no claimed branch, write `[]`:

```bash
gh pr list --repo <repo> --head <branch> --state all --limit 100 --json number,state,isCrossRepository,body,url > <work>/prs-<f>.json
```

A failed read stops an owner's restart, with the error and the same command; in a wake it is `unknown`, and the restart writes nothing.

Then, with `<branch>` empty when there is no claimed branch:

```bash
jq -r --arg branch '<branch>' --slurpfile prs <work>/prs-<f>.json '(.[0].runPhase.name // "") as $p
  | (if ((.[0].content.body // "") | (split("\n")[0] // "") | rtrimstr("\r") | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) then "Planning" else (.[0].phase.name // "") end) as $kind
  | [$prs[0][] | select(.isCrossRepository == false)] as $own
  | if $kind == "Planning" then (if $p == "" or $p == "plan" then "plan" else "stop an item run resumes only in plan, not \($p)" end)
    elif $p == "" or $p == "plan" then "plan"
    elif ($p | IN("implement", "care") | not) then "stop Run phase \($p) cannot be resumed"
    elif $branch == "" then "stop Run phase is \($p), but the item has no claimed branch"
    elif any($own[]; .state == "OPEN") then $p
    elif ($own | length) > 0 then "stop no pull request of \($branch) is open: \([$own[] | "#\(.number) \(.state | ascii_downcase)"] | join(", "))"
    elif $p == "care" then "stop Run phase is care, but \($branch) has no pull request"
    else $p end' <work>/restart-<f>.json
```

`plan` uses the plan model and the [Start](#start) instruction, or the [planning instruction](#planning) (its own attempt paragraph) for a Phase Planning item, or the [close instruction](#close) (its own attempt paragraph) for a plan item. `implement` and `care` use the implement model and the [Apply](#apply) instruction, and they need the **head** and the **change folder**:

```bash
gh api repos/<repo>/git/ref/heads/<branch> --jq .object.sha 2> <work>/err       # <head>
base=$(gh api repos/<repo>/compare/<default>...<head> --jq .merge_base_commit.sha) &&
for s in "base $base" "head <head>"; do
  gh api "repos/<repo>/git/trees/${s#* }?recursive=1" \
    --jq 'if .truncated then error("truncated tree") else .tree[] | select(.type == "tree") | .path end' \
    > "<work>/tree-${s%% *}-<f>.txt" || { echo unreadable; break; }
done || echo unreadable
```

Failures of the head are told apart as [Switch](#switch) does: a 404 is the stop "`<branch>` has no remote head". Any other failed read, and `unreadable`, stops an owner's restart with the error and the same command, and is `unknown` in a wake.

The folders come from the two trees and not from the compare's file list, which GitHub cuts at 300 files: late in `implement` the branch holds the whole implementation. Exactly one line is `<folder line>`, the change folder:

```bash
for s in base head; do
  sed -nE 's#^openspec/changes/(archive/[^/]+|[^/]+)$#\1#p' <work>/tree-$s-<f>.txt | grep -vx archive | LC_ALL=C sort -u > <work>/folders-$s-<f>.txt
done
LC_ALL=C comm -13 <work>/folders-base-<f>.txt <work>/folders-head-<f>.txt
```

None or several lines stop with Switch's reasons, "the branch adds no change folder under openspec/changes/ at <head>" or "the branch adds several change folders at <head>: <names>". The [Apply](#apply) instruction's `<change>` and `<change folder>` are:

```bash
printf '%s\n' '<folder line>' | sed -E 's#^archive/[0-9]{4}-[0-9]{2}-[0-9]{2}-##; s#^archive/##'    # <change>
printf 'openspec/changes/%s/\n' '<folder line>'                                                    # <change folder>
```

Switch's own lookup does not change: at a plan report the change is not archived.

These reads run once the mode is known, before any write. The head and the folder are read again at write 10, after the old thread stopped, and that answer goes into the instruction. The owner step of the two pull request stops and of the `closeout` stop is "Reopen the pull request, or set Run phase to plan to plan again, then run the same command."

### Restart preconditions

Each of these must hold, else the restart stops with the reason and writes nothing:

- `restart-<f>.json` holds one item, and its issue is open.
- Run the [Ready filter](#ready-filter) on `restart-<f>.json`, the snapshot every write uses, and read its line as the [Judge](#judge) does: its third word, else its second, must not be `not-task`, `closed` or `outline`. An item archived on the board or stripped of its task key since the board read prints `not-task` there and stops the restart; the board read's `<work>/filter.txt` never decides it. A Status of "In progress" prints `skip not-ready`, which is a task.
- Its entry in `<work>/repos.json` has a `projectId` (exactly one T3 project), a `default` and `push` `true`. Otherwise the owner step of [Repositories](#repositories).
- `<n>` is an integer, 2 or more, and at most `maxAttempts`. Above it, the owner step is "Raise `maxAttempts` in the board readme block, then run the same command."
- The facts print no `branch-stop` line. Several linked branches or pull request heads are named.

A **fresh** restart, a resume at "Attempt" `<n>` − 1, and a resume at `<n>` that may still launch a thread (as [Restart mode](#restart-mode) says, after [Find the replacement](#find-the-replacement) finds none) also need:

- The [resume phase](#resume-phase) prints no `stop`, and in `implement` and `care` there is a head and exactly one change folder. Otherwise the restart stops with its reason.
- The [resume phase](#resume-phase)'s model resolves by [Models](#models). Otherwise its owner step.

A **finish** retry launches nothing; a resume launches nothing when "Run thread" names a thread that `t3_thread_read` shows not archived under exactly `<new key>`, or when [Find the replacement](#find-the-replacement) finds one. Neither needs either condition, and neither runs a [Resume phase](#resume-phase) read or resolves a model.

### Restart writes

Write in this order. Each write is read back with `reread <owner> <name> <issue> <work>/after-<f>.json` and the state print of [Writes](#writes), unless it says otherwise. A write whose state already holds is skipped by its read-back. A failed write or read-back stops the restart: `blocked` stays, and the report names the writes that completed, the failed one with its error, and the same command to resume. The field and option ids, and `<item id>`, are those of [Writes](#writes), with `restart-<f>.json` for the item.

Which writes run:

- **Fresh:** all, in order. Writes 4 and 9 always run.
- **Resume, "Attempt" still `<n>` − 1:** as fresh; writes 3, 4, 5 and 9 run as on a fresh restart, each skipped by its read-back, and write 2 is skipped. No new thread can exist yet, because the launch (write 11) comes after write 6.
- **Resume, "Attempt" already `<n>`:** the claim was reset after the old thread stopped. Write 3 runs its step 1 whenever a launch may follow and its step 2. It does not run step 3: a launch may follow only if [Find the replacement](#find-the-replacement) finds no live replacement, and write 11 checks the worktree then. A resume that reuses the new thread launches nothing: it runs only step 2, so the new thread's own uncommitted work is never checked. Write 4 is skipped. Write 5 is skipped when "Run thread" names a thread that `t3_thread_read` shows not archived under `<new key>` or [Find the replacement](#find-the-replacement) finds one. Write 9 runs only when the agent is not assigned. Writes 6 to 8 are skipped by their read-backs. Write 10 is skipped when write 11 reuses the new thread ([Find the replacement](#find-the-replacement) found it or "Run thread" named it); otherwise it keeps the branch and, in `implement` and `care`, reads the head and the change folder whenever a launch may follow.
- **Finish:** only write 14.

A resume decides by the board, not by the thread search, which is not exhaustive (see [Decide](#decide)). The claim time is thus reset exactly once, always after the old thread stopped, and a plan report the new thread already sent stays collected.

1. **Label `blocked`.** Make sure the label exists in `<repo>`, as in [The label `blocked`](#the-label-blocked); when it cannot be read or created, the restart stops with that gap and writes nothing. Then:

   ```bash
   gh issue edit <issue> --repo <repo> --add-label blocked
   gh issue view <issue> --repo <repo> --json labels --jq '.labels[].name | ascii_downcase'   # holds "blocked"
   ```

   While the label is there, Repair skips the item whole, Advance routes its reports `blocked` (except `earlier-attempt`) and Slots does not count it, except its restart in this wake reached write 1: that item stays in use. So no wake touches the item halfway.

2. **Restart comment,** once per `<n>`; skipped on a resume. Written with `--body-file`, as [Stop](#stop) does:

```bash
printf 'Run restarted by the conductor.\nAttempt: %s\nPrevious thread: %s\nReason: %s\n' '<n>' '<old thread, or none>' '<reason>' > <work>/restart-<f>.md
gh issue comment <issue> --repo <repo> --body-file <work>/restart-<f>.md
```

   `<reason>` is `dead`, `stuck`, `error` or `owner`: the owner's command writes `owner`, and an [automatic restart](#automatic-restart) the reason it found. The first three lines stay as they were, so an older comment without the fourth is still read. Read back: read the comments; the second command prints the comment.

3. **The old thread, then its worktree.** Three steps, in order:
   1. **Find the worktree** of `<branch>`, when a launch may follow and there is a branch. Call `t3_project_read` with `projectId` `<project of repo>`; the project's `workspaceRoot` is `<root>`. Save its worktree list once:

      ```bash
      git -C <root> worktree list --porcelain > <work>/worktrees-<f>.txt
      ```

      Call `t3_worktree_list` with `threadId` `<old thread>`, `refKind` `"local"` and `query` `<branch>`; the ref in `refs[]` whose `name` equals `<branch>` and has a `worktreePath` gives `<worktree path>`. T3 keeps a thread's worktree after the thread is archived, so this also answers on a resume, and a resume whose "Run thread" is not reusable needs it too. Any other error than `thread_not_found` stops the restart with the error.

      With no old thread, `thread_not_found`, or no ref equal to `<branch>` with a `worktreePath`, take the path from the same saved list. `<k>` is its one-based place:

      ```bash
      awk -v b="refs/heads/<branch>" '/^worktree /{n++; p=substr($0, 10)} $0 == "branch " b {print n, p}' <work>/worktrees-<f>.txt
      ```

      It prints `<k> <worktree path>`. No line: no worktree. Either lookup can name the project's main checkout, so compare the path it found with the first `worktree` line of the saved list:

      ```bash
      main=$(awk '/^worktree /{sub(/^worktree /, ""); print; exit}' <work>/worktrees-<f>.txt)
      [ "$(git -C <worktree path> rev-parse --show-toplevel)" = "$main" ] && echo main-checkout || echo reuse
      ```

      `main-checkout`: stop with the owner step "Check out another branch in `<root>`, then run the same command." `reuse`: go on. A failed call or command stops the restart with the error.
   2. **Stop the old thread,** when there is one. Call `t3_thread_read` with `threadId` `<old thread>` and `limit` 1. `thread_not_found` counts as done; any other error stops the restart with it. Then by `thread.title`:
      - **An earlier launch key of this issue,** `<repo>#<issue> attempt <k>` with `<k>` from 1 to `<n>` − 1: when `thread.archived` is true, it is done. Otherwise call `t3_thread_interrupt` with `threadId` `<old thread>` and `stop` `true` (no effect when idle). Read it back by the loop of [Switch step 4](#4-wait-for-the-thread): `t3_thread_read` until `thread.activeRunId` is null, `thread.pendingBackgroundTasks` is empty and `thread.pendingRequestCount` is 0, with `t3_thread_wait` between reads, waiting at most 5 minutes in total. A thread still busy then stops the restart, unarchived, with `blocked` kept and the same command to resume. Idle: release its watch on each open pull request of `prs-<f>.json` (a resume that skipped [Resume phase](#resume-phase) has no such file: run its `gh pr list` first, a failure being only reported) that is not cross-repository with the T3 tool `unwatch_pull_request`, `threadId` `<old thread>` and `url` its `url`; a failure is only reported and does not stop the restart. Then call `t3_thread_organize` with `action` `"archive"` and `threadId` `<old thread>`, and read back with `t3_thread_read`: `thread.archived` is true. `thread_not_found` from either call counts as done. Archiving also hides the thread from the launch-key search of Repair and [Look before claiming](#look-before-claiming).
      - **`<new key>`:** left alone; never stopped or archived.
      - **Any other title** (Repair's "another title" stop): left alone. When `thread.archived` is false, the restart stops here, before the clean check, with the owner step "Archive thread `<old thread>` or clear Run thread, then run the same command", so no new thread shares its worktree.
   3. **Check the worktree** found in step 1, now that its thread is stopped. This step runs only for a fresh restart or a resume at "Attempt" `<n>` − 1; a resume at `<n>` leaves the check to write 11, after its search finds no live replacement:

      ```bash
      git -C <worktree path> status --porcelain        # must print nothing
      ```

      Any output stops the restart with "the worktree <worktree path> holds uncommitted changes of an earlier attempt": the owner cleans or commits them and runs the same command, which resumes. A failed command stops it with the error.

      In `implement` and `care`, the worktree must also hold the remote head, read again here as [Resume phase](#resume-phase) reads it:

      ```bash
      git -C <worktree path> fetch origin <branch> && git -C <worktree path> merge-base --is-ancestor <head> HEAD
      ```

      A failure stops the restart with the owner step "Run `git -C <worktree path> pull --ff-only origin <branch>`, then run the same command."

4. **Remove the agent from the assignees.** Read back: `assignees=` no longer holds `<agent>`.

   ```bash
   gh issue edit <issue> --repo <repo> --remove-assignee <agent>
   ```

5. **Clear "Run thread".** Only after write 4 is read back. A resume skips this write only when "Run thread" names a live thread, not archived and titled `<new key>`, or [Find the replacement](#find-the-replacement) found one, as [Restart mode](#restart-mode) says. Read back: `run-thread=null`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <run thread field> --clear
   ```

6. **"Attempt" `<n>`.** Read back: `attempt=<n>`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <attempt field> --number <n>
   ```

7. **"Run phase".** Kept; set to `plan` only when it is empty. Read back: `run-phase=` names the phase it held, or `plan` when it was empty.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <run phase field> --single-select-option-id <plan>
   ```

8. **Status "In progress",** when it is not. Read back: `status=In progress`.

   ```bash
   gh project item-edit --id <item id> --project-id <project id> --field-id <status field> --single-select-option-id <in progress>
   ```

9. **Assign the agent.** Read back: `assignees` holds `<agent>`, and the claim time read again, as in [Restart preflight](#restart-preflight), is the new `<claim time>`. This `assigned` event is the new claim time, so [Collect](#collect) leaves out every older report.

   ```bash
   gh issue edit <issue> --repo <repo> --add-assignee <agent>
   ```

10. **Branch.** When "Run thread" names a thread that `t3_thread_read` shows not archived and titled `<new key>`, or [Find the replacement](#find-the-replacement) found one, write 11 reuses it: skip this write, and read neither the head nor the change folder. Otherwise a `<branch>` from the facts is kept, with its commits and pull request:

    ```bash
    gh api repos/<repo>/git/ref/heads/<branch> --jq .object.sha 2> <work>/err     # the remote head
    ```

    Exit 0: the branch is kept. In `implement` and `care`, whenever a launch may follow, take the head from this read and the change folder again as [Resume phase](#resume-phase) does, and put that answer into the instruction. A failure with `HTTP 404` in `<work>/err` then stops before the launch in `implement` and `care`, worktree or not, since `Head:` needs a remote head, with the owner step "Restore or push the branch `<branch>`, then run the same command". In `plan`, a 404 stops with that owner step only when write 3 found no `<worktree path>`; with one, the new thread works there and pushes the branch itself. Any other failure stops with the error. With no claimed branch, create and link one exactly as write 5 of [Writes](#writes) does, with the branch name of [Writes](#writes) computed on `restart-<f>.json`.

11. **Thread.** When "Run thread" names a thread that `t3_thread_read` shows not archived and titled `<new key>`, it is found: reuse it without any worktree check. Otherwise, for a resume at "Attempt" `<n>`, use [Find the replacement](#find-the-replacement)'s answer: one exact match is reused without any worktree check, and none means no live replacement. For a fresh restart or a resume at `<n>` − 1, search the repository's T3 project as [Look before claiming](#look-before-claiming) does: `t3_thread_search` with `query` `<new key>`, `projectId` `<project of repo>` and `limit` 50, titles compared exactly. One exact match is reused without any worktree check; a failed search, 50 matches, or several exact matches stop the restart with `blocked` kept and launch nothing. When no live replacement is found, check the worktree below and then launch it with `t3_thread_launch`, as write 6 of [Writes](#writes) does except for the attempt, the model and instruction, and the workspace:

    ```json
    {"title": "<repo>#<issue> attempt <n>",
     "message": "<the resume phase's instruction; in plan, the close instruction for a plan item, else the planning instruction when Phase is Planning>",
     "projectId": "<project of repo>",
     "modelSelection": <the resume phase's model>,
     "workspaceStrategy": {"type": "existing_worktree", "worktreePath": "<worktree path>"},
     "clientRequestId": "<repo>#<issue> attempt <n>"}
    ```

    With the search finding no exact match, before launching into an existing `<worktree path>` from write 3, check its state. The path must be clean; any output stops the restart with `blocked` kept and the owner step "the worktree <worktree path> holds uncommitted changes of an earlier attempt: clean or commit them, then run the same command."

    ```bash
    git -C <worktree path> status --porcelain        # must print nothing
    ```

    In `implement` and `care`, it must also hold the exact head read at write 10, as the head check of write 3 step 3 does:

    ```bash
    git -C <worktree path> fetch origin <branch> && git -C <worktree path> merge-base --is-ancestor <head> HEAD
    ```

    A failure of the head check stops the restart with `blocked` kept and the owner step "Run `git -C <worktree path> pull --ff-only origin <branch>`, then run the same command."

    With no `<worktree path>` from write 3, `workspaceStrategy` is Claim's `{"type": "worktree", "baseRef": "origin/<branch>", "branch": "<branch>", "startFromOrigin": true}`. The `existing_worktree` form is needed because git refuses a second worktree on a branch that is checked out. `modelSelection` and `message` are the resume phase's: in `plan`, the plan model and [Start](#start) with `<attempt>` `<n>` and `<restart sentences>` the attempt paragraph of [Instructions](#instructions), or the [planning instruction](#planning) (its own attempt paragraph) for a Phase Planning item, or the [close instruction](#close) (its own attempt paragraph) for a plan item; in `implement` and `care`, the implement model and [Apply](#apply) with `<attempt>` `<n>`, and `<head>` and `<change folder>` taken at write 10. `clientRequestId` is `<new key>`, so after an error or a lost answer the same launch returns the same thread. Read back with `t3_thread_read` on the answer's `threadId`: `title` is `<new key>`, `branch` is `<branch>`, and `thread.archived` is false. An archived thread is not this attempt's thread whatever its title and branch: the restart keeps `blocked` and launches nothing, and the report names the recovery step "Start the next attempt: `restart <repo>#<issue> attempt <n + 1>`, raising `maxAttempts` first when it is used up." A title or branch that differs stops with the error and the same command.

    A launch that fails because the branch is checked out elsewhere stops with the owner step "Remove that worktree (`git worktree remove <path>`) or end the session that holds it, then run the same command." Any other failure stops with the error and the same command.

12. **"Run thread"** set to the thread id. Read back: `run-thread=<threadId>`.

    ```bash
    gh project item-edit --id <item id> --project-id <project id> --field-id <run thread field> --text <threadId>
    ```

13. **Completion comment.** From now on the same command answers "already restarted".

    ```bash
    printf 'Run restart complete.\nAttempt: %s\nThread: %s\n' '<n>' '<threadId>' > <work>/restart-done-<f>.md
    gh issue comment <issue> --repo <repo> --body-file <work>/restart-done-<f>.md
    ```

    Read back: read the comments; the third command prints the comment.

14. **Remove `blocked`,** unless the new thread is already asking the owner. Read the comments again, then, with the `<claim time>` read last (by write 9 when it ran, else by [Restart preflight](#restart-preflight)). It is the newest `assigned` event read after write 9; a resume that skips write 9 keeps the earlier one, which is still after the old thread stopped:

    ```bash
    jq -r --arg since "<claim time>" 'def epoch: sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601;
      ([.[] | select(.body | startswith("Question from the task thread."))] | max_by(.at)) as $q
      | if $q == null or $since == "" or ($q.at | epoch) <= ($since | epoch) then "remove"
        elif any(.[]; (.body | startswith("Answer from the task thread.")) and (.at | epoch) > ($q.at | epoch)) then "remove"
        else "keep \($q.at)" end' <work>/restart-comments.json
    ```

    `remove`: remove the label. When the question is already answered, the thread wrote its marker "Label blocked was already set." and will not remove the label itself, so this write removes it.

    ```bash
    gh issue edit <issue> --repo <repo> --remove-label blocked
    gh issue view <issue> --repo <repo> --json labels --jq '.labels[].name | ascii_downcase'   # no "blocked"
    ```

    `keep`: the newest question is newer than the claim time, which is always after the old thread stopped, and has no newer answer. Keep the label: the thread asked under the lock, so it will not remove it itself. The report says that the new thread waits for the owner, with the owner step "After answering, run the same command, or remove `blocked`."

A stop comment already on the issue stays; the `blocked` label of that earlier stop is the one write 1 finds, and write 14 removes it. The new thread writes its own run mark over the earlier attempt's mark in a reused worktree (the mark lives in the git directory, so `git status` does not see it).

### Restart report

The restart ends with this report in the conductor thread:

```markdown
## Restart: <repo>#<issue> attempt <n>

Mode: <fresh | resume | finish | not restartable>
Reason: <dead | stuck | error | owner>
Phase: <plan | implement | care>
Old thread: <id | none>
New thread: <id | none>
Branch: <branch | none>, worktree <path | none>

### Writes
- <k>. <write>: <done | skipped, <why> | failed, <error>>

### Stop
- <none | the reason, with the owner step>
- <Resume with: restart <repo>#<issue> attempt <n> | Next attempt: restart <repo>#<issue> attempt <n + 1> | none>
```

A restart in a wake prints no such report: the wake report lists it.

- Under Writes, list every write that ran or was skipped, in order; a restart that stopped before any write says "none".
- Under Stop, name the stop with its reason and its owner step. "Resume with" (the same command) only when the restart stopped at a write or a precondition it can pass later; "Next attempt" for an already restarted item held by a stop; "none" after a completed restart. A precondition stop and a not restartable item add "Nothing was written."
- When write 14 kept the label, Stop says "The new thread waits for the owner" with its owner step.
- An already restarted item names the stop or question comment that holds `blocked`, and the command for the next attempt when it is a stop.

## Automatic restart

Repair hands a dead item to this section, and Stuck a stuck one. It takes the item's why, its reason (`dead`, `stuck` or `error`) and its Step (`Repair` or `Restart`), then decides whether this wake restarts the item. `<n>` is "Attempt" + 1, `<f>` is `<owner>-<name>-<issue>`, and `<work>` is this wake's folder. Anchor: `#automatic-restart`.

A dead item needs the [settings block](#settings-block), so a wake whose block has a gap only reports it. For an item with a why, a reason and a Step, decide in this order:

1. **A wake-wide gap or a repository finding.** A [wake-wide gap](#preflight) (the settings block included), no T3 project for the item's repository, a missing `default` or a `push` that is not `true`: `report-only`, with the why, the gap and its owner step. Nothing is written.
2. **The reads.** Run Repair's look before the first write (Stuck already ran it), then the reads of [Restart preflight](#restart-preflight) for this item: `restart-<f>.json`, the comments, the claim time and the facts with the claimed branch; and the pull requests of [Resume phase](#resume-phase) into `prs-<f>.json`. A failed read is `unknown`, with the error; nothing is written. The verdict was read from `board.json`; the gate and the writes use `restart-<f>.json`, so it must be the same item. Compare the two snapshots before the gate, in the fields the gate decides and in the item's eligibility:

```bash
verdict='map({runThread, attempt, runPhase, status,
  isArchived: (.isArchived // false),
  kind: .content.__typename,
  task: (.content | (.body // "") | split("\n")[0] | rtrimstr("\r")),
  phase: (.phase.name // null),
  state: .content.state,
  a: [.content.assignees.nodes[].login], an: .content.assignees.totalCount,
  b: [.content.linkedBranches.nodes[].ref.name], bn: .content.linkedBranches.totalCount,
  l: [.content.labels.nodes[] | select((.name | ascii_downcase) == "blocked") | .name | ascii_downcase],
  ln: .content.labels.totalCount,
  o: [.content.blockedBy.nodes[] | select(.state == "OPEN") | .number], on: .content.blockedBy.totalCount,
  p: [.content.closedByPullRequestsReferences.nodes[] | {n: .number, c: .isCrossRepository, t: .authorAssociation}],
  pn: .content.closedByPullRequestsReferences.totalCount})'
cmp -s <(jq -S --arg r <repo> --argjson n <issue> "[.[] | select(.content.repository.nameWithOwner == \$r and .content.number == \$n)] | $verdict" <work>/board.json) \
       <(jq -S "$verdict" <work>/restart-<f>.json) \
  && echo same || echo "unknown the item changed since the verdict"
```

   `same`: the gate and every write use this one validated `restart-<f>.json`. Any difference is `unknown`, "the item changed since the verdict". The comparison covers every fact the verdict and the Ready filter used: "Attempt", "Run thread", Status, Run phase, Phase, the task key and item kind, the item's archive flag, state, assignees, linked branches, labels, open blockers and closing pull requests, with the overflow counts of each list. A changed "Attempt", "Run thread" or task key, an archived or relabelled item, or a new blocker means the old why no longer names this item, so nothing is written. No later read replaces this snapshot.
3. **The gate.** The why, the agent, `maxAttempts`, the item and its comments decide:

```bash
cat > <work>/gate.jq <<'EOF'
.[0] as $i | "\($i.content.repository.nameWithOwner)#\($i.content.number)" as $key
| $i.attempt.number as $raw
| (if $raw == null then null
   elif ($raw | type) != "number" or $raw <= 0 or $raw != ($raw | floor) then "invalid"
   else ($raw | floor) end) as $a
| (if ($a | type) == "number" then $a + 1 else null end) as $n
| def has($head; $k): any($comments[0][]; .body | startswith("\($head)\nAttempt: \($k)\n"));
  def ended: (.body // "") | split("\n") | any(.[]; rtrimstr("\r")
      | test("^Care: attempt \($a // 1)[,;].*ended by the owner\\.$"));
  if any($prs[0][] | select(.isCrossRepository == false); ended) then "owner the owner took the pull request over"
  elif $a != null and $a != "invalid" and has("Run restarted by the conductor."; $a) and (has("Run restart complete."; $a) | not)
    then "stop \($why); the restart to attempt \($a) did not finish, run: restart \($key) attempt \($a)"
  elif has("Run restarted by the conductor."; $n)
    then "stop \($why); attempt \($n) was already started, run: restart \($key) attempt \($n)"
  elif $a == "invalid" then "stop \($why); not restartable: Attempt is not a positive whole number"
  elif $n > $max then "stop \($why); attempts used up: \($a // 1) of \($max)"
  elif $a == null then "stop \($why); not restartable: Attempt is empty"
  elif any($i.content.assignees.nodes[]; .login == $agent) | not then "stop \($why); not restartable: \($agent) is not assigned"
  else "restart \($n)" end
EOF
jq -r --arg agent <agent> --arg why '<why>' --argjson max <maxAttempts> --slurpfile comments <work>/restart-comments.json \
  --slurpfile prs <work>/prs-<f>.json -f <work>/gate.jq <work>/restart-<f>.json
```

The fence prints one line. `owner`: a stuck item is `ok`, and a dead one is `stopped`, with the why and "the owner took the pull request over". A `stop` line: `stopped`, with the rest of the line as the reason. A `restart` line: go on with step 4. A non-positive or fractional "Attempt" is `invalid` and stops the item before the fresh-restart path; `1.0` is whole and still restarts. A whole attempt is used in its integer form for every comment and `Care:` line lookup and for the printed `restart <n>`, so `1.0` finds `Attempt: 1` and `Care: attempt 1`. No verdict of a `stuck` or `error` item writes before step 6 passes; step 7 starts a restart only after steps 4 to 6 pass.

4. **The facts.** A `branch-stop` line, an item the [Ready filter](#ready-filter) does not count as a task, or a `stop` of [Resume phase](#resume-phase): `stopped`, with the reason `<why>; <that reason>`, after step 6 for `stuck` and `error`.
5. **The model.** The model of the resume phase does not resolve: `report-only`, with the why and the model's owner step.
6. **The thread again, before any write.** For `stuck` and `error`, whenever steps 3 and 4 would stop or restart the item, make the two T3 reads of Stuck and its decision again, last, right before the first write. The recheck covers the stop path as well as the restart path: an exhausted or duplicate attempt, a not-assigned item, or a failed precondition is not written before it. Both reads require the exact launch key `<repo>#<issue> attempt <Attempt>` and a non-archived thread; an archived or renamed thread is `ok`, "the thread is gone or changed", and nothing is written for it. A failed read is `unknown`, with the error, and nothing is written. An answer other than the same reason is `ok`, "the thread works again": nothing is written, and the thread is not interrupted.
7. **The restart.** `restart <n>`, only after steps 4 to 6 pass: append `<repo>#<issue>` to `<work>/restarted.txt` before its first write, then run the [Restart writes](#restart-writes) as a fresh restart to `<n>`, in the wake's `<work>`. In Repair every successful write also runs `touch <work>/wrote`, so the board is read again.

A `stopped` item gets [Stop without a report](#stop-without-a-report) with its Step, its reason starting with the why and normalized as that section says, after step 6 when its reason is `stuck` or `error`. An `ok`, an `unknown` or a `report-only` writes nothing.

**Once per attempt.** The restart comment for `<n>` is the guard: once it exists, no wake starts attempt `<n>` again, and the gate stops the item as "attempt `<n>` was already started" before any write. A wake never resumes a restart.

**A failure.** A failed write or read-back stops that item, never the wake. `blocked` stays, the item is `failed`, with the writes that completed and the command `restart <repo>#<issue> attempt <n>` that resumes it.

## Reports

Advance judges phase reports. Collect them, drop the ones already stopped, keep the newest per item, then answer each one by [Switch](#switch). Anchor: `#reports`.

Advance runs only when Preflight has no [wake-wide gap](#preflight), the board was read whole by [Board](#board), and the implement model resolves by [Models](#models). Otherwise it answers no report and writes and sends nothing: its report line names the gap, and every report is judged again at the next wake.

### What a report is

A report is a line of an incoming message from another thread. In `t3_thread_read` with `view: "activity"`, such a message is an item with `type` `user_message` and a `senderThreadId`. `senderThreadId` is the sender. `sourceThreadId` is the thread that holds the item, not the sender, and is never used. A message without `senderThreadId` (typed by a person) holds no report, and neither does a message whose `senderThreadId` is `<conductor id>`.

Each line of the text is trimmed of white space at both ends, then matched whole against:

```text
^phase-done ([^/ ]+/[^# ]+)#([0-9]+) attempt=([0-9]+) phase=(plan|implement|closeout|care) seq=([0-9]+) head=([0-9a-f]{40})\r?$
```

The groups are the repository, the issue, the attempt, the phase, `seq` and `head`. Any other line that contains `phase-done` is malformed: it is answered `report-only`, with the reason malformed, and is never matched in part. So a `head` of 7 characters, two spaces between fields, or the fields in another order is malformed; a line with a trailing CR, or with spaces around it, matches.

A report is named by its message id and its line. One message may hold more than one report line.

### The items in a run

An item in a run is an open board issue that is not archived on the board and has a non-empty "Run thread". Its claim time is the latest `assigned` event by `<agent>` that assigned `<agent>`, from the issue's timeline. Write the claim times to `<work>/claims.json`, keyed by `<repo>#<issue>`; an issue whose timeline holds no such event gets an empty time:

```bash
set -o pipefail
: > <work>/unreadable.txt
: > <work>/phase-unknown.txt
jq -r '.[] | select(.isArchived != true and .content.__typename == "Issue" and .content.state == "OPEN"
  and ((.runThread.text // "") != "")) | "\(.content.repository.nameWithOwner) \(.content.number)"' <work>/board.json > <work>/running.txt
while read -r r i; do
  f="$(echo "$r" | tr / -)-$i"
  gh api "repos/$r/issues/$i/timeline" --paginate \
    --jq '.[] | select(.event == "assigned" and .actor.login == "<agent>" and .assignee.login == "<agent>") | .created_at' \
    > "<work>/timeline-$f.txt" || { echo "unreadable timeline $r#$i" >&2; echo "$r#$i" >> <work>/unreadable.txt; continue; }
  jq -n --arg k "$r#$i" --arg t "$(sort "<work>/timeline-$f.txt" | tail -n 1)" '{($k): $t}'
done < <work>/running.txt | jq -s 'add // {}' > <work>/claims.json
```

An issue with an empty time has no kept reports in this wake; only the triggering message can still name it. An `unreadable timeline` line also puts the issue in `<work>/unreadable.txt`, one `<repo>#<issue>` per line: none of its reports is judged in this wake (see [Judge](#judge)). Say both in the report.

### Collect

Read the conductor's own incoming messages: call `t3_thread_read` with `threadId` `<conductor id>`, `view` `"activity"`, `limit` 100, `runLimit` 50 and `maxCharsPerItem` 20000. Write each answer's `items` to `<work>/inbox-<k>.json`, with `<k>` 1, 2, …. The answer is newest first: for the next page, call again with `beforePosition` set to the answer's `earlierPosition`. **`runLimit` 50 is required:** without it the tool returns only the current run, and the scan silently misses phase reports from earlier runs. It is the host's maximum. Stop when `earlierPosition` is null, or when the oldest item of the page has an `updatedAt` earlier than the earliest time in `claims.json`. With no time in `claims.json`, read only the first page. An item with `textTruncated` true is read on with `itemId` and `textOffset` set to its `nextTextOffset`, and its text is joined before the parse.

A message that ends with the old sentence "Run one wake of the project-conductor skill for this repository." counts the same as one that ends with the new sentence: its report lines are collected and judged alike.

The triggering message is the `user_message` that started this wake, normally the newest one. Note its `messageId` as `<trigger>`. Then parse every report line:

```bash
cat > <work>/reports.jq <<'EOF'
def report_re: "^phase-done ([^/ ]+/[^# ]+)#([0-9]+) attempt=([0-9]+) phase=(plan|implement|closeout|care) seq=([0-9]+) head=([0-9a-f]{40})\r?$";
[ .[] | select(.type == "user_message" and (.senderThreadId // "") != "" and .senderThreadId != $me)
  | . as $m | (.text // "") | split("\n") | to_entries[]
  | (.value | gsub("^\\s+|\\s+$"; "")) as $line
  | select($line | contains("phase-done"))
  | {messageId: $m.messageId, position: $m.position, at: $m.updatedAt, sender: $m.senderThreadId,
     index: .key, line: $line, trigger: ($m.messageId == $trigger)}
    + ([$line | match(report_re)]
       | if length == 0 then {malformed: true}
         else .[0].captures | map(.string) as [$r, $n, $a, $p, $s, $h]
           | {malformed: false, repo: $r, issue: ($n | tonumber), attempt: ($a | tonumber),
              phase: $p, seq: ($s | tonumber), head: $h} end) ]
EOF
jq -s 'add | unique_by(.position)' <work>/inbox-*.json > <work>/inbox.json
jq --arg me <conductor id> --arg trigger <trigger> -f <work>/reports.jq <work>/inbox.json > <work>/reports.json
```

A `phase-done` line typed by a person in the triggering message is not a report: the wake's report says so, and nothing else is done with it.

### Recorded stops

A stop is recorded by its comment (see [Stop](#stop)). Read the agent's comments on every issue of the board that the reports name, each in its own repository:

```bash
set -o pipefail
jq -r --slurpfile board <work>/board.json '[.[] | select(.malformed == false) | . as $r
    | select(any($board[0][]; .content.__typename == "Issue"
                 and .content.repository.nameWithOwner == $r.repo and .content.number == $r.issue))
    | "\(.repo) \(.issue)"] | unique[]' <work>/reports.json > <work>/named.txt
while read -r r i; do
  gh api "repos/$r/issues/$i/comments" --paginate --jq '.[] | select(.user.login == "<agent>") | {body}' \
    | jq -s --arg r "$r" --argjson i "$i" 'map({repo: $r, issue: $i, body: (.body | gsub("\r"; ""))})' \
    || { echo "unreadable comments $r#$i" >&2; echo "$r#$i" >> <work>/unreadable.txt; }
done < <work>/named.txt | jq -s 'add // []' > <work>/stops.json
```

A report that names an issue not on the board reads no comments: the judge routes it `report-only not-a-task`.

An `unreadable comments` line puts the issue in `<work>/unreadable.txt`. No report of that issue is judged in this wake, because a second stop comment could follow: the judge script routes them `report-only unreadable`. Say so in the report.

### Judge

The script keeps, drops and routes the reports, in this order:

1. **Collect.** It keeps the reports of the triggering message, and every well-formed report that names an item in a run and is not older than that item's claim time. Every other report is left out, without a line.
2. **Drop recorded stops.** A report whose stop an agent comment records, by its message id, sender and line, is `recorded`, whether or not the label is still there. It is not judged again.
3. **Newest per item.** Of the reports from an item's "Run thread" whose attempt equals its "Attempt", only the newest (the highest `position`, then the latest line) is judged. The others are `superseded`: reported, never stopped. This holds for the triggering message too. When the newest is `recorded`, the next older one becomes the newest and is judged; this is intended: the stop comment names only the report it stopped, and the owner removing `blocked` is the decision to resume, so that report may act at the next wake.
4. **Judge the rest, one at a time.** That includes the reports from other senders, and the reports from the "Run thread" with a later attempt.

   A report for an earlier attempt than "Attempt" is `earlier-attempt`, whatever its sender and labels: it is never kept, superseded or stopped.

```bash
cat > <work>/judge.jq <<'EOF'
def val: if . == null then null else .name // .text // .number end;
def rank: {"plan": 1, "implement": 2, "closeout": 3, "care": 4}[. // ""];
def epoch: sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601;
def firstline: (.body // "") | (split("\n")[0] // "") | rtrimstr("\r");
($board[0]) as $items
| ($filter | split("\n") | map(select(. != "") | split(" ") | {key: .[0], value: (.[2] // .[1])}) | from_entries) as $verdict
| ($skip | split("\n") | map(select(. != ""))) as $unreadable
| def item: . as $r | first($items[] | select(.isArchived != true and .content.__typename == "Issue"
      and .content.repository.nameWithOwner == $r.repo and .content.number == $r.issue)) // null;
  def branch: .content as $c
    | if $c.linkedBranches.totalCount == 1 then $c.linkedBranches.nodes[0].ref.name
      elif $c.linkedBranches.totalCount == 0
           and $c.closedByPullRequestsReferences.totalCount == ($c.closedByPullRequestsReferences.nodes | length) then
        [$c.closedByPullRequestsReferences.nodes[]
         | select(.isCrossRepository == false and .headRepository.nameWithOwner == $c.repository.nameWithOwner) | .headRefName]
        | unique | if length == 1 then .[0] else null end
      else null end;
  def complete: any(.content.assignees.nodes[]; .login == $agent)
      and (.runThread | val | . != null and . != "") and (.attempt | val) != null
      and (.runPhase | val | rank) != null and branch != null;
  def recorded: . as $r | any($stops[0][] | select(.repo == $r.repo and .issue == $r.issue);
      .body | contains("Report: \($r.messageId) from \($r.sender)\n> \($r.line)\n"));
  def route($i):
    if .malformed then "report-only malformed"
    elif IN($unreadable[]; "\(.repo)#\(.issue)") then "report-only unreadable"
    elif $i == null
      or ($verdict["\(.repo)#\(.issue)"] // "not-task" | IN("not-task", "closed", "outline"))
      then "report-only not-a-task"
    elif ($i.phase | val) == "Planning" or ($i.content | firstline | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) then "report-only item-run"
    elif ($i | complete | not) then "report-only incomplete-claim"
    elif .attempt < ($i.attempt | val) then "earlier-attempt"
    elif $i.content.labels.totalCount > ($i.content.labels.nodes | length) then "blocked overflow:labels"
    elif any($i.content.labels.nodes[]; (.name | ascii_downcase) == "blocked") then "blocked"
    elif .sender != ($i.runThread | val) then "stop foreign-sender"
    elif .attempt != ($i.attempt | val) then "stop wrong-attempt"
    elif (.phase | rank) < ($i.runPhase | val | rank) then "handled"
    else "check" end;
  [ .[] | . as $r | (if .malformed then null else item end) as $i
    | ($claims[0]["\(.repo)#\(.issue)"] // "") as $since
    | select(.trigger or ($i != null and $since != "" and (.at | epoch) >= ($since | epoch)))
    | . + {own: ($i != null and .sender == ($i.runThread | val) and .attempt == ($i.attempt | val)),
           branch: (if $i == null then null else $i | branch end),
           answer: (if $i != null and recorded then "recorded" else route($i) end)} ]
  | (map(select(.own and .answer != "recorded")) | group_by([.repo, .issue]) | map(max_by([.position, .index]) | [.messageId, .index])) as $newest
  | .[] | if .own and .answer != "recorded" and (. as $r | any($newest[]; . == [$r.messageId, $r.index]) | not)
          then .answer = "superseded" else . end
  | [.answer, (if .malformed then "-" else "\(.repo)#\(.issue)" end), .messageId, .sender, .line, (.branch // "-")] | @tsv
EOF
jq -r --arg agent <agent> --slurpfile board <work>/board.json --slurpfile stops <work>/stops.json \
  --slurpfile claims <work>/claims.json --rawfile skip <work>/unreadable.txt --rawfile filter <work>/filter.txt -f <work>/judge.jq <work>/reports.json > <work>/judged.tsv
```

Each line is the route, the issue as `<repo>#<issue>` (`-` for a malformed line), the message id, the sender id, the line and the claimed branch (`-` when there is none). Every verdict is looked up by `<repo>#<issue>`, so a report for `b/y#5` is never judged by the facts of `a/x#5`. A task is an item the filter does not call `not-task`, `closed` or `outline`. A complete claim is an item assigned to `<agent>`, with "Run thread" and "Attempt" set, a "Run phase" of plan, implement, closeout or care, and a claimed branch.

The claimed branch is the item's one linked branch. GitHub unlinks that branch as soon as a pull request from it names the issue with a closing keyword, so when no branch is linked, the claimed branch is the `headRefName` of the closing pull requests that are not cross-repository and whose head repository is the issue's own `<repo>`, when they all name the same one. More than one linked branch, two such pull requests on different branches, none of either, or a list of closing pull requests that overflows its page leaves no claimed branch: the claim is incomplete. The start guard `taken` is unchanged: a linked branch or a trusted closing pull request already makes an item taken. The routes:

| Route | Next |
|---|---|
| `recorded` | Its stop is already recorded. One report line, nothing else. |
| `superseded` | A newer report from the "Run thread" for this attempt exists. One report line, nothing else. |
| `report-only malformed`, `report-only unreadable`, `report-only not-a-task`, `report-only incomplete-claim` | Answer `report-only`, with that reason. `unreadable`: the issue's timeline or comments could not be read; the report is judged again at the next wake. |
| `report-only item-run` | The item is a planning item or a plan item: an item run sends no phase report; nothing is switched. |
| `earlier-attempt` | A report for an earlier attempt than "Attempt". One report line, nothing else. |
| `blocked`, `blocked overflow:labels` | The item is labelled `blocked`, or its labels overflow their page. Advance does not act on it: "blocked, waiting for the owner". The report stays kept, and is judged at the first wake after the label is gone. An earlier-attempt report is never kept. |
| `stop foreign-sender`, `stop wrong-attempt` | Answer `stop` by [Stop](#stop). `stop wrong-attempt` is the route of a report for a later attempt than "Attempt"; the token keeps its name. |
| `handled` | Answer `handled`. |
| `check` | Go on in [Switch](#switch). |

Answer the lines one at a time, in the order of `judged.tsv`. Before every answer, `earlier-attempt` included, check whether the line's item is in `<work>/dead.txt`:

```bash
grep -qxF '<repo>#<issue>' <work>/dead.txt && echo dead || echo answer
```

`dead`: answer `report-only`, with the reason "its thread is gone", and write nothing for it in this wake. Otherwise run the `phase-unknown` check of [Care](#6-care) for the line's item. A listed item gets no continuation and no stop in this wake, and its report is answered `phase-unknown`; `phase-unknown` wins when `earlier-attempt` would also apply. An item that an answer of this wake stopped is not advanced by a later line of the same wake.

## Switch

Answer each judged report with the first answer that applies, in this order. A report of an item in `<work>/dead.txt` is answered `report-only`, with the reason "its thread is gone", before this order; so is a report of an item that the `phase-unknown` check of [Care](#6-care) lists, answered `phase-unknown`. Anchor: `#switch`.

| # | Answer | Applies when |
|---|---|---|
| 1 | `finish-switch` | The report is from the "Run thread" for the current "Attempt", "Run phase" is plan, and the thread already holds the apply message for this launch key: for an implement report, one whose lines hold `Launch key:` and `Phase: implement`, with any `Head:`; for a plan report, one whose lines hold `Launch key:` and the report's `Head:`. |
| 2 | `stop` | The report names a complete claim, and its sender is not the "Run thread", or its attempt is later than "Attempt", whatever the phase. |
| 3 | `handled` | The report is from the "Run thread" for the current "Attempt", and its phase is earlier than "Run phase". |
| 4 | `act` | Only a plan report while "Run phase" is plan, from the "Run thread" for the current "Attempt", with `seq` 1 and `head` equal to the remote head of the claimed branch, on a thread that is idle within 5 minutes. |
| 5 | `care` | Only an implement report while "Run phase" is implement, from the "Run thread" for the current "Attempt", with `seq` 2 and `head` equal to the remote head of the claimed branch. Answer `care`, as [Care](#6-care) writes it. |
| 6 | `not-idle` | Everything for `act` matches, but the thread still runs after 5 minutes, or the switch is refused. |
| 7 | `stop` | The report is from the "Run thread" for the current "Attempt", and its `seq` or `head` does not match, or its phase is later than "Run phase". |
| 8 | `report-only` | The line is malformed; it names an issue that is not a task on this board, or whose claim is incomplete; its route is `report-only item-run` (the item is a planning item or a plan item, and an item run sends no phase report); or it is a matching report for a phase after implement: "not handled in M1". |

`judged.tsv` already gives answers 2, 3 and 8 where the board read decides them. Answer 1 cannot apply to those routes: it needs the "Run thread", the current "Attempt" and a "Run phase" of plan, so no report is earlier than "Run phase". A `check` report is from the "Run thread" for the current "Attempt", and its phase is not earlier than "Run phase". For it, take these steps in order. `<run thread>`, `<attempt>` and `<item id>` are the `run-thread=`, `attempt=` and `item=` values this prints for the item (`attempt=` is the whole number):

```bash
jq -r --arg r <repo> --argjson n <issue> '.[] | select(.content.repository.nameWithOwner == $r and .content.number == $n)
  | "item=\(.id) run-thread=\(.runThread.text // "") attempt=\(.attempt.number | if . == null then "" else floor end)"' <work>/board.json
```

`<branch>` is the claimed branch, the last column of `judged.tsv`; `<head>`, `<phase>` and `<seq>` from the report. The launch key is `<repo>#<issue> attempt <attempt>`.

### 1. A half-done switch

Only when "Run phase" is plan. Read the run thread's activity, as in [Collect](#collect) but with `threadId` `<run thread>`, back to the item's claim time, into `<work>/thread-<owner>-<name>-<issue>-<k>.json`. Then:

```bash
jq -s 'add' <work>/thread-<owner>-<name>-<issue>-*.json > <work>/thread-<owner>-<name>-<issue>.json
jq -e --arg me <conductor id> --arg key "<repo>#<issue> attempt <attempt>" --arg head <head> --arg phase <phase> '
  any(.[]; .type == "user_message" and .senderThreadId == $me
      and ((.text // "") | split("\n") | map(rtrimstr("\r"))
           | index("Launch key: \($key)") != null
             and (if $phase == "implement" then index("Phase: implement") != null
                  else index("Head: \($head)") != null end)))' <work>/thread-<owner>-<name>-<issue>.json
```

`true`: an earlier wake sent the apply message and stopped before its last write. Answer `finish-switch`: write "Run phase" implement and read it back, as in [Act](#5-act), step 4. Nothing is waited for, switched or sent. When that write or its read-back fails, append `<item id>` to `<work>/phase-unknown.txt` and end the item for this wake: nothing more is written for it. A plan report's `finish-switch` ends there, as today. For an implement report, a successful read-back goes on: judge the same report again from step 2 against "Run phase" implement, so its care report can still be answered `care` in this wake. `<phase>` is the report's phase; Act step 3's read-back passes `plan`.

### 2. The phase and `seq`

One decision fence answers steps 2 and 3, run twice: first without a remote head, then again with one. `<phase>`, `<seq>` and `<head>` are the report's; `<Run phase>` is the item's "Run phase" last read back in this wake, the board read's value only when none was read back; `<branch>` is the claimed branch. Run it with `<remote head or empty>` empty, before the claimed branch's remote head is read in step 3:

```bash
cat > <work>/next.jq <<'EOF'
def place: {"plan": 1, "implement": 2, "closeout": 3, "care": 4}[.];
if ($phase | place) > ($run_phase | place) then "stop phase \($phase) is later than Run phase \($run_phase)"
elif $seq != ($phase | place) then "stop seq=\($seq), but phase \($phase) expects seq=\($phase | place)"
elif $remote == "" then "read-head"
elif $head != $remote then "stop head \($head) is not the remote head \($remote) of \($branch)"
elif $phase == "plan" then "wait"
elif $phase == "implement" then "care"
else "report-only not handled in M1" end
EOF
jq -nr --arg phase <phase> --arg run_phase '<Run phase>' --argjson seq <seq> --arg head <head> \
  --arg remote '<remote head or empty>' --arg branch <branch> -f <work>/next.jq
```

`read-head`: the phase is not later than "Run phase", and `seq` is the phase's place in `plan, implement, closeout, care` (plan 1, implement 2, closeout 3, care 4); go on to step 3. Any other line begins `stop ` and is a stop whose reason is the rest of the line, as the [Stop](#stop) table gives it.

### 3. The head

Read the remote head of the claimed branch:

```bash
gh api repos/<repo>/git/ref/heads/<branch> --jq .object.sha 2> <work>/err      # <remote head>
```

`gh api` exits 1 for a 404 and for every other failure alike, so tell them apart by its error output. A failure whose `<work>/err` holds `HTTP 404` (`grep -q 'HTTP 404' <work>/err`): answer `stop`, with the reason "<branch> has no remote head". Any other failure (a 5xx, a rate limit, the network) is never a stop: answer `report-only`, with the reason "the head could not be read", write nothing, and judge the report again at the next wake.

Only after `gh api` printed the remote head, run the fence of [step 2](#2-the-phase-and-seq) again with `<remote head or empty>` that head. The head `gh api` printed must equal `<head>`: the fence's `stop head …` answers `stop`, with the reason "head <head> is not the remote head <remote head> of <branch>". `wait`: go on to step 4. `care`: answer `care`, as [Care](#6-care) writes it. `report-only not handled in M1`: answer `report-only`, with the reason "not handled in M1", and write nothing.

### 4. Wait for the thread

The report is sent from inside the reporting thread's own turn, so wait up to 5 minutes for the turn to end. Note the start:

```bash
date +%s%3N      # <t0>, in milliseconds
```

Then loop:

1. Call `t3_thread_read` with `threadId` `<run thread>` and `limit` 1. The thread is idle when `thread.activeRunId` is null, `thread.pendingBackgroundTasks` is empty and `thread.pendingRequestCount` is 0. Idle: leave the loop.
2. The remaining wait is 300000 minus (`date +%s%3N` minus `<t0>`). When it is 0 or less, answer `not-idle`.
3. Call `t3_thread_wait` with `threadId` `<run thread>` and `timeoutMs` set to the remaining wait. It may return early, with or without `timedOut`, so go back to 1 until 300000 ms have passed in total.

`not-idle` writes nothing and sends nothing. The report stays kept and is judged again at the next wake.

When the thread is idle, read the remote head again as in step 3. A moved head answers `stop`, with the reason of step 3.

### 5. Act

Do these in order. A failure stops the item here: report it with the steps that completed. The order leaves every state for a later wake to finish: before the send, it acts again; after the send, it finishes the switch.

1. **The change folder.** List the folders under `openspec/changes/` that the branch adds at `<head>`, leaving out `archive`:

   ```bash
   gh api repos/<repo>/compare/<default>...<head> --paginate --jq '.files[]? | select(.status=="added") | .filename' \
     > <work>/added-<owner>-<name>-<issue>.txt; echo "exit $?"
   ```

   First the read alone. An exit other than 0 is a failed read (a 404, a 5xx, a rate limit, the network): report it, write nothing, answer `report-only` with the reason "the compare could not be read", and judge the report again at the next wake. It is never a stop. Only after `exit 0`, filter the saved list:

   ```bash
   sed -nE 's#^openspec/changes/([^/]+)/.+#\1#p' <work>/added-<owner>-<name>-<issue>.txt | grep -vx archive | sort -u
   ```

   It must print exactly one `<change>`. No line: answer `stop`, with the reason "the branch adds no change folder under openspec/changes/ at <head>". Several: answer `stop`, with the reason "the branch adds several change folders at <head>: <names>". Either stop comes before any switch.

2. **Switch the model.** Call `t3_thread_configure` with `threadId` `<run thread>` and `modelSelection` `<implement model>`. T3 refuses while a turn is active or a background command runs: a refusal answers `not-idle`, and nothing is written. Read back with `t3_thread_configure` with only `threadId`: its `modelSelection` has the `instanceId` and `model` of `<implement model>`, and its `options` hold the option id of `<implement model>` with its effort as value: an entry `{id, value}` when the read returns an array (the form seen so far), or that key when it returns an object; other entries, such as `fastMode`, are ignored.

3. **Send the apply instruction.** Call `t3_thread_send`:

   ```json
   {"threadId": "<run thread>", "message": "<the apply instruction>", "mode": "queue", "freshContext": true}
   ```

   The apply instruction is in [Instructions](#instructions), with `<change folder>` set to `openspec/changes/<change>/`. `<c>` is the implement model's command character. Read back with the check of [step 1](#1-a-half-done-switch), passing `--arg phase plan`, which must print `true`.

4. **"Run phase" implement.** The ids come from `<work>/fields.json`:

   ```bash
   jq -r '.fields[] | select(.name == "Run phase") | .id, (.options[] | select(.name == "implement") | .id)' <work>/fields.json   # <run phase field>, <implement>
   gh project item-edit --id <item id> --project-id <project id> --field-id <run phase field> --single-select-option-id <implement>
   ```

   Read back with `reread <owner> <name> <issue> <work>/after-<owner>-<name>-<issue>.json` and the state print of [Claim](#claim): `run-phase=implement`.

Answer `act`. The report lists the item with its thread id and the change folder.

### 6. Care

A matching implement report moves "Run phase" from `implement` to `care`. Nothing else happens: no idle wait, no change folder, no model switch and no message. The field and option ids come from `<work>/fields.json`, as in [Act](#5-act) step 4, and the read-back is the one of [Claim](#claim):

```bash
field=$(jq -r '.fields[] | select(.name == "Run phase") | .id' <work>/fields.json)
care=$(jq -r '.fields[] | select(.name == "Run phase") | .options[] | select(.name == "care") | .id' <work>/fields.json)
if gh project item-edit --id <item id> --project-id <project id> --field-id "$field" --single-select-option-id "$care" \
  && reread <owner> <name> <issue> <work>/after-<owner>-<name>-<issue>.json \
  && jq -e '.[0].runPhase.name == "care"' <work>/after-<owner>-<name>-<issue>.json > /dev/null; then
  echo care-written
else
  echo <item id> >> <work>/phase-unknown.txt
  echo care-failed
fi
```

`care-written`: print the state of the read-back with the state print of [Claim](#claim), which must read `run-phase=care`, and answer `care`. The report lists the item with its thread id.

`care-failed`: the write or its read-back failed, so the item's "Run phase" is unknown and its read-back file is neither printed nor trusted. Go straight to reporting the failed `care` answer: report it like a failed [Act](#5-act) step, with the answer `care` and the failed command as its detail. Nothing is printed and nothing more is written for the item, and the report is judged again at the next wake, still its newest kept one.

**`phase-unknown`.** The item id goes to `<work>/phase-unknown.txt`, one per line, at a failed write or read-back of this step, and at a failed `finish-switch` write of `implement` or its read-back ([step 1](#1-a-half-done-switch)). Act step 4's write of `implement` appends nothing. [The items in a run](#the-items-in-a-run) resets the file at the start of every wake, so a reused `<work>` folder carries none over. Before Advance answers any report of an item, whatever its route, it runs this check:

```bash
grep -qxF '<item id>' <work>/phase-unknown.txt 2>/dev/null && echo phase-unknown || echo answer
```

`phase-unknown`: the item gets no continuation and no stop in this wake, and its report is answered `phase-unknown`, before the answer order and before `earlier-attempt`. A missing file means no item is listed. `answer`: answer the report as usual.

## Stuck

Stuck restarts a task whose live thread stopped working. It runs after Advance and before Start, on each item whose line in `<work>/repair.tsv` is `ok` or `recorded`, in "Run phase" `plan` or `implement` (the value last read back in this wake). Advance goes first because a planned thread that waits for its switch is idle, and looks stuck until its kept report is answered. Anchor: `#stuck`.

Stuck does not run in a wake whose Advance did not run: a [wake-wide gap](#preflight), a board read that failed, an implement model that does not resolve, or conductor activity that could not be read. The wake's report says why, and no thread is judged. An item in `care` is never judged: its watch wakes it. A `blocked` item is not in the [Repair scope](#repair-scope), so it is never restarted. When the owner removes the label from a long idle item, they should tell its thread to go on first, or the next wake judges it stuck.

Every line of Stuck goes to `<work>/stuck.tsv`, one per item, as `<repo>#<issue>\t<action>\t<detail>`, with the actions `ok`, `restarted`, `stopped`, `skip`, `unknown`, `report-only` and `failed`. `<f>` is `<owner>-<name>-<issue>`. Take the items of the scope one at a time.

**Reports come first.** An item is skipped in this wake when Advance still had, or could not read, a report of it:

```bash
grep -qxF '<repo>#<issue>' <work>/unreadable.txt && echo "skip unreadable" ||
  awk -F'\t' -v k='<repo>#<issue>' '$2 == k && $1 !~ /^(recorded|superseded|earlier-attempt|handled|report-only item-run)$/ {print "skip report " $1; f = 1; exit}
    END {if (!f) print "judge"}' <work>/judged.tsv
```

`skip unreadable`: the item's timeline or comments could not be read this wake; the item is `skip`, with "unreadable reports". `skip report <route>`: a judged report of the item still holds that route; the item is `skip`, with "report <route>". `judge`: go on. The routes `recorded`, `superseded`, `earlier-attempt`, `handled` and `report-only item-run` need no action of Advance, so a line with one of them does not hold the item back.

**The look.** Run [Look before the first write](#repair) for the item, as Repair does: `reread <owner> <name> <issue> <work>/stuck-item-<f>.json` must print no difference, and the scope must still print `<repo>#<issue> repair`. A failed read, a difference or another line is `unknown`, "changed during the wake". Nothing is written.

**The thread, last.** Right before the decision, read the thread twice and save both answers whole: `t3_thread_read` with `threadId` the "Run thread", `view` `"activity"`, `limit` 1 and `runLimit` 1 into `<work>/stuck-<f>.json`; and `t3_pending_request` with `action` `"list"` and the same `threadId` into `<work>/pending-<f>.json`. A failed read is `unknown`, with the error. The read must show `thread.archived` false and `thread.title` exactly the launch key `<repo>#<issue> attempt <Attempt>`: an archived or renamed thread is deferred, the fence answers `ok`, and nothing is written for it.

**The decision.** `<Run phase>` is the item's "Run phase" last read back in this wake; `<launch key>` is `<repo>#<issue> attempt <Attempt>`; `<reconcileMinutes>` is the settings block's. The fence prints one line:

```bash
cat > <work>/stuck.jq <<'EOF'
def epoch: sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601;
.thread as $t | (.recentRuns // [] | max_by(.requestedAt)) as $run
| ([.items[]?.updatedAt, $run.requestedAt, $run.startedAt, $run.completedAt, $t.createdAt]
   | map(select(. != null) | epoch) | max) as $last
| if ($t.archived // false) then "ok Run thread \($t.threadId) is archived"
  elif $t.title != $key then "ok Run thread \($t.threadId) is titled \($t.title), not \($key)"
  elif ($phase | IN("plan", "implement") | not) then "ok Run phase \($phase)"
  elif $t.activeRunId != null or ($t.status | IN("preparing", "queued", "starting", "running", "waiting")) then "ok \($t.status)"
  elif $t.pendingRequestCount > 0 or ($pending[0].requestIds | length) > 0 then "ok pending request"
  elif $run.status == "failed" then "error the newest turn of Run thread \($t.threadId) failed"
  elif ($t.pendingBackgroundTasks | length) > 0 or $t.blockedOnThreadWait == true then "ok background work"
  elif $now - $last > 2 * $minutes * 60 then "stuck Run thread \($t.threadId) is unchanged since \($last | todateiso8601)"
  else "ok idle since \($last | todateiso8601)" end
EOF
jq -r --arg phase '<Run phase>' --arg key '<launch key>' --argjson now "$(date -u +%s)" --argjson minutes <reconcileMinutes> \
  --slurpfile pending <work>/pending-<f>.json -f <work>/stuck.jq <work>/stuck-<f>.json
```

The newest activity is the latest of the newest activity item's `updatedAt` and the newest run's `requestedAt`, `startedAt` and `completedAt`, plus `thread.createdAt`; `thread.updatedAt` is not used, because it also moves when a thread is settled or renamed. `failed` is checked before background work, since a failed turn's leftovers do not make it work again. A pending request beats `failed`; `interrupted` and `cancelled` follow the time rule.

A `stuck ...` line or an `error ...` line is the reason `stuck` or `error`, with the rest of the line as the why, and the item goes through [Automatic restart](#automatic-restart) with Step `Restart`. Its action is `restarted` when the gate starts it. Otherwise the action is the gate's: `stopped`, `report-only`, `unknown` or `failed`, with its detail. The gate's `ok` is `ok` too: with "the thread works again" when its second read no longer finds the same reason, with its detail when it finds the owner has taken the pull request over, and with the fence's archived or renamed line when the thread changed. Every other line is `ok`, with the line as its detail.

The wake's report lists every line of `stuck.tsv`, or why the step did not run.

## Refresh

Refresh tells a run that is still in planning when the board's `model.review` changed. It runs right after [Stuck](#stuck) and before Start, on each item whose line in `<work>/stuck.tsv` is `ok` and whose "Run phase", last read back in this wake, is `plan`. It does not run when Stuck did not run. It writes nothing on GitHub, and it never resolves the review cell. Anchor: `#refresh`.

Every line of Refresh goes to `<work>/refresh.tsv`, one per item, as `<repo>#<issue>\t<action>\t<detail>`, with the actions `same`, `sent`, `wait`, `unknown` and `failed`. `<f>` is `<owner>-<name>-<issue>`, and `<launch key>` is `<repo>#<issue> attempt <Attempt>`. Take the items one at a time.

**The read.** Call `t3_thread_read` with `threadId` the "Run thread", `view` `"messages"`, `limit` 100, `runLimit` 50 and `maxCharsPerItem` 20000. Save the whole answer to `<work>/refresh-<f>-1.json`. When it holds no message of the conductor with the line `Launch key: <launch key>` and a `Review model:` line, and `earlierPosition` is not null, read the next page with `beforePosition` set to it into `<work>/refresh-<f>-2.json`, and so on. A failed read is `failed`, with the error.

**The decision.** The newest message of the conductor with the launch key and a `Review model:` line holds the cell the run was told last: the [start, planning or close instruction](#start) or a later [refresh message](#refresh-message). The pending requests are the `<work>/pending-<f>.json` that [Stuck](#stuck) saved in this wake. The fence prints one line:

```bash
cat > <work>/refresh.jq <<'EOF'
def cell: if . == null or . == "" then "none" else . end;
($settings[0].model.review | cell) as $new
| .[0].thread as $t
| ([.[].items[]? | select(.type == "user_message" and .senderThreadId == $me)
    | {position, lines: ((.text // "") | split("\n") | map(rtrimstr("\r")))}
    | select(.lines | index("Launch key: \($key)") != null)
    | .told = ([.lines[] | select(startswith("Review model: ")) | ltrimstr("Review model: ") | sub("\\s+$"; "")] | first)
    | select(.told != null)] | max_by(.position)) as $last
| if $t.archived == true or $t.title != $key then "wait the thread is archived or renamed"
  elif $last == null then "unknown no instruction with a review model found"
  elif ($last.lines | index("Phase: implement")) != null then "wait the apply instruction was sent"
  elif $last.told == $new then "same \($new)"
  elif $t.pendingRequestCount > 0 or ($pending[0].requestIds | length) > 0 then "wait pending request"
  elif $t.activeRunId == null and $t.blockedOnThreadWait != true and ($t.pendingBackgroundTasks | length) == 0 then "wait the thread is not working"
  else "send \($last.told) -> \($new)" end
EOF
jq -rs --arg me '<conductor id>' --arg key '<launch key>' --slurpfile settings <work>/settings.json \
  --slurpfile pending <work>/pending-<f>.json -f <work>/refresh.jq <work>/refresh-<f>-*.json
```

- `same`, `wait` and `unknown` send nothing; the rest of the line is the detail. A `wait` item is looked at again at the next wake. A thread that is not working has reported its plan, and then the [apply instruction](#apply) carries the new cell, or it has stopped, and then a message would only reset the time [Stuck](#stuck) measures.
- `send`: call `t3_thread_send` with the [refresh message](#refresh-message). Mode `auto` reaches the running turn; `queue` would wait until planning is over. `freshContext` is left out on purpose, since the run keeps its context:

```json
{"threadId": "<run thread>", "message": "<the refresh message>", "mode": "auto"}
```

**The read-back.** Remove `<work>/refresh-<f>-*.json`, read again and run the fence again: the line must be `same` with the new cell. Then the item is `sent`, with `<old cell> -> <new cell>` and the thread id. A failed send or another line is `failed`, with the error or the line. The next wake looks again, and a second message with the same cell changes nothing in the thread.

The wake's report lists every line of `refresh.tsv`, or why the step did not run.

## Parked

A parked task waits for the owner because a criterion needs a real device or account: its thread asked by `task-run`'s [Park](../../task-run/references/ask-owner-github.md#park). The step lists the parked items in every wake, and tells the owner once when nothing else can run. It runs after Start, or where Start would have run, and needs only the board read whole; without it the report says "not read". It writes nothing on GitHub. Anchor: `#parked`.

**Read.** An item is parked when its issue is open, not archived on the board and labelled `blocked`, and the newest protocol comment of `<agent>` on it is a question whose fourth line is `Parked: <reason>.`. The line counts with or without its final full stop, and not without a reason. A `Parked:` line further down is part of the question's text. The protocol comments that count are a question, an answer, a conductor stop and a started restart, so an answered question, or one from before a stop or a restart, no longer parks the item. The labels of an issue with more of them than the board read returned are read whole first. A board that cannot be read as an array fails the fence: it exits non-zero and writes no `parked.txt` and no `parked.json`, so the report says "not read", as it does for an unread whole board:

```bash
: > <work>/parked-unreadable.txt
fail() {
  rm -rf <work>/parked.json <work>/parked.txt <work>/parked-read <work>/parked.json.tmp <work>/parked.txt.tmp
  exit 1
}
unreadable() {
  echo "$1" >> <work>/parked-unreadable.txt || fail
}
rm -rf <work>/parked.json <work>/parked.txt <work>/parked-read <work>/parked.json.tmp <work>/parked.txt.tmp || fail
cat > <work>/parked.jq <<'EOF'
def comment: (type == "object") and ((.id | type) == "number")
  and ((.user | type) == "object") and (.user | try (.login | type == "string") catch false)
  and ((.body | type) == "string");
if length > 0 and all(.[]; type == "array") then add else error("the comments were not read whole") end
| if all(.[]; comment) then . else error("a comment was not read whole") end
| map(select(.user.login == $agent) | {id, url: .html_url, body: ((.body // "") | gsub("\r"; ""))}) | sort_by(.id)
| (map(select(.body | test("^(Question from the task thread|Answer from the task thread|Run stopped by the conductor|Run restarted by the conductor)\\.(\n|$)"))) | last) as $q
| select($q != null and ($q.body | startswith("Question from the task thread.")))
| ($q.body | split("\n")[3] // "") as $line | select($line | test("^Parked: .*[^. ]"))
| {repo: $r, issue: $i, phase: $p, question: $q.id, url: $q.url, reason: ($line | ltrimstr("Parked: ") | sub("[. ]+$"; ""))}
EOF
jq -e 'type == "array"' <work>/board.json > /dev/null \
  && jq -r '.[] | select(.isArchived != true and .content.__typename == "Issue" and .content.state == "OPEN")
    | (.content.labels.totalCount > (.content.labels.nodes | length)) as $more
    | select($more or any(.content.labels.nodes[]; (.name | ascii_downcase) == "blocked"))
    | "\(.content.repository.nameWithOwner) \(.content.number) \(.runPhase.name // "plan") \(if $more then "check" else "blocked" end)"' \
    <work>/board.json > <work>/blocked.txt \
  || fail
: > <work>/parked-items.jsonl || fail
while read -r r i p l; do
  if [ "$l" = check ]; then
    if gh api "repos/$r/issues/$i/labels" --paginate > <work>/parked-labels.json; then
      l=$(jq -rs 'if length > 0 and all(.[]; type == "array") then (add | if any(.[]; (.name | ascii_downcase) == "blocked") then "blocked" else "no" end) else error("the labels were not read whole") end' <work>/parked-labels.json) \
        || { unreadable "$r#$i"; continue; }
    else
      unreadable "$r#$i"
      continue
    fi
    [ "$l" = blocked ] || continue
  fi
  if gh api "repos/$r/issues/$i/comments" --paginate > <work>/parked-comments.json; then
    jq -cs --arg agent '<agent>' --arg r "$r" --argjson i "$i" --arg p "$p" -f <work>/parked.jq <work>/parked-comments.json >> <work>/parked-items.jsonl \
      || unreadable "$r#$i"
  else
    unreadable "$r#$i"
  fi
done < <work>/blocked.txt
jq -s 'sort_by(.question)' <work>/parked-items.jsonl > <work>/parked.json.tmp \
  && mv <work>/parked.json.tmp <work>/parked.json \
  || fail
jq -r '.[] | "- [\(.repo)#\(.issue)](\(.url)): \(.reason). Resumes in phase: \(.phase)."' <work>/parked.json > <work>/parked.txt.tmp \
  && mv <work>/parked.txt.tmp <work>/parked.txt \
  || fail
cat <work>/parked.txt \
  && : > <work>/parked-read \
  || fail
```

The lines of `<work>/parked.txt` are the report's Parked list. An issue in `<work>/parked-unreadable.txt` is listed as "unreadable": its labels or comments could not be read to the end, which includes an answer that is empty or not a list of pages, and a comment page entry that is not an object with a numeric `id`, an object `user` whose `login` is a string, and a `body` that is a string. The fence publishes its list only when it finishes: it writes `<work>/parked.json.tmp` and `<work>/parked.txt.tmp` and moves each onto its path, and removes `<work>/parked.json`, `<work>/parked.txt` and `<work>/parked-read` and exits non-zero when the list cannot be built or rendered, when an earlier list or marker cannot be removed, or when it cannot truncate `<work>/parked-items.jsonl`, so rows from an earlier attempt are never published. Only its last step writes `<work>/parked-read`; a hold for one item's labels or comments stays a line of `<work>/parked-unreadable.txt`, not a failed fence.

**The set reported last.** Every wake report carries it in its line `Parked reported: <questions>.`, the ids of the question comments of the last parked message, or `none`. It stands directly under the report's heading, so only the first non-empty line under a message's `## Wake: board ` heading counts: a matching line further down, in a quoted example or below the Trigger line, is passed over. A heading inside a fenced code block is quoted text, not a report: a fence opens on a run of three or more backticks or tildes, with optional text after it, and closes on a line of the same character whose run is at least as long. A closing fence may be indented by at most 3 spaces, or by 3 more than a list-item fence's own indent. A fence belongs to the nearest list marker above it that can hold it: the fence's indent must reach the marker's content indent, counted from the marker line, and every line between them must be blank, indented at least that far, or a lazy continuation, a line whose line above is not blank and which is neither a marker nor a block start. So a `10. Example:` item does not hold a fence at two spaces, an indented paragraph, a quote or a lazy continuation keep the fence in the item, and a paragraph after a blank line keeps it out. A line below that content indent keeps the marker from holding the fence when it is a marker or a block start: a heading, a quote, a break or another fence. A fence that opens inside a list item also ends at the first non-blank line indented less, which is then read as usual, as a heading or a new fence; another fence ends only on its closing run. Only a marker outside a fence can own one: a marker line quoted inside an earlier fence never claims a later fence. Read this thread's own messages, newest first: call `t3_thread_read` with `threadId` `<conductor id>`, `view` `"messages"`, `limit` 20, `runLimit` 50 and `maxCharsPerItem` 2000, write each answer's `items` to `<work>/parked-scan-<k>.json`, with `<k>` 1, 2, …, and run:

```bash
scan_ok=1
for page in <work>/parked-scan-*.json; do
  [ -s "$page" ] && jq -e 'type == "array"' "$page" > /dev/null || { scan_ok=0; break; }
done
if [ "$scan_ok" = 1 ]; then
  jq -rs 'if all(.[]; type == "array") then add else error("a history page was not read whole") end | map(select(.type == "assistant_message") | . as $m
    | ((.text // "") | gsub("\r"; "")) as $t
    | ($t | split("\n")) as $l
    | def spaces: (match("^ *")).length;
      def marker: test("^ *([-*+]|[0-9]+[.)]) +");
      def content: (match("^ *([-*+]|[0-9]+[.)]) +")).length;
      def block: test("^ {0,3}(#{1,6}[ \t]|>|`{3,}|~{3,}|([-*_] *){3,}$)");
      def container($i; $n; $outside):
        ([$l[:$i] | to_entries | reverse[] | select($outside[(.key | tostring)])]) as $before
        | def fits($k; $c):
            all(range($k + 1; $i);
              . as $j
              | ($l[$j] | test("^[ \t]*$"))
                or (($l[$j] | spaces) >= $c)
                or ((($l[$j] | marker) | not) and (($l[$j] | block) | not)
                    and (($j == $k + 1) or ($l[$j - 1] | test("^[ \t]*$") | not))));
        (reduce $before[] as $e ({item: false};
            if .item then .
            else $e.value as $ln
              | if ($ln | marker) then
                  (if (($ln | content) <= $n and fits($e.key; ($ln | content))) then .item = true else . end)
                else . end
            end)).item;
      def judge($i; $ln; $outside):
        .outside[($i | tostring)] = true
        | if ($ln | startswith("## Wake: board ")) then .heads += [$i]
        elif ($ln | test("^ {0,3}(`{3,}|~{3,})")) then
          ($ln | match("^ {0,3}(`{3,}|~{3,})").captures[0].string) as $f
          | ($ln | spaces) as $n
          | .fence = {char: $f[0:1], len: ($f | length), indent: $n, item: container($i; $n; $outside)}
        else . end;
      ($l | to_entries | reduce .[] as $e ({fence: null, heads: [], outside: {}};
        if .fence != null then
          ("^ {0," + ((if .fence.item then .fence.indent + 3 else 3 end) | tostring) + "}" + (if .fence.char == "`" then "`" else "~" end) + "{" + (.fence.len | tostring) + ",}[ \t]*$") as $close
          | if ($e.value | test("^[ \t]*$")) then .
            elif (.fence.item and (($e.value | spaces) < .fence.indent)) then .fence = null | judge($e.key; $e.value; .outside)
            elif ($e.value | test($close)) then .fence = null
            else . end
        else judge($e.key; $e.value; .outside) end)) as $scan
    | ($scan.heads[0] // null) as $head
    | (if $head == null then [] else $l[$head + 1:] | map(select(test("^[ \t]*$") | not)) end) as $lines
    | ($lines | first) as $line
    | if ($line != null and ($line | test("^Parked reported: (none|[0-9]+( [0-9]+)*)\\.$"))) then {at: $m.position, set: ($line | ltrimstr("Parked reported: ") | rtrimstr("."))}
      elif $m.textTruncated and (($lines | length) == 0 or (($t | endswith("\n") | not) and ($lines | length) <= 1)) then {at: $m.position, set: "cut \($m.itemId)"}
      else empty end)
  | max_by(.at) | .set // empty' <work>/parked-scan-*.json > <work>/parked-last.txt \
    || echo unknown > <work>/parked-last.txt
else
  echo unknown > <work>/parked-last.txt
fi
cat <work>/parked-last.txt
```

`cut <itemId>`: the text read ends before the first line under the report's heading is complete, or before any heading. Read that item on with `itemId` and `textOffset` set to its `nextTextOffset` and `maxCharsPerItem` 20000, join the text in its scan file with the `textTruncated` and `nextTextOffset` of the new answer, and run it again. The end of the text is the evidence: a text that ends with a newline has a complete last visible line, so a single complete non-marker first line is passed over; a cut is due when nothing but blanks follows the heading, or when the text does not end with a newline and at most one non-blank line follows, a partial marker included. A read cut inside a fence has no unfenced heading yet, so it is read on with the rest of the message. No output: read the next page, with `beforePosition` set to the answer's `earlierPosition`, and run it again. When `earlierPosition` is null, or 5 pages were read, and nothing was printed, the set is `none`: `echo none > <work>/parked-last.txt`. `runLimit` does not bound the paging: `beforePosition` reaches the thread's start (checked 2026-12-07); the 5 pages are the bound. A failed read, a scan file the parser cannot read, an empty or blank scan file, and a page that is not a list of messages, such as `null`, write `unknown` to `<work>/parked-last.txt`. The previous wake's report normally holds the line, so one page is enough; only the first wake with this step reads all 5.

**Decide.** `<start ran>` is `yes` when the Start step ran in this wake, also when it claimed nothing, and `no` when a gap, a failed read or the end of the board skipped it:

```bash
if [ '<start ran>' != yes ]; then echo "hold: Start did not run"
else
  ready=0
  grep -qE ' (start$|skip (no-project:|gap:projects:|overflow:|taken:|untrusted$))' <work>/filter.txt || ready=$?
  if [ "$ready" = 0 ]; then echo "hold: an item is Ready"
  elif [ "$ready" != 1 ]; then echo "hold: the Ready filter could not be read"
  elif [ -s <work>/parked-unreadable.txt ]; then echo "hold: an item is unreadable"
  elif [ ! -f <work>/parked-read ]; then echo "hold: the parked list is unreadable"
  elif ! jq -e 'type == "array"' <work>/parked.json > /dev/null 2>&1; then echo "hold: the parked list is unreadable"
  else jq -r --rawfile last <work>/parked-last.txt '(map(.question | tostring) | join(" ")) as $set | ($last | rtrimstr("\n")) as $last
    | if length == 0 then "none"
      elif ($last | test("^(none|[0-9]+( [0-9]+)*)$") | not) then "hold: the set reported last is unreadable"
      elif $set == $last then "reported"
      else "send \($set)" end' <work>/parked.json
  fi
fi
```

`hold`, `none` and `reported` send nothing. Every Ready item holds the message: a `start` line, also one that found no free slot or whose claim was skipped, and a `skip` whose reason is a repository finding or a start guard, which the [Ready filter](#ready-filter) applies only to a Ready item. A `<work>/filter.txt` that cannot be read holds it too: the wake cannot show that no item is Ready. So does a `<work>/parked.json` that cannot be read as an array, or a `<work>/parked-read` that the Read did not write: the wake cannot show the set of waiting questions. The report names what keeps it from starting. An item still running in another slot does not hold the message.

**Send.** On `send <questions>`, send one message with the T3 tool `send_to_user` in this thread, after the automatic trigger check, right before the wake report:

```markdown
**Parked tasks: nothing else can run.** Each waits for your answer in its task thread.

<the lines of parked.txt>
```

When the tool is missing or refuses the message, put its first line above the list under Parked in the wake report instead; that is the message.

**The report's line.** Directly under the wake report's heading, above the Trigger line, stands `Parked reported: <questions>.`: when the decision is `send`, the new set, also when the message stands in the report; otherwise the content of `parked-last.txt`, unchanged. Write only a complete set or `none`: when `parked-last.txt` holds anything else, or the step did not run, leave the line out, so that the next wake finds the older one.

The set is the question comments, so a later wake sends nothing while the same questions wait, and a changed, nonempty set of waiting questions can bring one new message: a task parked, or parked again with a new question. Answering the last parked question leaves nothing waiting, so that wake sends nothing.

## Stop

A stop puts the label `blocked` on the issue and an agent comment that records the report. A stop of Repair or Settle, and the [Automatic restart](#automatic-restart)'s stop, has no report: it uses [Stop without a report](#stop-without-a-report). Anchor: `#stop`.

`<message id>`, `<sender id>` and `<report line>` are the report's message id, sender and trimmed line, as in `judged.tsv`. `<Run phase>` is the item's "Run phase" last read back for it in this wake: the phase to resume in. The board read's value is used only when no "Run phase" was read back in the wake, so a stop after a same-wake `finish-switch` records `implement`. `<Attempt>` is the `attempt=` value that the jq of [Switch](#switch) prints for the item, run on `<work>/board.json` for any route: a whole number, such as `1`, never `1.0`. `<reason>` is the answer's reason, with no full stop at its end:

| Case | Reason |
|---|---|
| foreign sender | sent by thread <sender id>, not by the Run thread <run thread> |
| later attempt | attempt=<attempt of the report>, but Attempt is <Attempt> |
| later phase | phase <phase> is later than Run phase <Run phase> |
| `seq` | seq=<seq>, but phase <phase> expects seq=<place> |
| head | head <head> is not the remote head <remote head> of <branch>; or <branch> has no remote head |
| change folder | the branch adds no change folder under openspec/changes/ at <head>; or the branch adds several change folders at <head>: <names> |

Make sure the label exists in `<repo>`, as in [The label `blocked`](#the-label-blocked). Then add the label first, then the comment:

```bash
gh issue edit <issue> --repo <repo> --add-label blocked
printf 'Run stopped by the conductor.\nReport: %s from %s\n> %s\nReason: %s. Resume in phase: %s.\n' \
  '<message id>' '<sender id>' '<report line>' '<reason>' '<Run phase>' > <work>/stop-<owner>-<name>-<issue>.md
gh issue comment <issue> --repo <repo> --body-file <work>/stop-<owner>-<name>-<issue>.md
```

The comment reads:

```text
Run stopped by the conductor.
Report: <message id> from <sender id>
> <report line>
Reason: <reason>. Resume in phase: <Run phase>.
```

Read both back: the labels hold `blocked` (`gh issue view <issue> --repo <repo> --json labels --jq '.labels[].name | ascii_downcase'`), and the comments read of [Recorded stops](#recorded-stops), run again for this issue, makes the judge script print the report as `recorded`. A confirmed stop appends `<repo>#<issue>` to `<work>/stopped.txt`. The comment is the record: a later wake drops this report, whether or not the label is still there. When only the label was written, a later wake sees the item as blocked; after the owner removes the label, it judges the report again and writes the comment.

When the label `blocked` could not be read or created in `<repo>`, write neither: report the stop with its comment text, for the owner.

The report lists every stop with the issue, the reason and the phase to resume in.

### Stop without a report

Repair and Settle stop an item that needs the owner, and so does an [Automatic restart](#automatic-restart); they answer no report, so their comment names the step instead. Anchor: `#stop-without-a-report`.

`<Step>` is `Repair`, `Settle` or `Restart`, and `<reason>` is the reason of [Repair](#decide), [Settle](#per-item) or [Automatic restart](#automatic-restart), with no full stop at its end.

**A dynamic reason.** A reason may hold text read from the item, such as a thread title, a branch name or a folder name. Normalize it before the stop, so the fences below stay as written: replace every ASCII single quote `'` with the typographic apostrophe `’`, then remove every `.` at its end, not one, since a reason can end in a folder name such as `draft...`. Fill `<reason>` with the normalized text: the single-quoted `printf` argument breaks on an original `'`. The report shows the normalized text too.

Make sure the label exists in `<repo>`, as in [The label `blocked`](#the-label-blocked). Then add the label first, then the comment:

```bash
gh issue edit <issue> --repo <repo> --add-label blocked
printf 'Run stopped by the conductor.\nStep: %s.\nReason: %s.\n' '<Step>' '<reason>' > <work>/stop-<owner>-<name>-<issue>.md
gh issue comment <issue> --repo <repo> --body-file <work>/stop-<owner>-<name>-<issue>.md
```

The comment reads:

```text
Run stopped by the conductor.
Step: <Repair | Settle | Restart>.
Reason: <reason>.
```

Read both back. The labels hold `blocked`, as in [Stop](#stop). The agent's comments hold one whose body starts with `Run stopped by the conductor.\nStep: ` with its `Step:` and `Reason:` lines:

```bash
gh api repos/<repo>/issues/<issue>/comments --paginate \
  --jq '.[] | select(.user.login == "<agent>") | .body | gsub("\r"; "") | select(startswith("Run stopped by the conductor.\nStep: "))' \
  > <work>/stops-<owner>-<name>-<issue>.txt
grep -qxF 'Reason: <reason>.' <work>/stops-<owner>-<name>-<issue>.txt && grep -qxF 'Step: <Step>.' <work>/stops-<owner>-<name>-<issue>.txt && echo "stop recorded"
```

A confirmed stop appends `<repo>#<issue>` to `<work>/stopped.txt`. Only the label suppresses a repeat: Repair skips an item labelled `blocked`, and Settle does not label it again. A failed write or read-back stops that item, never the wake. When the label `blocked` could not be read or created in `<repo>`, write neither: report the stop with its comment text, for the owner.

### The label `blocked`

A stop that needs the owner puts the label `blocked` on the issue, in the issue's own repository. The label is not read in Preflight. Before the first stop in a repository in this wake, read the label there, and create it only when it is missing. Remember the answer per repository for the rest of the wake. Anchor: `#the-label-blocked`.

```bash
f="$(echo <repo> | tr / -)"
gh api repos/<repo>/labels/blocked --jq .name > "<work>/label-$f.txt" 2> "<work>/label-$f.err"; echo "exit $?"
```

The lookup ignores case, so a label `Blocked` is found too. `exit 0`: the label exists. Another exit with `HTTP 404` in `<work>/label-<owner>-<name>.err`: the label is missing. Any other failure leaves it unknown: do not create it, and report it as a gap with the error, like a failed create below. Wherever this reference checks an issue for the label `blocked`, it compares the names lower-cased.

Missing: create it:

```bash
gh label create blocked --repo <repo> --color B60205 --description "Waiting for the owner"
```

Read the label again: the lookup must now print `exit 0`. When the create fails, report it as a gap: "Create the label `blocked` in `<repo>`, or give the agent account write access." Then every stop in `<repo>` in this wake is reported in place of being written, with its comment text, for the owner. Stops in other repositories go on.

## Instructions

The texts sent to a task thread, verbatim. Replace only the placeholders; `<repo>` is the item's own repository and `<board URL>` the board of [Identity](#identity). `<sha of your pushed commit>` in the start instruction is not a placeholder of the conductor: leave it as written, for the thread to fill. `<attempt>` in the start, planning or close instruction is 1 from [Claim](#claim) and `<n>` from [Restart](#restart). `<restart sentences>` in the start instruction is empty for attempt 1. For attempt 2 or more it is this paragraph, then a blank line:

```text
This is attempt <attempt>; the branch keeps the earlier attempts' work. When it already adds a folder under openspec/changes/, continue in that folder and never add a second one. When it already has an open pull request for this issue, that is the task's pull request: update it and open no other.
```

The planning instruction's `<restart sentences>` is its own paragraph, in [Planning](#planning); the close instruction's is its own paragraph too, in [Close](#close).

`<model.review cell, or none>` is the `Review model` line: `.model.review` of `<work>/settings.json`, as written, or `none` when it is null. `<reviewRounds>` is the `Review rounds` line: `.reviewRounds`. `<start review sentence>` is ` Use <cell> for review.` (with its leading space) and `<apply review sentence>` is `. Use <cell> for review.`, `<cell>` being `.model.review` as written; when `.model.review` is null or `none`, both are empty, so each line ends as written before it. The wake copies the review cell and the rounds as written and resolves nothing; never resolve review. `<c>` is the command character of the receiving turn, below; `<change>` is the change folder found at the reported head, and `<change folder>` is that folder's path under `openspec/changes/`, as [Apply](#apply) says. Anchor: `#instructions`.

Command character: `<c>` comes from the provider instance of the model the receiving turn runs on, `.model.plan` for Start, Planning and Close and `.model.implement` for Apply, split as in [Models](#models) step 1. An instance other than `claudeAgent` and `opencode` adds the wake report line "Instance `<id>` has no known command character: sent `/`.".

| Instance | `<c>` |
|---|---|
| `claudeAgent` | `/` |
| `opencode` | `$` |
| any other instance | `/` |

### Start

Sent as the `message` of the launch in [Claim](#claim) and [Restart](#restart):

```text
<c>openspec-ff-change within <c>task-run: plan the task of the issue below; follow its Start section; its task file is the design approval.<start review sentence>

Issue: https://github.com/<repo>/issues/<issue>
Launch key: <repo>#<issue> attempt <attempt>
Attempt: <attempt>
Branch: <branch>
Board: <board URL>
Conductor thread: <conductor id>
Review model: <model.review cell, or none>
Review rounds: <reviewRounds>

<restart sentences>Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch <branch>. Work only on it, and push with `git push -u origin HEAD`. When the planning files are pushed, send these two lines to the conductor thread, in queue mode with a fresh context, with head set to the sha of your pushed commit:

phase-done <repo>#<issue> attempt=<attempt> phase=plan seq=1 head=<sha of your pushed commit>
Run one wake of the project-conductor skill for this board.
```

### Planning

Sent as the `message` of the launch in [Claim](#claim) and [Restart](#restart) when the item's Phase is Planning and it is not a plan item, in place of the start instruction:

```text
<c>rfc-breakdown within <c>task-run: run the planning item of the issue below by its Steps, in a conductor run; the item's Ready status is the confirmation of its conditions.<start review sentence>

Issue: https://github.com/<repo>/issues/<issue>
Launch key: <repo>#<issue> attempt <attempt>
Attempt: <attempt>
Branch: <branch>
Board: <board URL>
Conductor thread: <conductor id>
Review model: <model.review cell, or none>
Review rounds: <reviewRounds>

<restart sentences>Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch <branch>. Work only on it. This run sends no phase report: it ends when it has closed its planning item as completed, and records that in the run mark as task-run says.
```

`<c>` is the plan model's command character, as for Start. The field lines are byte-identical to the start instruction's. `<restart sentences>` is empty for attempt 1. For attempt 2 or more it is this paragraph, then a blank line:

```text
This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there, restore it only when it is gone, and continue: task-publishing continues at the first step not yet true.
```

### Close

Sent as the `message` of the launch in [Claim](#claim) and [Restart](#restart) when the item is a plan item, in place of the start instruction:

```text
<c>milestone-breakdown within <c>task-run: prepare the close of the milestone of the plan item below by its Close step, in a conductor run; close nothing before the owner's yes in this thread.

Issue: https://github.com/<repo>/issues/<issue>
Launch key: <repo>#<issue> attempt <attempt>
Attempt: <attempt>
Branch: <branch>
Board: <board URL>
Conductor thread: <conductor id>
Review model: <model.review cell, or none>
Review rounds: <reviewRounds>

<restart sentences>Load the task-run skill before the first write: it checks the worktree and writes the run mark.

This worktree is on the branch <branch>. Work only on it. This run sends no phase report: it ends when it has closed its plan item as completed after the owner's yes, and records that in the run mark as task-run says.
```

`<c>` is the plan model's command character, as for Start. The field lines are byte-identical to the start instruction's, and it holds no review sentence whatever `.model.review` says: the `Review model` and `Review rounds` go to the run mark only. `<restart sentences>` is empty for attempt 1. For attempt 2 or more it is this paragraph, then a blank line:

```text
This is attempt <attempt>; the worktree's tasks folder and the tracker hold the earlier attempts' work. Continue from the folder when it is there and restore it only when it is gone. A closing entry already in the plan item's body counts as the owner's yes only as task-run says.
```

### Apply

Sent with `t3_thread_send` in [Switch](#switch), in queue mode with a fresh context, and by [Restart](#restart) to resume in `implement` or `care`. In Switch, `<branch>` is the claimed branch of [Judge](#judge), `<attempt>` the `attempt=` value [Switch](#switch) printed, `<head>` the report's `head`, `<change>` the change folder found at that head, and `<change folder>` `openspec/changes/<change>/`. In Restart, `<attempt>` is `<n>`, and `<head>` and `<change folder>` come from its [Resume phase](#resume-phase):

```text
<c>openspec-apply-change <change> within <c>task-run<apply review sentence>

Issue: https://github.com/<repo>/issues/<issue>
Launch key: <repo>#<issue> attempt <attempt>
Phase: implement
Branch: <branch>
Head: <head>
Board: <board URL>
Conductor thread: <conductor id>
Review model: <model.review cell, or none>
Review rounds: <reviewRounds>
Change folder: <change folder>

Load the task-run skill before the first write: it checks the worktree and writes the run mark.

Start from these files; nothing from earlier turns is available.
This worktree is on the branch <branch>, at <head> or later. Read the change folder, implement it with the skill on the first line through to its pull request, and push with `git push -u origin HEAD`.
```

[Switch](#switch) finds this message again by its lines `Launch key:` and `Phase: implement` for an implement report, or `Launch key:` and `Head:` for a plan report, so send its `Launch key:`, `Phase:` and `Head:` lines exactly as written.

### Refresh message

Sent with `t3_thread_send` in [Refresh](#refresh), in mode `auto` without a fresh context. `<launch key>` is `<repo>#<issue> attempt <Attempt>`:

```text
The board's review model changed while this run is in planning: follow Review refresh of the task-run skill.<start review sentence>

Launch key: <launch key>
Phase: plan
Review model: <model.review cell, or none>
```

It starts with no command, and it holds no `Head:` and no `Phase: implement` line, so [Switch](#switch) never takes it for the apply instruction.
