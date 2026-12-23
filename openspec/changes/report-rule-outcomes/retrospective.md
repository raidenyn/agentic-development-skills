# Retrospective

## Wins
- Outcomes travel with the engine's decision, so no decision or text changed and existing tests kept their expectations.

## Misses
- The plan's clock use in `handle` broke a test that counts clock reads; the integration run caught it.
- An expired event could report a `passed` proof; the whole-branch review caught it.

## Plan deviations
- The handler reads the clock and reports only when a rule acted.
- `gatedCommand` drops `passed` proof outcomes of an expired event.

## Skill and workflow compliance
- Inline execution with test-first steps; planning review 3 rounds, apply review 2 rounds.

## Surprises
- A new entry in the envelope's time sources counts as a breaking contract change, so the event states its own.

## Promote candidates
- None.
