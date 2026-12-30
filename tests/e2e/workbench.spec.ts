import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = resolve(process.cwd(), 'screenshots');
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe('CodeVault AI workbench E2E', () => {
  test('offline mode blocks unexpected external requests and supports full local inspection', async ({
    page,
  }, testInfo) => {
    const externalRequests: string[] = [];
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (url.startsWith('http://127.0.0.1:4173') || url.startsWith('data:') || url.startsWith('blob:')) {
        await route.continue();
      } else {
        externalRequests.push(url);
        await route.abort();
      }
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'CodeVault AI' })).toBeVisible();
    await expect(page.getByText('Ready to inspect')).toBeVisible();

    // Load static-findings fixture and run real analyzer
    await page.locator('#inspect-fixture').selectOption('static-findings-js');
    await page.locator('#load-fixture-btn').click();

    await expect(page.locator('#inspection-results')).toContainText('deterministic advisory finding');
    await expect(page.locator('.finding-card').first()).toBeVisible();

    // Verify backticks are rendered as <code> elements rather than raw markdown characters
    await expect(page.locator('.finding-desc code.inline-code').first()).toBeVisible();

    // Click first finding to verify source line jump highlight
    await page.locator('.finding-card').first().click();
    await expect(page.locator('.code-line.is-active')).toHaveCount(1);

    // Filter chips work
    await page.getByRole('button', { name: /Warnings \(/ }).click();
    await expect(page.locator('.finding-card').first()).toBeVisible();
    await page.getByRole('button', { name: /All \(/ }).click();

    // Capture clean desktop and mobile screenshots before download feedback
    if (testInfo.project.name === 'desktop-chromium') {
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, 'desktop-inspect.png'),
        fullPage: true,
      });
    } else {
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(hasOverflow).toBe(false);
      const langSelectBox = await page.locator('#inspect-language').boundingBox();
      const fixtureSelectBox = await page.locator('#inspect-fixture').boundingBox();
      expect(langSelectBox?.width ?? 0).toBeGreaterThan(250);
      expect(fixtureSelectBox?.width ?? 0).toBeGreaterThan(250);
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, 'mobile-inspect.png'),
        fullPage: true,
      });
    }

    // Export buttons enabled and trigger download
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#export-json-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^codevault-inspection-.*\.json$/);

    // Verify zero persistent storage
    const storageState = await page.evaluate(() => ({
      local: window.localStorage.length,
      session: window.sessionStorage.length,
      cookie: document.cookie,
    }));
    expect(storageState).toEqual({ local: 0, session: 0, cookie: '' });

    expect(externalRequests).toEqual([]);
  });

  test('keyboard tab navigation and compare workflow work end to end', async ({
    page,
  }, testInfo) => {
    await page.goto('/');

    const inspectTab = page.locator('#tab-btn-inspect');
    await inspectTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#tab-btn-compare')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#panel-compare')).toBeVisible();

    await page.locator('#load-compare-fixture-btn').click();
    await expect(page.locator('#compare-results')).toContainText('Resolved in After');
    await expect(page.locator('#compare-results')).toContainText('Unified Line Diff');

    if (testInfo.project.name === 'desktop-chromium') {
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, 'desktop-compare.png'),
        fullPage: true,
      });
    } else {
      const hasCompareOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(hasCompareOverflow).toBe(false);
    }

    await page.locator('#tab-btn-compare').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#tab-btn-advisory')).toHaveAttribute('aria-selected', 'true');
    if (testInfo.project.name === 'mobile-chromium') {
      const hasAdvisoryOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(hasAdvisoryOverflow).toBe(false);
    }
    await page.keyboard.press('Home');
    await expect(page.locator('#tab-btn-inspect')).toHaveAttribute('aria-selected', 'true');
  });

  test('hostile HTML in user code and mocked provider response remains inert', async ({
    page,
  }, testInfo) => {
    await page.goto('/');
    await page.locator('#inspect-fixture').selectOption('hostile-html');
    await page.locator('#load-fixture-btn').click();

    expect(await page.evaluate(() => (window as unknown as { __xssTriggered?: boolean }).__xssTriggered)).toBeUndefined();
    expect(await page.locator('#code-viewer script, #code-viewer img, #code-viewer svg').count()).toBe(0);
    expect(
      await page.locator('#inspection-results script, #inspection-results img, #inspection-results svg').count(),
    ).toBe(0);

    // Mock OpenRouter response containing hostile markup
    const hostilePayload = '<img src="x" onerror="window.__xssTriggered=true"><script>window.__xssTriggered=true</script>';
    await page.route('https://openrouter.ai/api/v1/chat/completions', async (route) => {
      await new Promise((r) => setTimeout(r, 400));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          model: 'openai/gpt-4o-mini',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: hostilePayload,
                  observations: [
                    {
                      category: 'security-risk',
                      note: hostilePayload,
                      evidenceLine: 8,
                    },
                  ],
                  followUpChecks: [hostilePayload],
                }),
              },
            },
          ],
        }),
      });
    });

    await page.locator('#tab-btn-advisory').click();
    await page.locator('#advisory-api-key').fill('sk-or-v1-synthetic-e2e-placeholder-0000');
    await page.locator('#advisory-consent').check();
    await page.locator('#request-advisory-btn').click();

    // Loading state visible during delayed response
    await expect(page.locator('#advisory-spinner')).toBeVisible();
    await expect(page.locator('#advisory-results')).toContainText('<img src="x"');

    // Hostile payload remained completely inert and nothing persisted
    expect(await page.evaluate(() => (window as unknown as { __xssTriggered?: boolean }).__xssTriggered)).toBeUndefined();
    expect(
      await page.locator('#advisory-results script, #advisory-results img, #advisory-results svg').count(),
    ).toBe(0);
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    expect(await page.evaluate(() => window.sessionStorage.length)).toBe(0);

    if (testInfo.project.name === 'desktop-chromium') {
      await page.screenshot({
        path: resolve(SCREENSHOT_DIR, 'desktop-advisory.png'),
        fullPage: true,
      });
    }
  });

  test('invalid provider response surfaces safe error state', async ({ page }) => {
    await page.goto('/');
    await page.locator('#inspect-fixture').selectOption('valid-control-ts');
    await page.locator('#load-fixture-btn').click();

    await page.route('https://openrouter.ai/api/v1/chat/completions', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ choices: [{ message: { content: 'not valid json' } }] }),
      });
    });

    await page.locator('#tab-btn-advisory').click();
    await page.locator('#advisory-api-key').fill('sk-or-v1-synthetic-e2e-invalid-0000');
    await page.locator('#advisory-consent').check();
    await page.locator('#request-advisory-btn').click();

    await expect(page.locator('#advisory-alert')).toBeVisible();
    await expect(page.locator('#advisory-alert')).toContainText('not valid strict JSON');
    await expect(page.locator('#advisory-alert')).not.toContainText('sk-or-v1-synthetic-e2e-invalid-0000');
  });

  test('syntax-error, unsupported, and oversized fixtures report accurate error states', async ({
    page,
  }) => {
    await page.goto('/');

    await page.locator('#inspect-fixture').selectOption('syntax-error-ts');
    await page.locator('#load-fixture-btn').click();
    await expect(page.locator('#inspection-results')).toContainText('syntax error');

    await page.locator('#inspect-fixture').selectOption('unsupported-python');
    await page.locator('#load-fixture-btn').click();
    await expect(page.locator('#inspection-results')).toContainText('appears to be Python');

    await page.locator('#inspect-fixture').selectOption('oversized-input');
    await page.locator('#load-fixture-btn').click();
    await expect(page.locator('#inspection-results')).toContainText('exceeds the 50,000-character limit');
  });

  test('purges legacy localStorage keys on startup while preserving unrelated entries and staying offline', async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (url.startsWith('http://127.0.0.1:4173') || url.startsWith('data:') || url.startsWith('blob:')) {
        await route.continue();
      } else {
        externalRequests.push(url);
        await route.abort();
      }
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('cv_key_v2', 'sk-or-v1-synthetic-legacy-seed-0000');
      window.localStorage.setItem('cv_hist_v2', JSON.stringify([{ lang: 'JS', preview: 'legacy' }]));
      window.localStorage.setItem('unrelated_pref', 'preserve-this-value');

      const reads: string[] = [];
      const originalGetItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (this: Storage, key: string): string | null {
        if (key === 'cv_key_v2' || key === 'cv_hist_v2') {
          reads.push(key);
        }
        return originalGetItem.call(this, key);
      };
      (window as unknown as { __legacyReads: string[]; __origGetItem: typeof originalGetItem }).__legacyReads = reads;
      (window as unknown as { __origGetItem: typeof originalGetItem }).__origGetItem = originalGetItem;
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'CodeVault AI' })).toBeVisible();

    const remainingStorage = await page.evaluate(() => {
      const win = window as unknown as {
        __legacyReads: string[];
        __origGetItem: (key: string) => string | null;
      };
      return {
        legacyReadsDuringStartup: [...win.__legacyReads],
        legacyKey: win.__origGetItem.call(window.localStorage, 'cv_key_v2'),
        legacyHistory: win.__origGetItem.call(window.localStorage, 'cv_hist_v2'),
        unrelated: win.__origGetItem.call(window.localStorage, 'unrelated_pref'),
        count: window.localStorage.length,
      };
    });
    expect(remainingStorage).toEqual({
      legacyReadsDuringStartup: [],
      legacyKey: null,
      legacyHistory: null,
      unrelated: 'preserve-this-value',
      count: 1,
    });

    await page.locator('#tab-btn-advisory').click();
    await expect(page.locator('#advisory-api-key')).toHaveValue('');
    await expect(page.locator('#request-advisory-btn')).toBeDisabled();
    expect(externalRequests).toEqual([]);
  });

  test('discloses truncation visibly when advisory findings exceed 200', async ({ page }) => {
    await page.goto('/');
    const snippet = Array.from({ length: 212 }, () => 'debugger;').join('\n');
    await page.locator('#inspect-language').selectOption('javascript');
    await page.locator('#code-input').fill(snippet);
    await page.locator('#run-inspect-btn').click();

    await expect(page.locator('[data-testid="findings-truncation-banner"]')).toBeVisible();
    await expect(page.locator('[data-testid="findings-truncation-banner"]')).toContainText(
      'showing 200 of 212 detected findings (12 omitted',
    );
    await expect(page.locator('#viewer-meta')).toContainText('200 of 212 findings linked (truncated)');
  });
});
