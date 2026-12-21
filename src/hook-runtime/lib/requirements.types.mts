// Type-only declarations for the environment requirements. This file is never emitted by the build.
import type { HarnessEvent } from '../../shared/lib/handler.types.mts';

// One thing the hook runtime needs from any agent host. `events` are the handler events that need
// it; an empty list means every handler needs it, whatever its events.
export interface Requirement {
  id: string;
  description: string;
  events: readonly HarnessEvent[];
}

// What one host adapter declares in its own module: the host it adapts, the host version it was
// verified on, and the requirement ids it meets on that host.
export interface AdapterDeclaration {
  host: string;
  verified: string;
  meets: readonly string[];
}
