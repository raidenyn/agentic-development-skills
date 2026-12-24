// Compares each side of contracts/board-tasks/ with its contract.json. A side states the lines and names in
// its own words, so these checks read the shipped texts. Each problem is `<side>: <file>: <value>`.

export interface BoardContract {
  kinds: { kind: string; phase: string | null; setting: string | null }[];
  skillPattern: string;
  taskKey: string;
  planMarker: string;
  status: string[];
  startConditions: { label: string; none: string[] };
  questionRecord: string;
  unattended: { heading: string; phrase: string; needs: string };
  runs: { close: string; planning: string; outline: string };
}

export interface Example {
  name: string;
  phase: string | null;
  body: string;
  kind: string;
}

/** The runner's own parsers: of an item, and of a board's settings block. */
export interface Runner {
  runKind: (phase: string | null, body: string) => string;
  parseSettings: (readme: string) => { settings: { skill: Readonly<Record<string, string | null>> }; gaps: string[] };
}

type Read = (path: string) => string;

const PLANNING = 'modules/planning/skills';
const PLANNING_ITEM = `${PLANNING}/rfc-breakdown/references/planning-item-template.md`;
const TASK_LIST = `${PLANNING}/milestone-breakdown/references/task-list-template.md`;
const PUBLISHING = `${PLANNING}/task-publishing/SKILL.md`;
const GITHUB = `${PLANNING}/task-publishing/references/github-project.md`;

// The skills a run of an item starts, with what each runs in the same mode.
const NEEDS: Readonly<Record<string, string>> = {
  [`${PLANNING}/rfc-breakdown/SKILL.md`]: 'Needs: milestone-breakdown, task-publishing',
  [`${PLANNING}/milestone-breakdown/SKILL.md`]: 'Needs: task-publishing',
  [PUBLISHING]: 'Needs: none',
};

/** What a skill's Unattended mode section lacks: the heading, its first line and the words that start the mode. */
function sectionProblems(contract: BoardContract, text: string, needs: string): string[] {
  const { heading, phrase } = contract.unattended;
  const [, section] = text.split(`\n${heading}\n`);
  if (section === undefined) return [heading];
  const first = section.trim().split('\n')[0]!;
  const ok = first === needs && new RegExp(contract.unattended.needs).test(first);
  return [...(ok ? [] : [needs]), ...missing(section, [phrase])];
}

/** A template line with its placeholders filled, as a published item has it. */
const filled = (line: string): string =>
  line.replaceAll('<rfc-slug>', 'rfc').replaceAll('<milestone-slug>', 'milestone').replaceAll('<number>', '1');

/** The lines of every item template: a key line and what follows it. */
function templates(text: string): string[][] {
  const lines = text.split('\n');
  return lines.flatMap((line, at) => (line.startsWith('<!-- task: ') ? [lines.slice(at, at + 8)] : []));
}

/** What is wrong in one item template: a key of another form, or a line that names a skill. */
function templateProblems(contract: BoardContract, lines: string[]): string[] {
  const [key = '', second = ''] = lines;
  return [
    ...(new RegExp(contract.taskKey).test(filled(key)) ? [] : [key]),
    ...(second.startsWith('<!-- run:') ? [second] : []),
  ];
}

/** The settings lines a board needs for the skills the planning side ships. */
const settingLines = (contract: BoardContract): string[] =>
  contract.kinds.flatMap(({ kind, setting }) =>
    setting === null ? [] : [`${setting}: ${contract.runs[kind as keyof BoardContract['runs']]}`],
  );

/** The options `github-project.md` creates the Phase field with. */
const phaseOptions = (text: string): string[] => /--name Phase [^"]*"([^"]*)"/.exec(text)?.[1]?.split(',') ?? [];

/** The option names `github-project.md` sends for the Status field of a new board. */
function statusOptions(text: string): string[] {
  const start = text.indexOf('updateProjectV2Field(');
  const mutation = text.slice(start, text.indexOf('-f field=', start));
  return [...mutation.matchAll(/name: "([^"]+)"/g)].map((match) => match[1]!);
}

/** Every value the file does not hold, spelled exactly. */
const missing = (text: string, values: string[]): string[] => values.filter((value) => !text.includes(value));

function fileProblems(contract: BoardContract, path: string, text: string): string[] {
  if (path === PLANNING_ITEM || path === TASK_LIST) {
    const found = templates(text);
    return [
      ...(found.length === 0 ? [contract.taskKey] : []),
      ...found.flatMap((lines) => templateProblems(contract, lines)),
      ...missing(text, [contract.startConditions.label]),
    ];
  }
  if (path === PUBLISHING) return missing(text, [...settingLines(contract), contract.questionRecord]);
  const options = statusOptions(text);
  const phases = phaseOptions(text);
  return [
    ...contract.kinds.flatMap(({ phase }) => (phase === null || phases.includes(phase) ? [] : [phase])),
    ...contract.status.filter((name) => !options.includes(name)),
    ...missing(text, [`${contract.status.slice(0, 2).join(', ')}, ${contract.status[2]}`]),
    ...['task', 'plan'].flatMap((marker) => {
      const line = new RegExp(`<!-- ${marker}: .*?-->`).exec(text)?.[0] ?? '';
      const pattern = marker === 'task' ? contract.taskKey : contract.planMarker;
      return new RegExp(pattern).test(filled(line)) ? [] : [pattern];
    }),
  ];
}

/** What the planning skills write that differs from the contract. */
export function planningProblems(contract: BoardContract, read: Read): string[] {
  const named = (path: string, values: string[]): string[] => values.map((value) => `planning: ${path}: ${value}`);
  return [
    ...[PLANNING_ITEM, TASK_LIST, PUBLISHING, GITHUB].flatMap((path) =>
      named(path, fileProblems(contract, path, read(path))),
    ),
    ...Object.entries(NEEDS).flatMap(([path, needs]) => named(path, sectionProblems(contract, read(path), needs))),
  ];
}

const CONDUCTOR = 'modules/execution/src/conductor/lib';
const ITEM_RUN = 'modules/execution/skills/task-run/references/item-run.md';
const ITEM_TEMPLATE = 'modules/execution/skills/project-conductor/templates/item.md';

/** A regular expression of the contract as a source file writes it, with its slashes escaped. */
const literal = (source: string): string => `/${source.replaceAll('/', '\\/')}/`;

/** The values each of the runner's source files must hold as written. */
function written(contract: BoardContract): [string, string[]][] {
  return [
    ['run-kind.mts', [literal(contract.planMarker)]],
    ['ready.mts', ["'Backlog'", "'Ready'", ...contract.startConditions.none.map((word) => `'${word}'`)]],
    ['board.mts', ["'Ready'", "'In progress'"]],
  ];
}

/** The words of the contract a runner tells an item run in: each file with what it must hold. */
function told(contract: BoardContract): [string, string[]][] {
  const { heading, phrase } = contract.unattended;
  return [
    [ITEM_RUN, [heading, phrase, contract.questionRecord]],
    [ITEM_TEMPLATE, [heading.replace(/^#+ /, ''), phrase]],
  ];
}

/** The settings lines the runner does not read as the contract names them, with the skills the planning side ships. */
function settingProblems(contract: BoardContract, conductor: Runner): string[] {
  const named = contract.kinds.flatMap(({ kind, setting }) =>
    setting === null ? [] : [{ kind, setting, skill: contract.runs[kind as keyof BoardContract['runs']] }],
  );
  const block = ['conductor: held', ...settingLines(contract)];
  const readme = ['<!-- project-conductor -->', '```text', ...block, '```'].join('\n');
  const { settings, gaps } = conductor.parseSettings(readme);
  const unread = named.filter(({ kind, skill }) => settings.skill[kind] !== skill).map(({ setting }) => setting);
  return [...unread, ...gaps];
}

/** What a runner's parsers, patterns and names say that differs from the contract. */
export function runnerProblems(
  contract: BoardContract & { examples: Example[] },
  read: Read,
  conductor: Runner,
): string[] {
  const wrong = contract.examples.filter((example) => conductor.runKind(example.phase, example.body) !== example.kind);
  return [
    ...wrong.map((example) => `runner: ${CONDUCTOR}/run-kind.mts: ${example.name}`),
    ...settingProblems(contract, conductor).map((value) => `runner: ${CONDUCTOR}/settings.mts: ${value}`),
    ...written(contract).flatMap(([file, values]) =>
      missing(read(`${CONDUCTOR}/${file}`), values).map((value) => `runner: ${CONDUCTOR}/${file}: ${value}`),
    ),
    ...told(contract).flatMap(([file, values]) =>
      missing(read(file), values).map((value) => `runner: ${file}: ${value}`),
    ),
  ];
}
