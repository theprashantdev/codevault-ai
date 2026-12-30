import type {
  AnalysisStatus,
  Finding,
  InspectionReport,
  InspectionSummary,
  SupportedLanguage,
} from '../types/analysis';
import {
  APP_NAME,
  APP_VERSION,
  MAX_FINDINGS_PER_REPORT,
  REPORT_SCHEMA_VERSION,
  STATIC_ANALYSIS_LIMITATIONS,
} from './constants';
import { parseSourceSafely } from './parser';
import { runDeterministicRulesWithMeta } from './rules';
import { normalizeLineEndings, validateSourceInput } from './validator';

function buildSummary(
  findings: readonly Finding[],
  linesInspected: number,
  bytesInspected: number,
): InspectionSummary {
  let syntaxErrors = 0;
  let advisoryFindings = 0;
  let warnings = 0;
  let infos = 0;

  for (const finding of findings) {
    if (finding.kind === 'syntax-error') {
      syntaxErrors += 1;
    } else {
      advisoryFindings += 1;
      if (finding.severity === 'warning') warnings += 1;
      if (finding.severity === 'info') infos += 1;
    }
  }

  return {
    totalFindings: findings.length,
    syntaxErrors,
    advisoryFindings,
    warnings,
    infos,
    linesInspected,
    bytesInspected,
  };
}

function deriveStatus(findings: readonly Finding[]): AnalysisStatus {
  if (findings.some((f) => f.kind === 'syntax-error')) {
    return 'syntax-error';
  }
  if (findings.length > 0) {
    return 'findings';
  }
  return 'clean';
}

export function analyzeCode(
  rawSource: string,
  language: SupportedLanguage,
  generatedAt: string = new Date().toISOString(),
): InspectionReport {
  const normalized = normalizeLineEndings(rawSource);
  const validation = validateSourceInput(normalized, language);

  if (!validation.ok) {
    return {
      schemaVersion: REPORT_SCHEMA_VERSION,
      tool: {
        name: APP_NAME,
        version: APP_VERSION,
        mode: 'local-static',
      },
      generatedAt,
      status: 'invalid-input',
      language: validation.error?.code === 'unsupported-language' ? null : language,
      syntaxVariant: null,
      sourceMetrics: validation.metrics,
      validationError: validation.error,
      summary: buildSummary([], 0, validation.metrics.bytes),
      findingsTruncation: {
        truncated: false,
        limit: MAX_FINDINGS_PER_REPORT,
        reportedCount: 0,
        totalDetected: 0,
        omittedCount: 0,
      },
      findings: [],
      limitations: [...STATIC_ANALYSIS_LIMITATIONS],
    };
  }

  const parsed = parseSourceSafely(normalized, language);
  const sortedSyntaxErrors = [...parsed.syntaxErrors].sort((a, b) => {
    if (a.location.line !== b.location.line) return a.location.line - b.location.line;
    if (a.location.column !== b.location.column) return a.location.column - b.location.column;
    return a.ruleId.localeCompare(b.ruleId);
  });
  const ruleResult = parsed.ast
    ? runDeterministicRulesWithMeta(parsed.ast, normalized)
    : { findings: [], totalDetected: 0, truncated: false };

  const keptSyntaxErrors = sortedSyntaxErrors.slice(0, MAX_FINDINGS_PER_REPORT);
  const remainingSlots = Math.max(0, MAX_FINDINGS_PER_REPORT - keptSyntaxErrors.length);
  const keptAdvisoryFindings = ruleResult.findings.slice(0, remainingSlots);
  const allFindings = [...keptSyntaxErrors, ...keptAdvisoryFindings];

  const totalDetected = sortedSyntaxErrors.length + ruleResult.totalDetected;
  const omittedCount = Math.max(0, totalDetected - allFindings.length);
  const truncated = omittedCount > 0;

  const limitations = [...STATIC_ANALYSIS_LIMITATIONS];
  if (parsed.syntaxErrors.length > 0) {
    limitations.push(
      'Because syntax errors were encountered, advisory findings reflect best-effort error-recovery parsing and may be incomplete.',
    );
  }
  if (truncated) {
    limitations.push(
      `Reported findings were truncated at ${MAX_FINDINGS_PER_REPORT} of ${totalDetected} detected findings (${omittedCount} omitted) to keep browser rendering responsive. Summary counts and filter totals reflect reported findings only.`,
    );
  }

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    tool: {
      name: APP_NAME,
      version: APP_VERSION,
      mode: 'local-static',
    },
    generatedAt,
    status: deriveStatus(allFindings),
    language,
    syntaxVariant: parsed.syntaxVariant,
    sourceMetrics: validation.metrics,
    validationError: null,
    summary: buildSummary(allFindings, validation.metrics.lines, validation.metrics.bytes),
    findingsTruncation: {
      truncated,
      limit: MAX_FINDINGS_PER_REPORT,
      reportedCount: allFindings.length,
      totalDetected,
      omittedCount,
    },
    findings: allFindings,
    limitations,
  };
}
