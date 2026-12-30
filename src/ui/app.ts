import { FIXTURES, getFixtureById } from '../../fixtures/manifest';
import { AdvisoryError, requestAdvisoryAnalysis } from '../core/advisory';
import { analyzeCode } from '../core/analyzer';
import {
  APP_NAME,
  MAX_CODE_CHARACTERS,
  OPENROUTER_ENDPOINT,
  OPENROUTER_MODEL,
  OPENROUTER_TIMEOUT_MS,
  SUPPORTED_LANGUAGES,
} from '../core/constants';
import { compareCode } from '../core/diff';
import { purgeLegacyLocalStorage } from '../core/privacyMigration';
import {
  buildExportFilename,
  serializeComparisonJson,
  serializeReportJson,
  serializeReportMarkdown,
} from '../core/report';
import { normalizeLineEndings } from '../core/validator';
import type {
  AdvisoryResult,
  ComparisonReport,
  Finding,
  InspectionReport,
  SupportedLanguage,
} from '../types/analysis';
import { createCodeViewer } from './codeViewer';
import { clearChildren, el, triggerFileDownload } from './dom';
import {
  renderAdvisoryResult,
  renderComparisonResults,
  renderInspectionPanel,
  type FindingFilter,
} from './renderers';
import { initTabs } from './tabs';

interface WorkbenchState {
  language: SupportedLanguage;
  lastReport: InspectionReport | null;
  lastInspectedSource: string;
  lastComparison: ComparisonReport | null;
  lastAdvisory: AdvisoryResult | null;
  activeFilter: FindingFilter;
  selectedFindingId: string | null;
  /** Held strictly in memory — never written to localStorage, sessionStorage, or cookies. */
  inMemoryApiKey: string;
  advisoryBusy: boolean;
}

function buildLanguageSelect(id: string, initial: SupportedLanguage): HTMLSelectElement {
  const select = el('select', {
    id,
    attrs: { 'aria-label': 'Language' },
    children: SUPPORTED_LANGUAGES.map((lang) =>
      el('option', {
        text: lang.label,
        attrs: {
          value: lang.value,
          selected: lang.value === initial,
        },
      }),
    ),
  });
  return select;
}

function updateCounter(
  counterEl: HTMLElement,
  value: string,
): void {
  const normalized = normalizeLineEndings(value);
  const chars = normalized.length;
  const lines = chars === 0 ? 0 : normalized.split('\n').length;
  counterEl.textContent = `${chars.toLocaleString()} / ${MAX_CODE_CHARACTERS.toLocaleString()} chars · ${lines} lines`;
  counterEl.classList.toggle('is-over-limit', chars > MAX_CODE_CHARACTERS);
}

export function mountWorkbench(root: HTMLElement): void {
  // Explicitly drop legacy v1 localStorage entries before rendering UI state.
  purgeLegacyLocalStorage();

  clearChildren(root);

  const state: WorkbenchState = {
    language: 'typescript',
    lastReport: null,
    lastInspectedSource: '',
    lastComparison: null,
    lastAdvisory: null,
    activeFilter: 'all',
    selectedFindingId: null,
    inMemoryApiKey: '',
    advisoryBusy: false,
  };

  // Skip link for keyboard navigation
  root.appendChild(
    el('a', {
      className: 'skip-link',
      text: 'Skip to workbench',
      attrs: { href: '#workbench-main' },
    }),
  );

  const shell = el('div', { className: 'app-shell' });

  // ── Header
  const header = el('header', {
    className: 'topbar',
    children: [
      el('div', {
        className: 'brand',
        children: [
          el('span', { className: 'brand-mark', text: 'CV', attrs: { 'aria-hidden': 'true' } }),
          el('div', {
            className: 'brand-copy',
            children: [
              el('h1', { className: 'brand-title', text: APP_NAME }),
              el('p', {
                className: 'brand-subtitle',
                text: 'Local-first JavaScript & TypeScript static inspection workbench',
              }),
            ],
          }),
        ],
      }),
      el('div', {
        className: 'status-pills',
        children: [
          el('span', { className: 'pill pill-local', text: 'Local analysis · Offline-ready' }),
          el('span', { className: 'pill', text: 'JS / TS only' }),
          el('span', { className: 'pill', text: 'No persistent API keys' }),
        ],
      }),
    ],
  });
  shell.appendChild(header);

  // ── Tab Navigation
  const inspectTabBtn = el('button', {
    id: 'tab-btn-inspect',
    className: 'tab-btn',
    text: 'Inspect',
    attrs: { 'data-tab-id': 'inspect' },
  });
  const compareTabBtn = el('button', {
    id: 'tab-btn-compare',
    className: 'tab-btn',
    text: 'Compare',
    attrs: { 'data-tab-id': 'compare' },
  });
  const advisoryTabBtn = el('button', {
    id: 'tab-btn-advisory',
    className: 'tab-btn',
    text: 'AI Advisory (Optional)',
    attrs: { 'data-tab-id': 'advisory' },
  });

  const tabBar = el('div', {
    className: 'tab-bar',
    attrs: { 'aria-label': 'Workbench sections' },
    children: [inspectTabBtn, compareTabBtn, advisoryTabBtn],
  });
  shell.appendChild(tabBar);

  // ── Main Container
  const main = el('main', {
    id: 'workbench-main',
    className: 'workbench-main',
    attrs: { tabindex: '-1' },
  });

  // Live feedback region for export/copy/status updates
  const liveAnnouncer = el('div', {
    id: 'live-announcer',
    className: 'sr-only',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });
  main.appendChild(liveAnnouncer);

  function announce(message: string): void {
    liveAnnouncer.textContent = '';
    setTimeout(() => {
      liveAnnouncer.textContent = message;
    }, 15);
  }

  // ═══════════════════════════════════════════════════════
  // TAB 1: INSPECT
  // ═══════════════════════════════════════════════════════

  const inspectPanel = el('section', { id: 'panel-inspect', className: 'tabpanel' });

  const langSelect = buildLanguageSelect('inspect-language', state.language);
  const fixtureSelect = el('select', {
    id: 'inspect-fixture',
    attrs: { 'aria-label': 'Load sample fixture' },
    children: [
      el('option', { text: 'Select a sample fixture…', attrs: { value: '' } }),
      ...FIXTURES.filter((f) => f.kind !== 'compare').map((f) =>
        el('option', {
          text: f.label,
          attrs: { value: f.id },
        }),
      ),
    ],
  });

  const loadFixtureBtn = el('button', {
    id: 'load-fixture-btn',
    className: 'btn',
    text: 'Load',
    attrs: { type: 'button' },
  });

  const fileInput = el('input', {
    id: 'open-file-input',
    attrs: {
      type: 'file',
      accept: '.js,.jsx,.mjs,.cjs,.ts,.tsx,.txt',
      'aria-label': 'Open local source file',
    },
  });

  const fileLabelBtn = el('label', {
    className: 'btn btn-file',
    text: 'Open file',
    attrs: { for: 'open-file-input' },
    children: [fileInput],
  });

  const clearBtn = el('button', {
    id: 'clear-code-btn',
    className: 'btn',
    text: 'Clear',
    attrs: { type: 'button' },
  });

  const inspectBtn = el('button', {
    id: 'run-inspect-btn',
    className: 'btn btn-primary',
    text: 'Run inspection',
    attrs: { type: 'button' },
  });

  inspectPanel.appendChild(
    el('div', {
      className: 'toolbar',
      children: [
        el('div', {
          className: 'toolbar-group',
          children: [
            el('div', {
              className: 'field',
              children: [
                el('label', { className: 'field-label', text: 'Language', attrs: { for: 'inspect-language' } }),
                langSelect,
              ],
            }),
            el('div', {
              className: 'field',
              children: [
                el('label', { className: 'field-label', text: 'Sample fixture', attrs: { for: 'inspect-fixture' } }),
                fixtureSelect,
              ],
            }),
            loadFixtureBtn,
          ],
        }),
        el('div', {
          className: 'toolbar-group',
          children: [fileLabelBtn, clearBtn, inspectBtn],
        }),
      ],
    }),
  );

  const codeCounter = el('span', { id: 'code-counter', className: 'panel-meta', text: '0 / 50,000 chars · 0 lines' });
  const codeTextarea = el('textarea', {
    id: 'code-input',
    className: 'editor-textarea',
    attrs: {
      spellcheck: 'false',
      placeholder: 'Paste JavaScript or TypeScript code here, or load a sample fixture above…',
      'aria-label': 'Source code input',
    },
  });

  const viewerContainer = el('div', { id: 'code-viewer', className: 'code-viewer' });
  const codeViewer = createCodeViewer(viewerContainer);
  codeViewer.clear();

  const viewerCountMeta = el('span', { id: 'viewer-meta', className: 'panel-meta', text: 'No inspection run yet' });

  const leftPane = el('div', {
    children: [
      el('section', {
        className: 'panel',
        children: [
          el('div', {
            className: 'panel-header',
            children: [
              el('label', { className: 'panel-title', text: 'Source Editor', attrs: { for: 'code-input' } }),
              codeCounter,
            ],
          }),
          codeTextarea,
          el('div', {
            className: 'editor-footer',
            children: [
              el('span', { text: 'Processed locally in your browser. Submitted code is never executed or stored.' }),
              el('span', { text: 'Shortcut: Ctrl+Enter / Cmd+Enter to inspect' }),
            ],
          }),
        ],
      }),
      el('section', {
        className: 'panel code-viewer-wrap',
        children: [
          el('div', {
            className: 'panel-header',
            children: [
              el('h2', { className: 'panel-title', text: 'Annotated Source Preview' }),
              viewerCountMeta,
            ],
          }),
          viewerContainer,
        ],
      }),
    ],
  });

  const exportJsonBtn = el('button', {
    id: 'export-json-btn',
    className: 'btn btn-sm',
    text: 'Export JSON',
    attrs: { type: 'button', disabled: true },
  });
  const exportMdBtn = el('button', {
    id: 'export-md-btn',
    className: 'btn btn-sm',
    text: 'Export Markdown',
    attrs: { type: 'button', disabled: true },
  });
  const copySummaryBtn = el('button', {
    id: 'copy-summary-btn',
    className: 'btn btn-sm',
    text: 'Copy summary',
    attrs: { type: 'button', disabled: true },
  });
  const exportFeedback = el('span', {
    id: 'export-feedback',
    className: 'panel-meta export-feedback',
  });

  const resultsBody = el('div', {
    id: 'inspection-results',
    className: 'panel-body',
  });

  function renderInitialInspectionEmpty(): void {
    clearChildren(resultsBody);
    resultsBody.appendChild(
      el('div', {
        className: 'empty-state',
        children: [
          el('h3', { text: 'Ready to inspect' }),
          el('p', {
            text: 'Paste JavaScript or TypeScript code or select a synthetic fixture, then click "Run inspection". Works offline with zero API keys.',
          }),
        ],
      }),
    );
  }
  renderInitialInspectionEmpty();

  const rightPane = el('section', {
    className: 'panel',
    children: [
      el('div', {
        className: 'panel-header',
        children: [
          el('h2', { className: 'panel-title', text: 'Inspection Report' }),
          el('div', {
            className: 'export-bar',
            children: [exportJsonBtn, exportMdBtn, copySummaryBtn],
          }),
          exportFeedback,
        ],
      }),
      resultsBody,
    ],
  });

  inspectPanel.appendChild(
    el('div', {
      className: 'split-grid',
      children: [leftPane, rightPane],
    }),
  );

  // ═══════════════════════════════════════════════════════
  // TAB 2: COMPARE
  // ═══════════════════════════════════════════════════════

  const comparePanel = el('section', { id: 'panel-compare', className: 'tabpanel', attrs: { hidden: true } });
  const compareLangSelect = buildLanguageSelect('compare-language', 'javascript');
  const loadCompareFixtureBtn = el('button', {
    id: 'load-compare-fixture-btn',
    className: 'btn',
    text: 'Load before/after sample',
    attrs: { type: 'button' },
  });
  const runCompareBtn = el('button', {
    id: 'run-compare-btn',
    className: 'btn btn-primary',
    text: 'Compare snippets',
    attrs: { type: 'button' },
  });
  const exportCompareBtn = el('button', {
    id: 'export-compare-btn',
    className: 'btn',
    text: 'Export comparison JSON',
    attrs: { type: 'button', disabled: true },
  });

  const beforeCounter = el('span', { className: 'panel-meta', text: '0 / 50,000 chars · 0 lines' });
  const afterCounter = el('span', { className: 'panel-meta', text: '0 / 50,000 chars · 0 lines' });

  const compareBeforeArea = el('textarea', {
    id: 'compare-before',
    className: 'editor-textarea',
    attrs: {
      spellcheck: 'false',
      placeholder: 'Paste original (before) JS/TS code…',
      'aria-label': 'Original code before changes',
    },
  });
  const compareAfterArea = el('textarea', {
    id: 'compare-after',
    className: 'editor-textarea',
    attrs: {
      spellcheck: 'false',
      placeholder: 'Paste revised (after) JS/TS code…',
      'aria-label': 'Revised code after changes',
    },
  });

  const compareResults = el('div', { id: 'compare-results' });
  compareResults.appendChild(
    el('div', {
      className: 'empty-state',
      children: [
        el('h3', { text: 'Compare original and revised code' }),
        el('p', {
          text: 'Inspect line-level edits alongside resolved, added, and persisted deterministic static-analysis findings.',
        }),
      ],
    }),
  );

  comparePanel.appendChild(
    el('div', {
      className: 'toolbar',
      children: [
        el('div', {
          className: 'toolbar-group',
          children: [
            el('div', {
              className: 'field',
              children: [
                el('label', { className: 'field-label', text: 'Language', attrs: { for: 'compare-language' } }),
                compareLangSelect,
              ],
            }),
            loadCompareFixtureBtn,
          ],
        }),
        el('div', {
          className: 'toolbar-group',
          children: [exportCompareBtn, runCompareBtn],
        }),
      ],
    }),
  );

  comparePanel.appendChild(
    el('div', {
      className: 'compare-editors',
      children: [
        el('section', {
          className: 'panel',
          children: [
            el('div', {
              className: 'panel-header',
              children: [
                el('label', { className: 'panel-title', text: 'Original (Before)', attrs: { for: 'compare-before' } }),
                beforeCounter,
              ],
            }),
            compareBeforeArea,
          ],
        }),
        el('section', {
          className: 'panel',
          children: [
            el('div', {
              className: 'panel-header',
              children: [
                el('label', { className: 'panel-title', text: 'Revised (After)', attrs: { for: 'compare-after' } }),
                afterCounter,
              ],
            }),
            compareAfterArea,
          ],
        }),
      ],
    }),
  );
  comparePanel.appendChild(compareResults);

  // ═══════════════════════════════════════════════════════
  // TAB 3: OPTIONAL AI ADVISORY
  // ═══════════════════════════════════════════════════════

  const advisoryPanel = el('section', { id: 'panel-advisory', className: 'tabpanel', attrs: { hidden: true } });

  const apiKeyInput = el('input', {
    id: 'advisory-api-key',
    attrs: {
      type: 'password',
      placeholder: 'sk-or-v1-… (held in memory only)',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'OpenRouter API key',
    },
  });

  const clearKeyBtn = el('button', {
    id: 'clear-key-btn',
    className: 'btn btn-sm',
    text: 'Clear key',
    attrs: { type: 'button' },
  });

  const consentCheckbox = el('input', {
    id: 'advisory-consent',
    attrs: { type: 'checkbox' },
  });

  const requestAdvisoryBtn = el('button', {
    id: 'request-advisory-btn',
    className: 'btn btn-primary',
    text: 'Request advisory analysis',
    attrs: { type: 'button', disabled: true },
  });

  const advisorySpinner = el('span', {
    id: 'advisory-spinner',
    className: 'spinner',
    attrs: { hidden: true, 'aria-hidden': 'true' },
  });

  const advisoryStatus = el('span', {
    id: 'advisory-status',
    className: 'panel-meta',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });

  const advisoryAlert = el('div', {
    id: 'advisory-alert',
    className: 'status-banner is-error',
    attrs: { role: 'alert', hidden: true },
  });

  const advisoryResultsBody = el('div', {
    id: 'advisory-results',
    className: 'panel-body',
  });
  advisoryResultsBody.appendChild(
    el('div', {
      className: 'empty-state',
      children: [
        el('h3', { text: 'Optional advisory not requested' }),
        el('p', {
          text: 'CodeVault AI works completely offline using the Inspect and Compare tabs. Use this panel only if you explicitly choose to send the current snippet to OpenRouter.',
        }),
      ],
    }),
  );

  const advisoryConfigPane = el('section', {
    className: 'panel',
    children: [
      el('div', {
        className: 'panel-header',
        children: [
          el('h2', { className: 'panel-title', text: 'External Data Flow & Consent' }),
          el('span', { className: 'badge badge-neutral', text: OPENROUTER_MODEL }),
        ],
      }),
      el('div', {
        className: 'panel-body',
        children: [
          el('p', {
            className: 'finding-desc',
            text: 'When you explicitly submit a request here, the snippet currently in the Inspect editor is sent directly from your browser to OpenRouter:',
          }),
          el('ul', {
            className: 'notice-list',
            children: [
              el('li', { text: `Fixed endpoint: ${OPENROUTER_ENDPOINT}` }),
              el('li', { text: `Single supported model: ${OPENROUTER_MODEL}` }),
              el('li', {
                text: `Request timeout: ${Math.round(OPENROUTER_TIMEOUT_MS / 1000)}s with strict response schema and size validation`,
              }),
              el('li', {
                text: 'API key storage: in-memory variable only. Never persisted to localStorage, sessionStorage, or cookies.',
              }),
              el('li', {
                text: 'Untrusted output: model responses are rendered strictly as plain text with zero HTML execution or code evaluation.',
              }),
            ],
          }),
          el('div', {
            className: 'field',
            children: [
              el('label', {
                className: 'field-label',
                text: 'OpenRouter API key (optional, memory only)',
                attrs: { for: 'advisory-api-key' },
              }),
              el('div', {
                className: 'key-input-row',
                children: [apiKeyInput, clearKeyBtn],
              }),
            ],
          }),
          el('label', {
            className: 'consent-row',
            attrs: { for: 'advisory-consent' },
            children: [
              consentCheckbox,
              el('span', {
                text: 'I consent to transmitting the code currently in the Inspect editor to OpenRouter for optional advisory analysis.',
              }),
            ],
          }),
          el('div', {
            className: 'advisory-actions',
            children: [requestAdvisoryBtn, advisorySpinner, advisoryStatus],
          }),
        ],
      }),
    ],
  });

  const advisoryOutputPane = el('section', {
    className: 'panel',
    children: [
      el('div', {
        className: 'panel-header',
        children: [
          el('h2', { className: 'panel-title', text: 'Advisory Output' }),
          el('span', { className: 'panel-meta', text: 'Untrusted external text' }),
        ],
      }),
      el('div', {
        className: 'panel-body',
        children: [advisoryAlert],
      }),
      advisoryResultsBody,
    ],
  });

  // Avoid extra empty padding when alert is hidden
  const alertWrapper = advisoryOutputPane.children[1] as HTMLElement;
  alertWrapper.hidden = true;

  advisoryPanel.appendChild(
    el('div', {
      className: 'advisory-layout',
      children: [advisoryConfigPane, advisoryOutputPane],
    }),
  );

  main.appendChild(inspectPanel);
  main.appendChild(comparePanel);
  main.appendChild(advisoryPanel);
  shell.appendChild(main);

  // ── Footer
  shell.appendChild(
    el('footer', {
      className: 'app-footer',
      children: [
        el('span', {
          text: 'Static inspection does not prove correctness, security, or runtime performance. Built with local AST parsing.',
        }),
        el('span', {
          children: [
            el('a', {
              text: 'CodeVault AI on GitHub',
              attrs: {
                href: 'https://github.com/theprashantdev/codevault-ai',
                target: '_blank',
                rel: 'noopener noreferrer',
              },
            }),
            ' · MIT License',
          ],
        }),
      ],
    }),
  );

  root.appendChild(shell);

  // ── Wire Tabs
  const panels = new Map<string, HTMLElement>([
    ['inspect', inspectPanel],
    ['compare', comparePanel],
    ['advisory', advisoryPanel],
  ]);

  const tabs = initTabs(
    tabBar,
    [inspectTabBtn, compareTabBtn, advisoryTabBtn],
    panels,
    'inspect',
  );

  // ── Helpers
  function updateExportButtons(): void {
    const enabled = state.lastReport !== null;
    exportJsonBtn.disabled = !enabled;
    exportMdBtn.disabled = !enabled;
    copySummaryBtn.disabled = !enabled;
  }

  function updateAdvisoryButtonState(): void {
    requestAdvisoryBtn.disabled =
      state.advisoryBusy ||
      !consentCheckbox.checked ||
      state.inMemoryApiKey.trim().length === 0;
  }

  function renderCurrentInspection(): void {
    if (!state.lastReport) {
      renderInitialInspectionEmpty();
      codeViewer.clear();
      viewerCountMeta.textContent = 'No inspection run yet';
      return;
    }

    const report = state.lastReport;
    viewerCountMeta.textContent =
      report.status === 'invalid-input'
        ? 'Input rejected'
        : report.findingsTruncation.truncated
          ? `${report.findingsTruncation.reportedCount} of ${report.findingsTruncation.totalDetected} findings linked (truncated)`
          : `${report.summary.totalFindings} finding${report.summary.totalFindings === 1 ? '' : 's'} linked`;

    if (report.status === 'invalid-input') {
      codeViewer.clear();
    } else {
      const selected = report.findings.find((f) => f.id === state.selectedFindingId) ?? null;
      codeViewer.render(state.lastInspectedSource, report.findings, selected?.location.line ?? null);
    }

    renderInspectionPanel(resultsBody, {
      report,
      filter: state.activeFilter,
      selectedFindingId: state.selectedFindingId,
      onFilterChange: (next) => {
        state.activeFilter = next;
        renderCurrentInspection();
      },
      onSelectFinding: (finding: Finding) => {
        state.selectedFindingId = finding.id;
        renderCurrentInspection();
        codeViewer.highlightLine(finding.location.line);
        announce(
          `Jumped to line ${finding.location.line}, column ${finding.location.column}: ${finding.title}`,
        );
      },
    });
  }

  function runInspection(): void {
    exportFeedback.textContent = '';
    const source = codeTextarea.value;
    state.language = langSelect.value as SupportedLanguage;
    state.lastInspectedSource = source;
    state.selectedFindingId = null;
    state.activeFilter = 'all';
    state.lastReport = analyzeCode(source, state.language);
    renderCurrentInspection();
    updateExportButtons();

    const r = state.lastReport;
    if (r.status === 'invalid-input') {
      announce(`Inspection rejected: ${r.validationError?.message ?? 'invalid input'}`);
    } else if (r.findingsTruncation.truncated) {
      announce(
        `Inspection complete: showing ${r.findingsTruncation.reportedCount} of ${r.findingsTruncation.totalDetected} detected findings (${r.findingsTruncation.omittedCount} omitted due to display limit).`,
      );
    } else {
      announce(
        `Inspection complete: ${r.summary.syntaxErrors} syntax errors and ${r.summary.advisoryFindings} advisory findings.`,
      );
    }
  }

  function runComparison(): void {
    const lang = compareLangSelect.value as SupportedLanguage;
    const before = compareBeforeArea.value;
    const after = compareAfterArea.value;
    const report = compareCode(before, after, lang);
    state.lastComparison = report;
    renderComparisonResults(compareResults, report);
    exportCompareBtn.disabled = false;
    announce(
      `Comparison complete: ${report.findingDelta.resolved.length} resolved, ${report.findingDelta.added.length} added, ${report.findingDelta.persisted.length} persisted.`,
    );
  }

  function setAdvisoryAlert(message: string | null): void {
    if (!message) {
      alertWrapper.hidden = true;
      advisoryAlert.hidden = true;
      advisoryAlert.textContent = '';
      return;
    }
    alertWrapper.hidden = false;
    advisoryAlert.hidden = false;
    advisoryAlert.textContent = message;
  }

  // ── Event Listeners
  langSelect.addEventListener('change', () => {
    state.language = langSelect.value as SupportedLanguage;
  });

  codeTextarea.addEventListener('input', () => {
    updateCounter(codeCounter, codeTextarea.value);
  });

  codeTextarea.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      runInspection();
    }
  });

  loadFixtureBtn.addEventListener('click', () => {
    const selectedId = fixtureSelect.value;
    const fixture = getFixtureById(selectedId);
    if (!fixture) {
      announce('Select a sample fixture first.');
      return;
    }
    langSelect.value = fixture.language;
    state.language = fixture.language;
    codeTextarea.value = fixture.code;
    updateCounter(codeCounter, codeTextarea.value);
    runInspection();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > MAX_CODE_CHARACTERS * 2) {
      state.lastReport = analyzeCode('x'.repeat(MAX_CODE_CHARACTERS + 1), state.language);
      renderCurrentInspection();
      updateExportButtons();
      fileInput.value = '';
      return;
    }
    try {
      const text = await file.text();
      if (/\.(ts|tsx)$/i.test(file.name)) {
        langSelect.value = 'typescript';
        state.language = 'typescript';
      } else if (/\.(js|jsx|mjs|cjs)$/i.test(file.name)) {
        langSelect.value = 'javascript';
        state.language = 'javascript';
      }
      codeTextarea.value = text;
      updateCounter(codeCounter, text);
      runInspection();
    } catch {
      announce('Unable to read the selected local file.');
    } finally {
      fileInput.value = '';
    }
  });

  clearBtn.addEventListener('click', () => {
    codeTextarea.value = '';
    fixtureSelect.value = '';
    state.lastReport = null;
    state.lastInspectedSource = '';
    state.selectedFindingId = null;
    state.activeFilter = 'all';
    state.lastAdvisory = null;
    exportFeedback.textContent = '';
    updateCounter(codeCounter, '');
    renderCurrentInspection();
    updateExportButtons();
    announce('Editor cleared.');
  });

  inspectBtn.addEventListener('click', runInspection);

  exportJsonBtn.addEventListener('click', () => {
    if (!state.lastReport) return;
    const content = serializeReportJson(state.lastReport, state.lastAdvisory);
    const filename = buildExportFilename('codevault-inspection', 'json', state.lastReport.generatedAt);
    triggerFileDownload(filename, content, 'application/json;charset=utf-8');
    exportFeedback.textContent = `Downloaded ${filename}`;
    announce(`Exported ${filename}`);
  });

  exportMdBtn.addEventListener('click', () => {
    if (!state.lastReport) return;
    const content = serializeReportMarkdown(state.lastReport, state.lastAdvisory);
    const filename = buildExportFilename('codevault-inspection', 'md', state.lastReport.generatedAt);
    triggerFileDownload(filename, content, 'text/markdown;charset=utf-8');
    exportFeedback.textContent = `Downloaded ${filename}`;
    announce(`Exported ${filename}`);
  });

  copySummaryBtn.addEventListener('click', async () => {
    if (!state.lastReport) return;
    const md = serializeReportMarkdown(state.lastReport, state.lastAdvisory);
    try {
      await navigator.clipboard.writeText(md);
      exportFeedback.textContent = 'Copied summary';
      announce('Inspection summary copied to clipboard.');
    } catch {
      exportFeedback.textContent = 'Clipboard unavailable — use Export Markdown.';
      announce('Clipboard permission unavailable. Use Export Markdown instead.');
    }
  });

  // Compare events
  compareBeforeArea.addEventListener('input', () => {
    updateCounter(beforeCounter, compareBeforeArea.value);
  });
  compareAfterArea.addEventListener('input', () => {
    updateCounter(afterCounter, compareAfterArea.value);
  });

  loadCompareFixtureBtn.addEventListener('click', () => {
    const pair = getFixtureById('compare-pair-js');
    if (!pair || !pair.compareAfterCode) return;
    compareLangSelect.value = pair.language;
    compareBeforeArea.value = pair.code;
    compareAfterArea.value = pair.compareAfterCode;
    updateCounter(beforeCounter, pair.code);
    updateCounter(afterCounter, pair.compareAfterCode);
    runComparison();
  });

  runCompareBtn.addEventListener('click', runComparison);

  exportCompareBtn.addEventListener('click', () => {
    if (!state.lastComparison) return;
    const content = serializeComparisonJson(state.lastComparison);
    const filename = buildExportFilename('codevault-comparison', 'json', state.lastComparison.generatedAt);
    triggerFileDownload(filename, content, 'application/json;charset=utf-8');
    announce(`Exported ${filename}`);
  });

  // Advisory events (in-memory key only!)
  apiKeyInput.addEventListener('input', () => {
    state.inMemoryApiKey = apiKeyInput.value;
    updateAdvisoryButtonState();
  });

  clearKeyBtn.addEventListener('click', () => {
    state.inMemoryApiKey = '';
    apiKeyInput.value = '';
    consentCheckbox.checked = false;
    setAdvisoryAlert(null);
    updateAdvisoryButtonState();
    announce('In-memory API key cleared.');
  });

  consentCheckbox.addEventListener('change', () => {
    updateAdvisoryButtonState();
  });

  requestAdvisoryBtn.addEventListener('click', async () => {
    setAdvisoryAlert(null);
    state.advisoryBusy = true;
    advisorySpinner.hidden = false;
    advisoryStatus.textContent = 'Sending request to OpenRouter…';
    updateAdvisoryButtonState();

    try {
      const result = await requestAdvisoryAnalysis({
        code: codeTextarea.value,
        language: langSelect.value as SupportedLanguage,
        apiKey: state.inMemoryApiKey,
        consentGranted: consentCheckbox.checked,
      });
      state.lastAdvisory = result;
      advisoryStatus.textContent = 'Advisory received (untrusted external output).';
      renderAdvisoryResult(advisoryResultsBody, result, (line) => {
        if (!state.lastReport) {
          runInspection();
        }
        tabs.selectTab('inspect', false);
        codeViewer.highlightLine(line);
        announce(`Jumped to line ${line} in Inspect view.`);
      });
    } catch (err: unknown) {
      const message =
        err instanceof AdvisoryError
          ? err.message
          : 'Unable to complete advisory request.';
      setAdvisoryAlert(message);
      advisoryStatus.textContent = 'Request failed.';
      announce(`Advisory request failed: ${message}`);
    } finally {
      state.advisoryBusy = false;
      advisorySpinner.hidden = true;
      updateAdvisoryButtonState();
    }
  });
}
