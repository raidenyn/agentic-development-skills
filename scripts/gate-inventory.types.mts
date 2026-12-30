export interface Control {
  path: string;
  name: string;
}

export interface GateRow {
  ids: string[];
  compares: string;
  effect: string;
  when: string;
  goesRedIn: string;
  passes: string;
}

export interface Inventory {
  gates: GateRow[];
  notGates: { id: string; why: string }[];
  problems: string[];
}
