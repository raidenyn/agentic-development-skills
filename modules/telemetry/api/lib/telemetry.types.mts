export interface HarnessEventRecord {
  name: string;
  sessionId: string;
  agentId: string;
  host: string;
  fields: Record<string, string | number | undefined>;
  /** The time the runtime gave the event; absent when it gave none (design D5). */
  timeMs?: number;
}
