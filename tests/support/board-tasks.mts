// Compares each side of contracts/board-tasks/ with its contract.json. A side states the lines and names in
// its own words, so these checks read the shipped texts. Each problem is `<side>: <file>: <value>`.

export interface BoardContract {
  taskKey: string;
  planMarker: string;
  runLine: string;
  status: string[];
  startConditions: { label: string; none: string[] };
  questionRecord: string;
  runs: { close: string; planning: string; outline: string };
}

type Read = (path: string) => string;

const PLANNING = 'modules/planning/skills';
const OUTLINE = `${PLANNING}/rfc-breakdown/references/outline-template.md`;
const TASK_LIST = `${PLANNING}/milestone-breakdown/references/task-list-template.md`;
const PUBLISHING = `${PLANNING}/task-publishing/SKILL.md`;
const GITHUB = `${PLANNING}/task-publishing/references/github-project.md`;

const runLineOf = (skill: string): string => `<!-- run: ${skill} -->`;

/** A template line with its placeholders filled, as a published item has it. */
const filled = (line: string): string =>
  line.replaceAll('<rfc-slug>', 'rfc').replaceAll('<milestone-slug>', 'milestone').replaceAll('<number>', '1');

/** The lines of every item template: a key line and what follows it. */
function templates(text: string): string[][] {
  const lines = text.split('\n');
  return lines.flatMap((line, at) => (line.startsWith('<!-- task: ') ? [lines.slice(at, at + 8)] : []));
}

/** What one item template lacks: a key, the run line of its kind (none for a task), in that order. */
function templateProblems(contract: BoardContract, lines: string[]): string[] {
  const [key = '', second = ''] = lines;
  const problems = new RegExp(contract.taskKey).test(filled(key)) ? [] : [key];
  const phase = lines.find((line) => line.startsWith('**Phase:** ')) ?? '';
  if (phase.startsWith('**Phase:** Planning ')) {
    if (second !== runLineOf(contract.runs.planning)) problems.push(runLineOf(contract.runs.planning));
  } else if (phase.startsWith('**Phase:** Outline ')) {
    if (second !== runLineOf(contract.runs.outline)) problems.push(runLineOf(contract.runs.outline));
  } else if (second.startsWith('<!-- run:')) problems.push(second);
  return problems;
}

/** The option names `github-project.md` sends for the Status field of a new board. */
function statusOptions(text: string): string[] {
  const start = text.indexOf('updateProjectV2Field(');
  const mutation = text.slice(start, text.indexOf('-f field=', start));
  return [...mutation.matchAll(/name: "([^"]+)"/g)].map((match) => match[1]!);
}

/** Every value the file does not hold, spelled exactly. */
const missing = (text: string, values: string[]): string[] => values.filter((value) => !text.includes(value));

function fileProblems(contract: BoardContract, path: string, text: string): string[] {
  const runs = Object.values(contract.runs).map(runLineOf);
  if (path === OUTLINE || path === TASK_LIST) {
    const found = templates(text);
    return [
      ...(found.length === 0 ? [contract.taskKey] : []),
      ...found.flatMap((lines) => templateProblems(contract, lines)),
      ...missing(text, [contract.startConditions.label]),
    ];
  }
  if (path === PUBLISHING) return missing(text, [...runs, contract.questionRecord]);
  const options = statusOptions(text);
  return [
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
  return [OUTLINE, TASK_LIST, PUBLISHING, GITHUB].flatMap((path) =>
    fileProblems(contract, path, read(path)).map((value) => `planning: ${path}: ${value}`),
  );
}
