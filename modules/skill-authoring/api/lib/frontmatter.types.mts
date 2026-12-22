/** What readFrontmatter gives: the data it read, or why it read none. */
export type FrontmatterResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; reason: 'missing' | 'unreadable' };
