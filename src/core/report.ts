import type {
  AdvisoryResult,
  ComparisonReport,
  Finding,
  InspectionReport,
} from '../types/analysis';

/**
 * Escapes inline markdown characters so untrusted evidence or model text cannot break report formatting.
 */
function escapeInlineCode(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/`/g, "'");
}

function formatFindingMarkdown(finding: Finding): string {
  const loc = `L${finding.location.line}:C${finding.location.column}`;
  const evidence = finding.evidence ? `\`${escapeInlineCode(finding.evidence)}\`` : '_empty line_';
  return [
    `### [${finding.kind === 'syntax-error' ? 'SYNTAX ERROR' : finding.severity.toUpperCase()}] ${finding.title} (${loc})`,
    `- **Rule:** \`${finding.ruleId}\``,
    `- **Category:** ${finding.category}`,
    `- **Evidence:** ${evidence}`,
    `- **Description:** ${escapeInlineCode(finding.description)}`,
    `- **Recommendation:** ${escapeInlineCode(finding.recommendation)}`,
    '',
  ].join('\n');
}

export function serializeReportJson(
  report: InspectionReport,
  advisory: AdvisoryResult | null = null,
): string {
  return JSON.stringify(
    {
      ...report,
      optionalAdvisory: advisory,
    },
    null,
    2,
  );
}

export function serializeComparisonJson(report: ComparisonReport): string {
  return JSON.stringify(report, null, 2);
}

export function serializeReportMarkdown(
  report: InspectionReport,
  advisory: AdvisoryResult | null = null,
): string {
  const lines: string[] = [
    `# CodeVault AI — Inspection Report`,
    '',
    `- **Schema version:** ${report.schemaVersion}`,
    `- **Generated:** ${report.generatedAt}`,
    `- **Mode:** ${report.tool.mode} (credential-free, in-browser)`,
    `- **Language:** ${report.language ?? 'unsupported'}`,
    `- **Status:** ${report.status}`,
    `- **Metrics:** ${report.sourceMetrics.lines} lines, ${report.sourceMetrics.characters} chars (${report.sourceMetrics.bytes} bytes)`,
    '',
    `## Summary`,
    '',
    `- Syntax errors: ${report.summary.syntaxErrors}`,
    `- Advisory findings: ${report.summary.advisoryFindings} (${report.summary.warnings} warnings, ${report.summary.infos} info)`,
    '',
  ];

  if (report.findingsTruncation.truncated) {
    lines.push(
      `> **Findings truncated:** Showing ${report.findingsTruncation.reportedCount} of ${report.findingsTruncation.totalDetected} detected findings (${report.findingsTruncation.omittedCount} omitted; browser display limit is ${report.findingsTruncation.limit}). Counts above reflect reported findings only.`,
      '',
    );
  }

  if (report.validationError) {
    lines.push('## Validation Error', '', `- **${report.validationError.code}:** ${report.validationError.message}`);
    if (report.validationError.details) {
      lines.push(`- ${report.validationError.details}`);
    }
    lines.push('');
  }

  lines.push('## Findings', '');
  if (report.findings.length === 0) {
    lines.push('_No syntax errors or deterministic rule matches were reported._', '');
  } else {
    for (const finding of report.findings) {
      lines.push(formatFindingMarkdown(finding));
    }
  }

  if (advisory) {
    lines.push(
      '## Optional AI Advisory (Untrusted External Output)',
      '',
      `- **Provider:** ${advisory.provider}`,
      `- **Model:** ${advisory.model}`,
      `- **Generated:** ${advisory.generatedAt}`,
      '',
      `> ${escapeInlineCode(advisory.disclaimer)}`,
      '',
      escapeInlineCode(advisory.summary),
      '',
    );
    if (advisory.observations.length > 0) {
      lines.push('### Observations', '');
      for (const obs of advisory.observations) {
        const lineNote = obs.evidenceLine ? ` (L${obs.evidenceLine})` : '';
        lines.push(`- **[${obs.category}]${lineNote}:** ${escapeInlineCode(obs.note)}`);
      }
      lines.push('');
    }
    if (advisory.followUpChecks.length > 0) {
      lines.push('### Suggested Follow-Up Checks', '');
      for (const check of advisory.followUpChecks) {
        lines.push(`- ${escapeInlineCode(check)}`);
      }
      lines.push('');
    }
  }

  lines.push('## Limitations', '');
  for (const item of report.limitations) {
    lines.push(`- ${item}`);
  }
  lines.push('');

  return lines.join('\n');
}

export function buildExportFilename(
  prefix: 'codevault-inspection' | 'codevault-comparison',
  extension: 'json' | 'md',
  timestamp: string = new Date().toISOString(),
): string {
  const safeStamp = timestamp.replace(/[:.]/g, '-').replace(/Z$/, 'Z');
  return `${prefix}-${safeStamp}.${extension}`;
}
