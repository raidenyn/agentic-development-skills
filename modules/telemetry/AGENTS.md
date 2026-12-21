# telemetry

Owns the telemetry code every harness tool ships (`api/lib/telemetry*.mts`), the `agent-harness-telemetry` skill and the event contract under `contracts/harness-events/`.
A change to an event, attribute or example is a contract change: tell the user what it may break before acknowledging it.

<!-- modules:generated -->
- Uses: none
- External: none
- Offers api: `lib/telemetry.mts`, `lib/telemetry.types.mts`
- Offers contracts: `contracts/harness-events/`
- Extension points: none
- Tools: none
- Specs: `harness-event-contract`, `telemetry-guidance`
<!-- /modules:generated -->
