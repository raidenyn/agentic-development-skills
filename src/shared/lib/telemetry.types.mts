export interface HarnessEventRecord {
  name: string;
  sessionId: string;
  agentId: string;
  host: string;
  fields: Record<string, string | undefined>;
}
