# Replace outlines

For a board that an earlier version of the breakdown skills published. That version wrote outline tasks for the milestones that could not start yet: placeholders with Phase "Outline", blocked by the milestone's planning item and blocking whatever consumed their work. The breakdown skills no longer write outlines, so a new board has none and this file does not apply to it.

When such a milestone is broken down, its outlines are retired as step 2 of [Publish a breakdown](../SKILL.md#publish-a-breakdown), after the replacing tasks are published and before the plan item's body is written and the planning item is closed.

The plan of the milestone has a replacement table: for each outline key, the keys of the tasks that replace it, and for every item that was blocked by the outline, the key of the task that blocks it from now on. If the table is missing or leaves out an item that the outline blocks, stop: that is the breakdown's to settle (`rfc-breakdown`, Continue).

The order matters. At no point may an item look unblocked while its real blocker is not yet linked.

1. Add the new blocker links from the table, and update the body of every published item and plan item whose file changed when the replacement table was applied, closed ones included. A file whose item was never published changes on disk only. Read the links back.
2. Remove the blocker links from the outline to everything it blocked, the plan item included. Leave the outline's own blockers in place: it must not look due while it is open.
3. Detach the outline from the plan item, so it no longer counts in the milestone's progress.
4. Close the outline as "not planned", with a comment that links the tasks that replace it.

If the run stops, start it again. It continues at the first step that is not yet true.

An outline that is still open when its blockers close can be run in unattended mode ([unattended-outline.md](unattended-outline.md)): that run does these four steps for the one outline from the table, and asks the owner when the table does not name its replacing tasks. It publishes nothing else, changes no code and closes no planning item. An outline is never implemented.

A published outline holds: the title, the key, the summary line, Goal, "Stands for", Prerequisites from "Blocked by", the "Refine first" paragraph and Design constraints. It is created like a task issue, with Phase Outline.

## Commands for a GitHub Project

```bash
# 1. add the new blocker to each item the outline used to block, then read it back
gh issue edit <blocked issue number> --repo <repo> --add-blocked-by <replacing task URL>
gh api --paginate "repos/<repo>/issues/<blocked issue number>/dependencies/blocked_by?per_page=100" --jq '.[].number'
#    and write every body that the replacement table changed: the blocked items, and plans of other
#    milestones that named the outline, closed ones included
gh issue edit <issue number> --repo <repo> --body-file <body file>

# 2. remove the links from the outline to what it blocked; its own blockers stay
gh api --paginate "repos/<repo>/issues/<outline number>/dependencies/blocking?per_page=100" --jq '.[].html_url'
gh issue edit <blocked issue number> --repo <repo> --remove-blocked-by <outline URL>

# 3. detach the outline from the plan issue
gh issue edit <plan issue number> --repo <repo> --remove-sub-issue <outline number>

# 4. close it
gh issue close <outline number> --repo <repo> --reason "not planned" \
  --comment "Replaced by <task URLs> when the milestone was broken down."
```

GitHub may set a closed issue's Status to Done on the board. For a retired outline that is expected: it is out of the way.

The plan issue is blocked by its outlines too. Step 2 removes those links, and publishing the replacing tasks added the links to them. The outline keeps its own blockers, the planning issue among them, so it never looks due while it is open.
