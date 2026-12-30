/** An error blocks a release; a warning is shown. */
export type Level = 'error' | 'warning';
/** What a skill's bundled script can do, as `metadata.capabilities` names it. */
export type Capability = 'process' | 'network' | 'write' | 'credentials';
/** A finding of one rule about one file, without the file. */
export type RuleFinding = { level: Level; rule: string; line: number; message: string };
/** A finding with the file it is about. */
export type ScanFinding = RuleFinding & { path: string };
/** One logical line and the number of its first physical line. */
export type SourceLine = { text: string; line: number };
/** A script language the rules read. */
export type Language = 'javascript' | 'shell' | 'python';
/** A capability a script shows, at its first line. */
export type Shown = { capability: Exclude<Capability, 'credentials'>; line: number };
