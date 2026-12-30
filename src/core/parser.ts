import { parse, type ParseResult, type ParserPlugin } from '@babel/parser';
import type { File } from '@babel/types';
import type { Finding, SourceLocation, SupportedLanguage } from '../types/analysis';
import { MAX_EVIDENCE_LENGTH } from './constants';

export interface ParseOutput {
  ast: File | null;
  syntaxVariant: 'js-jsx' | 'ts-tsx';
  syntaxErrors: Finding[];
}

interface ParserErrorLike {
  message?: string;
  loc?: {
    line?: number;
    column?: number;
  };
  reasonCode?: string;
}

const JS_PLUGINS: ParserPlugin[] = [
  'jsx',
  'classProperties',
  'classPrivateProperties',
  'classPrivateMethods',
  'dynamicImport',
  'optionalChaining',
  'nullishCoalescingOperator',
  'topLevelAwait',
  'importAttributes',
  'decorators-legacy',
];

const TS_PLUGINS: ParserPlugin[] = [
  'typescript',
  'jsx',
  'classProperties',
  'classPrivateProperties',
  'classPrivateMethods',
  'dynamicImport',
  'optionalChaining',
  'nullishCoalescingOperator',
  'topLevelAwait',
  'importAttributes',
  'decorators-legacy',
];

function clampLine(line: number | undefined, lineCount: number): number {
  if (typeof line !== 'number' || !Number.isFinite(line) || line < 1) {
    return 1;
  }
  return Math.min(Math.floor(line), Math.max(1, lineCount));
}

function clampColumn(column0Based: number | undefined): number {
  if (typeof column0Based !== 'number' || !Number.isFinite(column0Based) || column0Based < 0) {
    return 1;
  }
  return Math.floor(column0Based) + 1;
}

export function extractLineEvidence(lines: readonly string[], lineNumber: number): string {
  const raw = lines[lineNumber - 1] ?? '';
  const trimmed = raw.trim();
  if (trimmed.length <= MAX_EVIDENCE_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_EVIDENCE_LENGTH - 1)}…`;
}

function cleanParserMessage(message: string | undefined): string {
  if (!message) {
    return 'Unable to parse source syntax at this location.';
  }
  return message.replace(/\s*\(\d+:\d+\)\s*$/, '').trim();
}

function toSyntaxFinding(
  error: ParserErrorLike,
  lines: readonly string[],
  index: number,
): Finding {
  const line = clampLine(error.loc?.line, lines.length);
  const column = clampColumn(error.loc?.column);
  const location: SourceLocation = { line, column };
  const ruleSuffix = error.reasonCode ? ` (${error.reasonCode})` : '';

  return {
    id: `syntax-${index + 1}-L${line}C${column}`,
    ruleId: 'syntax/parse-error',
    kind: 'syntax-error',
    severity: 'error',
    category: 'syntax',
    title: 'Syntax error',
    description: `${cleanParserMessage(error.message)}${ruleSuffix}`,
    recommendation:
      'Correct the syntax at the reported line and column before relying on downstream static checks.',
    evidence: extractLineEvidence(lines, line),
    location,
  };
}

export function parseSourceSafely(
  normalizedSource: string,
  language: SupportedLanguage,
): ParseOutput {
  const lines = normalizedSource.split('\n');
  const isTs = language === 'typescript';
  const syntaxVariant: 'js-jsx' | 'ts-tsx' = isTs ? 'ts-tsx' : 'js-jsx';
  const plugins = isTs ? TS_PLUGINS : JS_PLUGINS;

  try {
    const parsed: ParseResult<File> = parse(normalizedSource, {
      sourceType: 'unambiguous',
      allowReturnOutsideFunction: false,
      allowAwaitOutsideFunction: true,
      errorRecovery: true,
      plugins,
    });

    const rawErrors = Array.isArray(parsed.errors)
      ? (parsed.errors as ParserErrorLike[])
      : [];
    const syntaxErrors = rawErrors.map((err, idx) => toSyntaxFinding(err, lines, idx));

    return {
      ast: parsed,
      syntaxVariant,
      syntaxErrors,
    };
  } catch (err: unknown) {
    const parserErr = (typeof err === 'object' && err !== null ? err : {}) as ParserErrorLike;
    return {
      ast: null,
      syntaxVariant,
      syntaxErrors: [toSyntaxFinding(parserErr, lines, 0)],
    };
  }
}
