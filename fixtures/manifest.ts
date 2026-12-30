import type { FixtureDefinition } from '../src/types/analysis';

import validControlTs from './valid-control.ts?raw';
import validJavascriptJs from './valid-javascript.js?raw';
import syntaxErrorTs from './syntax-error.ts?raw';
import staticFindingsJs from './static-findings.js?raw';
import compareBeforeJs from './compare-before.js?raw';
import compareAfterJs from './compare-after.js?raw';
import unsupportedPythonTxt from './unsupported-python.txt?raw';
import oversizedInputJs from './oversized-input.js?raw';
import hostileHtmlJs from './hostile-html.js?raw';

export const FIXTURES: readonly FixtureDefinition[] = [
  {
    id: 'valid-control-ts',
    label: 'Clean TypeScript control',
    description: 'Valid TypeScript module expected to produce zero findings.',
    language: 'typescript',
    kind: 'analyze',
    code: validControlTs,
  },
  {
    id: 'valid-javascript',
    label: 'Clean JavaScript ESM',
    description: 'Valid JavaScript module expected to produce zero findings.',
    language: 'javascript',
    kind: 'analyze',
    code: validJavascriptJs,
  },
  {
    id: 'syntax-error-ts',
    label: 'Syntax error (TypeScript)',
    description: 'Contains an unclosed function parameter list for syntax-error reporting.',
    language: 'typescript',
    kind: 'analyze',
    code: syntaxErrorTs,
  },
  {
    id: 'static-findings-js',
    label: 'Static-analysis findings (JS)',
    description: 'Demonstrates debugger, dynamic eval/Function, string timer, innerHTML, var, loose equality, empty catch, console, and credential-like literal.',
    language: 'javascript',
    kind: 'analyze',
    code: staticFindingsJs,
  },
  {
    id: 'compare-pair-js',
    label: 'Before / after refactor (JS)',
    description: 'Loads original and revised snippets into the comparison workbench.',
    language: 'javascript',
    kind: 'compare',
    code: compareBeforeJs,
    compareAfterCode: compareAfterJs,
  },
  {
    id: 'unsupported-python',
    label: 'Unsupported input (Python)',
    description: 'Verifies transparent rejection of languages outside JS/TS.',
    language: 'javascript',
    kind: 'edge-case',
    code: unsupportedPythonTxt,
  },
  {
    id: 'oversized-input',
    label: 'Oversized input (>50k chars)',
    description: 'Verifies client-side input-length limit enforcement.',
    language: 'javascript',
    kind: 'edge-case',
    code: oversizedInputJs,
  },
  {
    id: 'hostile-html',
    label: 'Hostile HTML-like strings',
    description: 'Contains <script>, <img onerror>, and <svg onload> text that must remain inert.',
    language: 'javascript',
    kind: 'edge-case',
    code: hostileHtmlJs,
  },
];

export function getFixtureById(id: string): FixtureDefinition | undefined {
  return FIXTURES.find((fixture) => fixture.id === id);
}
