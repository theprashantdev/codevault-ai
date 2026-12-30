import type {
  AdvisoryResult,
  ComparisonReport,
  Finding,
  InspectionReport,
} from '../types/analysis';
import { clearChildren, el } from './dom';

export type FindingFilter = 'all' | 'syntax-error' | 'warning' | 'info';

function severityBadgeClass(finding: Finding): string {
  if (finding.kind === 'syntax-error' || finding.severity === 'error') return 'badge badge-error';
  if (finding.severity === 'warning') return 'badge badge-warning';
  return 'badge badge-info';
}

function severityLabel(finding: Finding): string {
  if (finding.kind === 'syntax-error') return 'Syntax error';
  return finding.severity;
}

/**
 * Renders backtick-delimited inline code spans as safe <code> elements using textContent only.
 */
function buildFormattedText(
  tag: 'div' | 'p' | 'span',
  className: string,
  text: string,
): HTMLElement {
  const node = el(tag, { className });
  const parts = text.split(/(`[^`]+`)/g);
  for (const part of parts) {
    if (!part) continue;
    if (part.length >= 3 && part.startsWith('`') && part.endsWith('`')) {
      node.appendChild(
        el('code', {
          className: 'inline-code',
          text: part.slice(1, -1),
        }),
      );
    } else {
      node.appendChild(document.createTextNode(part));
    }
  }
  return node;
}

export function renderLimitations(container: HTMLElement, limitations: readonly string[]): void {
  clearChildren(container);
  const details = el('details', {
    className: 'limitations-box',
    children: [
      el('summary', { text: 'Analysis scope & explicit limitations' }),
      el('ul', {
        children: limitations.map((item) => el('li', { text: item })),
      }),
    ],
  });
  container.appendChild(details);
}

export function filterFindings(
  findings: readonly Finding[],
  filter: FindingFilter,
): Finding[] {
  if (filter === 'all') return [...findings];
  if (filter === 'syntax-error') return findings.filter((f) => f.kind === 'syntax-error');
  return findings.filter((f) => f.kind === 'advisory' && f.severity === filter);
}

export interface InspectionRenderOptions {
  report: InspectionReport;
  filter: FindingFilter;
  selectedFindingId: string | null;
  onFilterChange: (next: FindingFilter) => void;
  onSelectFinding: (finding: Finding) => void;
}

export function renderInspectionPanel(
  container: HTMLElement,
  options: InspectionRenderOptions,
): void {
  const { report, filter, selectedFindingId, onFilterChange, onSelectFinding } = options;
  clearChildren(container);

  // Status banner
  let bannerClass = 'status-banner';
  let bannerText = '';
  if (report.status === 'invalid-input') {
    bannerClass += ' is-error';
    bannerText = report.validationError?.message ?? 'Submitted input could not be inspected.';
  } else if (report.status === 'syntax-error') {
    bannerClass += ' is-error';
    bannerText = `${report.summary.syntaxErrors} syntax error${report.summary.syntaxErrors === 1 ? '' : 's'} detected. Advisory findings reflect best-effort error recovery.`;
  } else if (report.status === 'findings') {
    bannerClass += report.summary.warnings > 0 ? ' is-warning' : ' is-info';
    bannerText = `Inspection complete: ${report.summary.advisoryFindings} deterministic advisory finding${report.summary.advisoryFindings === 1 ? '' : 's'} reported. No quality score is assigned.`;
  } else {
    bannerClass += ' is-clean';
    bannerText =
      'No syntax errors or configured rule matches were reported. This does not prove correctness, security, or performance.';
  }

  container.appendChild(
    el('div', {
      className: bannerClass,
      attrs: { role: 'status', 'aria-live': 'polite' },
      children: [
        el('span', { text: bannerText }),
        report.validationError?.details
          ? el('span', { className: 'panel-meta', text: report.validationError.details })
          : null,
      ],
    }),
  );

  if (report.findingsTruncation.truncated) {
    container.appendChild(
      el('div', {
        className: 'status-banner is-warning',
        attrs: { role: 'alert', 'data-testid': 'findings-truncation-banner' },
        children: [
          el('span', {
            text: `Findings truncated: showing ${report.findingsTruncation.reportedCount} of ${report.findingsTruncation.totalDetected} detected findings (${report.findingsTruncation.omittedCount} omitted; browser display limit is ${report.findingsTruncation.limit}). Summary counts and filter totals reflect reported findings only.`,
          }),
        ],
      }),
    );
  }

  // Factual count strip (no arbitrary quality scores)
  container.appendChild(
    el('div', {
      className: 'metrics-grid',
      children: [
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Syntax errors' }),
            el('div', {
              className: report.summary.syntaxErrors > 0 ? 'metric-value is-error' : 'metric-value is-success',
              text: String(report.summary.syntaxErrors),
            }),
          ],
        }),
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Warnings' }),
            el('div', {
              className: report.summary.warnings > 0 ? 'metric-value is-warning' : 'metric-value',
              text: String(report.summary.warnings),
            }),
          ],
        }),
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Info notes' }),
            el('div', {
              className: report.summary.infos > 0 ? 'metric-value is-info' : 'metric-value',
              text: String(report.summary.infos),
            }),
          ],
        }),
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Lines inspected' }),
            el('div', { className: 'metric-value', text: String(report.summary.linesInspected) }),
          ],
        }),
      ],
    }),
  );

  if (report.status === 'invalid-input') {
    const limitationsWrap = el('div');
    renderLimitations(limitationsWrap, report.limitations);
    container.appendChild(limitationsWrap);
    return;
  }

  // Filter chips
  const filterDefs: readonly { id: FindingFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: report.summary.totalFindings },
    { id: 'syntax-error', label: 'Syntax', count: report.summary.syntaxErrors },
    { id: 'warning', label: 'Warnings', count: report.summary.warnings },
    { id: 'info', label: 'Info', count: report.summary.infos },
  ];

  const filterRow = el('div', {
    className: 'filter-row',
    attrs: { role: 'group', 'aria-label': 'Filter findings' },
    children: filterDefs.map((def) => {
      const btn = el('button', {
        className: 'filter-btn',
        text: `${def.label} (${def.count})`,
        attrs: {
          type: 'button',
          'aria-pressed': String(filter === def.id),
        },
      });
      btn.addEventListener('click', () => onFilterChange(def.id));
      return btn;
    }),
  });
  container.appendChild(filterRow);

  const visibleFindings = filterFindings(report.findings, filter);

  if (visibleFindings.length === 0) {
    container.appendChild(
      el('div', {
        className: 'empty-state',
        children: [
          el('h3', {
            text:
              report.findings.length === 0
                ? 'Zero rule matches'
                : 'No findings match the selected filter',
          }),
          el('p', {
            text:
              report.findings.length === 0
                ? 'The local parser and deterministic rule set produced no findings for this snippet.'
                : 'Switch back to "All" to view every reported finding.',
          }),
        ],
      }),
    );
  } else {
    const list = el('ul', {
      className: 'finding-list',
      attrs: { 'aria-label': 'Reported findings' },
    });

    for (const finding of visibleFindings) {
      const isSelected = finding.id === selectedFindingId;
      const card = el('button', {
        className: isSelected ? 'finding-card is-selected' : 'finding-card',
        attrs: {
          type: 'button',
          'aria-pressed': String(isSelected),
          'data-finding-id': finding.id,
        },
        children: [
          el('div', {
            className: 'finding-head',
            children: [
              el('div', {
                className: 'finding-badges',
                children: [
                  el('span', {
                    className: severityBadgeClass(finding),
                    text: severityLabel(finding),
                  }),
                  el('span', { className: 'badge badge-neutral', text: finding.ruleId }),
                  el('span', { className: 'badge badge-neutral', text: finding.category }),
                ],
              }),
              el('span', {
                className: 'finding-loc',
                text: `Line ${finding.location.line}, Col ${finding.location.column}`,
              }),
            ],
          }),
          buildFormattedText('div', 'finding-title', finding.title),
          buildFormattedText('p', 'finding-desc', finding.description),
          finding.evidence
            ? el('code', { className: 'finding-evidence', text: finding.evidence })
            : null,
          el('p', {
            className: 'finding-rec',
            children: [
              el('strong', { text: 'Recommendation: ' }),
              buildFormattedText('span', '', finding.recommendation),
            ],
          }),
        ],
      });

      card.addEventListener('click', () => onSelectFinding(finding));
      list.appendChild(el('li', { children: [card] }));
    }

    container.appendChild(list);
  }

  const limitationsWrap = el('div');
  renderLimitations(limitationsWrap, report.limitations);
  container.appendChild(limitationsWrap);
}

function renderDeltaColumn(
  title: string,
  badgeClass: string,
  emptyText: string,
  items: readonly { title: string; ruleId: string; locText: string; evidence: string }[],
): HTMLElement {
  const list =
    items.length === 0
      ? el('p', { className: 'panel-meta', text: emptyText })
      : el('ul', {
          className: 'delta-list',
          children: items.map((item) =>
            el('li', {
              className: 'delta-item',
              children: [
                el('div', {
                  className: 'delta-item-head',
                  children: [
                    buildFormattedText('span', '', item.title),
                    el('span', { className: 'delta-item-meta', text: item.locText }),
                  ],
                }),
                el('div', { className: 'delta-item-meta', text: item.ruleId }),
                item.evidence
                  ? el('code', { className: 'finding-evidence', text: item.evidence })
                  : null,
              ],
            }),
          ),
        });

  return el('section', {
    className: 'panel',
    children: [
      el('div', {
        className: 'panel-header',
        children: [
          el('h3', { className: 'panel-title', text: title }),
          el('span', { className: badgeClass, text: String(items.length) }),
        ],
      }),
      el('div', { className: 'panel-body', children: [list] }),
    ],
  });
}

export function renderComparisonResults(
  container: HTMLElement,
  report: ComparisonReport,
): void {
  clearChildren(container);

  if (report.before.status === 'invalid-input' || report.after.status === 'invalid-input') {
    const messages: string[] = [];
    if (report.before.validationError) {
      messages.push(`Original (Before): ${report.before.validationError.message}`);
    }
    if (report.after.validationError) {
      messages.push(`Revised (After): ${report.after.validationError.message}`);
    }
    container.appendChild(
      el('div', {
        className: 'status-banner is-error',
        attrs: { role: 'alert' },
        text: messages.join(' '),
      }),
    );
    return;
  }

  if (report.before.findingsTruncation.truncated || report.after.findingsTruncation.truncated) {
    const sides: string[] = [];
    if (report.before.findingsTruncation.truncated) {
      sides.push(
        `Original (Before): ${report.before.findingsTruncation.reportedCount} of ${report.before.findingsTruncation.totalDetected}`,
      );
    }
    if (report.after.findingsTruncation.truncated) {
      sides.push(
        `Revised (After): ${report.after.findingsTruncation.reportedCount} of ${report.after.findingsTruncation.totalDetected}`,
      );
    }
    container.appendChild(
      el('div', {
        className: 'status-banner is-warning',
        attrs: { role: 'alert', 'data-testid': 'compare-truncation-banner' },
        text: `Findings truncated — deltas compare reported findings only (${sides.join('; ')}).`,
      }),
    );
  }

  container.appendChild(
    el('div', {
      className: 'diff-summary-grid',
      children: [
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Lines added' }),
            el('div', { className: 'metric-value is-success', text: `+${report.lineDiff.addedCount}` }),
          ],
        }),
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Lines removed' }),
            el('div', { className: 'metric-value is-error', text: `-${report.lineDiff.removedCount}` }),
          ],
        }),
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Resolved findings' }),
            el('div', {
              className: report.findingDelta.resolved.length > 0 ? 'metric-value is-success' : 'metric-value',
              text: String(report.findingDelta.resolved.length),
            }),
          ],
        }),
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Added findings' }),
            el('div', {
              className: report.findingDelta.added.length > 0 ? 'metric-value is-warning' : 'metric-value',
              text: String(report.findingDelta.added.length),
            }),
          ],
        }),
        el('div', {
          className: 'metric-card',
          children: [
            el('div', { className: 'metric-label', text: 'Persisted findings' }),
            el('div', { className: 'metric-value', text: String(report.findingDelta.persisted.length) }),
          ],
        }),
      ],
    }),
  );

  container.appendChild(
    el('div', {
      className: 'delta-columns',
      children: [
        renderDeltaColumn(
          'Resolved in After',
          'badge badge-resolved',
          'No findings were resolved.',
          report.findingDelta.resolved.map((f) => ({
            title: f.title,
            ruleId: f.ruleId,
            locText: `Before L${f.location.line}:C${f.location.column}`,
            evidence: f.evidence,
          })),
        ),
        renderDeltaColumn(
          'Added in After',
          'badge badge-warning',
          'No new findings were introduced.',
          report.findingDelta.added.map((f) => ({
            title: f.title,
            ruleId: f.ruleId,
            locText: `After L${f.location.line}:C${f.location.column}`,
            evidence: f.evidence,
          })),
        ),
        renderDeltaColumn(
          'Persisted',
          'badge badge-neutral',
          'No matching findings persisted.',
          report.findingDelta.persisted.map((pair) => ({
            title: pair.after.title,
            ruleId: pair.after.ruleId,
            locText: `L${pair.before.location.line} → L${pair.after.location.line}`,
            evidence: pair.after.evidence,
          })),
        ),
      ],
    }),
  );

  const diffPanelBody = el('div', { className: 'diff-view' });
  if (report.lineDiff.truncated) {
    diffPanelBody.appendChild(
      el('div', {
        className: 'panel-body',
        children: [
          el('p', {
            className: 'panel-meta',
            text: 'Line diff omitted because the combined snippet exceeded the browser diff limit.',
          }),
        ],
      }),
    );
  } else if (report.lineDiff.lines.length === 0) {
    diffPanelBody.appendChild(
      el('div', {
        className: 'empty-state',
        children: [el('p', { text: 'No differences detected.' })],
      }),
    );
  } else {
    const fragment = document.createDocumentFragment();
    for (const line of report.lineDiff.lines) {
      const sign = line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' ';
      fragment.appendChild(
        el('div', {
          className: `diff-line ${line.type}`,
          children: [
            el('span', {
              className: 'diff-num',
              text: line.oldLine !== null ? String(line.oldLine) : '',
            }),
            el('span', {
              className: 'diff-num',
              text: line.newLine !== null ? String(line.newLine) : '',
            }),
            el('span', { className: 'diff-sign', text: sign }),
            el('code', { className: 'diff-text', text: line.text }),
          ],
        }),
      );
    }
    diffPanelBody.appendChild(fragment);
  }

  container.appendChild(
    el('section', {
      className: 'panel',
      children: [
        el('div', {
          className: 'panel-header',
          children: [
            el('h3', { className: 'panel-title', text: 'Unified Line Diff' }),
            el('span', {
              className: 'panel-meta',
              text: `+${report.lineDiff.addedCount} / -${report.lineDiff.removedCount}`,
            }),
          ],
        }),
        diffPanelBody,
      ],
    }),
  );

  const limitationsWrap = el('div');
  renderLimitations(limitationsWrap, report.limitations);
  container.appendChild(limitationsWrap);
}

export function renderAdvisoryResult(
  container: HTMLElement,
  result: AdvisoryResult,
  onJumpToLine: (line: number) => void,
): void {
  clearChildren(container);

  container.appendChild(
    el('div', {
      className: 'status-banner is-info',
      attrs: { role: 'status', 'aria-live': 'polite' },
      children: [el('span', { text: result.disclaimer })],
    }),
  );

  container.appendChild(
    el('div', {
      className: 'panel-meta',
      text: `Provider: ${result.provider} · Model: ${result.model} · Generated: ${result.generatedAt}`,
    }),
  );

  container.appendChild(el('h4', { className: 'section-heading', text: 'Summary (untrusted model output)' }));
  container.appendChild(el('p', { className: 'obs-note', text: result.summary }));

  container.appendChild(
    el('h4', {
      className: 'section-heading',
      text: `Observations (${result.observations.length})`,
    }),
  );

  if (result.observations.length === 0) {
    container.appendChild(el('p', { className: 'panel-meta', text: 'No observations returned.' }));
  } else {
    const list = el('ul', {
      className: 'obs-list',
      children: result.observations.map((obs) => {
        const lineBtn =
          obs.evidenceLine !== null
            ? el('button', {
                className: 'link-btn',
                text: `Line ${obs.evidenceLine}`,
                attrs: { type: 'button' },
              })
            : null;
        if (lineBtn && obs.evidenceLine !== null) {
          const line = obs.evidenceLine;
          lineBtn.addEventListener('click', () => onJumpToLine(line));
        }

        return el('li', {
          className: 'obs-item',
          children: [
            el('div', {
              className: 'obs-head',
              children: [
                el('span', { className: 'badge badge-neutral', text: obs.category }),
                lineBtn,
              ],
            }),
            el('p', { className: 'obs-note', text: obs.note }),
          ],
        });
      }),
    });
    container.appendChild(list);
  }

  if (result.followUpChecks.length > 0) {
    container.appendChild(
      el('h4', {
        className: 'section-heading',
        text: 'Suggested Follow-Up Checks',
      }),
    );
    container.appendChild(
      el('ul', {
        className: 'plain-list',
        children: result.followUpChecks.map((check) => el('li', { text: check })),
      }),
    );
  }
}
