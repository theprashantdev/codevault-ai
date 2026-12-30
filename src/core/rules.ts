import type { Node, SourceLocation as BabelLocation } from '@babel/types';
import type {
  Finding,
  FindingCategory,
  FindingSeverity,
  SourceLocation,
} from '../types/analysis';
import { MAX_FINDINGS_PER_REPORT } from './constants';
import { extractLineEvidence } from './parser';

const SECRET_IDENTIFIER_PATTERN =
  /(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|auth[_-]?key|access[_-]?key)/i;

const PLACEHOLDER_SECRET_WORDS = /^(?:example|placeholder|your[_-]|changeme|replace[_-]|dummy|test|todo|xxx+)/i;

interface RuleDraft {
  ruleId: string;
  severity: FindingSeverity;
  category: FindingCategory;
  title: string;
  description: string;
  recommendation: string;
  loc: BabelLocation | null | undefined;
}

const SKIP_KEYS = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments', 'errors', 'tokens', 'comments']);

function toLocation(
  loc: BabelLocation | null | undefined,
  lineCount: number,
): SourceLocation {
  const rawLine = loc?.start?.line ?? 1;
  const line = Math.min(Math.max(1, Math.floor(rawLine)), Math.max(1, lineCount));
  const rawColumn = loc?.start?.column ?? 0;
  const column = Math.max(1, Math.floor(rawColumn) + 1);

  const location: SourceLocation = { line, column };
  if (loc?.end) {
    location.endLine = Math.min(Math.max(line, Math.floor(loc.end.line)), Math.max(1, lineCount));
    location.endColumn = Math.max(1, Math.floor(loc.end.column) + 1);
  }
  return location;
}

function isBabelNode(value: unknown): value is Node {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

function getMemberPropertyName(node: Node): string | null {
  if (node.type !== 'MemberExpression' && node.type !== 'OptionalMemberExpression') {
    return null;
  }
  if (!node.computed && node.property.type === 'Identifier') {
    return node.property.name;
  }
  if (node.computed && node.property.type === 'StringLiteral') {
    return node.property.value;
  }
  return null;
}

function getIdentifierName(node: Node): string | null {
  if (node.type === 'Identifier') {
    return node.name;
  }
  return null;
}

function getStaticStringValue(node: Node): string | null {
  if (node.type === 'StringLiteral') {
    return node.value;
  }
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('');
  }
  return null;
}

function inspectNode(node: Node, emit: (draft: RuleDraft) => void): void {
  switch (node.type) {
    case 'DebuggerStatement': {
      emit({
        ruleId: 'debugging/no-debugger',
        severity: 'warning',
        category: 'debugging',
        title: 'Debugger statement found',
        description: 'A `debugger` statement pauses execution when browser or Node.js developer tools are attached.',
        recommendation: 'Remove `debugger` statements before shipping or committing code.',
        loc: node.loc,
      });
      break;
    }

    case 'WithStatement': {
      emit({
        ruleId: 'language/no-with',
        severity: 'warning',
        category: 'language-hygiene',
        title: 'Discouraged `with` statement',
        description: 'The `with` statement introduces ambiguous scope lookups and is disallowed in strict mode.',
        recommendation: 'Reference object properties explicitly or destructure them into local `const` bindings.',
        loc: node.loc,
      });
      break;
    }

    case 'VariableDeclaration': {
      if (node.kind === 'var') {
        emit({
          ruleId: 'language/no-var',
          severity: 'info',
          category: 'language-hygiene',
          title: 'Function-scoped `var` declaration',
          description: '`var` is hoisted to function scope and can cause accidental shadowing or stale closures.',
          recommendation: 'Use `const` by default, or `let` when reassignment is required.',
          loc: node.loc,
        });
      }
      break;
    }

    case 'VariableDeclarator': {
      if (node.id.type === 'Identifier' && node.init) {
        const value = getStaticStringValue(node.init);
        if (
          value !== null &&
          value.trim().length >= 10 &&
          SECRET_IDENTIFIER_PATTERN.test(node.id.name) &&
          !PLACEHOLDER_SECRET_WORDS.test(value.trim())
        ) {
          emit({
            ruleId: 'credentials/hardcoded-secret-literal',
            severity: 'warning',
            category: 'credential-hygiene',
            title: 'Possible hardcoded credential literal',
            description: `Identifier \`${node.id.name}\` is initialized with a hardcoded string literal.`,
            recommendation:
              'Avoid embedding secrets in client-side source code. Inject runtime configuration securely on a server or prompt users in memory only.',
            loc: node.loc,
          });
        }
      }
      break;
    }

    case 'BinaryExpression': {
      if (node.operator === '==' || node.operator === '!=') {
        const comparesNullish =
          node.left.type === 'NullLiteral' ||
          node.right.type === 'NullLiteral' ||
          (node.left.type === 'Identifier' && node.left.name === 'undefined') ||
          (node.right.type === 'Identifier' && node.right.name === 'undefined');

        emit({
          ruleId: 'language/loose-equality',
          severity: comparesNullish ? 'info' : 'warning',
          category: 'language-hygiene',
          title: `Loose equality operator (\`${node.operator}\`)`,
          description: comparesNullish
            ? `Uses \`${node.operator}\` against null/undefined, which relies on implicit coercion.`
            : `Uses type-coercing comparison \`${node.operator}\`, which can produce unexpected matches across types.`,
          recommendation:
            node.operator === '=='
              ? 'Prefer strict equality (`===`), or check `value === null || value === undefined` explicitly.'
              : 'Prefer strict inequality (`!==`), or check `value !== null && value !== undefined` explicitly.',
          loc: node.loc,
        });
      }
      break;
    }

    case 'CatchClause': {
      if (node.body.body.length === 0) {
        emit({
          ruleId: 'errors/empty-catch',
          severity: 'warning',
          category: 'error-handling',
          title: 'Empty `catch` block',
          description: 'Swallowing exceptions in an empty `catch` block hides runtime failures and complicates debugging.',
          recommendation: 'Handle the error explicitly, surface a safe message, or rethrow it with context.',
          loc: node.loc,
        });
      }
      break;
    }

    case 'NewExpression': {
      if (getIdentifierName(node.callee) === 'Function') {
        emit({
          ruleId: 'security/dynamic-code-eval',
          severity: 'warning',
          category: 'dynamic-execution',
          title: 'Dynamic code evaluation (`new Function`)',
          description: '`new Function(...)` compiles and executes strings as code, similar to `eval`, increasing injection risk and blocking strict CSP.',
          recommendation: 'Replace dynamic code construction with explicit functions, lookup maps, or safe data parsers.',
          loc: node.loc,
        });
      }
      break;
    }

    case 'CallExpression': {
      const calleeName = getIdentifierName(node.callee);
      if (calleeName === 'eval') {
        emit({
          ruleId: 'security/dynamic-code-eval',
          severity: 'warning',
          category: 'dynamic-execution',
          title: 'Dynamic code evaluation (`eval`)',
          description: '`eval()` parses and executes arbitrary strings as JavaScript and is unsafe with untrusted input.',
          recommendation: 'Use `JSON.parse()` for data or structured dispatch/expression parsers instead of `eval()`.',
          loc: node.loc,
        });
      }

      if (calleeName === 'Function') {
        emit({
          ruleId: 'security/dynamic-code-eval',
          severity: 'warning',
          category: 'dynamic-execution',
          title: 'Dynamic code evaluation (`Function(...)`)',
          description: 'Calling `Function(...)` creates executable code from strings and behaves like `eval()`.',
          recommendation: 'Replace dynamic function generation with static functions or data-driven handlers.',
          loc: node.loc,
        });
      }

      if (
        (calleeName === 'setTimeout' || calleeName === 'setInterval') &&
        node.arguments.length > 0
      ) {
        const firstArg = node.arguments[0];
        if (firstArg && isBabelNode(firstArg) && getStaticStringValue(firstArg) !== null) {
          emit({
            ruleId: 'security/implied-eval-timer',
            severity: 'warning',
            category: 'dynamic-execution',
            title: `String argument passed to \`${calleeName}\``,
            description: `Passing a string to \`${calleeName}\` triggers implied dynamic code evaluation.`,
            recommendation: `Pass a function reference or arrow function to \`${calleeName}\` instead of a string.`,
            loc: node.loc,
          });
        }
      }

      if (node.callee.type === 'MemberExpression' || node.callee.type === 'OptionalMemberExpression') {
        const objName = getIdentifierName(node.callee.object);
        const propName = getMemberPropertyName(node.callee);

        if (objName === 'console' && propName && ['log', 'debug', 'trace', 'dir'].includes(propName)) {
          emit({
            ruleId: 'debugging/no-console',
            severity: 'info',
            category: 'debugging',
            title: `Console call (\`console.${propName}\`)`,
            description: `Diagnostic \`console.${propName}\` statements can leak sensitive values or clutter runtime logs.`,
            recommendation: 'Remove temporary debug logging or route structured events through a dedicated logger with redaction.',
            loc: node.loc,
          });
        }

        if (objName === 'document' && (propName === 'write' || propName === 'writeln')) {
          emit({
            ruleId: 'security/dom-sink-write',
            severity: 'warning',
            category: 'dom-security',
            title: `Direct HTML output (\`document.${propName}\`)`,
            description: `\`document.${propName}()\` writes raw HTML directly into the document stream and can introduce XSS or overwrite loaded content.`,
            recommendation: 'Construct DOM nodes safely using `document.createElement()` and `textContent`.',
            loc: node.loc,
          });
        }

        if (propName === 'insertAdjacentHTML') {
          emit({
            ruleId: 'security/unsafe-dom-html',
            severity: 'warning',
            category: 'dom-security',
            title: 'Raw HTML insertion (`insertAdjacentHTML`)',
            description: '`insertAdjacentHTML` parses strings as HTML. If untrusted input reaches it, scripts or event handlers may execute.',
            recommendation: 'Use DOM creation APIs (`createElement`, `textContent`, `appendChild`) instead of raw HTML strings.',
            loc: node.loc,
          });
        }
      }
      break;
    }

    case 'AssignmentExpression': {
      const propName = getMemberPropertyName(node.left);
      if (propName === 'innerHTML' || propName === 'outerHTML') {
        emit({
          ruleId: 'security/unsafe-dom-html',
          severity: 'warning',
          category: 'dom-security',
          title: `Direct HTML sink assignment (\`${propName}\`)`,
          description: `Assigning to \`${propName}\` parses the value as HTML and can lead to cross-site scripting (XSS) if untrusted data is included.`,
          recommendation: 'Prefer `textContent` for text or construct elements explicitly with `document.createElement()`.',
          loc: node.loc,
        });
      }
      break;
    }

    case 'StringLiteral': {
      if (/^\s*javascript:/i.test(node.value)) {
        emit({
          ruleId: 'security/javascript-url',
          severity: 'warning',
          category: 'dom-security',
          title: 'Executable `javascript:` URL literal',
          description: 'String literals starting with `javascript:` can execute code if placed inside a link or navigation sink.',
          recommendation: 'Use a `<button>` element with a click event listener instead of a `javascript:` URL.',
          loc: node.loc,
        });
      }
      break;
    }

    default:
      break;
  }
}

export interface RuleRunResult {
  findings: Finding[];
  totalDetected: number;
  truncated: boolean;
}

export function runDeterministicRulesWithMeta(
  ast: Node,
  normalizedSource: string,
): RuleRunResult {
  const lines = normalizedSource.split('\n');
  const findings: Finding[] = [];
  let totalDetected = 0;
  const stack: Node[] = [ast];
  const seen = new WeakSet<Node>();

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || seen.has(current)) continue;
    seen.add(current);

    inspectNode(current, (draft) => {
      totalDetected += 1;
      if (findings.length >= MAX_FINDINGS_PER_REPORT) return;
      const location = toLocation(draft.loc, lines.length);
      findings.push({
        id: `${draft.ruleId}-${findings.length + 1}-L${location.line}C${location.column}`,
        ruleId: draft.ruleId,
        kind: 'advisory',
        severity: draft.severity,
        category: draft.category,
        title: draft.title,
        description: draft.description,
        recommendation: draft.recommendation,
        evidence: extractLineEvidence(lines, location.line),
        location,
      });
    });

    const record = current as unknown as Record<string, unknown>;
    const keys = Object.keys(record);
    for (let i = keys.length - 1; i >= 0; i -= 1) {
      const key = keys[i];
      if (!key || SKIP_KEYS.has(key)) continue;
      const value = record[key];
      if (Array.isArray(value)) {
        for (let j = value.length - 1; j >= 0; j -= 1) {
          const item: unknown = value[j];
          if (isBabelNode(item)) {
            stack.push(item);
          }
        }
      } else if (isBabelNode(value)) {
        stack.push(value);
      }
    }
  }

  // Deterministic ordering by source location, then rule ID.
  findings.sort((a, b) => {
    if (a.location.line !== b.location.line) return a.location.line - b.location.line;
    if (a.location.column !== b.location.column) return a.location.column - b.location.column;
    return a.ruleId.localeCompare(b.ruleId);
  });

  // Re-index stable sequential IDs after sorting.
  const indexed = findings.map((finding, idx) => ({
    ...finding,
    id: `${finding.ruleId}-${idx + 1}-L${finding.location.line}C${finding.location.column}`,
  }));

  return {
    findings: indexed,
    totalDetected,
    truncated: totalDetected > MAX_FINDINGS_PER_REPORT,
  };
}

export function runDeterministicRules(ast: Node, normalizedSource: string): Finding[] {
  return runDeterministicRulesWithMeta(ast, normalizedSource).findings;
}
