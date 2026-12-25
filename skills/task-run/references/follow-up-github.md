# Follow-up task on GitHub

The commands of [Follow-up work](../SKILL.md#follow-up-work), for a GitHub Project board. They cover tasks and stand alone, so `task-run` needs no other skill installed. Run them in order. After each write, run its read-back and compare. A write that fails, or a read-back that differs, is a [plain stop](../SKILL.md#ask-the-owner): name the reason, write nothing more and open no pull request.

`<repo>` is the issue's `owner/name`. `<current>` is the current task's issue number and `<current url>` its URL, both from `Issue`. `<board owner>` and `<board n>` come from the `Board` line: `https://github.com/orgs/<board owner>/projects/<board n>` or `https://github.com/users/<board owner>/projects/<board n>`.

Write every file of these steps outside the task's worktree, so that `git add -A` never commits one into the task's pull request. Run `mktemp -d` once, before step 1: the directory it prints is `<tmp>`, used by every later command, since a shell variable does not outlive its command. `<tmp>/current.json` holds the current task, `<tmp>/keys.tsv` the keys, and `<body file>` is `<tmp>/body.md`.

## Order

**Work that does not fit.** When the task's "If it does not fit" rule applies, create the follow-up task before you open the pull request, with the commands below, in this order:

1. Read whether the current task has a task key, and its milestone. With a key, read the keys of the repository, open and closed: the follow-up's key is `<!-- task: <rfc-slug>/<milestone-slug>/<next> -->`, with the current task's prefix and `<next>` one above the highest number under it. A task without a key gives a follow-up without one: read and invent no key.
2. Create the issue in the same repository, and in the current task's milestone when it has one. Its body is the task format, written from the remaining work, with the current design constraints.
3. Add it to the board of `Board`. Copy Phase and Area only when the board has that field and the current item holds a value. Set no Status yet.
4. Block it by the current task. Block every issue the current task blocks by it, with a key the milestone's plan issue included. Read each link back.
5. With a key, read the keys again. If another issue holds the same key, renumber the new issue once. A second collision is asked about.
6. Set its Status to Ready, as the last write. It is blocked by the current task, so a runner starts it when that task is closed, and nobody has to release it. Backlog instead when its "Ready to start when" names a condition the owner has not confirmed (section 6).
7. Name the follow-up in the pull request under "Work discovered", and mark each unmet criterion "moved to #<follow-up>".

## 1. Read the current task and the keys

```bash
# follow-up:current
gh issue view <current> --repo <repo> --json body,milestone > <tmp>/current.json
jq -r '((.body // "") | (split("\n")[0] // "") | rtrimstr("\r")) as $first
  | ([$first | match("^<!-- task: ([a-z0-9-]+/[a-z0-9-]+)/[0-9]+ -->$").captures[0].string][0] // "none") as $prefix
  | "prefix\t\($prefix)", "milestone\t\(.milestone.title // "none")"' <tmp>/current.json
```

- `prefix <rfc-slug>/<milestone-slug>`: the task has a key, and `<prefix>` is that prefix.
- `prefix none`: the task has no key, as an issue written by hand. Go on with the issues it blocks below: read no key and look for no plan issue.

With a key, read the first line of every issue of the repository, open and closed, every page, pull requests skipped:

```bash
gh api --paginate "repos/<repo>/issues?state=all&per_page=100" \
  --jq '.[] | select(.pull_request | not)
        | "\(.number)\t\((.body // "") | (split("\n")[0] // "") | rtrimstr("\r"))"' > <tmp>/keys.tsv

# the highest number under the prefix: the follow-up is one above it
grep -oE '<!-- task: <prefix>/[0-9]+ -->' <tmp>/keys.tsv | grep -oE '[0-9]+ -->' | grep -oE '[0-9]+' | sort -n | tail -1
```

`<next>` is that number plus one.

With or without a key, read the issues the current task blocks:

```bash
gh api --paginate "repos/<repo>/issues/<current>/dependencies/blocking?per_page=100" --jq '.[] | "\(.number)\t\(.html_url)"'
```

With a key, the milestone's plan issue (first line `<!-- plan: <rfc-slug>/<milestone-slug> -->`) is among them. If it is not, add it: find it in `<tmp>/keys.tsv` by that first line. Without a key, block only the issues the current task already blocks.

## 2. Create the issue

Write the body to `<body file>`, `<tmp>/body.md`: the task format, written from the remaining work, with the current design constraints. With a key, its first line is `<!-- task: <prefix>/<next> -->`, above the task format; without one, the body starts with the task format.

```bash
# follow-up:create
milestone=$(jq -r '.milestone.title // ""' <tmp>/current.json)
in_milestone=()
if [ -n "$milestone" ]; then in_milestone=(--milestone "$milestone"); fi
gh issue create --repo <repo> --title "<title>" "${in_milestone[@]}" --body-file <body file>
```

It prints the issue URL: `<follow-up url>`, number `<follow-up>`. Read it back:

```bash
gh issue view <follow-up> --repo <repo> --json milestone,body --jq '[(.milestone.title // "none"), (.body | split("\n")[0])]'
```

## 3. Put it on the board

```bash
gh project item-add <board n> --owner <board owner> --url <follow-up url> --format json --jq .id    # <follow-up item>
gh project field-list <board n> --owner <board owner> --format json --jq '.fields[] | {name, id, options}'
gh project view <board n> --owner <board owner> --format json --jq .id                              # <project id>
gh project item-list <board n> --owner <board owner> --limit 1000 --format json \
  --jq '.items[] | select(.content.number == <current> and .content.repository == "<repo>")'
```

`item-add` may answer "Content already exists in this project". That is not an error: take the item id from `item-list`.

Set no Status here: Ready lets a runner start an item whose blockers are closed, and the follow-up has no blocker link yet. Status is the last write (step 6). Copy Phase and Area only when the board has that field in `field-list` and the current item holds a value in it (`item-list` prints each field under its lowercase name). Take the option id of the same option name from the field's `options`. One call per field:

```bash
gh project item-edit --project-id <project id> --id <follow-up item> \
  --field-id <field id> --single-select-option-id <option id>
```

Read it back with the `item-list` read above for `<follow-up>`: the fields hold the values you set, and no other. Status is not compared here: step 6 sets it.

## 4. Links

The follow-up is blocked by the current task:

```bash
gh issue edit <follow-up> --repo <repo> --add-blocked-by <current url>
gh api --paginate "repos/<repo>/issues/<follow-up>/dependencies/blocked_by?per_page=100" --jq '.[].number'
```

The output must hold `<current>`. Every issue of step 1, with a key the plan issue included, is also blocked by the follow-up. One call per issue, each followed by its read-back, which must hold `<follow-up>`:

```bash
gh issue edit <blocked number> --repo <repo> --add-blocked-by <follow-up url>
gh api --paginate "repos/<repo>/issues/<blocked number>/dependencies/blocked_by?per_page=100" --jq '.[].number'
```

Read the blocking list of the current task again (step 1). It must still hold every issue it held, and the follow-up must be blocked by the current task only.

## 5. Check the key

Only for a follow-up with a key. Read the keys again as in step 1. If any issue other than `<follow-up>` now holds the key `<prefix>/<next>`, renumber once: take the new `<next>` (the highest number now, plus one) and rewrite the first line of the follow-up:

```bash
gh issue view <follow-up> --repo <repo> --json body --jq .body > <body file>
# replace the first line with <!-- task: <prefix>/<new next> -->
gh issue edit <follow-up> --repo <repo> --body-file <body file>
```

Read the keys once more. A second collision stops the task: ask the owner ([Ask the owner](../SKILL.md#ask-the-owner)).

## 6. Release it

Set Status on the follow-up with the `item-edit` call of step 3, with the Status field's id and the id of its `Ready` or `Backlog` option from `field-list`, as the last write, after every link is read back and the key is checked:

- **Ready,** in every case but one. The order comes from the link: a runner starts a Ready item only when every issue that blocks it is closed.
- **Backlog,** when the follow-up's "Ready to start when" names a condition the owner has not confirmed. Ready on such an item reads as the confirmation.

Read it back with the `item-list` read of step 3.

The pull request then names `#<follow-up>` under "Work discovered" and marks each unmet criterion "moved to #<follow-up>". A follow-up left in Backlog is named there as held, with its condition.
