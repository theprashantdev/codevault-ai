import type {
  ComparisonReport,
  DiffLine,
  Finding,
  FindingDelta,
  SupportedLanguage,
} from '../types/analysis';
import {
  MAX_DIFF_LINES_COMBINED,
  REPORT_SCHEMA_VERSION,
  STATIC_ANALYSIS_LIMITATIONS,
} from './constants';
import { analyzeCode } from './analyzer';
import { normalizeLineEndings } from './validator';

export interface LineDiffResult {
  truncated: boolean;
  addedCount: number;
  removedCount: number;
  lines: DiffLine[];
}

/**
 * Deterministic line-level LCS diff with prefix/suffix trimming and bounded matrix size.
 */
export function computeLineDiff(beforeRaw: string, afterRaw: string): LineDiffResult {
  const beforeLines = normalizeLineEndings(beforeRaw).split('\n');
  const afterLines = normalizeLineEndings(afterRaw).split('\n');

  if (beforeRaw.length === 0 && afterRaw.length === 0) {
    return { truncated: false, addedCount: 0, removedCount: 0, lines: [] };
  }

  if (beforeLines.length + afterLines.length > MAX_DIFF_LINES_COMBINED) {
    return {
      truncated: true,
      addedCount: 0,
      removedCount: 0,
      lines: [],
    };
  }

  // Trim shared prefix and suffix to keep DP matrix minimal.
  let prefix = 0;
  const minLen = Math.min(beforeLines.length, afterLines.length);
  while (prefix < minLen && beforeLines[prefix] === afterLines[prefix]) {
    prefix += 1;
  }

  let beforeEnd = beforeLines.length;
  let afterEnd = afterLines.length;
  while (
    beforeEnd > prefix &&
    afterEnd > prefix &&
    beforeLines[beforeEnd - 1] === afterLines[afterEnd - 1]
  ) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }

  const midA = beforeLines.slice(prefix, beforeEnd);
  const midB = afterLines.slice(prefix, afterEnd);
  const m = midA.length;
  const n = midB.length;

  // Guard against quadratic memory blowup on very large non-matching diffs.
  if (m * n > 200_000) {
    const lines: DiffLine[] = [];
    for (let i = 0; i < prefix; i += 1) {
      lines.push({ type: 'context', text: beforeLines[i] ?? '', oldLine: i + 1, newLine: i + 1 });
    }
    for (let i = 0; i < m; i += 1) {
      lines.push({ type: 'removed', text: midA[i] ?? '', oldLine: prefix + i + 1, newLine: null });
    }
    for (let j = 0; j < n; j += 1) {
      lines.push({ type: 'added', text: midB[j] ?? '', oldLine: null, newLine: prefix + j + 1 });
    }
    for (let i = 0; i < beforeLines.length - beforeEnd; i += 1) {
      lines.push({
        type: 'context',
        text: beforeLines[beforeEnd + i] ?? '',
        oldLine: beforeEnd + i + 1,
        newLine: afterEnd + i + 1,
      });
    }
    return { truncated: false, addedCount: n, removedCount: m, lines };
  }

  const width = n + 1;
  const dp = new Uint16Array((m + 1) * width);
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (midA[i] === midB[j]) {
        dp[i * width + j] = (dp[(i + 1) * width + (j + 1)] ?? 0) + 1;
      } else {
        const down = dp[(i + 1) * width + j] ?? 0;
        const right = dp[i * width + (j + 1)] ?? 0;
        dp[i * width + j] = down >= right ? down : right;
      }
    }
  }

  const result: DiffLine[] = [];
  for (let i = 0; i < prefix; i += 1) {
    result.push({ type: 'context', text: beforeLines[i] ?? '', oldLine: i + 1, newLine: i + 1 });
  }

  let i = 0;
  let j = 0;
  let addedCount = 0;
  let removedCount = 0;
  while (i < m && j < n) {
    if (midA[i] === midB[j]) {
      result.push({
        type: 'context',
        text: midA[i] ?? '',
        oldLine: prefix + i + 1,
        newLine: prefix + j + 1,
      });
      i += 1;
      j += 1;
    } else if ((dp[(i + 1) * width + j] ?? 0) >= (dp[i * width + (j + 1)] ?? 0)) {
      result.push({
        type: 'removed',
        text: midA[i] ?? '',
        oldLine: prefix + i + 1,
        newLine: null,
      });
      removedCount += 1;
      i += 1;
    } else {
      result.push({
        type: 'added',
        text: midB[j] ?? '',
        oldLine: null,
        newLine: prefix + j + 1,
      });
      addedCount += 1;
      j += 1;
    }
  }

  while (i < m) {
    result.push({
      type: 'removed',
      text: midA[i] ?? '',
      oldLine: prefix + i + 1,
      newLine: null,
    });
    removedCount += 1;
    i += 1;
  }

  while (j < n) {
    result.push({
      type: 'added',
      text: midB[j] ?? '',
      oldLine: null,
      newLine: prefix + j + 1,
    });
    addedCount += 1;
    j += 1;
  }

  for (let k = 0; k < beforeLines.length - beforeEnd; k += 1) {
    result.push({
      type: 'context',
      text: beforeLines[beforeEnd + k] ?? '',
      oldLine: beforeEnd + k + 1,
      newLine: afterEnd + k + 1,
    });
  }

  return { truncated: false, addedCount, removedCount, lines: result };
}

function findingFingerprint(finding: Finding): string {
  const normalizedEvidence = finding.evidence.replace(/\s+/g, ' ').trim();
  return `${finding.kind}::${finding.ruleId}::${normalizedEvidence}`;
}

/**
 * Matches findings across original and revised snippets using multiset matching
 * by (kind, ruleId, normalized evidence) so duplicate identical findings are tracked accurately.
 */
export function diffFindings(
  beforeFindings: readonly Finding[],
  afterFindings: readonly Finding[],
): FindingDelta {
  const afterBuckets = new Map<string, Finding[]>();
  for (const f of afterFindings) {
    const key = findingFingerprint(f);
    const list = afterBuckets.get(key) ?? [];
    list.push(f);
    afterBuckets.set(key, list);
  }

  const resolved: Finding[] = [];
  const persisted: { before: Finding; after: Finding }[] = [];

  for (const b of beforeFindings) {
    const key = findingFingerprint(b);
    const matches = afterBuckets.get(key);
    if (matches && matches.length > 0) {
      const matchedAfter = matches.shift();
      if (matchedAfter) {
        persisted.push({ before: b, after: matchedAfter });
      }
    } else {
      resolved.push(b);
    }
  }

  const added: Finding[] = [];
  for (const remaining of afterBuckets.values()) {
    added.push(...remaining);
  }

  added.sort((a, b) => {
    if (a.location.line !== b.location.line) return a.location.line - b.location.line;
    return a.ruleId.localeCompare(b.ruleId);
  });

  return { resolved, added, persisted };
}

export function compareCode(
  beforeRaw: string,
  afterRaw: string,
  language: SupportedLanguage,
  generatedAt: string = new Date().toISOString(),
): ComparisonReport {
  const before = analyzeCode(beforeRaw, language, generatedAt);
  const after = analyzeCode(afterRaw, language, generatedAt);
  const lineDiff = computeLineDiff(beforeRaw, afterRaw);
  const findingDelta =
    before.status === 'invalid-input' || after.status === 'invalid-input'
      ? { resolved: [], added: [], persisted: [] }
      : diffFindings(before.findings, after.findings);

  const limitations = [...STATIC_ANALYSIS_LIMITATIONS];
  if (lineDiff.truncated) {
    limitations.push(
      `Line diff was omitted because combined snippet length exceeded ${MAX_DIFF_LINES_COMBINED} lines.`,
    );
  }
  if (before.findingsTruncation.truncated || after.findingsTruncation.truncated) {
    const truncatedSides: string[] = [];
    if (before.findingsTruncation.truncated) {
      truncatedSides.push(
        `Original (Before): ${before.findingsTruncation.reportedCount} of ${before.findingsTruncation.totalDetected}`,
      );
    }
    if (after.findingsTruncation.truncated) {
      truncatedSides.push(
        `Revised (After): ${after.findingsTruncation.reportedCount} of ${after.findingsTruncation.totalDetected}`,
      );
    }
    limitations.push(
      `Finding deltas compare reported findings only because findings were truncated (${truncatedSides.join('; ')}).`,
    );
  }
  limitations.push(
    'Finding comparison matches findings by rule ID and trimmed line evidence; line edits that alter formatting or wrap expressions may appear as resolved + added.',
  );

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt,
    language: before.language ?? after.language,
    before,
    after,
    lineDiff,
    findingDelta,
    limitations,
  };
}
