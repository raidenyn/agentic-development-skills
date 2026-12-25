## Context

The conductor skips a Ready item that has an open blocker (`modules/execution/src/conductor/lib/ready.mts`). A follow-up is blocked by the task that creates it.

## Goals / Non-Goals

- Goal: a follow-up needs no person to release it.
- Non-goal: any change to the conductor or to the board contract.

## Decisions

- Status is the last write. The steps become: read, create, board (Phase and Area only), links, key check, Status. Ready written before the blocker link would let a runner start the follow-up at once.
- An unconfirmed start condition keeps Backlog, because Ready on a conditioned item reads as its confirmation.

## Risks / Trade-offs

- A person who starts tasks by hand sees a Ready item that is not due yet. Its blocker link and its own Start section say so.
