import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeCode } from '../../src/core/analyzer';
import { compareCode } from '../../src/core/diff';
import {
  buildExportFilename,
  serializeComparisonJson,
  serializeReportJson,
  serializeReportMarkdown,
} from '../../src/core/report';
import type { AdvisoryResult } from '../../src/types/analysis';

const readFixture = (name: string): string =>
  readFileSync(resolve(process.cwd(), 'fixtures', name), 'utf8');

describe('report serialization', () => {
  it('exports valid structured JSON with optional advisory field', () => {
    const source = readFixture('static-findings.js');
    const report = analyzeCode(source, 'javascript', '2026-12-30T12:00:00.000Z');
    const json = serializeReportJson(report, null);
    const parsed = JSON.parse(json) as Record<string, unknown>;

    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.status).toBe('findings');
    expect(parsed.optionalAdvisory).toBeNull();
    expect(Array.isArray(parsed.findings)).toBe(true);
    expect(Array.isArray(parsed.limitations)).toBe(true);
  });

  it('exports Markdown report neutralizing backticks and including limitations', () => {
    const source = readFixture('hostile-html.js');
    const report = analyzeCode(source, 'javascript', '2026-12-30T12:00:00.000Z');
    const advisory: AdvisoryResult = {
      provider: 'openrouter',
      model: 'openai/gpt-4o-mini',
      generatedAt: '2026-12-30T12:00:05.000Z',
      summary: 'Review `innerHTML` usage\nAvoid untrusted HTML.',
      observations: [
        {
          category: 'security-risk',
          note: 'Line assigns raw `<script>` payload',
          evidenceLine: 8,
        },
      ],
      followUpChecks: ['Add unit test verifying inert rendering'],
      disclaimer: 'Untrusted output disclaimer.',
    };

    const md = serializeReportMarkdown(report, advisory);
    expect(md).toContain('# CodeVault AI — Inspection Report');
    expect(md).toContain('## Optional AI Advisory (Untrusted External Output)');
    expect(md).toContain("Review 'innerHTML' usage Avoid untrusted HTML.");
    expect(md).toContain('## Limitations');
  });

  it('exports comparison JSON and builds safe filenames', () => {
    const cmp = compareCode(
      readFixture('compare-before.js'),
      readFixture('compare-after.js'),
      'javascript',
      '2026-12-30T12:00:00.000Z',
    );
    const parsed = JSON.parse(serializeComparisonJson(cmp)) as Record<string, unknown>;
    expect(parsed.schemaVersion).toBe('1.0.0');
    expect(parsed.findingDelta).toBeDefined();

    const filename = buildExportFilename('codevault-inspection', 'json', '2026-12-30T12:00:00.000Z');
    expect(filename).toBe('codevault-inspection-2026-12-30T12-00-00-000Z.json');
  });

  it('discloses findings truncation in JSON and Markdown reports when limit is exceeded', () => {
    const snippet = Array.from({ length: 215 }, () => 'debugger;').join('\n');
    const report = analyzeCode(snippet, 'javascript', '2026-12-30T12:00:00.000Z');

    const json = JSON.parse(serializeReportJson(report)) as {
      findingsTruncation: { truncated: boolean; reportedCount: number; totalDetected: number; omittedCount: number };
    };
    expect(json.findingsTruncation.truncated).toBe(true);
    expect(json.findingsTruncation.reportedCount).toBe(200);
    expect(json.findingsTruncation.totalDetected).toBe(215);
    expect(json.findingsTruncation.omittedCount).toBe(15);

    const md = serializeReportMarkdown(report);
    expect(md).toContain('Findings truncated:');
    expect(md).toContain('200 of 215 detected findings (15 omitted');
  });
});
