/** One convention finding: its level, the path it is about and the message without that path. */
export type Finding = { level: 'error' | 'warning'; path: string; message: string };
