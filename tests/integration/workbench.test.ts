import { JSDOM } from 'jsdom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

async function setupWorkbench(): Promise<{
  window: Window & typeof globalThis;
  document: Document;
}> {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'http://127.0.0.1:4173',
  });
  const win = dom.window as unknown as Window & typeof globalThis;

  vi.stubGlobal('window', win);
  vi.stubGlobal('document', win.document);
  vi.stubGlobal('navigator', win.navigator);
  vi.stubGlobal('localStorage', win.localStorage);
  vi.stubGlobal('sessionStorage', win.sessionStorage);
  vi.stubGlobal('HTMLElement', win.HTMLElement);
  vi.stubGlobal('HTMLButtonElement', win.HTMLButtonElement);
  vi.stubGlobal('HTMLSelectElement', win.HTMLSelectElement);
  vi.stubGlobal('HTMLTextAreaElement', win.HTMLTextAreaElement);
  vi.stubGlobal('HTMLInputElement', win.HTMLInputElement);
  vi.stubGlobal('Node', win.Node);

  const { mountWorkbench } = await import('../../src/ui/app');
  const root = win.document.getElementById('app');
  if (!root) throw new Error('missing #app');
  mountWorkbench(root);

  return { window: win, document: win.document };
}

describe('workbench integration (jsdom)', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('supports accessible tab navigation with ArrowRight, ArrowLeft, Home, and End', async () => {
    const { window, document } = await setupWorkbench();
    const inspectBtn = document.getElementById('tab-btn-inspect') as HTMLButtonElement;
    const compareBtn = document.getElementById('tab-btn-compare') as HTMLButtonElement;
    const advisoryBtn = document.getElementById('tab-btn-advisory') as HTMLButtonElement;

    inspectBtn.focus();
    inspectBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(compareBtn.getAttribute('aria-selected')).toBe('true');
    expect(document.getElementById('panel-compare')?.hidden).toBe(false);
    expect(document.getElementById('panel-inspect')?.hidden).toBe(true);

    compareBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(advisoryBtn.getAttribute('aria-selected')).toBe('true');

    advisoryBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(inspectBtn.getAttribute('aria-selected')).toBe('true');

    inspectBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(advisoryBtn.getAttribute('aria-selected')).toBe('true');
  });

  it('loads hostile HTML fixture, renders findings inertly, links lines, and never writes storage', async () => {
    const { window, document } = await setupWorkbench();
    const fixtureSelect = document.getElementById('inspect-fixture') as HTMLSelectElement;
    const loadBtn = document.getElementById('load-fixture-btn') as HTMLButtonElement;

    fixtureSelect.value = 'hostile-html';
    loadBtn.click();

    const viewer = document.getElementById('code-viewer');
    const results = document.getElementById('inspection-results');
    expect(viewer?.querySelectorAll('script, img, svg').length).toBe(0);
    expect(results?.querySelectorAll('script, img, svg').length).toBe(0);
    expect(viewer?.textContent).toContain('<img src="x" onerror="window.__xssTriggered = true">');

    const findingCard = results?.querySelector('.finding-card') as HTMLButtonElement | null;
    expect(findingCard).not.toBeNull();
    findingCard?.click();
    expect(viewer?.querySelectorAll('.code-line.is-active').length).toBe(1);

    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('loads before/after fixture pair and displays resolved/added findings', async () => {
    const { document } = await setupWorkbench();
    (document.getElementById('tab-btn-compare') as HTMLButtonElement).click();
    (document.getElementById('load-compare-fixture-btn') as HTMLButtonElement).click();

    const compareResults = document.getElementById('compare-results');
    expect(compareResults?.textContent).toContain('Resolved in After');
    expect(compareResults?.textContent).toContain('Added in After');
    expect(compareResults?.textContent).toContain('Unified Line Diff');
  });

  it('keeps API key strictly in memory and gates requests behind explicit consent', async () => {
    const { window, document } = await setupWorkbench();
    (document.getElementById('tab-btn-advisory') as HTMLButtonElement).click();

    const keyInput = document.getElementById('advisory-api-key') as HTMLInputElement;
    const consentBox = document.getElementById('advisory-consent') as HTMLInputElement;
    const requestBtn = document.getElementById('request-advisory-btn') as HTMLButtonElement;

    expect(requestBtn.disabled).toBe(true);

    keyInput.value = 'sk-or-v1-synthetic-memory-only-test';
    keyInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(requestBtn.disabled).toBe(true);

    consentBox.checked = true;
    consentBox.dispatchEvent(new window.Event('change', { bubbles: true }));
    expect(requestBtn.disabled).toBe(false);

    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    (document.getElementById('clear-key-btn') as HTMLButtonElement).click();
    expect(keyInput.value).toBe('');
    expect(consentBox.checked).toBe(false);
    expect(requestBtn.disabled).toBe(true);
  });

  it('renders a visible truncation alert banner and formats inline code safely when >200 findings are detected', async () => {
    const { document } = await setupWorkbench();
    const textarea = document.getElementById('code-input') as HTMLTextAreaElement;
    const langSelect = document.getElementById('inspect-language') as HTMLSelectElement;
    const inspectBtn = document.getElementById('run-inspect-btn') as HTMLButtonElement;

    langSelect.value = 'javascript';
    textarea.value = Array.from({ length: 212 }, () => 'debugger;').join('\n');
    inspectBtn.click();

    const banner = document.querySelector('[data-testid="findings-truncation-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('showing 200 of 212 detected findings (12 omitted');
    expect(document.getElementById('viewer-meta')?.textContent).toContain('200 of 212 findings linked (truncated)');

    const firstDesc = document.querySelector('.finding-desc');
    expect(firstDesc?.querySelector('code.inline-code')?.textContent).toBe('debugger');
    expect(firstDesc?.textContent).not.toContain('`');
  });
});
