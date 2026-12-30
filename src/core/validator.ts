import type { InputValidationError, SupportedLanguage } from '../types/analysis';
import { MAX_CODE_CHARACTERS, MAX_CODE_LINES } from './constants';

export interface ValidationResult {
  ok: boolean;
  error: InputValidationError | null;
  metrics: {
    characters: number;
    bytes: number;
    lines: number;
  };
}

const utf8Encoder = new TextEncoder();

/**
 * Counts UTF-8 bytes without relying on Node-only Buffer APIs.
 */
export function countUtf8Bytes(input: string): number {
  return utf8Encoder.encode(input).byteLength;
}

/**
 * Normalizes line endings to LF so line/column calculations match editor rendering.
 */
export function normalizeLineEndings(source: string): string {
  return source.replace(/\r\n?/g, '\n');
}

/**
 * Counts lines in a normalized source string. Empty string has 0 lines.
 */
export function countLines(source: string): number {
  if (source.length === 0) return 0;
  return source.split('\n').length;
}

/**
 * Detects non-printable control characters excluding tab, LF, and CR.
 */
function hasDisallowedControlChars(source: string): boolean {
  for (let i = 0; i < source.length; i += 1) {
    const code = source.charCodeAt(i);
    if (
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Narrow heuristic to catch clearly non-JS/TS submissions (e.g., Python, SQL, Go, Rust)
 * so the workbench refuses unsupported languages transparently rather than emitting confusing syntax noise.
 */
export function detectLikelyUnsupportedLanguage(source: string): string | null {
  const trimmed = source.trim();
  const lines = trimmed
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('//') && !line.startsWith('/*'));

  if (lines.length === 0) return null;

  const pythonPatterns = [
    /^def\s+[a-zA-Z_]\w*\s*\([^)]*\)\s*:/,
    /^from\s+[a-zA-Z_][\w.]*\s+import\s+/,
    /^elif\s+.+:/,
    /^if\s+__name__\s*==\s*['"]__main__['"]\s*:/,
  ];
  const pythonMatches = lines.filter((line) =>
    pythonPatterns.some((pattern) => pattern.test(line)),
  ).length;
  const pythonComments = trimmed
    .split('\n')
    .filter((line) => /^\s*#(?!!)/.test(line)).length;

  if (pythonMatches >= 1 && (pythonComments >= 1 || !/[{};]\s*$/m.test(trimmed))) {
    return 'Python';
  }

  if (/^(SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+TABLE)\b/i.test(trimmed) && !/\b(const|let|var|function|import|export)\b/.test(trimmed)) {
    return 'SQL';
  }

  if (/^package\s+main\b/m.test(trimmed) && /\bfunc\s+\w+\s*\(/.test(trimmed)) {
    return 'Go';
  }

  if (/^\s*fn\s+\w+\s*\([^)]*\)\s*(->|\{)/m.test(trimmed) && /\blet\s+mut\b|\bprintln!\(/.test(trimmed)) {
    return 'Rust';
  }

  if (/^\s*#include\s*<[^>]+>/m.test(trimmed)) {
    return 'C/C++';
  }

  if (/^\s*<\?php\b/i.test(trimmed)) {
    return 'PHP';
  }

  return null;
}

export function validateSourceInput(
  rawSource: string,
  _language: SupportedLanguage,
): ValidationResult {
  const source = normalizeLineEndings(rawSource);
  const characters = source.length;
  const bytes = countUtf8Bytes(source);
  const lines = countLines(source);
  const metrics = { characters, bytes, lines };

  if (source.trim().length === 0) {
    return {
      ok: false,
      metrics,
      error: {
        code: 'empty',
        message: 'No source code provided. Paste a JavaScript or TypeScript snippet or load a fixture.',
      },
    };
  }

  if (characters > MAX_CODE_CHARACTERS) {
    return {
      ok: false,
      metrics,
      error: {
        code: 'oversized',
        message: `Input exceeds the ${MAX_CODE_CHARACTERS.toLocaleString()}-character limit (${characters.toLocaleString()} characters submitted).`,
        details: 'Split the snippet into a smaller module or function before inspecting locally.',
      },
    };
  }

  if (lines > MAX_CODE_LINES) {
    return {
      ok: false,
      metrics,
      error: {
        code: 'too-many-lines',
        message: `Input exceeds the ${MAX_CODE_LINES.toLocaleString()}-line limit (${lines.toLocaleString()} lines submitted).`,
        details: 'Reduce the snippet size to keep browser parsing and diff rendering responsive.',
      },
    };
  }

  if (hasDisallowedControlChars(source)) {
    return {
      ok: false,
      metrics,
      error: {
        code: 'control-characters',
        message: 'Input contains unsupported binary or non-printable control characters.',
        details: 'Submit plain UTF-8 JavaScript or TypeScript text only.',
      },
    };
  }

  const unsupportedLanguage = detectLikelyUnsupportedLanguage(source);
  if (unsupportedLanguage !== null) {
    return {
      ok: false,
      metrics,
      error: {
        code: 'unsupported-language',
        message: `This input appears to be ${unsupportedLanguage}, which is not supported by the local analyzer.`,
        details: 'CodeVault AI currently supports JavaScript (ES/JSX) and TypeScript (TS/TSX) only.',
      },
    };
  }

  return { ok: true, metrics, error: null };
}
