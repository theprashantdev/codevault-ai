import type { Finding, FindingSeverity } from '../types/analysis';
import { normalizeLineEndings } from '../core/validator';
import { clearChildren, el } from './dom';

const MAX_RENDERED_LINES = 600;

function pickHigherSeverity(
  current: FindingSeverity | undefined,
  next: FindingSeverity,
): FindingSeverity {
  const rank: Record<FindingSeverity, number> = { error: 3, warning: 2, info: 1 };
  if (!current || rank[next] > rank[current]) {
    return next;
  }
  return current;
}

function markerForSeverity(severity: FindingSeverity): string {
  if (severity === 'error') return '!';
  if (severity === 'warning') return '▲';
  return 'i';
}

export interface CodeViewerHandle {
  render: (source: string, findings: readonly Finding[], activeLine?: number | null) => void;
  highlightLine: (lineNumber: number) => void;
  clear: () => void;
}

/**
 * Safe line-numbered code viewer linked to reported findings.
 * Renders source lines strictly with `textContent` so HTML-like strings remain inert.
 */
export function createCodeViewer(container: HTMLElement): CodeViewerHandle {
  let lineElements = new Map<number, HTMLElement>();
  let currentActiveLine: number | null = null;

  function highlightLine(lineNumber: number): void {
    if (currentActiveLine !== null) {
      lineElements.get(currentActiveLine)?.classList.remove('is-active');
    }
    const target = lineElements.get(lineNumber);
    if (target) {
      target.classList.add('is-active');
      currentActiveLine = lineNumber;
      const offsetWithinViewer =
        target.getBoundingClientRect().top - container.getBoundingClientRect().top;
      const desiredTop = Math.max(
        0,
        container.scrollTop + offsetWithinViewer - container.clientHeight / 2 + target.clientHeight / 2,
      );
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ top: desiredTop, behavior: 'smooth' });
      }
    }
  }

  function render(
    source: string,
    findings: readonly Finding[],
    activeLine: number | null = null,
  ): void {
    clearChildren(container);
    lineElements = new Map<number, HTMLElement>();
    currentActiveLine = null;

    if (source.length === 0) {
      container.appendChild(
        el('div', {
          className: 'empty-state',
          children: [
            el('p', {
              text: 'Run an inspection to display line-numbered source annotations.',
            }),
          ],
        }),
      );
      return;
    }

    const lines = normalizeLineEndings(source).split('\n');
    const severityByLine = new Map<number, FindingSeverity>();
    const countByLine = new Map<number, number>();

    for (const finding of findings) {
      const line = finding.location.line;
      severityByLine.set(line, pickHigherSeverity(severityByLine.get(line), finding.severity));
      countByLine.set(line, (countByLine.get(line) ?? 0) + 1);
    }

    const renderCount = Math.min(lines.length, MAX_RENDERED_LINES);
    const fragment = document.createDocumentFragment();

    for (let i = 0; i < renderCount; i += 1) {
      const lineNumber = i + 1;
      const severity = severityByLine.get(lineNumber);
      const lineClass = ['code-line'];
      if (severity) {
        lineClass.push(`has-${severity}`);
      }
      if (activeLine === lineNumber) {
        lineClass.push('is-active');
        currentActiveLine = lineNumber;
      }

      const count = countByLine.get(lineNumber) ?? 0;
      const markerEl = el('span', {
        className: severity ? `code-marker ${severity}` : 'code-marker',
        text: severity ? markerForSeverity(severity) : '',
        attrs: {
          title:
            severity && count > 0
              ? `${count} finding${count === 1 ? '' : 's'} on line ${lineNumber}`
              : undefined,
          'aria-hidden': 'true',
        },
      });

      const lineRow = el('div', {
        className: lineClass.join(' '),
        attrs: {
          'data-line': lineNumber,
        },
        children: [
          el('span', {
            className: 'code-gutter',
            text: String(lineNumber),
            attrs: { 'aria-hidden': 'true' },
          }),
          markerEl,
          el('code', {
            className: 'code-text',
            text: lines[i] ?? ' ',
          }),
        ],
      });

      lineElements.set(lineNumber, lineRow);
      fragment.appendChild(lineRow);
    }

    if (lines.length > MAX_RENDERED_LINES) {
      fragment.appendChild(
        el('div', {
          className: 'panel-body',
          children: [
            el('p', {
              className: 'panel-meta',
              text: `Preview truncated to first ${MAX_RENDERED_LINES} of ${lines.length} lines for responsiveness.`,
            }),
          ],
        }),
      );
    }

    container.appendChild(fragment);
  }

  function clear(): void {
    lineElements = new Map<number, HTMLElement>();
    currentActiveLine = null;
    clearChildren(container);
    container.appendChild(
      el('div', {
        className: 'empty-state',
        children: [
          el('p', {
            text: 'Run an inspection to display line-numbered source annotations.',
          }),
        ],
      }),
    );
  }

  return { render, highlightLine, clear };
}
