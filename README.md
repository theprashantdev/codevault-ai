# CodeVault AI

**Local-first JavaScript & TypeScript static inspection workbench — inspect syntax errors, jump to line-linked AST findings, compare before/after snippets, and export JSON or Markdown reports directly in your browser.**

**[Live Demo](https://codevault-ai-nu.vercel.app/)** · **[1-Minute Walkthrough](#credential-free-walkthrough-1-minute)** · **[Source](https://github.com/theprashantdev/codevault-ai)** · **[Architecture](#architecture)** · **[Rules](#supported-languages--capabilities)** · **[Limitations](#explicit-limitations)**

No API key, backend server, or account required for inspection, comparison, line-linked findings, or report exports. CodeVault AI is a focused static inspection workbench — **not** an AI chatbot, scoring dashboard, or comprehensive security scanner.

![Animated walkthrough of CodeVault AI loading a synthetic JavaScript fixture, highlighting line 16 for eval() in the Annotated Source Preview, filtering warnings, and comparing before/after snippets with a unified diff](docs/media/demo-walkthrough.gif)

---

## Screenshots

Every image below is captured directly from the built application in Playwright Chromium with zero fabricated UI.

### Desktop — Inspection & Line-Linked Findings

![CodeVault AI desktop Inspect view showing the source editor, Annotated Source Preview with line 16 eval() highlighted, factual counts (0 syntax errors, 7 warnings, 3 info notes, 26 lines inspected), severity filters, and structured finding cards](docs/media/desktop-inspect.png)

### Desktop — Before / After Comparison & Finding Delta

![CodeVault AI desktop Compare view showing original and revised snippets alongside 6 resolved findings, 1 added finding, 0 persisted findings, and summary line delta counts (+12 / -7)](docs/media/desktop-compare.png)

<table>
  <tr>
    <td width="64%" valign="top">
      <img src="docs/media/desktop-advisory.png" alt="CodeVault AI optional AI advisory tab showing explicit external data-flow disclosure, in-memory-only API key field, unchecked consent checkbox, and disabled submit button" />
      <br /><sub><strong>Optional AI Advisory (consent-gated):</strong> disabled by default; explicit consent and an in-memory-only key are required before any external request leaves your browser.</sub>
    </td>
    <td width="36%" valign="top">
      <img src="docs/media/mobile-inspect.png" alt="CodeVault AI mobile layout at 390x844 showing unclipped full-width language and fixture selectors, toolbar controls, source editor, and Annotated Source Preview with zero horizontal overflow" />
      <br /><sub><strong>Mobile (390×844):</strong> full-width selectors, zero clipping, zero horizontal overflow across tabs.</sub>
    </td>
  </tr>
</table>

---

## Credential-Free Walkthrough (~1 Minute)

Open the **[live workbench](https://codevault-ai-nu.vercel.app/)** (or run `npm ci && npm run dev` locally):

1. Leave the **AI Advisory (Optional)** tab unused — local inspection and comparison make zero external requests.
2. In **Inspect**, select **Static-analysis findings (JS)** from **Sample fixture** and click **Load**.
3. Review the factual counts (`0` syntax errors, `7` warnings, `3` info notes, `26` lines inspected) — no arbitrary numeric quality scores are generated.
4. Click any finding card (for example, `eval()` at Line 16) to scroll and highlight that exact line inside **Annotated Source Preview**.
5. Filter findings by **Syntax**, **Warnings**, or **Info**, then click **Export JSON**, **Export Markdown**, or **Copy summary**.
6. Switch to **Compare** (click or press `ArrowRight`), click **Load before/after sample**, and inspect **Resolved in After**, **Added in After**, **Persisted**, and the **Unified Line Diff**.
7. Test edge-case fixtures: **Syntax error (TypeScript)**, **Unsupported input (Python)**, **Oversized input (>50k chars)**, and **Hostile HTML-like strings** (rendered inertly via `textContent`).

---

## Deterministic Local Analysis vs. Optional AI Advisory

| Capability | Deterministic Local Analysis (Default) | Optional AI Advisory (Opt-In) |
| --- | --- | --- |
| **Execution location** | 100% inside your browser tab | Browser sends current snippet to `openrouter.ai` |
| **API key / credentials** | **None required** | Your own OpenRouter key (memory only, never saved) |
| **External network calls** | **Zero** (verified in offline Playwright tests) | Only after checking explicit consent + clicking submit |
| **Output predictability** | Reproducible `@babel/parser` AST + 13 fixed rules | Probabilistic LLM output (`openai/gpt-4o-mini`), treated as untrusted text |
| **What it does** | Syntax errors with 1-indexed `line:column`, syntactic/pattern advisories, before/after finding deltas, report export | Informal follow-up observations & checks validated against a strict JSON schema |
| **Truncation honesty** | Discloses display cap (`200` findings) with exact detected & omitted counts in UI, JSON, Markdown, and comparisons | 25s timeout, strict 32 KB response cap, explicit error states |

---

## Architecture

There is **no backend server** and **no `/api/evaluate` endpoint**. All default analysis executes inside the browser tab:

```mermaid
flowchart TD
    UI["Workbench UI (src/ui/app.ts)"] --> Tabs["WAI-ARIA Tab Controller (tabs.ts)"]
    UI --> Inspect["Local Analyzer Pipeline (analyzer.ts)"]
    UI --> Compare["Diff & Finding Delta (diff.ts)"]
    UI --> Export["Report Exporter (report.ts)"]
    UI --> Advisory["Optional Advisory Client (advisory.ts)"]

    Inspect --> Validate["Input Validator (validator.ts)"]
    Validate --> Parser["@babel/parser (JS/JSX/TS/TSX)"]
    Parser --> Rules["Deterministic AST Rules (rules.ts)\n(counts total matches, discloses >200 truncation)"]
    Rules --> SafeDOM["Safe DOM Renderers (dom.ts, codeViewer.ts, renderers.ts)"]

    Compare --> Inspect
    Compare --> SafeDOM

    Advisory -->|"Explicit consent + in-memory key"| OR["https://openrouter.ai/api/v1/chat/completions"]
    OR -->|"Strict JSON schema + size validation"| SafeDOM
```

All user-submitted code, inline code tokens, and optional provider output are rendered strictly through `document.createElement()` and `textContent`. Neither `innerHTML` nor dynamic code execution is used.

---

## Supported Languages & Capabilities

### Supported languages (verified)

- **JavaScript** (ES modules, CommonJS, JSX)
- **TypeScript** (TS, TSX)

Inputs that appear to be unsupported languages (such as Python, SQL, Go, Rust, C/C++, or PHP) are transparently rejected instead of generating misleading syntax errors.

### Deterministic local checks

| Rule ID | Kind / Severity | Description |
| --- | --- | --- |
| `syntax/parse-error` | Syntax error (`error`) | Parser syntax errors with 1-indexed `line:column` coordinates |
| `debugging/no-debugger` | Advisory (`warning`) | `debugger;` statements |
| `debugging/no-console` | Advisory (`info`) | `console.log`, `debug`, `trace`, and `dir` calls |
| `security/dynamic-code-eval` | Advisory (`warning`) | `eval()`, `Function()`, and `new Function()` |
| `security/implied-eval-timer` | Advisory (`warning`) | String arguments passed to `setTimeout` / `setInterval` |
| `security/unsafe-dom-html` | Advisory (`warning`) | `innerHTML`, `outerHTML`, and `insertAdjacentHTML` |
| `security/dom-sink-write` | Advisory (`warning`) | `document.write()` and `document.writeln()` |
| `security/javascript-url` | Advisory (`warning`) | String literals starting with `javascript:` |
| `credentials/hardcoded-secret-literal` | Advisory (`warning`) | Secret-named identifiers initialized with non-placeholder string literals |
| `language/no-var` | Advisory (`info`) | Function-scoped `var` declarations |
| `language/loose-equality` | Advisory (`warning` / `info`) | Type-coercing `==` / `!=` comparisons |
| `language/no-with` | Advisory (`warning`) | Discouraged `with` statements |
| `errors/empty-catch` | Advisory (`warning`) | Empty `catch` blocks that swallow errors |

---

## Requirements & Installation

- **Node.js:** `>=22.22.2` (verified in CI on Node 22)
- **Package manager:** `npm` (lockfile: `package-lock.json`)

```bash
git clone https://github.com/theprashantdev/codevault-ai.git
cd codevault-ai
npm ci
```

## Development & Verification Commands

```bash
npm run dev              # Start Vite dev server on http://127.0.0.1:5173
npm run build            # Build production bundle into dist/
npm run preview          # Preview production bundle on http://127.0.0.1:4173
npm run typecheck        # Strict TypeScript check (tsc --noEmit)
npm run lint             # ESLint with strict TS and no-innerHTML rules
npm test                 # Vitest unit + jsdom integration tests
npm run test:e2e         # Playwright browser tests (Desktop + Mobile Chromium)
npm run audit:deps       # npm dependency audit
npm run verify           # typecheck + lint + test + build
```

To regenerate media assets locally on Linux/macOS with Playwright Chromium and `ffmpeg` installed, run `node scripts/capture-media.mjs` after `npm run build`.

---

## Version-Controlled Fixtures

All fixtures in [`fixtures/`](fixtures/) are synthetic and executed through the real analysis pipeline — no results are hardcoded:

- `valid-control.ts` — Clean TypeScript module (`0` findings)
- `valid-javascript.js` — Clean JavaScript ESM module (`0` findings)
- `syntax-error.ts` — TypeScript syntax error
- `static-findings.js` — Deterministic advisory rules demo
- `compare-before.js` / `compare-after.js` — Before/after refactor comparison pair
- `unsupported-python.txt` — Unsupported language rejection check
- `oversized-input.js` — `>50,000`-character synthetic padding fixture for input-limit testing (marked `linguist-generated=true` in `.gitattributes` so repository language statistics reflect actual source code without hiding genuine HTML)
- `hostile-html.js` — Hostile HTML/script strings that must stay inert

---

## Privacy & Security Boundaries

- **Local default:** Static inspection, comparison, and report export perform **zero external network requests** (enforced in Playwright offline-mode tests).
- **No persistent storage:** Submitted code, inspection history, and API credentials are **never** written to `localStorage`, `sessionStorage`, or cookies.
- **Legacy storage cleanup:** Earlier versions stored data under `cv_key_v2` and `cv_hist_v2` in browser `localStorage`. On startup, v2 calls `localStorage.removeItem()` for both keys **without reading, logging, migrating, or transmitting their contents**, preserves all unrelated storage entries, and ignores unavailable or blocked storage. If you previously entered an OpenRouter API key in an older version of CodeVault AI, **revoke and rotate that key** in your OpenRouter dashboard because it was previously persisted in browser storage.
- **No code execution:** User code, shell commands, and model responses are never executed or evaluated.
- **Optional OpenRouter integration:**
  - Single supported endpoint (`https://openrouter.ai/api/v1/chat/completions`) and single model (`openai/gpt-4o-mini`).
  - Requires explicit consent checkbox before sending code.
  - API key is kept strictly in memory and cleared on refresh or via **Clear key**.
  - Enforces a 25-second `AbortController` timeout, response size caps, and strict JSON schema validation (no loose regex extraction).
  - Redacts supplied keys and `sk-or-` tokens from error messages.
- **CSP headers:** Configured via both `index.html` and `vercel.json` (`default-src 'self'`, `script-src 'self'`, `connect-src 'self' https://openrouter.ai`).

---

## Explicit Limitations

- Does **not** perform full TypeScript type checking, cross-file module resolution, or taint/data-flow analysis.
- Does **not** prove code correctness, security, absence of vulnerabilities, or runtime performance.
- Does **not** support languages outside JavaScript (ES/JSX) and TypeScript (TS/TSX).
- Reported findings are capped at `200` to keep browser rendering responsive; when exceeded, truncation and exact omitted counts are explicitly disclosed in the Inspect UI, Compare UI, JSON report (`findingsTruncation`), Markdown report, and viewer metadata.
- Annotated Source Preview renders up to the first `600` lines (explicitly disclosed when exceeded).
- Pattern-based rules may produce false positives (for example, `console.log` in intended CLI scripts or quoted literals in test fixtures).
- Line-based finding deltas match by `(kind, ruleId, trimmed line evidence)`; formatting edits on a line may appear as resolved + added.
- Browser E2E tests and screenshots run on Linux in GitHub Actions (`workbench-screenshots` artifact).

---

## Verification & Social Preview

- **CI (`main` baseline):** [CI Run #52752251390](https://github.com/theprashantdev/codevault-ai/actions/runs/52752251390) (`35` unit/integration tests + `12` Playwright desktop/mobile E2E tests + `npm audit` + secret scan passed on Node 22).
- **Social-sharing preview image:** [`docs/media/social-preview.png`](docs/media/social-preview.png) (`1280×640`, generated directly from the rendered workbench screenshot).

## License

MIT © [Prashant Raj](LICENSE)
