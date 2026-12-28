## Why

A tick that conducts a board takes up to 11 minutes, longer than the 10 minutes between two timer ticks, and it holds the board's lock meanwhile, so other ticks wait. About 80% of that time goes to items closed in the last 7 days whose threads are settled already: Settle looks each of them up again and then does nothing. Reading all their threads at once also overloads the machine until a read hits its time limit.

## What Changes

**Finished items**
- From: Settle looks up the thread, the merged pull request and the issue of every item closed in the last 7 days, in every tick.
- To: an item whose issue the board shows closed and whose own thread is already settled is left out of the claims.
- Reason: nothing can follow from the lookups. The reread protects an open issue, whose notice a broken tick may have missed.
- Impact: non-breaking. An issue reopened during a tick is an open claim from the next board read on. The tick's notes no longer list `already-settled` items.

**Reads**
- From: one `t3 thread show` per closed item, all at once; the project's threads listed twice for one check; discovery asks about one repository after another.
- To: one listing per repository tells the finished items, at most four `t3 thread show` run at once, one check lists once, and discovery asks about up to four repositories at once.
- Reason: each `t3` call costs seconds, and too many at once fail.
- Impact: non-breaking; the same facts are read.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `conductor-rules`: which closed items Settle covers, and when the issue is read again.
- `conductor-tick`: how a tick reads the threads of its claims.

## Impact

- `modules/execution/src/conductor/`: the claims reader, the project check, the thread facts, the switch run's project lookup and the board discovery.
- Takes effect on a server once the conductor is installed there again. No stored data, setting or command changes.
