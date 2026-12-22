/** Where the CLI writes its output and its errors. */
export type Io = { out: (s: string) => unknown; err: (s: string) => unknown };
