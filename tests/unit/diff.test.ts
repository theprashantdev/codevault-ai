import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAX_DIFF_LINES_COMBINED } from '../../src/core/constants';
import { compareCode, computeLineDiff } from '../../src/core/diff';

const readFixture = (name: string): string =>
  readFileSync(resolve(process.cwd(), 'fixtures', name), 'utf8');

describe('computeLineDiff and compareCode', () => {
  it('detects resolved and added findings on the before/after fixture pair', () => {
    const before = readFixture('compare-before.js');
    const after = readFixture('compare-after.js');
    const result = compareCode(before, after, 'javascript', '2026-12-30T12:00:00.000Z');

    expect(result.before.status).toBe('findings');
    expect(result.after.status).toBe('findings');
    expect(result.lineDiff.truncated).toBe(false);
    expect(result.lineDiff.addedCount).toBeGreaterThan(0);
    expect(result.lineDiff.removedCount).toBeGreaterThan(0);

    const resolvedRules = new Set(result.findingDelta.resolved.map((f) => f.ruleId));
    expect(resolvedRules.has('debugging/no-debugger')).toBe(true);
    expect(resolvedRules.has('security/dynamic-code-eval')).toBe(true);
    expect(resolvedRules.has('security/unsafe-dom-html')).toBe(true);
    expect(resolvedRules.has('language/no-var')).toBe(true);

    const addedRules = new Set(result.findingDelta.added.map((f) => f.ruleId));
    expect(addedRules.has('debugging/no-console')).toBe(true);
  });

  it('marks identical snippets with zero line changes and all findings persisted', () => {
    const snippet = 'debugger;\nexport const value = 1;\n';
    const result = compareCode(snippet, snippet, 'javascript');

    expect(result.lineDiff.addedCount).toBe(0);
    expect(result.lineDiff.removedCount).toBe(0);
    expect(result.findingDelta.resolved).toHaveLength(0);
    expect(result.findingDelta.added).toHaveLength(0);
    expect(result.findingDelta.persisted).toHaveLength(1);
  });

  it('handles empty inputs gracefully', () => {
    const diff = computeLineDiff('', '');
    expect(diff.lines).toEqual([]);
    expect(diff.truncated).toBe(false);
  });

  it('truncates line diff safely when combined line count exceeds MAX_DIFF_LINES_COMBINED', () => {
    const half = Math.ceil(MAX_DIFF_LINES_COMBINED / 2) + 5;
    const before = Array.from({ length: half }, (_, i) => `const a${i} = ${i};`).join('\n');
    const after = Array.from({ length: half }, (_, i) => `const b${i} = ${i};`).join('\n');
    const diff = computeLineDiff(before, after);

    expect(diff.truncated).toBe(true);
    expect(diff.lines).toEqual([]);
  });

  it('tracks duplicate identical findings with multiset matching', () => {
    const before = 'debugger;\ndebugger;\n';
    const after = 'debugger;\n';
    const result = compareCode(before, after, 'javascript');

    expect(result.findingDelta.resolved).toHaveLength(1);
    expect(result.findingDelta.persisted).toHaveLength(1);
    expect(result.findingDelta.added).toHaveLength(0);
  });

  it('discloses truncation in comparison limitations when either snippet hits MAX_FINDINGS_PER_REPORT', () => {
    const before = Array.from({ length: 210 }, () => 'debugger;').join('\n');
    const after = 'export const clean = 1;\n';
    const result = compareCode(before, after, 'javascript', '2026-12-30T12:00:00.000Z');

    expect(result.before.findingsTruncation.truncated).toBe(true);
    expect(result.after.findingsTruncation.truncated).toBe(false);
    expect(
      result.limitations.some((line) => line.includes('Original (Before): 200 of 210')),
    ).toBe(true);
  });
});
