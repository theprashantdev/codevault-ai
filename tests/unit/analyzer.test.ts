import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeCode } from '../../src/core/analyzer';
import { MAX_CODE_CHARACTERS, MAX_CODE_LINES } from '../../src/core/constants';
import { detectLikelyUnsupportedLanguage } from '../../src/core/validator';

const readFixture = (name: string): string =>
  readFileSync(resolve(process.cwd(), 'fixtures', name), 'utf8');

describe('analyzeCode', () => {
  it('returns clean status with zero findings for the valid TypeScript control fixture', () => {
    const source = readFixture('valid-control.ts');
    const report = analyzeCode(source, 'typescript', '2026-12-30T12:00:00.000Z');

    expect(report.status).toBe('clean');
    expect(report.language).toBe('typescript');
    expect(report.syntaxVariant).toBe('ts-tsx');
    expect(report.summary.syntaxErrors).toBe(0);
    expect(report.summary.advisoryFindings).toBe(0);
    expect(report.findings).toEqual([]);
    expect(report.limitations.length).toBeGreaterThan(0);
    expect('score' in report).toBe(false);
    expect('overall' in report).toBe(false);
  });

  it('returns clean status for the valid JavaScript control fixture', () => {
    const source = readFixture('valid-javascript.js');
    const report = analyzeCode(source, 'javascript');

    expect(report.status).toBe('clean');
    expect(report.language).toBe('javascript');
    expect(report.syntaxVariant).toBe('js-jsx');
    expect(report.findings).toHaveLength(0);
  });

  it('reports factual syntax errors with valid 1-indexed locations', () => {
    const source = readFixture('syntax-error.ts');
    const report = analyzeCode(source, 'typescript');
    const lineCount = source.replace(/\r\n?/g, '\n').split('\n').length;

    expect(report.status).toBe('syntax-error');
    expect(report.summary.syntaxErrors).toBeGreaterThan(0);

    const syntaxFinding = report.findings.find((f) => f.kind === 'syntax-error');
    expect(syntaxFinding).toBeDefined();
    expect(syntaxFinding?.category).toBe('syntax');
    expect(syntaxFinding?.severity).toBe('error');
    expect(syntaxFinding?.location.line).toBeGreaterThanOrEqual(1);
    expect(syntaxFinding?.location.line).toBeLessThanOrEqual(lineCount);
    expect(syntaxFinding?.location.column).toBeGreaterThanOrEqual(1);
    expect(syntaxFinding?.evidence.length).toBeGreaterThan(0);
  });

  it('detects expected deterministic advisory rules on static-findings.js', () => {
    const source = readFixture('static-findings.js');
    const report = analyzeCode(source, 'javascript');

    expect(report.status).toBe('findings');
    expect(report.summary.syntaxErrors).toBe(0);

    const ruleIds = new Set(report.findings.map((f) => f.ruleId));
    expect(ruleIds.has('debugging/no-debugger')).toBe(true);
    expect(ruleIds.has('security/dynamic-code-eval')).toBe(true);
    expect(ruleIds.has('security/implied-eval-timer')).toBe(true);
    expect(ruleIds.has('security/unsafe-dom-html')).toBe(true);
    expect(ruleIds.has('language/no-var')).toBe(true);
    expect(ruleIds.has('language/loose-equality')).toBe(true);
    expect(ruleIds.has('errors/empty-catch')).toBe(true);
    expect(ruleIds.has('debugging/no-console')).toBe(true);
    expect(ruleIds.has('credentials/hardcoded-secret-literal')).toBe(true);

    const lines = source.split('\n');
    for (const finding of report.findings) {
      expect(finding.location.line).toBeGreaterThanOrEqual(1);
      expect(finding.location.line).toBeLessThanOrEqual(lines.length);
      expect(finding.location.column).toBeGreaterThanOrEqual(1);
      expect(finding.description.length).toBeGreaterThan(0);
      expect(finding.recommendation.length).toBeGreaterThan(0);
    }
  });

  it('supports JSX and TSX syntax cleanly', () => {
    const tsx = `
      export function Greeting(props: { name: string }) {
        return <section aria-label="greeting"><h1>{props.name}</h1></section>;
      }
    `;
    const report = analyzeCode(tsx, 'typescript');
    expect(report.status).toBe('clean');
    expect(report.findings).toHaveLength(0);
  });

  it('rejects empty and whitespace-only inputs', () => {
    const report = analyzeCode('   \n\t  ', 'javascript');
    expect(report.status).toBe('invalid-input');
    expect(report.validationError?.code).toBe('empty');
  });

  it('rejects oversized input fixture exceeding MAX_CODE_CHARACTERS', () => {
    const oversized = readFixture('oversized-input.js');
    expect(oversized.length).toBeGreaterThan(MAX_CODE_CHARACTERS);

    const report = analyzeCode(oversized, 'javascript');
    expect(report.status).toBe('invalid-input');
    expect(report.validationError?.code).toBe('oversized');
  });

  it('rejects inputs exceeding MAX_CODE_LINES', () => {
    const manyLines = Array.from({ length: MAX_CODE_LINES + 5 }, (_, i) => `const x${i} = ${i};`).join('\n');
    const report = analyzeCode(manyLines, 'javascript');
    expect(report.status).toBe('invalid-input');
    expect(report.validationError?.code).toBe('too-many-lines');
  });

  it('rejects binary / disallowed control characters', () => {
    const report = analyzeCode('const ok = 1;\u0000const bad = 2;', 'javascript');
    expect(report.status).toBe('invalid-input');
    expect(report.validationError?.code).toBe('control-characters');
  });

  it('rejects unsupported Python input fixture transparently', () => {
    const python = readFixture('unsupported-python.txt');
    expect(detectLikelyUnsupportedLanguage(python)).toBe('Python');

    const report = analyzeCode(python, 'javascript');
    expect(report.status).toBe('invalid-input');
    expect(report.language).toBeNull();
    expect(report.validationError?.code).toBe('unsupported-language');
  });

  it('parses hostile HTML strings safely as inert AST text and flags innerHTML sink', () => {
    const hostile = readFixture('hostile-html.js');
    const report = analyzeCode(hostile, 'javascript');

    expect(report.status).toBe('findings');
    expect(report.summary.syntaxErrors).toBe(0);
    expect(report.findings.some((f) => f.ruleId === 'security/unsafe-dom-html')).toBe(true);
  });

  it('normalizes CRLF line endings so line numbers match consistently', () => {
    const crlf = 'const a = 1;\r\ndebugger;\r\nconst b = 2;\r\n';
    const report = analyzeCode(crlf, 'javascript');
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]?.location.line).toBe(2);
    expect(report.findings[0]?.location.column).toBe(1);
  });

  it('handles malformed garbage input without throwing', () => {
    const report = analyzeCode('}}} {{{ ;;; @@@ function (((( =>', 'javascript');
    expect(report.status).toBe('syntax-error');
    expect(report.summary.syntaxErrors).toBeGreaterThan(0);
  });

  it('detects document.write and javascript: URL literals', () => {
    const snippet = [
      'export function legacy(target) {',
      '  const link = "javascript:doSomething()";',
      '  document.write(link);',
      '  target.insertAdjacentHTML("beforeend", link);',
      '}',
    ].join('\n');

    const report = analyzeCode(snippet, 'javascript');
    const rules = new Set(report.findings.map((f) => f.ruleId));
    expect(rules.has('security/javascript-url')).toBe(true);
    expect(rules.has('security/dom-sink-write')).toBe(true);
    expect(rules.has('security/unsafe-dom-html')).toBe(true);
  });
});
