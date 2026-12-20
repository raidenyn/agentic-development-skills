# Test map: the retired tests of the conductor thread

One row per test or generated case of the nine files of proposal list 3, and of `drained-wake.test.mts`. Unit test paths are under `src/conductor/`. `${name}`, `${label}`, `${attempt}` and `${reason}` are a unit test’s own case placeholders. "Added here": `yes` = a unit or integration test written with this removal, `moved` = the same test in a new file.

## attempt-print.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| item facts print attempt 1 for 1.0 | yes: a float Attempt is the same whole number | src/conductor/lib/board.test.mts: rereadIssue reads an Attempt that GitHub writes as 2.0 as the whole number 2 | yes |
| claim read-back prints attempt=1 for 1.0 | yes: a float Attempt is the same whole number | src/conductor/lib/board.test.mts: rereadIssue reads an Attempt that GitHub writes as 2.0 as the whole number 2 | yes |
| claim read-back prints attempt=2 for 2.0 | yes: a float Attempt is the same whole number | src/conductor/lib/board.test.mts: rereadIssue reads an Attempt that GitHub writes as 2.0 as the whole number 2 | yes |
| restart facts print attempt=2 for 2.0 | yes: a float Attempt is the same whole number | src/conductor/lib/board.test.mts: rereadIssue reads an Attempt that GitHub writes as 2.0 as the whole number 2 | yes |
| switch facts print attempt=1 for 1.0 | yes: a float Attempt is the same whole number | src/conductor/lib/board.test.mts: rereadIssue reads an Attempt that GitHub writes as 2.0 as the whole number 2 | yes |
| item facts with no attempt | yes: an empty Attempt is not a number | src/conductor/lib/restart.test.mts: Critical 3 (r2): an assigned item with no Attempt gets no owner restart | no |
| claim read-back with no attempt | yes: an empty Attempt is not a number | src/conductor/lib/restart.test.mts: Critical 3 (r2): an assigned item with no Attempt gets no owner restart | no |
| restart facts with no attempt | yes: an empty Attempt is not a number | src/conductor/lib/restart.test.mts: Critical 3 (r2): an assigned item with no Attempt gets no owner restart | no |

## judge.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| documented judge block is found | no: the fence is deleted | - | no |
| judge: earlier attempt from the old thread | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: earlier attempt while blocked | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: earlier attempt from the Run thread | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: first attempt from the Run thread | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: later attempt | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: current attempt from another thread | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: current attempt from the Run thread | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: report older than a restart | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: implement report at Run phase implement, seq 2 | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: implement report at Run phase care, seq 2 | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| judge: implement report at Run phase implement, seq 1 | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |

## launch-line.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| documented launch-line block is found | no: the fence is deleted | - | no |
| launch line: slash | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: dollar | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: slash plugin form with trailing text | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: bang | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: trailing carriage return | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: letter as command character | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: no command character | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: leading space | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: two command characters | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: text before the command | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: board number with a suffix | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: dollar plugin form with org and trailing slash | yes: the board URL parts | src/conductor/lib/board.test.mts: parseBoardUrl reads a user board and an organization board | no |
| launch line: only the first line counts | no: removed, the launch line of a conductor thread (onboarding takes the board URL from the owner message) | - | no |
| launch line: repository URL instead of a board | yes | src/conductor/lib/board.test.mts: parseBoardUrl throws on anything else | no |

## parked.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| two parked items and no Ready item: the decision is send, and both are listed | yes: both listed; the send decision is removed | src/conductor/tick.test.mts: Parked: the tick’s result lists the board’s parked tasks | no |
| a parked line without its final full stop is listed as with it | yes | src/conductor/lib/status.test.mts: no final full stop reads the same reason, while no reason at all is not parked | no |
| parked decision: same set | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a third parked item | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: one answered, its label gone | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: the same issue parked again with a new question | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: the set reported last is unreadable | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: the line reported last was cut and not read on | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a Ready item without a free slot | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a Ready item skipped as no-project:a/x | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a Ready item skipped as gap:projects:a/x | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a Ready item skipped as overflow:labels | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a Ready item skipped as taken:assignee | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a Ready item skipped as untrusted | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a label list longer than its page that holds blocked | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a label list longer than its page without blocked | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a longer label list that shows blocked but cannot be read whole | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a longer label list with a broken answer | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: a label list that cannot be read whole | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: Start did not run | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: unreadable comments | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| parked decision: nothing blocked | no: removed, the "Parked message" requirement (status lists parked tasks on demand; a notice is sent once per reason) | - | no |
| not parked: a plain question | yes | src/conductor/lib/status.test.mts: a plain question is not parked, and neither is a Parked line further down | no |
| not parked: a plain question that quotes a Parked line | yes | src/conductor/lib/status.test.mts: a plain question is not parked, and neither is a Parked line further down | no |
| not parked: an answered question | yes | src/conductor/lib/status.test.mts: ${label} since the parked question leaves the item not parked | no |
| not parked: a later conductor stop | yes | src/conductor/lib/status.test.mts: ${label} since the parked question leaves the item not parked | no |
| not parked: a later restart | yes | src/conductor/lib/status.test.mts: ${label} since the parked question leaves the item not parked | no |
| not parked: a question by another account | yes | src/conductor/lib/status.test.mts: another account posts the question: the item is not parked | no |
| not parked: no comment | yes | src/conductor/lib/status.test.mts: a plain question is not parked, and neither is a Parked line further down | no |
| not parked: a parked line with only a full stop | yes | src/conductor/lib/status.test.mts: no final full stop reads the same reason, while no reason at all is not parked | no |
| not parked: a parked line with no reason | yes | src/conductor/lib/status.test.mts: no final full stop reads the same reason, while no reason at all is not parked | no |
| CRLF comments and an empty Run phase are read | yes | src/conductor/lib/status.test.mts: a parked question with CRLF line ends lists its reason | yes |
| a page that fails after the first lists no item | yes: never a partial list | src/conductor/lib/status.test.mts: an item whose comments or cut labels cannot be read is never listed as parked | yes |
| the set reported last comes from the newest wake report that holds the line | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| none is a set reported last, and no line prints nothing | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a report with a sentence before its heading counts | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a line cut off by the read is named, never skipped for an older one | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a read cut inside the marker is read on, never skipped for an older report | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a read cut right after the heading is read on, never skipped for an older report | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a read cut inside the heading is read on, never skipped for an older report | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a read cut before the heading is read on, never skipped for an older report | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a truncated report whose first line is another one is passed over | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a matching line lower in the report does not override the header line | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a complete report whose first line under the heading is not the marker is passed over | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a zero-byte comments answer leaves the item unreadable, never a partial list | yes: an unreadable item is never listed as parked, and `status` names it | src/conductor/lib/status.test.mts: an item whose comments or cut labels cannot be read is never listed as parked | yes |
| a zero-byte labels answer is unreadable, never an empty label list | yes: an unreadable item is never listed as parked, and `status` names it | src/conductor/lib/status.test.mts: an item whose comments or cut labels cannot be read is never listed as parked | yes |
| an unreadable Ready filter holds the message | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a failed Ready filter run leaves no filter.txt, so the decision holds | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a directory at filter.txt cannot absorb the published result | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a failed filter.txt removal fails the fence | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a fenced example of a report is not the last reported set | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a report cut inside a fence that started before its heading is read on | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a tilde-fenced example of a report is not the last reported set | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a marker inside a closed fence cannot claim the next fence | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a three-backtick line does not close a four-backtick fence | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a read cut inside an introductory fence is read on, never skipped for an older report | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a fence opened in an introductory list item ends with the item, so the report below counts | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| an indented fence outside a list item hides the report it holds | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a bare fence that ends a list-item fence is read as an opener, not a closer | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a four-space fence line does not close a top-level fence opened at two spaces | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a two-space fence in an ordered list item is top level, and hides the report it holds | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a lazy continuation line keeps a two-space fence inside its list item | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| an unindented heading right after a list-item fence ends it | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a paragraph after a blank line ends the list, so the fence is top level | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| an indented paragraph inside the list keeps a three-space fence in the item | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a quote inside the list does not put the fence outside the item | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a single complete line under the heading passes over only when the text ends with a newline | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a scan file the parser cannot read makes the set reported last unknown | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a history page that is not an items array makes the set reported last unknown | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| an empty history page makes the set reported last unknown | no: removed, "Parked message": the set reported last is no longer parsed from earlier reports | - | no |
| a comments answer with an entry that is not a comment leaves its item unreadable | yes: an unreadable item is never listed as parked, and `status` names it | src/conductor/lib/status.test.mts: an item whose comments or cut labels cannot be read is never listed as parked | yes |
| a comment with an id and a user but no body leaves its item unreadable | yes: an unreadable item is never listed as parked, and `status` names it | src/conductor/lib/status.test.mts: an item whose comments or cut labels cannot be read is never listed as parked | yes |
| a board that cannot be read as an array fails the read and writes no parked list | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a failed Read removes even a parked list and marker left by an earlier run | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a failed parked path removal fails the read | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a directory at the parked items path fails the read | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a parked read that did not complete holds the message | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |
| a parked list that is not an array holds the message | no: removed, shell file handling of the parked step; a failed board read fails the workflow step | - | no |

## plan-item.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| ready filter starts a plan item | yes | src/conductor/lib/ready.test.mts: a Ready planning item and a Ready plan item start like tasks; src/conductor/lib/ready.test.mts: a Ready plan item in another Phase is admitted, and Outline comes first | no |
| ready filter keeps a keyless issue not-task | yes | src/conductor/lib/ready.test.mts: the Ready rule reports outline, keyless, closed, blocked, not-ready and waiting | no |
| repair scope takes a plan item | yes | src/conductor/lib/repair.test.mts: Claimed plan item: Repair repairs the assigned plan item, skips the blocked one and leaves a keyless issue out | no |
| repair scope leaves a keyless issue | yes | src/conductor/lib/repair.test.mts: Claimed plan item: Repair repairs the assigned plan item, skips the blocked one and leaves a keyless issue out | no |
| branch rule gives chore for a plan item | yes | src/conductor/lib/run-key.test.mts: a plan item body gives chore, also with CRLF; src/conductor/lib/run-key.test.mts: a plan item with no Phase gives chore | no |
| branch rule keeps feat for an empty body | yes | src/conductor/lib/run-key.test.mts: maps each phase to its type | no |
| close instruction field lines equal the start instruction's | yes | src/conductor/lib/messages.test.mts: the planning and close instructions hold the start instruction’s field lines and the load sentence | yes |
| close instruction for attempt 2 | yes | src/conductor/lib/messages.test.mts: attempt 1 has no restart paragraph and attempt 2 has its own; src/conductor/lib/messages.test.mts: close brief has no for review sentence | no |
| judge routes a plan item report report-only | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| settle kind and verdict | yes | src/conductor/lib/settle.test.mts: a closed plan item with a NOT_PLANNED close reason is settled the same way | no |
| settle verdict for Planning | yes | src/conductor/lib/settle.test.mts: a closed planning item with a closed issue settles its thread and keeps the close reason; src/conductor/lib/settle.test.mts: a failed re-read of a closed planning item is unknown and settles nothing; src/conductor/lib/settle.test.mts: an open planning item with no merge settles nothing | no |
| resume phase of a plan item | yes | src/conductor/lib/restart.test.mts: itemResume: only plan or an empty Run phase resumes an item run; src/conductor/lib/restart.test.mts: Item run in implement: the owner’s restart is refused before any write | no |
| resume phase without content | yes | src/conductor/lib/restart.test.mts: an item with no Run phase is reset to plan and restarted in plan | no |
| restart preconditions list | yes | src/conductor/lib/restart.test.mts: Item run in implement: the gate refuses before any write; src/conductor/lib/restart.test.mts: Critical 3: the owner’s restart is refused by the repository’s gap | no |

## planning-item.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| ready filter starts a planning item and skips outline, untrusted | yes | src/conductor/lib/ready.test.mts: a Ready planning item and a Ready plan item start like tasks; src/conductor/lib/ready.test.mts: the Ready rule reports outline, keyless, closed, blocked, not-ready and waiting; src/conductor/lib/ready.test.mts: Trusted issues only: an edit by a stranger stops the start | no |
| branch rule gives chore for Planning | yes | src/conductor/lib/run-key.test.mts: maps each phase to its type | no |
| planning instruction field lines equal the start instruction's | yes | src/conductor/lib/messages.test.mts: the planning and close instructions hold the start instruction’s field lines and the load sentence; src/conductor/lib/messages.test.mts: the planning instruction ends its first line with the reviewer sentence only with a cell | yes |
| planning instruction for attempt 2 | yes | src/conductor/lib/messages.test.mts: attempt 1 has no restart paragraph and attempt 2 has its own | no |
| judge routes an item-run report report-only | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| settle verdict | yes | src/conductor/lib/settle.test.mts: a closed planning item with a closed issue settles its thread and keeps the close reason; src/conductor/lib/settle.test.mts: an open planning item with no merge settles nothing | no |
| stuck lets a report-only item-run line pass | no: removed, the dependency of Stuck on judged report lines; item runs are judged like tasks | src/conductor/lib/restart.test.mts: Stuck judges a claimed planning item like a task | no |
| resume phase of a Planning item is plan or stops | yes | src/conductor/lib/restart.test.mts: itemResume: only plan or an empty Run phase resumes an item run; src/conductor/lib/restart.test.mts: Item run in implement: the owner’s restart is refused before any write | no |
| ready filter skips a claimed Planning item as not-ready | yes | src/conductor/lib/ready.test.mts: the Ready rule reports outline, keyless, closed, blocked, not-ready and waiting; src/conductor/lib/ready.test.mts: an overflowing or taken item is skipped with the lists and facts that stop it | no |
| restart preconditions accept a planning item | yes | src/conductor/tick.test.mts: Dead item run: a planning item dead in Run phase plan is restarted with resume plan | no |

## refresh.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| the refresh command changes only reviewModel | yes (task-run) | tests/integrations/task-run/run-mark.test.mts: the refresh command changes only reviewModel | moved |
| the refresh command writes null for none | yes (task-run) | tests/integrations/task-run/run-mark.test.mts: the refresh command writes null for none | moved |
| the refresh command keeps a waiting run waiting | yes (task-run) | tests/integrations/task-run/run-mark.test.mts: the refresh command keeps a waiting run waiting | moved |
| the refresh command keeps the mark of an implement phase and of a reported plan | yes (task-run) | tests/integrations/task-run/run-mark.test.mts: the refresh command keeps the mark of an implement phase and of a reported plan | moved |
| refresh fence: a changed cell | yes | src/conductor/lib/refresh.test.mts: Review model changed during planning: one refresh during one busy turn, the new told cell, and a second tick sends none | no |
| refresh fence: the same cell | yes | src/conductor/lib/refresh.test.mts: Review model changed during planning: one refresh during one busy turn, the new told cell, and a second tick sends none | no |
| refresh fence: a refresh message at position 9 with the new cell | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |
| refresh fence: changed back: told the new cell, then the board has the old one | yes: compared with the last told cell | src/conductor/lib/refresh.test.mts: A failed later refresh keeps the earlier sent mark | no |
| refresh fence: two pages, the later position holding the newest cell | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |
| refresh fence: no model.review line | yes | src/conductor/lib/refresh.test.mts: Review model removed: the refresh holds Review model: none | no |
| refresh fence: model.review none, told none | yes | src/conductor/lib/refresh.test.mts: cellOf returns the model.review cell as written, or none | no |
| refresh fence: a cell with shell characters | no: removed, shell quoting; no shell runs | - | no |
| refresh fence: CRLF line ends in the message | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |
| refresh fence: a told cell with trailing whitespace | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |
| refresh fence: no active run, one background task | yes | src/conductor/lib/refresh.test.mts: a thread with only background work is working, so the refresh is sent | yes |
| refresh fence: no active run, no background task | yes | src/conductor/lib/refresh.test.mts: No refresh when ${label} | no |
| refresh fence: no active run, no background task, waiting on a thread | no: removed, waiting on another thread as working: conductor-tick counts an active run or background work | - | no |
| refresh fence: one pending request | yes | src/conductor/lib/refresh.test.mts: No refresh when ${label} | no |
| refresh fence: count 0, one listed request | yes | src/conductor/lib/refresh.test.mts: No refresh when ${label} | no |
| refresh fence: an archived thread | yes | src/conductor/lib/refresh.test.mts: No refresh when ${label} | yes |
| refresh fence: a thread with another title | yes | src/conductor/lib/refresh.test.mts: No refresh when ${label} | yes |
| refresh fence: the newest message is an apply instruction | yes: a plan that ended is not refreshed | src/conductor/lib/refresh.test.mts: No refresh when ${label} | no |
| refresh fence: the message is from another thread | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |
| refresh fence: the message is from no thread | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |
| refresh fence: the message is of another attempt | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |
| the refresh message is not an instruction | yes | src/conductor/lib/messages.test.mts: the refresh message is not an instruction | yes |
| a filled refresh message is found by the fence | no: removed, reading the told cell from thread messages and their senders; the run record holds it | - | no |

## restart-recovery.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| resume phase fence: a null Run phase plans again | yes | src/conductor/lib/restart.test.mts: an item with no Run phase is reset to plan and restarted in plan | no |
| resume phase fence: a plan Run phase plans again | yes | src/conductor/lib/restart-run.test.mts: passes a plan restart whose worktree holds unpushed commits | no |
| resume phase fence: implement without a pull request | yes | src/conductor/lib/restart-run.test.mts: passes an implement restart and records the facts, the established claim and the held label | no |
| resume phase fence: implement with an open pull request | yes | src/conductor/lib/restart-run.test.mts: passes an implement restart and records the facts, the established claim and the held label | no |
| resume phase fence: care with one open and one closed pull request | yes | src/conductor/lib/restart-run.test.mts: passes a care restart whose branch has an open and a closed pull request | yes |
| resume phase fence: implement with only a closed pull request | yes | src/conductor/lib/restart-run.test.mts: refuses a branch whose pull requests are all closed | no |
| resume phase fence: care with only a merged pull request | yes | src/conductor/lib/restart-run.test.mts: refuses a care restart with no open pull request | no |
| resume phase fence: care with only a cross-repository open pull request | yes | src/conductor/lib/restart-run.test.mts: does not stand for the claimed branch’s open pull request in care | yes |
| resume phase fence: implement without a claimed branch | yes | src/conductor/lib/restart.test.mts: the owner’s restart is refused with ${name} | yes |
| resume phase fence: closeout cannot be resumed | yes | src/conductor/lib/restart.test.mts: the owner’s restart is refused with ${name} | yes |
| folders fence: a folder added at the head, its specs subfolder left out | yes | src/conductor/lib/restart-run.test.mts: does not count a new file in an existing change folder; src/conductor/lib/restart-run.test.mts: names a change folder a rename moved into a new one | no |
| folders fence: an archived folder added at the head, both trees holding another archived folder | yes | src/conductor/lib/restart-run.test.mts: names an archived change folder without its date prefix | no |
| folders fence: two folders added at the head, sorted | yes | src/conductor/lib/restart-run.test.mts: refuses a branch that adds two change folders | no |
| folders fence: no folder added at the head | yes | src/conductor/lib/restart-run.test.mts: refuses a branch that adds no change folder | no |
| names fence: add-widget | yes | src/conductor/lib/restart-run.test.mts: names a change folder a rename moved into a new one | no |
| the apply instruction names the filled change folder: add-widget | yes | src/conductor/lib/messages.test.mts: copies the review cell and starts with the implement command | no |
| names fence: archive/2026-12-06-add-widget | yes | src/conductor/lib/restart-run.test.mts: names an archived change folder without its date prefix; src/conductor/lib/messages.test.mts: the apply instruction of an archived change names its folder and the bare change | yes |
| the apply instruction names the filled change folder: archive/2026-12-06-add-widget | yes | src/conductor/lib/messages.test.mts: the apply instruction of an archived change names its folder and the bare change | yes |
| the restart comment holds its reason | yes | src/conductor/lib/messages.test.mts: the restart comments keep the form the restart rules read | no |
| the old thread fence reads the restart comment with its reason | yes | src/conductor/lib/restart.test.mts: Automatic restart: a dead thread in implement makes steps 1 to 10 and starts the restart run; src/conductor/lib/restart.test.mts: a resume reads the old thread from a restart comment without a Reason line | no |
| write 10 decides reuse before it reads the branch head | yes: a reused replacement needs no launch-only read | src/conductor/lib/restart.test.mts: Important 6: a reuse does not resolve the resume model either; src/conductor/lib/restart.test.mts: Search finds the replacement: "Run thread" is written from the search and nothing is launched | no |
| write 11 checks the existing worktree holds the launch head | yes: at step 3, before the claim reset, with the `pull --ff-only` command; a worktree ahead of the remote head stops too | src/conductor/lib/restart.test.mts: a restart stops at step 3, before the claim reset, when the old worktree ${name}; src/conductor/lib/restart-run.test.mts: refuses an implement worktree off the remote head | yes |
| run thread fence: live, its title is the launch key | yes | src/conductor/lib/repair.test.mts: Planning thread that has not pushed: a live thread titled with the launch key needs nothing | no |
| run thread fence: missing | yes | src/conductor/lib/repair.test.mts: Run thread missing with attempts left: the item is dead and goes to the gate | no |
| run thread fence: archived, its title is the launch key | yes | src/conductor/lib/repair.test.mts: Run thread archived under the launch key: the item is dead and goes to the gate | no |
| run thread fence: archived with another title | yes | src/conductor/lib/repair.test.mts: Run thread with another title: the item is stopped with Step: Repair. | no |
| run thread fence: another error | yes | src/conductor/lib/repair.test.mts: an unknown thread read or thread search is reported and nothing is written | no |
| run thread fence: linked-branch overflow is unknown before any liveness verdict | yes: no restart write; with a set thread the refusal is the restart’s, not Repair’s | src/conductor/lib/repair.test.mts: linked branches that overflow their page leave the item unknown, and nothing is written; src/conductor/lib/restart.test.mts: the owner’s restart is refused with ${name} | yes |
| run thread fence: several linked branches stop before any liveness verdict | yes: no restart write; with a set thread the refusal is the restart’s, not Repair’s | src/conductor/lib/repair.test.mts: more than one linked branch stops the item, whatever the thread search would find; src/conductor/lib/restart.test.mts: the owner’s restart is refused with ${name} | yes |
| run thread fence: several linked branches with an apostrophe stop safely | yes (no shell quoting left to break) | src/conductor/lib/restart.test.mts: the owner’s restart is refused with ${name} | yes |
| gate fence: attempt 1.0 with no comment | yes | src/conductor/lib/restart.test.mts: Automatic restart: a dead thread in implement makes steps 1 to 10 and starts the restart run | no |
| gate fence: attempt 1.0 with a restart comment for attempt 1 | yes | src/conductor/lib/restart.test.mts: Automatic restart: a dead thread in implement makes steps 1 to 10 and starts the restart run | no |
| gate fence: attempt 1.0 with an owner-ended care line for attempt 1 | no: removed, the task-run `Care: …; ended by the owner` line (group 8); a takeover is now an answer or a record; takeover proof: src/conductor/lib/restart.test.mts: Important 8: the gate explains a taken-over item and records the gap beside an exhaustion stop | - | no |
| gate fence: attempt 0 is not restartable | yes | src/conductor/lib/restart.test.mts: the gate stops an item whose Attempt ${attempt} is not a positive whole number | yes |
| gate fence: a fractional attempt is not restartable | yes | src/conductor/lib/restart.test.mts: the gate stops an item whose Attempt ${attempt} is not a positive whole number | yes |
| gate fence: a negative attempt is not restartable | yes | src/conductor/lib/restart.test.mts: the gate stops an item whose Attempt ${attempt} is not a positive whole number | yes |
| gate fence: attempts used up | yes | src/conductor/lib/restart.test.mts: Once per attempt: a dead attempt 2 with maxAttempts 2 is stopped, and starts no run | no |
| gate fence: attempts left for a third | yes | src/conductor/lib/restart.test.mts: Important 10: an interrupted reset after the Attempt write is finished by the owner; src/conductor/lib/restart.test.mts: Automatic restart: a dead thread in implement makes steps 1 to 10 and starts the restart run | no |
| gate fence: attempt 2 was already started | yes | src/conductor/lib/restart.test.mts: Critical 3: the owner’s restart refuses an attempt the board’s Attempt cannot reach | no |
| gate fence: the restart to attempt 2 did not finish | yes | src/conductor/lib/restart.test.mts: an unfinished restart is only reported while blocked is set; src/conductor/lib/restart.test.mts: an unfinished restart that lost its label is stopped with its restart command | no |
| gate fence: Attempt is empty | yes | src/conductor/lib/restart.test.mts: Critical 3 (r2): an assigned item with no Attempt gets no owner restart | no |
| gate fence: the agent is not assigned | yes | src/conductor/lib/restart.test.mts: Critical 5 (r2): step 4 compares assignee identities, not their count; src/conductor/lib/restart.test.mts: Critical 5 guard pair: step 4 refuses when the owner assigned another account | no |
| gate fence: the owner ended care of attempt 1, with CRLF line ends | no: removed, the task-run `Care: …; ended by the owner` line (group 8); a takeover is now an answer or a record; takeover proof: src/conductor/lib/restart.test.mts: Important 8: the gate explains a taken-over item and records the gap beside an exhaustion stop | - | no |
| gate fence: the owner ended care of attempt 1, not attempt 2 | no: removed, the task-run `Care: …; ended by the owner` line (group 8); a takeover is now an answer or a record; takeover proof: src/conductor/lib/restart.test.mts: Important 8: the gate explains a taken-over item and records the gap beside an exhaustion stop | - | no |
| verdict fence: the same snapshot | yes | src/conductor/lib/restart.test.mts: Automatic restart: a dead thread in implement makes steps 1 to 10 and starts the restart run | no |
| verdict fence: the owner replaced the missing thread | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read | yes |
| verdict fence: the attempt changed | yes | src/conductor/lib/restart.test.mts: Critical 5 guard pair: step 6 refuses when Attempt changed | no |
| verdict fence: the issue was closed | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read | yes |
| verdict fence: the issue was labelled blocked | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read | yes |
| verdict fence: the board item was archived | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read | yes |
| verdict fence: the task identity changed | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read | yes |
| verdict fence: the phase changed | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read | yes |
| verdict fence: an open blocker appeared | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read | yes |
| the stuck recheck guards the stop path too | yes | src/conductor/lib/restart.test.mts: once per attempt does not stop a stuck thread that recovers before the label write; src/conductor/lib/restart.test.mts: Critical 5: step 1 rejudges the thread and refuses once it works again | no |
| a restart reuses only a live thread and keeps blocked for an archived launch | yes | src/conductor/lib/restart-table.test.mts: an archived or settled recorded thread is no candidate; src/conductor/lib/restart-table.test.mts: Row 5: exactly one replacement candidate is reused | no |
| Slots counts a restarted item only while the refreshed board holds it | yes: a blocked item now keeps its slot (conductor-tick) | src/conductor/lib/ready.test.mts: an item that is not the agent, closed, archived or bare counts nothing; src/conductor/lib/ready.test.mts: an unfinished run counts its item once even when the thread is no longer there | no |
| a cleared-stop recovery writes one body edit and watches before the report | in part: guard order and head review line stay; entry line, watch and report go (group 8) | tests/integrations/task-run/care-auto-merge.test.mts: a care turn’s stop guard comes before every other care write, and a cleared stop resumes first; tests/integrations/task-run/care-auto-merge.test.mts: every head review push writes its line, and a merged remote change is reviewed before it is named | yes |
| the unarmed apply hand-off runs the stop guard before items 2 to 4 | in part: guard before hand-off stays; arming line, watch and report go (group 8) | tests/integrations/task-run/care-auto-merge.test.mts: the apply hand-off makes the auto-merge check before the stop guard; tests/integrations/task-run/care-auto-merge.test.mts: a care turn’s stop guard comes before every other care write, and a cleared stop resumes first; tests/integrations/task-run/care-auto-merge.test.mts: every head review push writes its line, and a merged remote change is reviewed before it is named | yes |
| the apply hand-off enters care for an already armed pull request | no: removed, task-run’s entry line, routing, watch and report (group 8); the run itself reads an armed pull request | src/conductor/lib/care.test.mts: auto-merge off on a covered, untried head arms | no |
| the immediate care entry leaves a re-sent attempt to routing | no: removed, task-run’s entry line, routing, watch and report (group 8) | - | no |
| the immediate care entry leaves an owner-ended attempt to routing | no: removed, task-run’s entry line, routing, watch and report (group 8) | - | no |
| dead check: the item itself | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| dead check: another issue number and another repository | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| dead check: an empty list | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| slots fence: a restarted item that is still assigned counts once | yes | src/conductor/lib/ready.test.mts: an unfinished run counts its item once even when the thread is no longer there; src/conductor/lib/ready.test.mts: an item that is not the agent, closed, archived or bare counts nothing; src/conductor/lib/ready.test.mts: Blocked task keeps its slot | no |
| slots fence: a restarted blocked item without a thread is in use | yes | src/conductor/lib/ready.test.mts: an unfinished run counts its item once even when the thread is no longer there; src/conductor/lib/ready.test.mts: an item that is not the agent, closed, archived or bare counts nothing; src/conductor/lib/ready.test.mts: Blocked task keeps its slot | no |
| slots fence: the same blocked item not restarted is not in use | no: changed, a blocked item keeps its slot (conductor-tick, "Slots and Start") | src/conductor/lib/ready.test.mts: Blocked task keeps its slot | no |
| slots fence: a blocked item stays out of use even when assigned | no: changed, as above | src/conductor/lib/ready.test.mts: Blocked task keeps its slot | no |
| slots fence: a restarted item of another issue number adds nothing | yes | src/conductor/lib/ready.test.mts: leaveOut leaves out the run and its item | no |
| slots fence: an archived restarted item adds nothing | yes | src/conductor/lib/ready.test.mts: an item that is not the agent, closed, archived or bare counts nothing | no |
| slots fence: an item stopped this wake is not in use even when the snapshot still has it assigned | no: changed, a stopped (blocked) item keeps its slot while its thread is live | src/conductor/lib/ready.test.mts: a stopped run keeps its slot while its thread is live; src/conductor/lib/ready.test.mts: a settled or archived thread frees the slot even while the agent is assigned | no |
| slots fence: a stopped item whose restart reached write 1 stays in use | yes | src/conductor/lib/ready.test.mts: an unfinished run counts its item once even when the thread is no longer there; src/conductor/lib/ready.test.mts: an item that is not the agent, closed, archived or bare counts nothing; src/conductor/lib/ready.test.mts: Blocked task keeps its slot | no |
| stuck skip fence: a handled line before a check line | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: a check line | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: a report-only unreadable line | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: an empty judged list | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: a handled line | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: a recorded line | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: a superseded line | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: an earlier-attempt line | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: a check line of another issue | no: removed, Stuck’s skip on judged report lines | - | no |
| stuck skip fence: an unreadable item | yes | src/conductor/lib/stuck.test.mts: a failed thread read decides nothing | no |
| stuck fence: a running thread | yes | src/conductor/lib/stuck.test.mts: Long turn: a thread running one turn is not stuck, however long the run has taken | no |
| stuck fence: an idle thread with a pending request count | yes | src/conductor/lib/stuck.test.mts: Waiting on the owner: a pending request keeps a thread that waited three days | no |
| stuck fence: an idle thread with a pending request id | yes | src/conductor/lib/stuck.test.mts: Waiting on the owner: a pending request keeps a thread that waited three days | no |
| stuck fence: an item in care | yes | src/conductor/lib/stuck.test.mts: In care: an item in Run phase care is never judged stuck | no |
| stuck fence: idle for 59 minutes | yes | src/conductor/lib/stuck.test.mts: Idle for less than the stuck time: 59 minutes of activity is not stuck | no |
| stuck fence: idle for 61 minutes in implement | yes | src/conductor/lib/stuck.test.mts: Idle thread: a thread whose newest activity is 61 minutes old goes to the restart gate | no |
| stuck fence: idle for 61 minutes in plan | yes | src/conductor/lib/stuck.test.mts: Idle thread: a thread whose newest activity is 61 minutes old goes to the restart gate | no |
| stuck fence: idle for 61 minutes with thread.updatedAt now | yes | src/conductor/lib/server.test.mts: threadShow reads the thread’s newest activity and its newest turn, never its own updatedAt | no |
| stuck fence: an old activity item under a run completed 10 minutes ago | yes | src/conductor/lib/server.test.mts: threadShow reads the evidenced activity items and recent runs, newest by requestedAt | no |
| stuck fence: a newest run failed a minute ago | yes | src/conductor/lib/stuck.test.mts: Newest turn failed: a failed turn is dead at once, even after recent activity | no |
| stuck fence: a newest run failed with one pending request | yes | src/conductor/lib/stuck.test.mts: a failed newest turn does not make a thread with a pending request stuck | yes |
| stuck fence: a newest run interrupted 10 minutes ago | yes | src/conductor/lib/stuck.test.mts: a thread status of stopped with no failed turn is judged by its activity | no |
| stuck fence: an idle thread with one background task | yes | src/conductor/lib/stuck.test.mts: background work keeps a thread that looks idle | no |
| stuck fence: an archived thread is deferred, never judged stuck | no: changed, an archived thread is dead at once (conductor-rules) | src/conductor/lib/stuck.test.mts: Thread archived under an open run: an archived thread is dead at once | no |
| stuck fence: a renamed thread is deferred, never judged stuck | yes: Repair stops a renamed thread | src/conductor/lib/repair.test.mts: Run thread with another title: the item is stopped with Step: Repair. | no |
| stuck fence: an archived thread whose newest turn failed is still deferred | no: changed, an archived thread is dead at once | src/conductor/lib/stuck.test.mts: Thread archived under an open run: an archived thread is dead at once | no |
| the remote-head and tree-read fence reads the head, the compare and both trees | yes | src/conductor/lib/restart-run.test.mts: names an archived change folder without its date prefix; src/conductor/lib/restart-run.test.mts: names a change folder a rename moved into a new one | no |
| the tree-read fence stops on an unreadable compare | yes: a failed read throws or refuses, nothing is launched | src/conductor/lib/restart-run.test.mts: refuses when the worktree cannot be read, instead of throwing (the proof’s reads); src/conductor/lib/advance.test.mts: a plan done is refused when the comparison lists 300 files, which may be cut | no |
| the tree-read fence stops on an unreadable tree | yes: no folder found means no launch | src/conductor/lib/restart-run.test.mts: refuses a branch that adds no change folder | no |
| a two-wake replay never starts one attempt twice | yes | src/conductor/lib/restart.test.mts: Once per attempt: a dead attempt 2 with maxAttempts 2 is stopped, and starts no run; src/conductor/lib/restart.test.mts: once per attempt leaves an unfinished replacement run alone after the label is cleared | no |
| a two-wake success derives the replacement attempt and reaches no gate | yes | src/conductor/lib/restart.test.mts: Important 8 (r2): a run under the new launch key is reported as pending with its run | no |
| the stop-path recheck suppresses the gate stop from the same stuck verdict | yes | src/conductor/lib/restart.test.mts: once per attempt does not stop a stuck thread that recovers before the label write | no |
| the old thread fence reads a legacy three-line restart comment | yes | src/conductor/lib/restart.test.mts: a resume reads the old thread from a restart comment without a Reason line | yes |
| restart facts flag a fractional attempt as not a positive whole number | yes | src/conductor/lib/restart.test.mts: the owner’s restart refuses a fractional board Attempt | yes |
| the filter on the restart snapshot refuses an archived or keyless item | yes | src/conductor/lib/restart.test.mts: the gate writes nothing when ${name} since the board read; src/conductor/lib/repair.test.mts: Claimed plan item: Repair repairs the assigned plan item, skips the blocked one and leaves a keyless issue out | yes |
| the worktree main-checkout check refuses the main checkout from either lookup source | yes | src/conductor/lib/restart-run.test.mts: refuses a named worktree that is the main checkout | no |
| a resume at attempt n defers the worktree check to the launch search | yes | src/conductor/lib/restart.test.mts: Search finds the replacement: "Run thread" is written from the search and nothing is launched | no |
| the conductor skill checks a resume worktree only when a new launch may follow | no: the SKILL.md text is removed; behavior as the row above | src/conductor/lib/restart.test.mts: Important 6: a reuse does not resolve the resume model either | no |
| write 11 checks cleanliness before a new launch into an existing worktree | yes | src/conductor/lib/restart.test.mts: a restart stops at step 3, before the claim reset, when the old worktree ${name}; src/conductor/lib/restart-run.test.mts: refuses a dirty named worktree | yes |
| a set thread is judged live or dead before the repository gate | yes | src/conductor/lib/repair.test.mts: Run thread missing with attempts left: the item is dead and goes to the gate | no |
| the stuck recheck requires the launch key and a non-archived thread on both reads | yes | src/conductor/lib/restart.test.mts: Critical 5: step 1 rejudges the thread and refuses once it works again; src/conductor/lib/repair.test.mts: Run thread with another title: the item is stopped with Step: Repair. | no |
| the owner restart refuses a fractional board attempt before the mode check | yes | src/conductor/lib/restart.test.mts: the owner’s restart refuses a fractional board Attempt | yes |
| the owner restart applies eligibility to the snapshot it writes | yes | src/conductor/lib/restart.test.mts: Critical 1: a takeover that appears after the tick began stops the restart before the claim reset; src/conductor/lib/restart.test.mts: Critical 3: the owner’s restart is refused by the repository’s gap | no |
| the archived-care shortcut routes the head-review stop to the care reference | in part: draft and stop handling stay, the shortcut goes (group 8) | tests/integrations/task-run/care-auto-merge.test.mts: an archived change’s draft pull request follows the draft recovery, never the care route; tests/integrations/task-run/care-auto-merge.test.mts: a care turn’s stop guard comes before every other care write, and a cleared stop resumes first; tests/integrations/task-run/care-auto-merge.test.mts: every head review push writes its line, and a merged remote change is reviewed before it is named | yes |
| the archived care entry writes the line, watches and reports in order | no: removed, task-run’s entry line, routing, watch and report (group 8) | - | no |
| the lock wording keeps the reservation for a restarted item | yes | src/conductor/lib/ready.test.mts: Blocked task keeps its slot | no |
| a set thread checks branch overflow and several branches before dead | yes: no restart write | src/conductor/lib/repair.test.mts: linked branches that overflow their page leave the item unknown, and nothing is written; src/conductor/lib/repair.test.mts: more than one linked branch stops the item, whatever the thread search would find; src/conductor/lib/restart.test.mts: the owner’s restart is refused with ${name} | yes |
| a resume searches for the replacement before the resume model | yes | src/conductor/lib/restart.test.mts: Important 6: a reuse does not resolve the resume model either | no |
| writes 5 and 10 skip launch-only reads for a search-found replacement | yes | src/conductor/lib/restart.test.mts: Search finds the replacement: "Run thread" is written from the search and nothing is launched; src/conductor/lib/restart.test.mts: Important 6: a finish does not resolve the resume model | no |
| the conductor skill looks for a live replacement before the launch-only checks | yes (the SKILL.md text is removed) | src/conductor/lib/restart.test.mts: Important 6: a reuse does not resolve the resume model either | no |
| write 7 is read back without the resume phase reads | yes | src/conductor/lib/restart.test.mts: Critical 5 guard pair: step 7 refuses when the Run phase changed; src/conductor/lib/restart.test.mts: Important 6: a reuse does not resolve the resume model either | no |

## switch-care.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| half-done matches an implement report by its Phase line: an implement report finds an apply message with another head | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| half-done matches an implement report by its Phase line: an implement report finds an apply message with another head, with CRLF line ends | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| half-done matches an implement report by its Phase line: the start message alone does not match an implement report | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| half-done matches an implement report by its Phase line: the start message alone does not match an implement report, with CRLF line ends | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| half-done matches an implement report by its Phase line: a plan report does not match another head | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| half-done matches an implement report by its Phase line: a plan report does not match another head, with CRLF line ends | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| half-done matches an implement report by its Phase line: a plan report matches its own head | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| half-done matches an implement report by its Phase line: a plan report matches its own head, with CRLF line ends | no: removed, matching a report to a sent apply message; the run keeps its own step results | src/conductor/task-run-switch.test.mts: a half-done switch is tried again, and no apply comes before a confirmation | no |
| runFence inserts a fill value literally | yes (test helper) | tests/integrations/task-run/doc-fence.test.mts: runFence inserts a fill value literally | moved |
| runFence keeps the dir when a placeholder is unfilled | yes (test helper) | tests/integrations/task-run/doc-fence.test.mts: runFence keeps the dir when a placeholder is unfilled | moved |
| decision fence first run: an implement report on implement reads the head | yes: the done’s head is checked | src/conductor/lib/advance.test.mts: a plan done is refused when the head moved; src/conductor/lib/advance.test.mts: a plan done passes with the one change folder | no |
| decision fence first run: a wrong seq stops before the head is read | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| decision fence first run: a phase later than Run phase stops | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| decision fence first run: a closeout report on closeout reads the head | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |
| decision fence second run: a moved head stops | yes | src/conductor/lib/advance.test.mts: a plan done is refused when the head moved; src/conductor/lib/advance.test.mts: an open pull request with another head stops | no |
| decision fence second run: an implement match is care | yes | src/conductor/lib/advance.test.mts: an open pull request with the reported head takes the open route | no |
| decision fence second run: a plan match waits | no: removed, the wait answer to a report; the run switches in its own steps | src/conductor/task-run-switch.test.mts: a switch whose turn did not end waits for the thread to go idle, then confirms | no |
| decision fence second run: a plan head mismatch stops | yes | src/conductor/lib/advance.test.mts: a plan done is refused when the head moved | no |
| decision fence second run: a closeout match is not handled in M1 | no: removed with reports; a closeout run phase cannot be resumed | src/conductor/lib/restart.test.mts: the owner’s restart is refused with ${name} | no |
| stop records the read-back phase | no: removed, the phase-report stop comment; the run’s stop names its own phase | src/conductor/task-run-switch.test.mts: three failed switches stop the run: ${reason} | no |
| care write sends item-edit and reads care back | yes | src/conductor/task-run-care.test.mts: Merged: a task from claim to merge through care | no |
| a failed care write answers care-failed | no: removed, the care-failed report answer; a failed write fails the step, which the run retries or stops on | src/conductor/task-run-restart.test.mts: a restart retries phase-care when interrupted after intent but before the board write | no |
| phase-unknown answers a listed item | no: removed, conductor-wake report judging (no reports: the run returns its result) | - | no |

## drained-wake.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| a timer wake of a thread without a timer finds the missed close | no: removed, conductor-triggers (the server’s timer and webhook need no thread check) | - | no |
| a repository on the owner-steps line never counts | no: removed, conductor-triggers (the server’s timer and webhook need no thread check) | - | no |
| the check that follows finds no timer in the task list, so it has one to create | no: removed, conductor-triggers (the server’s timer and webhook need no thread check) | - | no |
| the unattended form creates that timer and no webhook trigger | no: removed, conductor-triggers (the server’s timer and webhook need no thread check) | - | no |

## Task run (task group 8)

### care-auto-merge.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| both open bullets of route 4 make the auto-merge check before the stop guard | no: removed, task-run-thread "Routing a turn in a conductor run" and "Turn routed by the entry line"; the check before the stop guard stays in the two cases below | tests/integrations/task-run/care-auto-merge.test.mts: the apply hand-off makes the auto-merge check before the stop guard | no |

### workflow-run.test.mts

| Retired test case | Behavior stays? | Proved by (file: test name) | Added here |
|---|---|---|---|
| workflow-run.md lists every replaced requirement and the general rule | no: removed, the requirements it listed are under REMOVED in the task-run-thread delta; the reference replaces no other protocol | tests/integrations/task-run/workflow-run.test.mts: no file of the skill names what the conductor thread used | yes |
| a mark with conductorThread routes as a run of the conductor thread, also after compaction | no: removed, task-run-thread "Messages told apart in a conductor run"; such a mark is now a leftover | tests/integrations/task-run/workflow-run.test.mts: an instruction without Run starts nothing, and a mark without run is a leftover | yes |
| each workflow command starts exactly one fence, after the existing ones | yes: one fence per command; the order against the removed whole-mark fence is gone | tests/integrations/task-run/workflow-run.test.mts: each mark command starts exactly one fence | yes |
