// A scan's findings as a SARIF 2.1.0 document, the form code scanning services read.
import { sep } from 'node:path';

import type { ScanFinding } from './scan.types.mts';

/** A relative file path as a URI reference. */
const uriOf = (path: string): string => path.split(sep).map(encodeURIComponent).join('/');

const result = ({ level, rule, path, line, message }: ScanFinding): object => ({
  ruleId: rule,
  level,
  message: { text: message },
  locations: [{ physicalLocation: { artifactLocation: { uri: uriOf(path) }, region: { startLine: line } } }],
});

export function toSarif(findings: ScanFinding[], rules: Readonly<Record<string, string>>): object {
  const descriptions = Object.entries(rules).map(([id, text]) => ({ id, shortDescription: { text } }));
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{ tool: { driver: { name: 'skill-authoring', rules: descriptions } }, results: findings.map(result) }],
  };
}
