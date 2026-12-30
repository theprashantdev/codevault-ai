# CodeVault AI

A local-first, privacy-conscious browser workbench for deterministic **JavaScript (ES/JSX)** and **TypeScript (TS/TSX)** static inspection and before/after snippet comparison.

CodeVault AI runs entirely in the browser with **no API key required** for inspection, comparison, line-linked findings, or report export. An optional, consent-gated **OpenRouter** advisory tab is available if you explicitly choose to send a snippet using your own in-memory API key.

## Purpose

CodeVault AI is designed as a focused developer inspection workbench rather than a generic chatbot or arbitrary code-scoring dashboard:

- Inspect syntax errors and deterministic static-analysis findings locally in the browser.
- Jump directly from any finding to its 1-indexed `line:column` location in an inert, line-numbered source preview.
- Compare original and revised snippets with a unified line diff and finding deltas (`Resolved`, `Added`, `Persisted`).
- Export structured inspection reports as JSON or Markdown (plus comparison JSON and clipboard copy).
- Optionally request advisory notes from OpenRouter (`openai/gpt-4o-mini`) behind explicit consent, strict schema validation, and in-memory-only credentials.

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
    Parser --> Rules["Deterministic AST Rules (rules.ts)"]
    Rules --> SafeDOM["Safe DOM Renderers (dom.ts, codeViewer.ts, renderers.ts)"]

    Compare --> Inspect
    Compare --> SafeDOM

    Advisory -->|"Explicit consent + in-memory key"| OR["https://openrouter.ai/api/v1/chat/completions"]
    OR -->|"Strict JSON schema + size validation"| SafeDOM
```

All user-submitted code and any optional provider output are rendered strictly through `document.createElement()` and `textContent`. Neither `innerHTML` nor dynamic code execution is used.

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

## Credential-Free Walkthrough

1. Start the app (`npm run dev` or `npm run preview`).
2. Leave the **AI Advisory (Optional)** tab unused — no API key is needed.
3. In **Inspect**, select **Static-analysis findings (JS)** from the sample fixture dropdown and click **Load**.
4. Review the factual counts (syntax errors, warnings, info notes, lines inspected) and click any finding card to highlight and scroll to its exact line in **Annotated Source Preview**.
5. Export the structured report via **Export JSON** or **Export Markdown**.
6. Switch to **Compare** (mouse or `ArrowRight` key), click **Load before/after sample**, and inspect the **Resolved in After**, **Added in After**, and **Unified Line Diff** views.
7. Try edge-case fixtures (**Syntax error (TypeScript)**, **Unsupported input (Python)**, **Oversized input (>50k chars)**, and **Hostile HTML-like strings**).

## Version-Controlled Fixtures

All fixtures in [`fixtures/`](fixtures/) are synthetic and executed through the real analysis pipeline — no results are hardcoded:

- `valid-control.ts` — Clean TypeScript module (0 findings)
- `valid-javascript.js` — Clean JavaScript ESM module (0 findings)
- `syntax-error.ts` — TypeScript syntax error
- `static-findings.js` — Deterministic advisory rules demo
- `compare-before.js` / `compare-after.js` — Before/after refactor comparison pair
- `unsupported-python.txt` — Unsupported language rejection check
- `oversized-input.js` — >50,000-character input limit check
- `hostile-html.js` — Hostile HTML/script strings that must stay inert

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

## Explicit Limitations

- Does **not** perform full TypeScript type checking, cross-file module resolution, or taint/data-flow analysis.
- Does **not** prove code correctness, security, absence of vulnerabilities, or runtime performance.
- Does **not** support languages outside JavaScript (ES/JSX) and TypeScript (TS/TSX).
- Pattern-based rules may produce false positives (for example, `console.log` in intended CLI scripts or quoted literals in test fixtures).
- Line-based finding deltas match by `(kind, ruleId, trimmed line evidence)`; formatting edits on a line may appear as resolved + added.
- Browser E2E tests and generated screenshots run on Linux in GitHub Actions (`workbench-screenshots` artifact).

## License

MIT © [Prashant Raj](LICENSE)
