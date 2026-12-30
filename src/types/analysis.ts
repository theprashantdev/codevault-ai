export type SupportedLanguage = 'javascript' | 'typescript';

export type LanguageInput = SupportedLanguage | 'auto' | 'unsupported';

export type FindingKind = 'syntax-error' | 'advisory';

export type FindingSeverity = 'error' | 'warning' | 'info';

export type FindingCategory =
  | 'syntax'
  | 'debugging'
  | 'dynamic-execution'
  | 'dom-security'
  | 'credential-hygiene'
  | 'language-hygiene'
  | 'error-handling';

export interface SourceLocation {
  /** 1-indexed line number within the submitted source. */
  line: number;
  /** 1-indexed column number within the submitted source line. */
  column: number;
  /** Optional 1-indexed end line number. */
  endLine?: number;
  /** Optional 1-indexed end column number. */
  endColumn?: number;
}

export interface Finding {
  id: string;
  ruleId: string;
  kind: FindingKind;
  severity: FindingSeverity;
  category: FindingCategory;
  title: string;
  description: string;
  recommendation: string;
  evidence: string;
  location: SourceLocation;
}

export type ValidationErrorCode =
  | 'empty'
  | 'oversized'
  | 'too-many-lines'
  | 'control-characters'
  | 'unsupported-language';

export interface InputValidationError {
  code: ValidationErrorCode;
  message: string;
  details?: string;
}

export interface InspectionSummary {
  totalFindings: number;
  syntaxErrors: number;
  advisoryFindings: number;
  warnings: number;
  infos: number;
  linesInspected: number;
  bytesInspected: number;
}

export interface FindingsTruncation {
  truncated: boolean;
  limit: number;
  reportedCount: number;
  totalDetected: number;
  omittedCount: number;
}

export type AnalysisStatus = 'clean' | 'findings' | 'syntax-error' | 'invalid-input';

export interface InspectionReport {
  schemaVersion: '1.0.0';
  tool: {
    name: string;
    version: string;
    mode: 'local-static';
  };
  generatedAt: string;
  status: AnalysisStatus;
  language: SupportedLanguage | null;
  syntaxVariant: 'js-jsx' | 'ts-tsx' | null;
  sourceMetrics: {
    characters: number;
    bytes: number;
    lines: number;
  };
  validationError: InputValidationError | null;
  summary: InspectionSummary;
  findingsTruncation: FindingsTruncation;
  findings: Finding[];
  limitations: string[];
}

export type DiffLineType = 'context' | 'added' | 'removed';

export interface DiffLine {
  type: DiffLineType;
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface FindingDelta {
  resolved: Finding[];
  added: Finding[];
  persisted: {
    before: Finding;
    after: Finding;
  }[];
}

export interface ComparisonReport {
  schemaVersion: '1.0.0';
  generatedAt: string;
  language: SupportedLanguage | null;
  before: InspectionReport;
  after: InspectionReport;
  lineDiff: {
    truncated: boolean;
    addedCount: number;
    removedCount: number;
    lines: DiffLine[];
  };
  findingDelta: FindingDelta;
  limitations: string[];
}

export type AdvisoryCategory =
  | 'correctness-risk'
  | 'security-risk'
  | 'maintainability'
  | 'edge-case'
  | 'performance-note';

export interface AdvisoryObservation {
  category: AdvisoryCategory;
  note: string;
  evidenceLine: number | null;
}

export interface AdvisoryResult {
  provider: 'openrouter';
  model: string;
  generatedAt: string;
  summary: string;
  observations: AdvisoryObservation[];
  followUpChecks: string[];
  disclaimer: string;
}

export interface FixtureDefinition {
  id: string;
  label: string;
  description: string;
  language: SupportedLanguage;
  kind: 'analyze' | 'compare' | 'edge-case';
  code: string;
  compareAfterCode?: string;
}
