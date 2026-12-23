# Onboard a board: GitHub commands

The commands of the procedure in [SKILL.md](../SKILL.md), one section per step. Everything goes through the `gh` command line tool, `jq`, the `t3` command line tool, the T3 MCP tools and this skill's `cli.mjs`. The commands below were checked against GitHub with `gh` 2.105. If a flag is missing in your version, check `gh <command> --help` before changing the approach.

Each section gives the read command first, then the condition for writing, then the write command. A dry run runs only the reads. This file holds every command onboarding uses; it links no other reference.

Onboarding no longer sets the repository variable `PROJECT_URL`, writes `.agents/harness.json` or `.agents/hooked-rules/repo-run-models.md`, or opens a `chore/project-conductor-onboarding` pull request. What an earlier onboarding left there is not read and not changed; the owner closes an open onboarding pull request by hand. `repo-review-models.md` is left alone for sessions started by hand.

`cli.mjs <command>` stands for `node <skill>/assets/conductor/cli.mjs <command>`, where `<skill>` is this skill's folder as installed from a release (the plugin's folder), or `dist/skills/project-conductor` in a checkout of this repository after `pnpm run build`. Onboarding runs only `cli.mjs check`, `install`, `smoke` and `status`; a [move from an earlier version](#moving-from-hidden-runs) ends with the owner's `restart`. The commands that touch the secret or a hook URL belong to the owner's terminal: see [Webhook secret](#webhook-secret) and [Hooks](#hooks).

Placeholders:

| Placeholder            | Meaning                                                                                                                                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<board owner>`, `<n>` | The board's owner and number, from its URL: `https://github.com/users/<board owner>/projects/<n>` or `.../orgs/<board owner>/projects/<n>`.                                                                                        |
| `<board URL>`          | The board's URL as `gh project view` returns it.                                                                                                                                                                                   |
| `<project id>`         | The board's node id, from Preflight.                                                                                                                                                                                               |
| `<board title>`        | The board's `title`, from Preflight.                                                                                                                                                                                               |
| `<this thread>`        | The id of the thread onboarding runs in, from Preflight. It becomes `boardThread` unless the owner names another thread or the block already holds one.                                                                            |
| `<T3 home>`            | `${T3CODE_HOME:-$HOME/.t3}`, the T3 home of this server.                                                                                                                                                                           |
| `<env id>`             | This server's environment id, the trimmed contents of `<T3 home>/userdata/environment-id`, from Preflight.                                                                                                                         |
| `<agent>`              | The agent's login, from Preflight.                                                                                                                                                                                                 |
| `<repo>`               | **One** repository of the board, as `owner/name`, spelled as the board item's `repository.nameWithOwner`. A board may hold issues of several repositories: every per-repository command runs once for each, with its own `<repo>`. |
| `<owner>`, `<name>`    | The two halves of `<repo>`. `<owner>` is the repository owner's login, from `<work>/repos.json`.                                                                                                                                   |
| `<default>`            | `<repo>`'s default branch, from `<work>/repos.json`.                                                                                                                                                                               |
| `<origin>`             | The public address under which GitHub reaches this server, such as `https://t3.example.net`: the one recorded in `project-conductor/webhook/origin`, else the one the owner gives in the plan. Never guessed.                      |
| `<keeper folder>`      | The folder of a T3 project on this server that holds the keeper's helper turns, named in the plan when none is verified.                                                                                                           |
| `<work>`               | A folder of this run in the scratchpad, such as `<scratchpad>/onboard-<n>`. Every saved file goes here. A file of one repository is named with `<owner>-<name>`.                                                                   |

Always pass `--repo <repo>` to `gh issue` and `gh pr`. Without it, `gh` resolves a bare number against the current checkout, which may be another repository, or none.

## Preflight

Check all of these, and stop the run on the first that fails:

```bash
mkdir -p <work>
gh auth status                      # logged in, and the token scopes include "project"
gh auth refresh -s project          # the fix when the scope is missing; the person runs it
gh api user --jq .login             # <agent>
gh project view <n> --owner <board owner> --format json > <work>/project.json
jq -r '"\(.id) \(.url) \(.closed) \(.title)"' <work>/project.json   # <project id> <board URL> <closed> <board title>
jq '{readme}' <work>/project.json > <work>/readme.json          # the input of the settings parser
jq -j '.readme // ""' <work>/project.json > <work>/readme.survey  # the readme's exact bytes
tr -d '[:space:]' < "${T3CODE_HOME:-$HOME/.t3}/userdata/environment-id"; echo   # <env id>
```

- Read the board by its explicit number and owner. Do not use `@me`: it names the token's account, not the board's owner.
- `jq -j` writes the readme without adding a newline, so `readme.survey` holds its bytes.
- `closed` is `true` for a closed board: the [discovery](#discovery) never lists it, so the run stops there with the owner step "Reopen the board".
- An environment id that cannot be read, or is empty, stops the run: "This server has no environment id at `<T3 home>/userdata/environment-id`: start the T3 server once, then run the onboarding again."

Then read this thread: call `t3_thread_configure` with no arguments. Its `threadId` is `<this thread>`. A failed call stops the run: "The onboarding could not read its own thread: <error>." The thread is never renamed and never bound to a scheduled task.

Then parse the readme with the parser of [Settings block](#settings-block) into `<work>/settings-parsed.json` and `<work>/settings.json`, and decide who conducts the board.

### Who conducts the board

(Spec: Who conducts the board.) Anchor: `#who-conducts-the-board`.

```bash
envid=$(tr -d '[:space:]' < "${T3CODE_HOME:-$HOME/.t3}/userdata/environment-id")
jq -r --arg me "server:$envid" --slurpfile p <work>/settings-parsed.json '
  [$p[0].gaps[] | select(. == "two-markers" or . == "repeated-key:conductor")] as $bad
  | if ($bad | length) > 0 then "unknown \($bad | join(" "))"
    elif .conductor == null or .conductor == "held" then "nobody"
    elif .conductor == $me then "this server"
    elif (.conductor | startswith("server:")) then "another server \(.conductor | ltrimstr("server:"))"
    else "earlier version \(.conductor)" end' <work>/settings.json
```

| Output                                             | Plan                                                                                                                                                                        |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nobody`: no block, no `conductor` key, or `held`  | go on. The board is held from step 6 until the activation                                                                                                                   |
| `unknown <gap>`: two markers, or `conductor` twice | **stop the run.** Nothing is written. The report names the gap with its owner step from [Settings block](#settings-block)                                                   |
| `this server`                                      | the board is active: go on, and every later step only compares, as "Active board" in SKILL.md says                                                                          |
| `another server <id>`                              | **stop the run.** Nothing is written: "The board is conducted by server `<id>`. Onboard it on that server, or have its owner change `conductor` in the board readme first." |
| `earlier version <id>`                             | the id of a conductor thread of an earlier version: check [A thread of an earlier version](#a-thread-of-an-earlier-version)                                                 |

Thread titles are never searched for a conductor: the block alone says who conducts the board. An earlier run that stopped after it wrote `conductor: held` shows `nobody`: the run goes on from the first step that is not done, and the smoke run counts as not done, since no record of it is kept.

### A thread of an earlier version

A `conductor` value that is neither `held` nor `server:<id>` names a conductor thread of an earlier version, which woke on two scheduled tasks. The run stops with no write and names that thread, unless all three reads below succeed and hold; then the plan shows `conductor` as a change to `held`. A read that fails counts as not holding. (Spec: Who conducts the board: thread of an earlier version.) Anchor: `#a-thread-of-an-earlier-version`.

1. **No claim.** No open item of the board is assigned to the agent or has a "Run thread":

   ```bash
   gh api graphql --paginate -f query='
   query($project: ID!, $endCursor: String) {
     node(id: $project) { ... on ProjectV2 {
       items(first: 100, after: $endCursor) {
         pageInfo { hasNextPage endCursor }
         nodes {
           runThread: fieldValueByName(name: "Run thread") { ... on ProjectV2ItemFieldTextValue { text } }
           content { __typename ... on Issue { number state repository { nameWithOwner } assignees(first: 100) { nodes { login } } } } }
       } } }
   }' -f project=<project id> --jq '.data.node.items.nodes[]
     | select(.content.__typename == "Issue" and .content.state == "OPEN")
     | select((.runThread.text // "") != "" or ([.content.assignees.nodes[].login] | index("<agent>")))
     | "\(.content.repository.nameWithOwner)#\(.content.number)"' > <work>/earlier-claims.txt   # any line: a claim
   ```

2. **No scheduled task bound to the thread of the earlier version.** Call `t3_thread_read` with `threadId` `<id>` and `limit` 1; keep `thread.projectId` and `thread.archived`. Then call `list_scheduled_tasks` with that `projectId`, every page, and keep each task whose `boundThreadId` is `<id>`, enabled or disabled. When the thread is not found, list the scheduled tasks of every project of `t3_project_list` the same way. Any such task holds the earlier version's thread: the report names the thread and each task, and the owner deletes the tasks.
3. **No turn of the thread of the earlier version.** When the thread exists, call `t3_thread_read` with `threadId` `<id>`, `view` `"activity"`, `limit` 1 and `runLimit` 1: it holds when no run is active and no turn is preparing, queued, starting or running. An archived thread with no such turn holds; `thread_not_found` holds.

The report of a stop names the thread, and the item, the scheduled task or the turn that stopped it: "The board readme names `<id>`, a conductor thread of an earlier version, and <what was found>. Let it finish or delete its scheduled tasks, then run the onboarding again."

## Fields

Read every field with its type. Use GraphQL: `gh project field-list` shows no `dataType` for number and text fields, and no option colors.

```bash
gh api graphql -f query='
query($project: ID!) {
  node(id: $project) { ... on ProjectV2 {
    fields(first: 100) { nodes {
      ... on ProjectV2FieldCommon { id name dataType }
      ... on ProjectV2SingleSelectField { options { id name color description } }
    } }
  } }
}' -f project=<project id> --jq '.data.node.fields.nodes[]' > <work>/fields.json
```

| Field      | `dataType`      | Options                                 |
| ---------- | --------------- | --------------------------------------- |
| Run phase  | `SINGLE_SELECT` | `plan`, `implement`, `closeout`, `care` |
| Attempt    | `NUMBER`        |                                         |
| Run thread | `TEXT`          |                                         |

Compare names exactly, case included:

```bash
# exact match: reuse, or report a wrong type
jq -c 'select(.name == "Run phase" or .name == "Attempt" or .name == "Run thread") | {id, name, dataType}' <work>/fields.json
# case-only collision: an owner step, nothing is created
jq -c 'select((.name | ascii_downcase) as $l | ["run phase", "attempt", "run thread"] | index($l))
       | select(.name != "Run phase" and .name != "Attempt" and .name != "Run thread") | {id, name}' <work>/fields.json
```

- An exact match of the right type is reused.
- An exact match of another type is reported and left unchanged. Nothing is created beside it.
- A name that differs only in case, such as "Run Phase", is an owner step: "Rename the field `<name>` to `Run phase` on the board, or remove it". Do not reuse it and do not create the field.
- No match in any case: create the field.

Write. Read the fields again first; create only what is still missing.

```bash
gh project field-create <n> --owner <board owner> --name "Run phase" --data-type SINGLE_SELECT \
  --single-select-options "plan,implement,closeout,care"
gh project field-create <n> --owner <board owner> --name "Attempt" --data-type NUMBER
gh project field-create <n> --owner <board owner> --name "Run thread" --data-type TEXT
```

If a create fails, report it with the same command as the owner's step, and go on.

### Missing options of "Run phase"

Compare option names exactly. An option whose name differs from a planned one only in case is an owner step, and no option is added beside it: drop that name from the list of names to add below.

```bash
jq -r 'select(.name == "Run phase") | .options[].name
       | select((ascii_downcase | IN("plan", "implement", "closeout", "care")) and (IN("plan", "implement", "closeout", "care") | not))' \
  <work>/fields.json      # any output: a case-only option collision
```

**An option sent without its `id` is created anew, and every item that had the old option loses its value.** So always send the complete list, with the `id`, `color` and `description` of every option that already exists, options this procedure does not use included. Build the list from the field you read. A planned name is added only when no existing option has it in any case, so a case-only collision such as "Plan" adds nothing beside it:

```bash
jq -c 'select(.name == "Run phase") | .id as $field
       | [.options[] | {id, name, color, description}] as $old
       | ($old | map(.name | ascii_downcase)) as $names
       | {field: $field, options: ($old + [("plan", "implement", "closeout", "care")
           | select(. as $o | $names | index($o) | not)
           | {name: ., color: "GRAY", description: ""}])}' <work>/fields.json > <work>/run-phase.json

jq '{
  query: "mutation($field: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]) { updateProjectV2Field(input: {fieldId: $field, singleSelectOptions: $options}) { projectV2Field { ... on ProjectV2SingleSelectField { options { id name } } } } }",
  variables: .
}' <work>/run-phase.json | gh api graphql --input -
```

Read the field back: every old option keeps its id, and the four names are there.

## Items of the board

Every open, unarchived issue of the board with the facts the conductor judges, page by page until `hasNextPage` is false (`--paginate` follows `endCursor`), one line each in `<work>/items.jsonl`. The repositories, the Phase of the plan items, the skills, the items that will start and the claims of an earlier version all come from this one read. Anchor: `#items-of-the-board`.

```bash
# onboard:items
gh api graphql --paginate -f query='
query($project: ID!, $endCursor: String) {
  node(id: $project) { ... on ProjectV2 {
    items(first: 100, after: $endCursor) {
      pageInfo { hasNextPage endCursor }
      nodes { id isArchived
        status: fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
        phase: fieldValueByName(name: "Phase") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
        runPhase: fieldValueByName(name: "Run phase") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
        attempt: fieldValueByName(name: "Attempt") { ... on ProjectV2ItemFieldNumberValue { number } }
        runThread: fieldValueByName(name: "Run thread") { ... on ProjectV2ItemFieldTextValue { text } }
        content { __typename ... on Issue {
          number title state body
          repository { nameWithOwner owner { login } }
          author { login }
          assignees(first: 10) { totalCount nodes { login } }
          labels(first: 20) { totalCount nodes { name } }
          blockedBy(first: 50) { totalCount nodes { number state } }
          linkedBranches(first: 10) { totalCount nodes { ref { name } } }
          closedByPullRequestsReferences(first: 10, includeClosedPrs: true) { totalCount nodes { isCrossRepository authorAssociation } }
          userContentEdits(first: 100) { totalCount nodes { editor { login } deletedAt } }
        } } }
    } } }
}' -f project=<project id> > <work>/items-pages.json \
  && jq -c 'def whole(f): if .totalCount > (.nodes | length) then null else [.nodes[] | f] end;
  .data.node.items.nodes[] | select(. != null and .isArchived != true)
  | . as $i | .content | select(.__typename == "Issue" and .state == "OPEN")
  | {repo: .repository.nameWithOwner, owner: .repository.owner.login, number, itemId: $i.id, title, body: (.body // ""),
     phase: $i.phase.name, status: $i.status.name, attempt: $i.attempt.number, runPhase: $i.runPhase.name, runThread: $i.runThread.text,
     assignees: (.assignees | whole(.login)), labels: (.labels | whole(.name)),
     branches: (.linkedBranches | whole(.ref.name)),
     closing: (.closedByPullRequestsReferences | whole({cross: .isCrossRepository, association: .authorAssociation})),
     blockers: (.blockedBy | whole({number, state})),
     author: .author.login, edits: (.userContentEdits | whole({editor: .editor.login, deleted: (.deletedAt != null)}))}' \
    <work>/items-pages.json > <work>/items.jsonl
```

Pull requests and draft items drop out here. A list that GitHub cut at a page is `null`, so it is never taken for a short one. When the read fails, stop the run with no write: neither the board's repositories nor the items that will start are known.

### Trust

An issue is trusted only when its author and every editor of its body are the agent account or the owner of the issue's repository, by the rule the conductor uses. A deleted edit, an edit history that was cut, and an author or editor that cannot be identified make it untrusted. The commands below read the file this writes:

```bash
# onboard:trusted
jq -c --arg agent <agent> '. as $i
  | ([.author] + [(.edits // [])[].editor]) as $logins
  | .trusted = (.edits != null and all(.edits[]; .deleted | not) and all($logins[]; . != null and (. == $agent or . == $i.owner)))' \
  <work>/items.jsonl > <work>/items-trusted.jsonl
```

## Phase of plan items

The conductor runs a plan item, whose whole first line is `<!-- plan: <rfc-slug>/<milestone-slug> -->`, as a close run once its Phase is "Close", and holds it before that. (Spec: Phase of plan items.) Anchor: `#phase-of-plan-items`.

```bash
# onboard:plan-items
jq -r 'select(((.body | split("\n")[0]) // "" | rtrimstr("\r")) | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$"))
  | select(.phase != "Close") | "\(.repo)#\(.number)\t\(.itemId)\t\(.phase // "none")"' <work>/items-trusted.jsonl
```

Nothing printed: this section is done, whatever the field "Phase" looks like. Otherwise plan the option "Close" from the fields of [Fields](#fields):

```bash
# onboard:phase-options
jq -s -r '([.[] | select(.name == "Phase")][0]) as $f
  | ([.[] | select(.name != "Phase" and (.name | ascii_downcase) == "phase")][0].name) as $near
  | if $f == null and $near != null then "owner step: Rename the field `\($near)` to `Phase` on the board, or remove it, then run the onboarding again."
    elif $f == null then "owner step: The board has no field `Phase`: add a single-select field `Phase` with the option `Close`, then run the onboarding again."
    elif $f.dataType != "SINGLE_SELECT" then "owner step: The board'"'"'s `Phase` is a \($f.dataType) field: rename it, add a single-select field `Phase` with the option `Close`, then run the onboarding again."
    elif any($f.options[]; .name == "Close") then "present"
    else ([$f.options[] | select((.name | ascii_downcase) == "close")][0].name) as $close
      | if $close != null then "owner step: Rename the option `\($close)` of the field `Phase` to `Close`, then run the onboarding again."
        else "add" end end' <work>/fields.json
jq -c 'select(.name == "Phase" and .dataType == "SINGLE_SELECT")
  | {field: .id, options: ([.options[] | {id, name, color, description}]
      + (if any(.options[]; .name | ascii_downcase == "close") then [] else [{name: "Close", color: "GRAY", description: ""}] end))}' \
  <work>/fields.json > <work>/phase.json
```

- `present`: the option is there. `add`: the plan shows the new option. An `owner step` is reported with the plan items it holds, and nothing is created beside what is there.
- The plan shows each plan item with its Phase of now and "Close".

Write. When the option is missing, read the fields again into `<work>/fields.json`, run the command above again, and when it still prints `add`, send the complete list of `<work>/phase.json`: an option sent without its `id` is created anew and its items lose their value, as in [Missing options of "Run phase"](#missing-options-of-run-phase).

```bash
jq '{
  query: "mutation($field: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]) { updateProjectV2Field(input: {fieldId: $field, singleSelectOptions: $options}) { projectV2Field { ... on ProjectV2SingleSelectField { options { id name } } } } }",
  variables: .
}' <work>/phase.json | gh api graphql --input -
```

Read the field back: every old option keeps its id, and `Close` is there once with its `<close option id>`. Then one item at a time, looking first:

```bash
# onboard:plan-item-now
gh api graphql -f query='
query($item: ID!) { node(id: $item) { ... on ProjectV2Item { isArchived
  phase: fieldValueByName(name: "Phase") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
  content { ... on Issue { state body } } } } }' -f item=<item id> > <work>/item-now.json
jq -r --slurpfile now <work>/item-now.json 'def first_line: (split("\n")[0] // "") | rtrimstr("\r");
  select(.itemId == "<item id>") | $now[0].data.node as $n
  | if $n.isArchived == false and $n.content.state == "OPEN" and $n.phase.name == .phase
       and (($n.content.body // "") | first_line) == (.body | first_line)
    then "unchanged" else "changed" end' <work>/items-trusted.jsonl
```

Only `unchanged` is written; any other output skips the item, listed under Pending as "changed during the run".

```bash
gh project item-edit --project-id <project id> --id <item id> --field-id <phase field id> --single-select-option-id <close option id>
```

Read it back with the query above: its Phase is "Close". No issue body is written.

## Repositories

The board's issues may belong to several repositories. For each repository of an **open** board issue, read its default branch, the agent's permission, its owner and its T3 project into `<work>/repos.json`. The repositories come from the [board read](#items-of-the-board). (Spec: Repositories of the board.) Anchor: `#repositories`.

```bash
set -o pipefail
jq -r '.repo' <work>/items.jsonl | sort -u > <work>/repos.txt
for r in $(cat <work>/repos.txt); do
  gh api "repos/$r" --jq '{default: .default_branch, admin: .permissions.admin, push: .permissions.push, owner: .owner.login}' \
    | jq -c --arg r "$r" '{repo: $r} + .' \
    || { echo "unreadable repository $r" >&2; jq -nc --arg r "$r" '{repo: $r, default: null, admin: null, push: null, owner: null}'; }
done | jq -s . > <work>/repos-gh.json
```

Then list every T3 project: call `t3_project_list` with `limit` 100, and again with `cursor` set to `nextCursor` while it is not null. Write each answer to `<work>/t3-projects-<k>.json`, with `<k>` 1, 2, …, as is. A failed call, on any page, is reported, and the T3 project of every repository is cannot do with the error; a partial list is never matched. Then match:

```bash
jq -s '[.[].projects[] | select(.deletedAt == null)]' <work>/t3-projects-*.json > <work>/t3-projects.json
jq -n --slurpfile gh <work>/repos-gh.json --slurpfile p <work>/t3-projects.json '
  [ $gh[0][] | .repo as $r | ("github.com/" + $r | ascii_downcase) as $k
    | [$p[0][] | select((.repositoryIdentity.canonicalKey // "" | ascii_downcase) == $k) | .id] as $ids
    | {key: $r, value: (del(.repo) + {projectId: (if ($ids | length) == 1 then $ids[0] else null end), projectIds: $ids})} ]
  | from_entries' > <work>/repos.json
```

`<work>/repos.json` is `{"<repo>": {default, admin, push, owner, projectId, projectIds}}`.

- **The T3 project** of `<repo>` is the one whose `repositoryIdentity.canonicalKey` equals `github.com/<repo>`, compared after `ascii_downcase`, because GitHub names ignore case. A project with no `repositoryIdentity`, or a deleted one, never matches.
- **No such project:** `projectIds` is empty. **Several:** `projectIds` lists them. Either is that repository's finding only: the tick starts none of its Ready items.

Each repository then gets its own findings. None of them stops the other repositories:

| `<work>/repos.json`                               | Plan, owner step                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `owner` is null: the repository could not be read | cannot do: "Give the agent account read access to `<repo>`." Its approval rule and conductor rows are not checked              |
| `projectIds` is empty                             | cannot do: "Add a T3 project for a checkout of `<repo>`."                                                                      |
| `projectIds` has more than one id                 | cannot do: "`<repo>` has several T3 projects: <ids>. Keep one."                                                                |
| `push` is not `true`                              | cannot do: "Give the agent account write access to `<repo>`." Its tasks cannot push, and its conductor rows are not added      |
| `admin` is not `true`                             | its classic branch protection cannot be read (approval rule), and its hook is added by the owner by hand (see [Hooks](#hooks)) |

The approval rule and the conductor rows below run once per repository, with that repository's `<repo>`, `<owner>` and `<default>`.

## Approval rule

Read once for each repository of [Repositories](#repositories) that can be read, with its `<default>` and its `admin` from `<work>/repos.json`. Each repository gets its own answer. A push permission is not needed: the step only reads. Anchor: `#approval-rule`.

Rulesets that apply to the default branch. A writer can read them, as checked on `line-mcp`:

```bash
gh api --paginate "repos/<repo>/rules/branches/<default>?per_page=100" \
  | jq -s '[.[][] | select(.type == "pull_request") | .parameters.required_approving_review_count] | max // 0'
```

Classic branch protection:

```bash
if out=$(gh api "repos/<repo>/branches/<default>/protection" \
           --jq '.required_pull_request_reviews.required_approving_review_count // 0' 2>&1); then
  echo "read: $out"                                    # the required count
elif printf '%s' "$out" | grep -q 'Branch not protected'; then
  echo "read: 0"                                       # counts as read only when admin is true
else
  echo "not read: $out"
fi
```

On a 404, `gh` prints the error body (with its `message`) and `gh: ... (HTTP 404)`; the capture holds both.

How to read them:

| Source   | Read, requires an approval | Read, requires none                                                       | Not read                                                                                                  |
| -------- | -------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Rulesets | a number of 1 or more      | 0                                                                         | the command failed                                                                                        |
| Classic  | a number of 1 or more      | 0, or a 404 with the message "Branch not protected" while `admin` is true | any other error. Without admin the endpoint answers 404 "Not Found", as on `line-mcp`, which says nothing |

- **yes:** either source requires an approval.
- **no:** both were read and neither requires one. Owner step: "Require a pull request with at least 1 approving review on `<default>`: add a branch ruleset at https://github.com/<repo>/settings/rules".
- **unknown:** anything else. Owner step: "Check that `<default>` requires at least 1 approving review: https://github.com/<repo>/settings/rules".

## Conductor rows

Read once for each repository of [Repositories](#repositories) that can be read. This only reads until the person agreed to the plan. (Spec: Conductor rows in the decision policy.) Anchor: `#conductor-rows`.

```bash
gh api -H 'Accept: application/vnd.github.raw+json' "repos/<repo>/contents/openspec/decision-policy.md?ref=<default>" > <work>/policy.md
```

A 404 means the repository has no such file: report "`<repo>` is not set up for Superspec" and create nothing. Any other failure: "policy not read", with the error. Otherwise compare the preamble and each row of [decision-policy-rows.md](decision-policy-rows.md) as a whole, padding aside:

```bash
# onboard:policy-rows
rows() { sed -nE 's/[[:space:]]*\|[[:space:]]*/|/g; s/[[:space:]]+$//; /^\|In a conductor run:/p'; }
part() { sed -n "/^## $1\$/,/^## $2\$/p" <skill>/references/decision-policy-rows.md; }
part Rows 'Earlier wording' | rows > <work>/shipped.txt
part 'Earlier wording' 'No further section' | rows > <work>/earlier.txt
rows < <work>/policy.md > <work>/have.txt
preamble=$(part Preamble Rows | sed -n 's/^> //p' | tr -s '[:space:]' ' ')
tr -s '[:space:]' ' ' < <work>/policy.md | grep -qF -- "${preamble% }" || echo "missing preamble"
: > <work>/rewording.txt
while IFS= read -r old && IFS= read -r new; do
  if grep -qxF -- "$old" <work>/have.txt && ! grep -qxF -- "$new" <work>/have.txt; then
    printf 'reword %s\n  with %s\n' "$old" "$new"
    printf '%s\n' "$new" >> <work>/rewording.txt
  fi
done < <(sed -n '7,8p' <work>/shipped.txt | paste -d '\n' <work>/earlier.txt -)
grep -vxF -f <work>/have.txt <work>/shipped.txt | grep -vxF -f <work>/rewording.txt | sed 's/^/missing /'
grep -vxF -f <work>/shipped.txt <work>/have.txt | grep -vxF -f <work>/earlier.txt | sed 's/^/own /'
true
```

| Line                                | Plan                                                                                                                                                                               |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| nothing printed                     | reuse                                                                                                                                                                              |
| `missing preamble`, `missing <row>` | add it                                                                                                                                                                             |
| `reword <old>`, `with <new>`        | replace the old row with the new one                                                                                                                                               |
| `own <row>`                         | the owner's: report it and do not change it. When it covers the same situation as a `missing` row, such as another number of fix attempts, report the pair and do not add that row |

When anything is to add or replace, the plan shows those rows for the repository, and after the person agrees one pull request to that repository holds them: the preamble above the table, added rows before "No row fits", no other line changed. No row moves from Ask to Decide. An open pull request of the branch `chore/conductor-policy-rows` is reported and no second one is opened. Write the new file to `<work>/policy.new.md`, show its diff, then:

```bash
gh pr list --repo <repo> --head chore/conductor-policy-rows --state open --json url
gh api -X POST "repos/<repo>/git/refs" -f ref=refs/heads/chore/conductor-policy-rows \
  -f sha="$(gh api "repos/<repo>/git/ref/heads/<default>" --jq .object.sha)"
gh api -X PUT "repos/<repo>/contents/openspec/decision-policy.md" -f branch=chore/conductor-policy-rows \
  -f message="docs: add the conductor's decision rows" -f content="$(base64 -w0 <work>/policy.new.md)" \
  -f sha="$(gh api "repos/<repo>/contents/openspec/decision-policy.md?ref=<default>" --jq .sha)"
gh pr create --repo <repo> --head chore/conductor-policy-rows --base <default> \
  --title "docs: add the conductor's decision rows" --body "The decision rows a conductor run needs in openspec/decision-policy.md."
```

## Discovery

The tick conducts only the boards its discovery lists. Before the settings block is written, check that it lists this board. This only reads. (Spec: Board found by the discovery.) Anchor: `#discovery`.

The discovery lists a board whose owner is the agent, one of the agent's organizations, or the owner of a repository the agent can reach as owner, collaborator or organization member, and that is not closed (`closed` from [Preflight](#preflight)). Read those owners, every page:

```bash
set -o pipefail
{
  gh api graphql -f query='query { viewer { login } }' --jq '.data.viewer.login'
  gh api graphql --paginate -f query='
  query($endCursor: String) { viewer { organizations(first: 100, after: $endCursor) {
    pageInfo { hasNextPage endCursor } nodes { login } } } }' --jq '.data.viewer.organizations.nodes[].login'
  gh api graphql --paginate -f query='
  query($endCursor: String) { viewer { repositories(first: 100, after: $endCursor,
    affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]) {
    pageInfo { hasNextPage endCursor } nodes { owner { login } } } } }' --jq '.data.viewer.repositories.nodes[].owner.login'
} | tr 'A-Z' 'a-z' | sort -u > <work>/discovery-owners.txt
grep -qxi '<board owner>' <work>/discovery-owners.txt && jq -e '.closed == false' <work>/project.json >/dev/null \
  && echo listed || echo "not listed"
```

- `listed`: the step is done and writes nothing.
- `not listed`, or a read that failed: **the run stops** with no further write. Owner step: "Give the agent account access to a repository owned by `<board owner>`, or move the board to an account or organization the discovery covers." A closed board: "Reopen the board." Never offer a link of the board to a repository as the remedy: GitHub links a board only to a repository of the board's own owner, which the discovery already covers.

## Items that will start

From this version on, any trusted issue in "Ready" starts, also one written by hand. The plan names those items before anything is installed or activated. (Spec: Items that will start; Skills of the item runs; Claims of an earlier version.) Anchor: `#items-that-will-start`. It reads `<work>/items-trusted.jsonl` of [Items of the board](#items-of-the-board) and `<work>/settings.json` of [the parser](#the-parser).

### Skills of the item runs

An item run is held until the settings block names the skill of its Phase. For each of the three keys the block lacks:

```bash
# onboard:skills
jq -s -r --slurpfile s <work>/settings.json '
  def line($n): (.body | split("\n")[$n] // "") | rtrimstr("\r");
  def kind: if .phase == "Close" or (line(0) | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$")) then "close"
            elif .phase == "Planning" then "planning" elif .phase == "Outline" then "outline" else null end;
  . as $items
  | (["planning", "Planning"], ["outline", "Outline"], ["close", "Close"]) as [$kind, $name]
  | select($s[0].skill[$kind] == null)
  | [$items[] | select(kind == $kind)] as $mine
  | ([$mine[] | select(.trusted) | line(1) | [match("^<!-- run: ([a-z0-9-]+(:[a-z0-9-]+)?) -->$").captures[0].string][0]] | unique) as $named
  | "skill.\($name)\t\(if ($named | length) == 1 and $named[0] != null then $named[0] else "ask" end)\t\([$mine[] | "\(.repo)#\(.number)"] | join(",") | if . == "" then "none" else . end)"' \
  <work>/items-trusted.jsonl
```

| Output                      | Plan                                                                                                                                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| nothing                     | reuse: the block has all three lines                                                                                                                                                                                        |
| `<key>`, a skill, the items | propose the line `<key>: <skill>`: an earlier version of the publishing wrote that skill into the items (`<!-- run: <skill> -->`, their second line). The owner agrees to it, also when they said to proceed without asking |
| `<key>`, `ask`, the items   | ask the owner which skill runs the items of that Phase, also when there are none now. This procedure knows no skill by name                                                                                                 |

A key without the owner's answer is left out of the block and reported with its items, which stay held until the line is there. That holds up neither the activation nor any other step. Write the skills as the plan has them, those of the block and the proposed ones, to `<work>/planned-skill.json` as `{"planning": …, "outline": …, "close": …}` with `null` for a missing one, and the item ids that will get Phase "Close" to `<work>/planned-close.json` as a list.

### The list

```bash
# onboard:will-start
[ -f <work>/planned-skill.json ] || jq .skill <work>/settings.json > <work>/planned-skill.json
[ -f <work>/planned-close.json ] || echo '[]' > <work>/planned-close.json
jq -r --arg agent <agent> --slurpfile s <work>/settings.json --slurpfile skill <work>/planned-skill.json --slurpfile ids <work>/planned-close.json '
  def plan_item: (.body | split("\n")[0] // "" | rtrimstr("\r")) | test("^<!-- plan: [a-z0-9-]+/[a-z0-9-]+ -->$");
  def hold($skills): if plan_item and .phase != "Close" then "phase-not-close"
    elif {"Close": "close", "Planning": "planning", "Outline": "outline"}[.phase // ""] as $k | $k != null and $skills[$k] == null then "no-skill"
    else null end;
  select(.status == "Ready" and .trusted)
  | select([.assignees, .labels, .branches, .closing, .blockers] | all(. != null))
  | select(all(.blockers[]; .state != "OPEN"))
  | select(all(.assignees[]; . == $agent) and .attempt == null and (.runPhase // "") == "" and (.runThread // "") == "" and .branches == [])
  | select(all(.closing[]; .cross and (.association | IN("OWNER", "MEMBER", "COLLABORATOR") | not)))
  | hold($s[0].skill) as $now
  | . as $i | (if any($ids[0][]; . == $i.itemId) then .phase = "Close" else . end | hold($skill[0])) as $then
  | "\(.repo)#\(.number)\t\(.phase // "none")\t\(if $then != null then "held: \($then)" elif $now != null then "released" else "starts" end)"' \
  <work>/items-trusted.jsonl
```

`starts` needs no change of this run, `released` is held now and starts once this run set its Phase or wrote its skill line, and `held: …` stays held, for the reason that SKILL.md explains. The plan shows, with each item's Phase:

- **this board, held or new:** every line. The items start after the activation, as slots become free;
- **this board, active:** the `released` lines; every line when `cli.mjs check` reports a difference;
- **every other board this server conducts**, when `cli.mjs check` reports a difference: every line, because one install changes the rules of all of them.

A `released` line that depends on a proposed skill is shown with "if you agree to `skill.<Phase>`". When the owner's answers change the skills, also by naming one for an `ask`, write `planned-skill.json` again, run the command again, and show what it now adds before anything is written.

An owner who does not want an item started moves it out of "Ready" first.

### Boards of this server

Only when `cli.mjs check` reports a difference. The owners come from [Discovery](#discovery), and each board's readme is read by [the parser](#the-parser):

```bash
# onboard:boards
while IFS= read -r login; do
  if ! gh project list --owner "$login" --closed --format json --limit 1000 > <work>/boards-page.json 2> <work>/boards-error.txt < /dev/null; then
    printf 'unreadable\t%s\t%s\n' "$login" "$(head -n 1 <work>/boards-error.txt)"
    continue
  fi
  jq -r --arg login "$login" 'select(.totalCount > (.projects | length))
    | "unreadable\t\($login)\tonly \(.projects | length) of \(.totalCount) boards were read"' <work>/boards-page.json
  jq -r '.projects[] | select(.closed == false) | .id' <work>/boards-page.json | while IFS= read -r id; do
    jq --arg id "$id" '.projects[] | select(.id == $id) | {readme}' <work>/boards-page.json \
      | jq -f <work>/settings.jq > <work>/board-settings.json
    jq -e '.settings.conductor == "server:<env id>"' <work>/board-settings.json > /dev/null || continue
    [ "$id" != "<project id>" ] || continue
    mkdir -p "<work>/boards/$id"
    jq .settings <work>/board-settings.json > "<work>/boards/$id/settings.json"
    jq -r --arg id "$id" '.projects[] | select(.id == $id) | "board\t\($id)\t\(.url)"' <work>/boards-page.json
  done
done < <work>/discovery-owners.txt
```

`--closed` lists the closed boards too, which `totalCount` counts; the command then drops them.

For each `board` line run the commands of [Items of the board](#items-of-the-board) and [The list](#the-list) again, with that board's id as `<project id>` and `<work>/boards/<its id>` as `<work>`. That folder holds no planned file, so the board is judged by its own settings and Phases as they are now. Nothing else is read or written there; that board gets its Phases and skill lines when the owner onboards it.

An `unreadable` line, or a board whose items cannot be read, is named in the plan with its reason and counts as a list that is not empty. **Before the install** the owner answers every list of another board that is not empty, also when they said to proceed without asking.

### Claims of an earlier version

An earlier version set the Status before it wrote its traces, so a claim that broke off there looks like an issue the owner works on with the agent's account:

```bash
# onboard:old-claims
jq -r --arg agent <agent> 'select(.status == "In progress" or ((.status // "") | ascii_downcase) == "in review")
  | select(any((.assignees // [])[]; . == $agent) and .attempt == null and (.runPhase // "") == "" and (.runThread // "") == "")
  | "\(.repo)#\(.number)\t\(.status)"' <work>/items-trusted.jsonl
```

The conductor leaves each of them alone, and so does onboarding. Owner step for each: "Set `<repo>#<n>` to `Ready` to have it started, or remove the agent from its assignees."

## Workflow files

The server's workflows (`project-conductor-task`, which opens a task's thread, `project-conductor-switch`, `project-conductor-tick` and `project-conductor-smoke`) and the keeper folder, the T3 project in which the helper turns run. (Spec: Workflow files and keeper folder.) Anchor: `#workflow-files`.

```bash
node <skill>/assets/conductor/cli.mjs check; echo "exit $?"     # no output and exit 0: every installed file is current
t3 workflow store list project-conductor/keeper --json          # the row whose key is project-conductor/keeper: its value.folder
t3 thread list --project '<keeper folder>' --json > /dev/null && echo verified   # the stored folder is still a T3 project
```

| Found                                                                                  | Plan                                                    |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `check` reports nothing, and the stored keeper folder is verified                      | reuse: nothing is installed and no restart is asked for |
| a file is `missing`, `differing` or `extra`, or no keeper folder is stored or verified | change: install with the keeper folder the plan names   |

`<keeper folder>` is the folder of a T3 project on this server, as `t3_project_list` lists it; the plan names it, by default the stored one or the T3 project of the board's first repository. Write:

```bash
node <skill>/assets/conductor/cli.mjs install --project '<keeper folder>'   # "installed <n> files", "keeper project: <folder>"
```

- **Refused** (`refused: unfinished runs: …`): nothing was written. Report the runs it names and wait there: no later step is made. Never cancel a run or delete a store entry. A tick, a start or a switch ends by itself within minutes; a waiting or paused run of an earlier version is ended as [Moving from hidden runs](#moving-from-hidden-runs) says.
- **Installed after `check` reported a difference:** the server picks up a changed definition only after a restart, which interrupts running threads, so it is the owner's step: "Restart the T3 server, then tell this thread to go on." End the turn. Go on only when `cli.mjs check` reports no difference and the owner sees the four workflows on the Workflows page of T3. No smoke run starts before that.
- **A keeper folder that is not a T3 project** is refused before anything is said of it: the plan names another folder.

## Moving from hidden runs

An earlier version ran a task in a hidden thread, driven by one workflow run that lasted as long as the task. That run blocks the install, and its thread cannot go on in the new way. The owner moves a server over once, in this order; nothing here is done without their word. Anchor: `#moving-from-hidden-runs`.

1. **Push local work.** For each "In progress" or "In review" item, look in its worktree for commits that are not on the remote branch (`git status`, `git log origin/<branch>..HEAD`) and push them. The restart refuses a worktree with work that is only local.
2. **End the unfinished runs.** `t3 workflow list` names them, waiting and paused ones included; the install names those that block it. The owner ends each with `t3 workflow cancel <run id>`. The item stays claimed: the board's fields, the branch and the pull request are untouched.
3. **Install** by [Workflow files](#workflow-files), and restart the T3 server. The boards need no edit: `maxAttempts` may stay, `model.switch` may stay or go. Store entries of the earlier version are ignored.
4. **Update the skills** `project-conductor` and `task-run`, and the planning skills where they are used, at account level: a thread loads the installed copy.
5. **Restart each claimed item** from the board thread: `cli.mjs restart --board <board URL> <repo>#<issue> attempt <n>`, with `<n>` one above the item's "Attempt". Its hidden thread is replaced by a visible one, which goes on from the pushed plan or the open pull request. Remove a label `blocked` the earlier version left by hand; nothing reads it.

To go back, remove any `nudgeMinutes` line and the `skill.` lines from the settings block of every board, which an earlier version takes for unknown keys, move the claimed items to Backlog by hand, and install the earlier release.

## Settings block

The board's settings are one fenced `text` block after the line `<!-- project-conductor -->` in the board readme. (Spec: Settings block in the board readme.) Anchor: `#settings-block`.

````markdown
<!-- project-conductor -->
```text
conductor: held
boardThread: <the board thread's id>
maxParallel: 2
reviewRounds: 5
reconcileMinutes: 30
model.plan: claudeAgent/claude-opus-5-5#medium
model.review: opencode/openai/gpt-6.2-sol#medium
model.implement: opencode/ollama-cloud/deepseek-v4.1-flash:1017#high
skill.Planning: <the skill of the planning items>
skill.Outline: <the skill of the outlines>
skill.Close: <the skill of the plan items>
```
````

- `conductor` is `held` while no conductor may act on the board, and `server:<env id>` once the board is active.
- `boardThread` is one thread id without spaces: the thread that gets the board's notices and takes the owner's commands, as [board-thread.md](board-thread.md) says.
- `maxParallel` is how many open items may be "In progress" or "In review" at the same time. GitHub's own project automation may move an item to "In review" when its pull request becomes ready; the conductor goes on with it there, and the board needs no such option. A task that waits for the owner's answer counts, and so does an item the owner moved there.
- `model.switch` is optional: the model of the conductor's short helper turns, which run on `model.implement` without it.
- `maxAttempts`, a key of an earlier version, is kept when it is there and ignored: nothing reads it.
- `reconcileMinutes` (from 1 to 1440) is the gap between the board's full passes on timer ticks: a timer tick skips the board, with no read beyond its readme and no write, until that many minutes have passed since the board's last full pass, which the store keeps in `project-conductor/pass/<canonical board URL>`. Webhook ticks and `cli.mjs tick` or `start` always conduct the board, and their full pass counts too. The timer fires every 10 minutes, so the gap is rounded up to a multiple of 10 (1 to 10 act like 10, 11 to 20 like 20), and a board is conducted at the first timer tick after its gap ends. A pass due within 5 minutes counts as due, so the varying time a tick takes to reach the board does not move it by a period unless two ticks differ by more than 5 minutes in that time.
- `skill.Planning`, `skill.Outline` and `skill.Close`, each optional, name the skill that runs the items of that Phase, such as `my-skill` or `my-plugin:my-skill`. Without its line the items of a Phase are held, and every other item runs. How they are chosen: [Skills of the item runs](#skills-of-the-item-runs).
- `nudgeMinutes`, optional (from 1 to 1440, default 30), is how long a thread that has something to do is left idle before the conductor sends it a message, in effect rounded up to the next tick that conducts the board. Onboarding does not add it unless the owner names a value.
- `model.<role>` is `<providerInstanceId>/<model id>#<effort>`, resolved as [Model resolution](#model-resolution) says.

### The parser

The parser splits the readme on `\n`, with one `\r` at each line's end removed. It finds the line that is the marker, trimmed. After it, it takes the first line that starts with ` ``` ` as the opening fence, and the next line that is ` ``` ` alone as the closing one. Every non-empty line between them, trimmed, is split at its first `: `: before it the key, after it the value. Text before the marker and after the block is never read. It reads the block as the server does.

````bash
cat > <work>/settings.jq <<'EOF'
def strip: gsub("^\\s+|\\s+$"; "");
def defaults: {"maxParallel": 2, "reviewRounds": 5, "reconcileMinutes": 30, "nudgeMinutes": 30, "maxAttempts": 2};
def ranged($k): $k == "reconcileMinutes" or $k == "nudgeMinutes";
def skill_keys: ["skill.Planning", "skill.Outline", "skill.Close"];
def known: ["conductor", "boardThread", "model.plan", "model.review", "model.implement", "model.switch"] + skill_keys + (defaults | keys_unsorted);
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
  def token($k): one($k) | if . != null and test("\\s") then null else . end;
  def skill($k): one($k) | if . != null and length <= 128 and test("^[a-z0-9-]+(:[a-z0-9-]+)?$") then . else null end;
  def num($k): values($k)
    | if length == 0 then defaults[$k]
      elif length == 1 and (.[0] | test("^[1-9][0-9]*$"))
           and ((ranged($k) | not) or (.[0] | tonumber) <= 1440) then .[0] | tonumber
      else null end;
  { settings: {conductor: one("conductor"), boardThread: token("boardThread"),
               maxParallel: num("maxParallel"), reviewRounds: num("reviewRounds"),
               reconcileMinutes: num("reconcileMinutes"), nudgeMinutes: num("nudgeMinutes"), maxAttempts: num("maxAttempts"),
               model: {plan: one("model.plan"), review: one("model.review"),
                       implement: one("model.implement"), switch: one("model.switch")},
               skill: {planning: skill("skill.Planning"), outline: skill("skill.Outline"), close: skill("skill.Close")}},
    gaps: [ (select(($marks | length) == 0) | "missing-marker"),
            (select(($marks | length) > 1) | "two-markers"),
            (select($m != null and $close == null) | "missing-block"),
            ($e[] | select(.key | IN(known[]) | not) | "unknown-key:\(.key)"),
            ($e | group_by(.key)[] | select(length > 1 and (.[0].key | IN(known[]))) | "repeated-key:\(.[0].key)"),
            ($e[] | select(.key | IN(defaults | keys_unsorted[])) | (.value // "") as $v
              | if ($v | test("^[1-9][0-9]*$") | not) then "not-a-positive-integer:\(.key)=\($v)"
                elif ranged(.key) and ($v | tonumber) > 1440 then "out-of-range:\(.key)=\($v) (1 to 1440)"
                else empty end),
            (select((values("boardThread") | length) == 1 and token("boardThread") == null) | "not-a-token:boardThread"),
            (skill_keys[] | select((values(.) | length) == 1 and skill(.) == null) | "not-a-skill:\(.)"),
            (select($close != null and one("conductor") == null and (values("conductor") | length) < 2) | "missing-conductor") ] }
EOF
jq -f <work>/settings.jq <work>/readme.json > <work>/settings-parsed.json
jq .settings <work>/settings-parsed.json > <work>/settings.json
jq -r '.gaps[] | "gap \(.)"' <work>/settings-parsed.json            # any line is a gap; no output: the block passes
````

`<work>/settings.json` holds `{conductor, boardThread, maxParallel, reviewRounds, reconcileMinutes, nudgeMinutes, maxAttempts, model: {plan, review, implement, switch}, skill: {planning, outline, close}}`. A missing number takes its default; a repeated or invalid key is `null`, never its default; a missing model line, skill line or `boardThread` is `null`. `conductor` is read whenever it appears exactly once with a value, also when the block has other gaps.

| Output line                                             | Gap, owner step                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gap missing-marker`                                    | "Add the line `<!-- project-conductor -->` and its settings block to the board readme: run the onboarding procedure of project-conductor."                                                                                                                                                                       |
| `gap missing-block`                                     | "Add a fenced `text` block after `<!-- project-conductor -->` in the board readme, opened with ` ```text ` and closed with ` ``` `."                                                                                                                                                                             |
| `gap two-markers`                                       | "The board readme holds `<!-- project-conductor -->` more than once: keep one marker and its block."                                                                                                                                                                                                             |
| `gap unknown-key:<key>`                                 | "Remove or correct the line `<key>` in the board readme block. The keys are `conductor`, `boardThread`, `maxParallel`, `reviewRounds`, `reconcileMinutes`, `nudgeMinutes`, `maxAttempts`, `model.plan`, `model.review`, `model.implement`, `model.switch`, `skill.Planning`, `skill.Outline` and `skill.Close`." |
| `gap repeated-key:<key>`                                | "The board readme block holds `<key>` more than once: keep one line."                                                                                                                                                                                                                                            |
| `gap not-a-positive-integer:<key>=<value>`              | "Set `<key>` in the board readme block to a whole number of 1 or more."                                                                                                                                                                                                                                          |
| `gap out-of-range:reconcileMinutes=<value> (1 to 1440)` | "Set `reconcileMinutes` in the board readme block to a whole number from 1 to 1440."                                                                                                                                                                                                                             |
| `gap out-of-range:nudgeMinutes=<value> (1 to 1440)`     | "Set `nudgeMinutes` in the board readme block to a whole number from 1 to 1440."                                                                                                                                                                                                                                 |
| `gap not-a-token:boardThread`                           | "Write `boardThread` in the board readme block as one thread id without spaces."                                                                                                                                                                                                                                 |
| `gap not-a-skill:<key>`                                 | "Write `<key>` in the board readme block as one skill name, such as `my-skill` or `my-plugin:my-skill`, or remove the line."                                                                                                                                                                                     |
| `gap missing-conductor`                                 | "Add `conductor: <conductor id>` to the board readme block, or run the onboarding procedure of project-conductor for this board."                                                                                                                                                                                |

### Plan the block

| Gaps                                                      | Plan                                                                                                                                                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| none, and the planned readme below equals `readme.survey` | reuse                                                                                                                                                                          |
| `missing-marker`                                          | create: the marker and the block are added after the readme's text                                                                                                             |
| none, or only `missing-conductor`                         | change: the planned block, shown as a diff                                                                                                                                     |
| any other gap                                             | cannot do: the block is not rewritten, and the board is not activated. The owner step is the gap's step above, and the report shows the planned block for the owner to compare |

Build two objects of `<key>: <value>`:

- **`set`**, the lines onboarding writes over what is there: `conductor` = `held` on a board nobody conducts or whose block names a thread of an earlier version (on an active board `conductor` is not in `set`); `boardThread` when the owner names another thread than the block's; and each `model.<role>` for which the owner gave, in the plan, a cell other than the block's.
- **`add`**, the values of keys the block lacks: `boardThread` = `<this thread>` or the thread the owner names, `maxParallel` 2, `reviewRounds` 5, `reconcileMinutes` 30, and the confirmed cell of each role, `<providerInstanceId>/<model id>#<effort>`. Leave out `model.implement` when its model is not confirmed: neither given by the owner nor in the block. Add `model.switch` and `nudgeMinutes` only when the owner names one, and each `skill.` key only with the skill the owner agreed to.

Every line of the block that `set` does not name is kept as written, in its place, with its value: `reconcileMinutes: 2` stays 2, and a `boardThread` already there stays. A model line in the block counts as confirmed and stays unless the owner gives another cell in the plan. Missing keys are added after the existing lines, in the order `conductor`, `boardThread`, `maxParallel`, `reviewRounds`, `reconcileMinutes`, `nudgeMinutes`, `model.plan`, `model.review`, `model.implement`, `model.switch`, `skill.Planning`, `skill.Outline`, `skill.Close`. Text before the marker and after the block is kept byte for byte.

````bash
cat > <work>/readme-new.jq <<'EOF'
def strip: gsub("^\\s+|\\s+$"; "");
def keyof: (rtrimstr("\r") | strip + " ") as $l | ($l | index(": ")) as $i | if $i == null then ($l | strip) else ($l[:$i] | strip) end;
def order: ["conductor", "boardThread", "maxParallel", "reviewRounds", "reconcileMinutes", "nudgeMinutes", "model.plan", "model.review", "model.implement", "model.switch", "skill.Planning", "skill.Outline", "skill.Close"];
def missing($have): [order[] | select(IN($have[]) | not) | . as $k | ($set[0][$k] // $add[0][$k]) | select(. != null) | "\($k): \(.)"];
(.readme // "") as $r | ($r | split("\n")) as $lines
| [range(0; $lines | length) | select($lines[.] | rtrimstr("\r") | strip == "<!-- project-conductor -->")] as $marks
| if ($marks | length) == 0 then
    (["<!-- project-conductor -->", "```text"] + missing([]) + ["```"] | join("\n")) as $b
    | if $r == "" then $b + "\n" elif ($r | endswith("\n")) then $r + "\n" + $b + "\n" else $r + "\n\n" + $b + "\n" end
  else
    $marks[0] as $m
    | first(range($m + 1; $lines | length) | select($lines[.] | rtrimstr("\r") | strip | startswith("```"))) as $open
    | first(range($open + 1; $lines | length) | select($lines[.] | rtrimstr("\r") | strip == "```")) as $close
    | $lines[$open + 1:$close] as $body
    | [$body[] | select(rtrimstr("\r") | strip != "") | keyof] as $have
    | ($body | map(if (rtrimstr("\r") | strip) != "" and (keyof as $k | $set[0] | has($k))
                   then keyof as $k | "\($k): \($set[0][$k])" else . end)) as $kept
    | $lines[:$open + 1] + $kept + missing($have) + $lines[$close:] | join("\n")
  end
EOF
jq -n '{conductor: "held"} + <the owner'"'"'s other lines, such as {"boardThread": "…", "model.plan": "…"}>' > <work>/set.json
jq -n --arg thread '<this thread>' '{boardThread: $thread, maxParallel: 2, reviewRounds: 5, reconcileMinutes: 30,
        "model.plan": "<plan cell>", "model.review": "<review cell>"}
        + <{"model.implement": "<implement cell>", "model.switch": "<switch cell>", "skill.Outline": "<skill>"}, each only when confirmed>' > <work>/add.json
jq -j --slurpfile set <work>/set.json --slurpfile add <work>/add.json -f <work>/readme-new.jq <work>/readme.json > <work>/readme.new
cmp -s <work>/readme.survey <work>/readme.new && echo reuse || diff <work>/readme.survey <work>/readme.new
````

On an active board, `set.json` starts from `{}` instead of `{conductor: "held"}`. Run this only when the gaps allow a rewrite (the table above). Show the diff, or for a create the whole block, in the plan. Then check the planned block with the parser: wrap `readme.new` as `jq -Rs '{readme: .}' <work>/readme.new > <work>/planned.json`, run `settings.jq` on `planned.json` into a separate `planned-parsed.json`, and expect no gap and `conductor` equal to `held`, or to `server:<env id>` on an active board; any gap means the plan is wrong, so do not write.

**Models.** Resolve each model line of the planned block as [Model resolution](#model-resolution) says: `model.plan` and `model.implement`, `model.switch` when it is set, and `model.review` unless it is absent or `none`. A line that does not resolve is still written as planned when the owner chose it, and the report names it with its owner step. While `model.plan` or `model.implement` is missing or does not resolve, a held board stays held; on an active board the gap is only reported and `conductor` stays. A `model.review` or a `model.switch` that does not resolve is reported and prevents nothing.

### Write the block

Look first: read the readme again and compare it with the survey. A difference means someone edited it: do not write, report it.

```bash
set -o pipefail
gh project view <n> --owner <board owner> --format json | jq -j '.readme // ""' > <work>/readme.now
cmp <work>/readme.survey <work>/readme.now          # must print nothing
gh project edit <n> --owner <board owner> --readme "$(cat <work>/readme.new)"
```

Read it back. `$(…)` strips the newlines at the end of the file, so compare without them; everything else, the text outside the block included, must be equal byte for byte:

```bash
gh project view <n> --owner <board owner> --format json | jq -j '.readme // ""' > <work>/readme.after
jq -n --rawfile a <work>/readme.after --rawfile b <work>/readme.new \
  '($a | sub("\n+$"; "")) == ($b | sub("\n+$"; ""))'                   # must print true
```

`false` is reported with both files: "The board readme reads back differently from what was written." A refused write, or a failed read, is not tried another way. The owner step shows the block to paste:

````text
Board readme (owner step): open <board URL>/settings, and in the README put these lines after the readme's text, or in place of the existing block after <!-- project-conductor -->:

<!-- project-conductor -->
```text
<the planned block's lines>
```
````

A refused write of a held block leaves the board as it was: no later step of the hold is made until the block reads back.

## Model resolution

Each model line resolves against this server's provider snapshot, exactly as the workflow resolves it, so a line that resolves here resolves for the tick. Nothing is substituted: no other model of the provider, no model of this thread, no other effort. (Spec: `conductor-workflow` "Model resolution".) Anchor: `#model-resolution`.

1. **Split** the cell at the first `/` and the last `#`: before the `/` the instance, between them the model id, after the `#` the effort. A model id may hold more `/` and `#`. A cell with no `/`, no `#` after the `/`, or an empty part is bare.
2. **Instance.** An instance name with characters other than letters, digits, `_` and `-` does not match.
3. **Snapshot.** Read `<T3 home>/caches/<instance>.json`. Take the model of its `models` whose `slug` equals the model id, character for character.
4. **Effort.** Of that model's `capabilities.optionDescriptors` of `type` `select`, take the one option whose `options[].id` values include the effort. None or several: unsupported. The value `t3:default` never matches an effort.

```bash
t3home="${T3CODE_HOME:-$HOME/.t3}"
for role in plan implement switch review; do
  split=$(jq -r --arg role "$role" '.model[$role] as $c
    | if $c == null then "missing"
      else ($c | index("/")) as $s | ($c | rindex("#")) as $h
      | if $s == null or $h == null or $h < $s then "bare"
        else [$c[:$s], $c[$s + 1:$h], $c[$h + 1:]] | if any(.[]; . == "") then "bare" else join("\t") end end end' \
    <work>/settings.json)
  case "$split" in missing|bare) echo "$role $split"; continue ;; esac
  IFS=$'\t' read -r instance model effort <<< "$split"
  if ! printf '%s' "$instance" | grep -Eq '^[A-Za-z0-9_-]+$'; then echo "$role no-match"; continue; fi
  jq -r --arg role "$role" --arg m "$model" --arg e "$effort" '
    [(.models // [])[] | select(.slug == $m)][0] as $found
    | if $found == null then "\($role) no-match"
      else [$found.capabilities.optionDescriptors[]? | select(.type == "select" and (.id | type) == "string")
            | {id, values: [.options[]?.id | strings]}] as $opts
      | [$opts[] | select($e != "t3:default" and any(.values[]; . == $e))] as $hits
      | if ($hits | length) == 1 then "\($role) ok \($hits[0].id)=\($e)"
        else "\($role) effort \([$opts[].values[] | select(. != "t3:default")] | join(", "))" end end' \
    "$t3home/caches/$instance.json" || echo "$role no-match (the snapshot $t3home/caches/$instance.json could not be read)"
done
```

Run it on the planned block (`planned-parsed.json`, made above). A `review missing`, or a `review bare` for the cell `none`, is no gap: the board has no review model. A `switch missing` is no gap either: the helper turns run on the implement model.

| Line                          | Report line, owner step                                                                                                                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<role> ok <option>=<effort>` | resolves                                                                                                                                                                                                               |
| `<role> missing`              | "The `model.<role>` line of the board readme block is missing: add `model.<role>: <providerInstanceId>/<model id>#<effort>`."                                                                                          |
| `<role> bare`                 | "The `model.<role>` line of the board readme block, `<cell>`, is not provider-qualified: write it as `<providerInstanceId>/<model id>#<effort>`."                                                                      |
| `<role> no-match …`           | "The `model.<role>` line of the board readme block, `<cell>`, names a model that instance `<instance>` does not offer: change it to a model the host lists." with the snapshot that could not be read, when it says so |
| `<role> effort <values>`      | "The `model.<role>` line of the board readme block, `<cell>`, asks for the effort `<effort>`; the model offers `<values>`: change the effort."                                                                         |

The cell `opencode/ollama-cloud/deepseek-v4.1-flash:1017#high` is instance `opencode`, model `ollama-cloud/deepseek-v4.1-flash:1017`, effort `high`, and resolves when the snapshot lists that slug with the option `variant` holding `high`; the effort `xhigh` would be unsupported.

## Webhook secret

The secret file verifies every webhook delivery, and the owner's hooks are registered with it. It is written by the owner, in their own terminal; the agent only reads its type, owner and mode, never its value. (Spec: Webhook secret from the owner.) Anchor: `#webhook-secret`.

```bash
stat -c '%F %u %a' "${T3CODE_HOME:-$HOME/.t3}/userdata/secrets/project-conductor-webhook"   # right: regular file <own uid> 600
id -u                                                                                       # <own uid>
```

| Output                                                       | Plan                                                                                                                                                                                                                   |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `regular file <own uid> 600`                                 | reuse: the owner is asked for nothing                                                                                                                                                                                  |
| an error: no such file                                       | owner step: the command below, then the run waits                                                                                                                                                                      |
| anything else, such as `symbolic link`, another uid or `644` | owner step: the server refuses every delivery with this file. The owner makes it a regular file of the server's user with mode 600, or replaces it with `--replace` and then registers every hook of this server again |

When the file is not right, print this for the owner and end the turn; the board stays held:

```text
Step for the owner, in your own terminal on this server, never in a thread:
  node <skill>/assets/conductor/cli.mjs secret
or, to choose the value yourself for a hook you will add by hand:
  node <skill>/assets/conductor/cli.mjs secret --stdin
Then tell this thread that it is done.
```

When the owner says it is done, run the `stat` again. The agent never runs `cli.mjs secret`, never asks for the secret in a message or a card, and never generates, prints, reads or stores it.

## Smoke run

The smoke run proves on this server what the conductor needs before the board is active: the settings and the board's run fields, the workflow store, an agent turn with a checked result and a second turn in the same thread. It writes nothing on GitHub, and runs on a held board. (Spec: Smoke run before the activation.) Anchor: `#smoke-run`.

```bash
node <skill>/assets/conductor/cli.mjs smoke --board <board URL>; echo "exit $?"
```

It prints one line per check, in this order, stopping at the first that fails: `settings`, `store`, `turn`, `same thread`, each as `<name>: ok` or `<name>: failed - <detail>`. It exits 0 only when all four passed; it may wait up to 15 minutes.

- **Exit 0:** go on to the hooks. The report holds the four lines.
- **A failed check:** the board stays held, no hook is asked for, and the report holds the failed line and the command to repeat. A `settings` failure names the settings line, the model line, the keeper folder or the board field to fix. Its field check is the tick's preflight: Status needs the options `Ready` and `In progress` (an owner step: onboarding does not add Status options), "Run phase" the options `plan`, `implement` and `care`, and the board the fields "Attempt" and "Run thread"; each gap is worded as the preflight words it, such as "Add the option `Ready` to the board's Status field, spelled exactly so. (missing option Status / Ready)". A board without a "Phase" field passes: every item then counts as one with an empty Phase.
- **The wait ran out:** it prints the run id and that the smoke run has not finished, and cancels nothing. The board stays held; the report names the run id, which `t3 workflow show <run id>` reads.
- **Not installed:** it starts nothing and names the install: go back to [Workflow files](#workflow-files).

The report says what the smoke run does not prove: opening a task thread, the model switch, the pull request watch, the timer and the webhook. On an active board the smoke run is not repeated unless the owner asks.

## Hooks

One GitHub hook per repository of the board sends closes to this server's tick. The hook URL holds the hook's token, so it never enters a thread: the owner registers each hook in their own terminal, and the agent only checks them. (Spec: Hooks registered by the owner.) Anchor: `#hooks`.

Survey the origin and the hooks:

```bash
t3 workflow store list project-conductor/webhook/origin --json      # the row whose key is project-conductor/webhook/origin: its value.origin
node <skill>/assets/conductor/cli.mjs status --board <board URL> --check-triggers --read-only
```

`--read-only` makes the full trigger check and writes no store entry, so a survey, a dry run or a repeat run does not move the bounds of the missed-event diagnosis. It prints the tick's two triggers, the 10 minute timer and the `github` hook of the installed definition, and one line per repository: its hook right, confirmed by the owner and not verified, an outstanding owner step, or missing or differing with `register-hook` as the remedy. The hook URL's token is redacted in this output.

With no origin recorded and none given by the owner, the plan asks for it, and no command is printed with a guessed one. For each repository whose hook is not right, confirmed by the owner, or an outstanding owner step, print this for the owner and end the turn:

```text
Step for the owner, in your own terminal on this server, never in a thread: its output can hold the hook URL with its token.
  node <skill>/assets/conductor/cli.mjs register-hook --board <board URL> <repo> --origin <origin>
Where it prints "Webhook owner steps", the agent is not an admin of <repo>: add the hook by hand as it says, then run
  node <skill>/assets/conductor/cli.mjs register-hook --board <board URL> <repo> --confirmed
Then tell this thread that it is done.
```

A token without the scope `admin:repo_hook` reads as no admin; the owner can give it with `gh auth refresh -h github.com -s admin:repo_hook`. The command accepts a held board, so the hooks are registered before the activation.

When the owner says the commands ran, check them; this form updates the check's own records:

```bash
node <skill>/assets/conductor/cli.mjs status --board <board URL> --check-triggers
```

Report each repository's hook as right, as confirmed by the owner and not verified, or as an owner step. The tick's own triggers must be right before the activation; a missing or differing one means [Workflow files](#workflow-files) again. A hook that is still an owner step does not prevent the activation when the owner agrees: the timer covers that repository meanwhile, and the report lists it.

A repeat run whose secret file is right and whose read-only check finds every repository's hook right, confirmed by the owner, or an outstanding owner step asks for nothing and has no hook registered; it repeats the outstanding owner steps.

## Activation

The last write on a held board: `conductor: held` becomes `conductor: server:<env id>`, and nothing else in the readme changes. (Spec: Activation.) Anchor: `#activation`.

Make it only when every one of these holds in this run: the run fields exist, with the Status options `Ready` and `In progress`, which the smoke run's `settings` check proves; the block has no gap; the discovery lists the board; `model.plan` and `model.implement` resolve; the smoke run passed with the files now installed; and the hooks step is done.

```bash
set -o pipefail
gh project view <n> --owner <board owner> --format json | jq '{readme}' > <work>/readme.json
jq -j '.readme // ""' <work>/readme.json > <work>/readme.survey
jq -f <work>/settings.jq <work>/readme.json | jq -r '.settings.conductor // "none"'    # must print held
jq -n --arg c 'server:<env id>' '{conductor: $c}' > <work>/set.json
echo '{}' > <work>/add.json
jq -j --slurpfile set <work>/set.json --slurpfile add <work>/add.json -f <work>/readme-new.jq <work>/readme.json > <work>/readme.new
diff <work>/readme.survey <work>/readme.new    # one line: conductor: held → conductor: server:<env id>
```

A `conductor` other than `held` here means the readme changed meanwhile: write nothing, and the report names the value found. Otherwise write and read back as [Write the block](#write-the-block) does. The report then names the first tick that conducts the board: the next timer tick, within 10 minutes, and `cli.mjs status --board <board URL>` shows it, with `this server: yes`.

## Onboarding report

Every run ends with this report, a dry run included. (Spec: Report and repeatability.)

```markdown
## Onboarding: board <board URL>

Mode: <dry run | written after agreement | written without asking>
Board thread: <the boardThread id>

### Created
- <what, with its link or id>

### Changed
- <what, old value → new value>

### Reused
- <what>

### Pending
- <plan items skipped because they changed during the run: set by the next run>

### Could not do (owner step)
- <what, why, and the owner's exact command or page>

### Repositories
- <repo>: T3 project <id | none | several: <ids>>, push <yes | no>, approval rule <yes | no | unknown>, conductor rows <present | pull request <url> | would add <n>, reword <n> | <n> of the owner's | not set up for Superspec | not read>

### Items that will start
- <board URL>: <repo>#<n> (Phase <phase | none>): <starts | released by this run | held: phase-not-close | held: no-skill>
- <owner or board that could not be read>: <the reason>

### Skills of the item runs
- `skill.<Phase>`: <the skill> | not set: held until the owner adds the line: <repo>#<n>, … | none

### Claims of an earlier version
- <repo>#<n> (<status>): set it to `Ready` to have it started, or remove the agent from its assignees

### Smoke run
- <settings: ok>, <store: ok>, <turn: ok>, <same thread: ok>, or the failed line and the command to repeat, or "not run: <why>"
- Not proved: opening a task thread, the model switch, the pull request watch, the timer and the webhook.

### Hooks
- Triggers of the tick: <right | <the finding and its remedy>>
- <repo>: <right | confirmed by the owner and not verified | owner step: <the command>>

### Skills to confirm
- Confirm that `project-conductor` and `task-run` are installed at account level, and `openspec-ff-change` and `openspec-apply-change` at account level or in each repository's project skills, for <each provider instance of the models>.

### Who conducts the board
- <this server, `server:<env id>`: the first tick is <when>, `cli.mjs status --board <board URL>` shows it | nobody, held: repeat from step <n>, <its name> | another server or a thread of an earlier version: <the value and the owner's step>>

<Nothing changed.>
```

- Every list is printed, with "none" when it is empty.
- Under Created, Changed and Reused, name each item: each field and the options added, each plan item whose Phase was set, the installed workflow files and the keeper folder, the settings block (the keys added and the lines changed), the secret file and the activation.
- Pending and Could not do are listed on every run, also when nothing changed: a repository without a T3 project or with several, a repository without push, a case-only field collision, a field of the wrong type, a settings block with a gap, an implement model not confirmed, a model line that does not resolve, a refused readme write with the block to paste, the approval rule of each repository when it is not "yes", the secret file, each repository whose hook is an owner step with its command, a restart of the T3 server, a field Phase that cannot take the option `Close`, each `skill.` key without a skill, every item of the plan the person dropped, and every plan item whose Phase changed during the run.
- In a dry run, the plan's creates and changes are listed under Pending as "would create" and "would change", and every owner step with its exact command.
- End with the line `Nothing changed.` exactly when the run made no successful write. A dry run always ends with it. A run that wrote anything never does.
