/** The `<name>` of a prompt whose first word is `/<name>`, or null. */
export function promptSkill(prompt: string): string | null {
  if (!prompt) return null;
  const match = /^\s*(\S+)/.exec(prompt);
  if (match === null) return null;
  const word = match[1] as string;
  if (!word.startsWith('/') || word.length < 2) return null;
  return word.slice(1);
}
