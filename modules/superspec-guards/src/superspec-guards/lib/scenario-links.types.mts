// The shapes of the scenario check. Type-only: never emitted.

// One scenario of a spec: the capability folder, the name as written and the text under its heading.
export interface Scenario {
  capability: string;
  requirement: string;
  name: string;
  text: string;
}

// A test path with its text before and after; null when the file is not there.
export interface TestChange {
  path: string;
  before: string | null;
  after: string | null;
}

// A scenario whose tests changed: its key, a digest of what changed in its tests, the scenarios of that name and the files.
export interface Unmatched {
  key: string;
  content: string;
  scenarios: { capability: string; name: string }[];
  paths: string[];
}
