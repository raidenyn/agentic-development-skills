# Retrospective

## Wins
- The bug was reproduced in one jq line before any plan (`1.0` prints as `1.0`, `floor` gives `1`), and the test runs the doc's own fences on JSON written as text, so it really fails on the old doc.

## Misses
- Planning listed four places that print the Attempt; the whole-branch review found a fifth, the Switch step's launch key, which would have moved the #162 failure to the plan→implement switch.
- The plan's fence markers were not unique (restart, Switch); the implementers had to pick others.

## Plan deviations
- Added the Switch facts fence and its spec scenario during apply.
- Plan Step 2's failing-test count corrected (4, not 5).

## Skill/workflow compliance
- Batched planning review (2 rounds), task review, and a 3-round whole-branch review on separate read-only CLI children; TDD RED/GREEN recorded by implementers.

## Surprises
- The planning review caught that Release write 3 reuses the Claim read-back and expects `attempt=null`.

## Promote candidates
- When a doc value is "taken from" a JSON file in prose, grep for prose reads too, not only jq lines, before scoping.
