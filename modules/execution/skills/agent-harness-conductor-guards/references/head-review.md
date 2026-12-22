# Head review gate

A Superspec finalize step writes one line into the PR body's orientation section:
`Head review: <rounds> rounds, reviewer <model>, <outcome>, head <sha>`. The `head-review` check reads
that line and denies a ready or merge command while a later commit is not covered by it.

## What it checks

- It applies to a PR that changes a path under `openspec/changes/`. Any other PR passes with a notice. In
  CI a draft PR also passes with a notice, because it cannot merge.
- The PR body needs a `Head review:` record (any outcome) whose `<sha>` is an ancestor of the PR head
  (`headRefOid` on GitHub, not local `HEAD`). Where the record must sit is described below.
- Every commit between that sha and the head, outside the base branch, must be exempt: a one-parent
  commit that changes only paths under `openspec/changes/`, or a merge of the base branch whose tree
  equals the automatic merge of its parents (no hand-resolved conflict).
- Otherwise it fails, names the oldest commit not covered and says what to do. It needs Git 2.38 or
  newer (`git merge-tree --write-tree`); an older Git, a missing `gh`, no login, offline and a timeout
  each have their own failure text. A missing `git` ends with the PR's recovery line.

## Where the record must sit

The check reads only the orientation section that the Superspec PR template writes, so a `Head review:`
line quoted elsewhere in the body (a log, a review comment, an older section) never counts:

- The section is the text between the first two lines that read exactly `<!-- superspec:orientation -->`
  (surrounding spaces ignored). With fewer than two marker lines there is no record.
- Inside that section, only lines above a `## Decided without you` heading count. That heading opens the
  list of decisions made without the owner, and a record below it is ignored.
- A record is a line that starts with `Head review: ` or `- Head review: `. `Head review stopped: …`
  does not start that way, so a stopped review never counts.
- There must be exactly one record. None fails with `no Head review line`, and two or more fail with
  `several Head review lines`, because the check cannot tell which one is current.
- The record must end with `, head <sha>`, a 7 to 40 character hex sha (case ignored). Otherwise it fails
  with `the Head review line names no head sha`.

```markdown
<!-- superspec:orientation -->
## Orientation
Head review: 2 rounds, reviewer opus, clean, head 1a2b3c4
## Decided without you
- none
<!-- superspec:orientation -->
```

## The agent gate

Enable the shipped rule `head-review-ready` ([Shipped rules](../SKILL.md#shipped-rules)); do not also keep a copy under
another name, or both rules gate the command. It gates `gh pr ready` and `gh pr merge` (with `-R`/`--repo` before or after
`pr`), exempts `gh pr ready --undo` and `gh pr merge --disable-auto`, and has `requires: ["head-review"]`.
The plug-in resolves `head-review` itself, with the gated command in hand, so it checks the PR the
command names (number, URL or branch), else the current branch's PR. Then regenerate the pointer block
(`pointers`). The rule is:

```markdown
---
pointer: "Ready and merge need a Head review line that covers the PR head"
gates: ["(?:^|[;&|\\n(`])[^\\S\\n]*(?:(?:[A-Za-z_]\\w*=(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|env|command|sudo|time|nohup|exec|nice(?:[^\\S\\n]+-n[^\\S\\n]*(?:[^-\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*|[^\\S\\n]+-\\d+)?|if|elif|while|until|then|do|else|\\{|!|timeout[^\\S\\n]+(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)[^\\S\\n]+)*(?:(?:(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\)))*/)?gh(?:[^\\S\\n]+(?:-R|--repo)(?:(?:=|[^\\S\\n]+)(?:\"(?:[^\"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*\"|'[^'\\n;&|()`]*'|(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)|\"(?:[^\"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*\"|'[^'\\n;&|()`]*'|(?:[^\\s=;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*))*[^\\S\\n]+pr(?:[^\\S\\n]+(?:-R|--repo)(?:(?:=|[^\\S\\n]+)(?:\"(?:[^\"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*\"|'[^'\\n;&|()`]*'|(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))+)|\"(?:[^\"\\n;&|()`]|\\$\\([^;&|\\n()`]*\\))*\"|'[^'\\n;&|()`]*'|(?:[^\\s=;&|()`]|\\$\\([^;&|\\n()`]*\\))(?:[^\\s;&|()`]|\\$\\([^;&|\\n()`]*\\))*))*[^\\S\\n]+(?:ready|merge)\\b"]
requires: ["head-review"]
exempt: ["\\bready\\b.*\\s--undo(?:[\\s)`]|$)", "\\bmerge\\b.*\\s--disable-auto(?:[\\s)`]|$)"]
---
Mark a PR ready or merge it only when its description has a `Head review:` line that covers the PR head commit. Add or update that line after a review of the current head, then run the command again. The owner can run the command by hand.
```

A denial ends with the recovery: run the finalize head review (step 9) on the current head (first
`gh pr ready <n> --undo` if the PR is ready), then `gh pr ready <n>` and `gh pr merge <n> --auto` again.
The owner can run the command by hand.

## The CLI command

    node .agents/harness/conductor-guards/cli.mjs head-review [--pr X] [--ci] [--repo DIR]

`--pr` takes a number, URL or branch (default: the current branch's PR); `--ci` lets a draft pass;
`--repo DIR` picks the checkout. Exit code 0 passes (a notice may print), 1 fails with the text on
stderr; an unknown command exits 2. A usage error (an unknown argument, `--pr` without a value,
`--pr` or `--ci` on another command) exits 1 with the usage text. The CLI gives the check 60 s; in the
gate it ends at the handler's deadline minus 2.6 s, 1.1 s before the proof's cutoff. It deletes its
private refs under `refs/agent-harness/head-review/` and sweeps stale ones.

## The workflow

Save this as `.github/workflows/head-review.yml`. It runs on `pull_request` (`opened`, `edited`, `synchronize`,
`reopened`, `ready_for_review`) with a read-only token and a per-PR `concurrency` group, checks out the
base commit with full history and runs the base commit's copy of the CLI with `gh auth setup-git`, so a
PR cannot weaken the check. It takes the copy of `conductor-guards`, else that of an older `hooked-rules`.
A base with neither the check nor the rule engine passes with a notice (the PR that adds the check). A
base with the rule engine and without the check fails and names `conductor-guards`, unless the PR installs
it; nothing of the PR is run. The finalize step pushes before it edits the body, so that push's run fails until the body
edit's run passes.

```yaml
name: Head review

# pull_request, not pull_request_target: the job needs no secrets, only a read-only token.
on:
  pull_request:
    types: [opened, edited, synchronize, reopened, ready_for_review]

permissions:
  contents: read
  pull-requests: read

concurrency:
  group: head-review-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  head-review:
    runs-on: ubuntu-latest
    steps:
      # Run the check from the base commit, never from the PR, so a PR cannot weaken it.
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          fetch-depth: 0
          persist-credentials: false

      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version-file: .nvmrc

      - name: Check that the head review covers the PR head
        run: |
          for tool in conductor-guards hooked-rules; do
            if [ -f ".agents/harness/$tool/lib/head-review.mjs" ]; then
              gh auth setup-git
              node ".agents/harness/$tool/cli.mjs" head-review --pr "$PR" --ci
              exit 0
            fi
          done
          lock=.agents/harness/lock.json
          engine=false
          if [ -f "$lock" ]; then
            engine="$(jq '.tools | has("rule-engine") or has("conductor-guards")' "$lock")"
          fi
          if [ "$engine" != true ]; then
            echo "::notice::The base commit has no head-review check yet; skipping."
            exit 0
          fi
          # The base has the rule engine without the check. Read the head's tree; run nothing from it.
          gh auth setup-git
          git fetch --quiet origin "refs/pull/$PR/head"
          brings="$(git show "FETCH_HEAD:$lock" | jq '.tools | has("conductor-guards")')" || brings=false
          if [ "$brings" = true ] && git cat-file -e FETCH_HEAD:.agents/harness/conductor-guards/lib/head-review.mjs; then
            echo "::notice::This pull request brings the head-review check; skipping."
            exit 0
          fi
          echo "::error::This repository has the rule engine without the head-review check. Install the conductor-guards tool."
          exit 1
        env:
          GH_TOKEN: ${{ github.token }}
          GH_REPO: ${{ github.repository }}
          PR: ${{ github.event.pull_request.number }}
```

## Owner settings

- Add `head-review` to the required status checks of the `main` ruleset. Without it a push after
  auto-merge is armed merges unreviewed.
- Guard `.github/workflows/`: a PR can edit the workflow itself; only the check's code comes from the
  base commit.

## Open paths

The gate and the check do not stop:

- `gh api` merges and the web UI; CI is the backstop only where `head-review` is a required check.
- A push after auto-merge is armed, unless `head-review` is required.
- An option value that spells an exempt word (`gh pr merge 5 --auto --subject --undo`, `--disable-auto`):
  exemption is decided on the segment text, so the rule does not apply (CI still does).
- A `GH_REPO=` or `GH_HOST=` assignment before `gh`: denied, not checked. An `export GH_REPO=x/y` in an
  earlier segment is not seen. A fork clone whose `origin` is the fork, or a renamed repository whose
  `origin` has the old name, fails.
- A continuation before the subcommand (`gh pr \` then `merge 5`) is not matched; one after it is denied.
- A second call inside an exempt segment (`gh pr merge 5 --auto $(gh pr ready 5 --undo)`).
- A multi-line quoted `--body` splits the segment and is denied; use `--body-file`.
- Prefix forms the gate pattern misses: `X=$(cmd) gh …`, quoted assignments (`GH_REPO="x/y" gh …`),
  `time -p`, `env -u X`, `sudo -E`, `xargs gh …`, `bash -c "gh …"`.
- The Superspec schema has no step that returns from step 11 to the head review (a fork follow-up).
- The record is self-attested: whoever can edit the PR body can write a `Head review:` line, so the
  check stops an accidental merge of an unreviewed head, not a deliberate bypass.
