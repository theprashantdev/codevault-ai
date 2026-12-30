import { mkdirSync, readFileSync, rmSync, renameSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const OUT_DIR = resolve(process.cwd(), 'media-out');
const VIDEO_DIR = resolve(OUT_DIR, 'video');
const URL = 'http://127.0.0.1:4173';

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(VIDEO_DIR, { recursive: true });

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not start within ${timeoutMs}ms`);
}

const server = spawn('npm', ['run', 'preview'], {
  stdio: 'inherit',
  detached: false,
});

try {
  await waitForServer(URL);
  const browser = await chromium.launch();

  try {
    // 1. Desktop crisp hero screenshots (1440x900)
    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await desktopCtx.newPage();
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.locator('#inspect-fixture').selectOption('static-findings-js');
    await page.locator('#load-fixture-btn').click();
    await page.locator('.finding-card').filter({ hasText: 'eval()' }).first().click();
    await page.waitForTimeout(450);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await page.screenshot({ path: resolve(OUT_DIR, 'desktop-inspect-hero.png'), fullPage: false });

    await page.locator('#tab-btn-compare').click();
    await page.locator('#load-compare-fixture-btn').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: resolve(OUT_DIR, 'desktop-compare-hero.png'), fullPage: false });

    await page.locator('#tab-btn-advisory').click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: resolve(OUT_DIR, 'desktop-advisory-clean.png'), fullPage: false });
    await desktopCtx.close();

    // 2. Mobile crisp screenshots (390x844, deviceScaleFactor 2 for sharpness, downscaled nicely)
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobileCtx.newPage();
    await mobilePage.goto(URL, { waitUntil: 'networkidle' });
    await mobilePage.locator('#inspect-fixture').selectOption('static-findings-js');
    await mobilePage.locator('#load-fixture-btn').click();
    await mobilePage.locator('.finding-card').first().click();
    await mobilePage.waitForTimeout(400);
    await mobilePage.evaluate(() => window.scrollTo(0, 0));
    await mobilePage.waitForTimeout(150);
    await mobilePage.screenshot({ path: resolve(OUT_DIR, 'mobile-inspect.png'), fullPage: false });
    await mobileCtx.close();

    // 3. Real walkthrough video (1280x720)
    const videoCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: {
        dir: VIDEO_DIR,
        size: { width: 1280, height: 720 },
      },
    });
    const vpage = await videoCtx.newPage();
    await vpage.goto(URL, { waitUntil: 'networkidle' });
    await vpage.waitForTimeout(800);
    await vpage.locator('#inspect-fixture').selectOption('static-findings-js');
    await vpage.waitForTimeout(450);
    await vpage.locator('#load-fixture-btn').click();
    await vpage.waitForTimeout(1200);
    await vpage.locator('.finding-card').filter({ hasText: 'eval()' }).first().click();
    await vpage.waitForTimeout(1300);
    await vpage.getByRole('button', { name: /Warnings \(/ }).click();
    await vpage.waitForTimeout(800);
    await vpage.getByRole('button', { name: /All \(/ }).click();
    await vpage.waitForTimeout(500);
    await vpage.locator('#tab-btn-compare').click();
    await vpage.waitForTimeout(550);
    await vpage.locator('#load-compare-fixture-btn').click();
    await vpage.waitForTimeout(1700);
    const recordedVideo = vpage.video();
    await videoCtx.close();
    if (recordedVideo) {
      const srcPath = await recordedVideo.path();
      if (existsSync(srcPath)) {
        renameSync(srcPath, resolve(OUT_DIR, 'walkthrough.webm'));
      }
    }

    // 4. Social preview card (1280x640) embedding the real rendered hero screenshot
    const heroBase64 = readFileSync(resolve(OUT_DIR, 'desktop-inspect-hero.png')).toString('base64');
    const cardCtx = await browser.newContext({
      viewport: { width: 1280, height: 640 },
      deviceScaleFactor: 1,
    });
    const cardPage = await cardCtx.newPage();
    await cardPage.setContent(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    width: 1280px;
    height: 640px;
    background: radial-gradient(circle at 85% 20%, rgba(59,130,246,0.20), transparent 52%), #0b0e14;
    color: #e6edf3;
    font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 52px 56px;
    gap: 38px;
    overflow: hidden;
  }
  .left {
    flex: 0 0 430px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .mark {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    background: #1b202c;
    border: 1px solid #3a435a;
    color: #e6edf3;
    font-family: ui-monospace, Menlo, Consolas, monospace;
    font-size: 19px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .eyebrow {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #34d399;
  }
  h1 {
    margin: 0;
    font-size: 46px;
    line-height: 1.08;
    letter-spacing: -0.025em;
    font-weight: 750;
  }
  .sub {
    margin: 0;
    font-size: 20px;
    line-height: 1.45;
    color: #9aa5b5;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 4px;
  }
  .chip {
    padding: 7px 13px;
    border-radius: 999px;
    border: 1px solid #2a3142;
    background: #151922;
    font-size: 13.5px;
    font-weight: 500;
    color: #cbd5e1;
  }
  .chip.green {
    border-color: rgba(52, 211, 153, 0.35);
    background: rgba(52, 211, 153, 0.12);
    color: #34d399;
  }
  .footer {
    font-family: ui-monospace, Menlo, Consolas, monospace;
    font-size: 14px;
    color: #6e788a;
    margin-top: 8px;
  }
  .shot-wrap {
    flex: 1;
    height: 510px;
    border-radius: 14px;
    border: 1px solid #2a3142;
    background: #0f1117;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .shot-bar {
    height: 28px;
    background: #151922;
    border-bottom: 1px solid #2a3142;
    display: flex;
    align-items: center;
    padding: 0 12px;
    gap: 7px;
    flex-shrink: 0;
  }
  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #334155;
  }
  .url {
    margin-left: 8px;
    font-family: ui-monospace, Menlo, Consolas, monospace;
    font-size: 11px;
    color: #6e788a;
  }
  .shot-wrap img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: left top;
    display: block;
  }
</style>
</head>
<body>
  <div class="left">
    <div class="brand-row">
      <div class="mark">CV</div>
      <div class="eyebrow">Open Source · MIT</div>
    </div>
    <h1>CodeVault AI</h1>
    <p class="sub">Local-first JavaScript &amp; TypeScript static inspection workbench with line-linked AST findings and before/after comparison.</p>
    <div class="chips">
      <span class="chip green">Offline-ready</span>
      <span class="chip">No API key required</span>
      <span class="chip">Zero persistent storage</span>
    </div>
    <div class="footer">github.com/theprashantdev/codevault-ai</div>
  </div>
  <div class="shot-wrap">
    <div class="shot-bar">
      <span class="dot"></span><span class="dot"></span><span class="dot"></span>
      <span class="url">codevault-ai-nu.vercel.app</span>
    </div>
    <img src="data:image/png;base64,${heroBase64}" alt="CodeVault AI interface" />
  </div>
</body>
</html>`);
    await cardPage.waitForTimeout(150);
    await cardPage.screenshot({ path: resolve(OUT_DIR, 'social-preview.png'), fullPage: false });
    await cardCtx.close();
  } finally {
    await browser.close();
  }
} finally {
  server.kill('SIGTERM');
}
