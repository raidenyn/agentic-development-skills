# Retrospective

## Wins
- Running the probe again on the built runtime found a defect the unit tests could not: the order of the `tool.after` hook and the host's job event (`spike.md`, "After the fix"; fix `e3044365`).

## Misses
- The design and its spec scenario assumed the plugin receives the `running` job before the launch result, from the order the host publishes, not the order the plugin sees.
- The first live run started ten scenarios at once; the load ended several before their work finished, so six were run again.

## Plan deviations
- `forgetRound` and its test were added in Task 3, with the spec scenario and `design.md` amended.
- The live scenarios ran one at a time, not in parallel.

## Skill/workflow compliance
- Test first for every behaviour change; one whole-branch review, 0 critical, 0 high, 4 low.

## Surprises
- OpenCode 2.7.0 calls `tool.after` about 6 ms before the plugin's event stream delivers the job event.

## Promote candidates
- When a spec depends on the order of two host signals, record that order as the plugin observes it.
