// The SKILL.md template and the function that fills it, held once for every generator. Reads no file.

export const TEMPLATE = `---
name: {{name}}
description: {{description}}
---

# {{name}}

<!--
Write the instructions an agent follows when this skill is triggered.
- The description above decides when the skill is used. Start it with
  "Use when ..." and name the concrete situations and keywords.
- Keep this file under ~500 lines. Put long reference material in
  references/<topic>.md and scripts in scripts/, and link them from here
  so they load only when needed.
- Keep frontmatter to spec keys (name, description, license, compatibility,
  metadata, allowed-tools) so the skill also works on claude.ai and other agents.
-->

## When to use

## Procedure

1.

## Output
`;

const MAX_DESCRIPTION = 1024;

// YAML 1.1 reads these plain words as a boolean or null, never as a string.
const YAML_WORDS = new Set(['y', 'n', 'yes', 'no', 'on', 'off', 'true', 'false', 'null']);

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

/** Python json.dumps(ensure_ascii=True): every UTF-16 unit from 0x7f up becomes `\uXXXX`. */
export function asciiJson(json: string): string {
  return json.replace(/[\u007f-\uffff]/g, (unit) => `\\u${hex(unit.charCodeAt(0), 4)}`);
}

/**
 * For a name that passes checkName: plain when it starts with a letter and is no YAML 1.1 boolean or
 * null word, double-quoted otherwise, so YAML reads it back as that string.
 */
export function yamlName(name: string): string {
  return /^[a-z]/.test(name) && !YAML_WORDS.has(name) ? name : JSON.stringify(name);
}

/** A licence written plain when it starts with a letter, holds only word-like characters and is no YAML word. */
export function yamlLicense(license: string): string {
  const plain = /^[A-Za-z][A-Za-z0-9.+-]*$/.test(license) && !YAML_WORDS.has(license.toLowerCase());
  return plain ? license : asciiJson(JSON.stringify(license));
}

/**
 * The template with the frontmatter name as yamlName writes it, the heading name as it is and the
 * description as ASCII JSON; a licence, when given, follows the description. Replacement functions
 * keep `$` sequences in the values literal.
 */
export function renderTemplate(name: string, description: string, license?: string): string {
  const quoted = asciiJson(JSON.stringify(description));
  const line = license === undefined ? '' : `\nlicense: ${yamlLicense(license)}`;
  return TEMPLATE.replace('description: {{description}}', () => `description: {{description}}${line}`)
    .replace('name: {{name}}', () => `name: ${yamlName(name)}`)
    .replaceAll('{{name}}', () => name)
    .replaceAll('{{description}}', () => quoted);
}

/** The generator's description check: one message for too long or holding an angle bracket. */
export function checkNewDescription(description: string, errors: string[]): void {
  if ([...description].length > MAX_DESCRIPTION || description.includes('<') || description.includes('>')) {
    errors.push("description must be at most 1024 characters with no '<' or '>'");
  }
}
