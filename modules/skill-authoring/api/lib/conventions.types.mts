/** The errors and warnings a convention check collects. */
export type Report = { errors: string[]; warnings: string[] };

/** How a message shows a value that may not be a string; each caller keeps its own style. */
export type Show = (value: unknown) => string;
