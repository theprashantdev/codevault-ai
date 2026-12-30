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
import { runDeterministicRules } from './rules';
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
      findings: [],
      limitations: [...STATIC_ANALYSIS_LIMITATIONS],
    };
  }

  const parsed = parseSourceSafely(normalized, language);
  const advisoryFindings = parsed.ast ? runDeterministicRules(parsed.ast, normalized) : [];
  const allFindings = [...parsed.syntaxErrors, ...advisoryFindings].slice(
    0,
    MAX_FINDINGS_PER_REPORT,
  );

  // Keep factual syntax errors first, then order by line/column.
  allFindings.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'syntax-error' ? -1 : 1;
    }
    if (a.location.line !== b.location.line) return a.location.line - b.location.line;
    if (a.location.column !== b.location.column) return a.location.column - b.location.column;
    return a.ruleId.localeCompare(b.ruleId);
  });

  const limitations = [...STATIC_ANALYSIS_LIMITATIONS];
  if (parsed.syntaxErrors.length > 0) {
    limitations.push(
      'Because syntax errors were encountered, advisory findings reflect best-effort error-recovery parsing and may be incomplete.',
    );
  }
  if (parsed.syntaxErrors.length + advisoryFindings.length > MAX_FINDINGS_PER_REPORT) {
    limitations.push(
      `Reported findings were capped at ${MAX_FINDINGS_PER_REPORT} to keep browser rendering responsive.`,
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
    findings: allFindings,
    limitations,
  };
}
