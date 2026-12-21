// The known-crossings list, modules/crossings.json.

export interface Crossing {
  rule: 'import' | 'api' | 'skill-name' | 'link';
  file: string;
  target: string;
  module: string;
  removedBy: string;
}

export interface CrossingList {
  crossings: Crossing[];
}
