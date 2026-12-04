# Figma Plugin Field Notes v2 Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand `figma-plugin-field-notes` with a Dual Architecture map, a Storage & Plugin Data domain, a dev-plugin-only UI bridge probe (`probes/ui-iframe/`), two-tier provenance cleanup, existing-note fixes, and a strict zero-dependency CI integrity checker (`scripts/check.py`).

**Architecture:** Preserve the single-file-per-domain layout (`SKILL.md` router + `notes/*.md` + `probes/*.js`), placing each domain's compact mental-model table at the top of its note file followed by live-verified runtime traps. Keep all top-level `probes/*.js` UI-less (Scripter/MCP-safe) while isolating browser/iframe probing in a standalone dev-plugin-only `probes/ui-iframe/` folder, gated by a live-probe checkpoint on Figma Desktop `126.11.11` before landing strict `Live-probed` entries.

**Tech Stack:** Markdown, Classic JavaScript (Figma QuickJS sandbox & Chromium iframe), Python 3 stdlib (`unittest`, `re`, `pathlib`, `subprocess`, `html.parser`), GitHub Actions (`ubuntu-latest` with Python 3 + Node).

**Spec:** `docs/superpowers/specs/2026-12-03-field-notes-v2-expansion-design.md`

## Global Constraints

- `SKILL.md` must stay ≤ 100 lines and keep `name: figma-plugin-field-notes` frontmatter.
- Keep each `notes/*.md` file focused (~80–160 lines) and preserve all existing `notes/*.md` filenames (retitle `notes/sandbox-and-loader.md` rather than renaming it).
- Zero `package.json` or `node_modules` dependencies.
- All top-level `probes/*.js` must stay strictly UI-less (never call `figma.showUI()`).
- Every `.js` probe file and every inline `<script>` block in `probes/ui-iframe/ui.html` must parse as classic JS (`new vm.Script(code)`) and must NOT match `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m`.
- Every probe must clean up all created scratch nodes, variable collections, root pluginData keys, and `clientStorage` probe keys in `finally` and report `scratchCleanupOk`.
- Two-tier provenance on every `### ` entry in `notes/*.md`: `- **Live-probed:** YYYY-MM-DD ...` (with `- **Probe:**` link) or `- **Field-observed:** YYYY-MM ...`; `- **Pending live probe:**` fails strict default CI and is allowed only locally with `--allow-pending`.
- Never stamp `125.7.5` prior-art findings or unverified error strings as `Live-probed` without real Figma Desktop `126.11.11` probe output.

## Review Focus

1. **Inline `<script>` loader-regex bypass in `ui.html`:** A multi-line comment ending in `import` inside `probes/ui-iframe/ui.html`'s `<script>` block breaks Figma's loader just like in `code.js` — `scripts/check.py` must extract and scan inline `<script>` tags, not only `.js` files.
2. **Silently drifted `#L...` probe anchors:** Linking to a non-section line (such as a `try {` line) or shifting probe line numbers without updating `notes/*.md` must fail `scripts/check.py` immediately.
3. **`Pending live probe` leaking onto `main`:** `scripts/check.py` must exit non-zero on `Pending live probe` by default, and pass only when `--allow-pending` is explicitly supplied.
4. **Malformed provenance metadata:** A `Live-probed` entry missing its `- **Probe:**` link, a `Field-observed` entry missing a `YYYY-MM` date, or a legacy `- **Verified:**` bullet must fail `scripts/check.py`.
5. **Orphaned topic notes or bloated `SKILL.md`:** A `notes/*.md` file missing from either `SKILL.md` or `README.md`, or a `SKILL.md` exceeding 100 lines, must fail `scripts/check.py`.

---

## File Structure

- **Create:**
  - `scripts/check.py` — repo integrity validator CLI + importable `check_repo()` function
  - `tests/test_check.py` — `unittest` suite covering all checks and Review Focus cases
  - `.github/workflows/check.yml` — CI running `python3 scripts/check.py --require-node` and `python3 -m unittest discover -s tests -v`
  - `probes/manifest.example.json` — minimal scratch dev-plugin manifest for top-level `probes/*.js`
  - `probes/storage-and-plugin-data.js` — UI-less probe for `pluginData`, `sharedPluginData`, `clone()`, `~100 KB` boundary, and `clientStorage`
  - `probes/ui-iframe/manifest.json`, `probes/ui-iframe/code.js`, `probes/ui-iframe/ui.html` — dev-plugin-only UI bridge probe
  - `notes/storage-and-plugin-data.md` — Storage Decision Matrix + live-probed traps
- **Modify:**
  - `probes/dynamic-page-and-events.js` — add pre-`loadAllPagesAsync()` `documentchange` check
  - `probes/nodes-layout-and-text.js` — add empty `TextNode` `getRangeAllFontNames(0, 0)` check
  - `notes/sandbox-and-loader.md` — retitle `# Dual architecture, sandbox & loader`, add capability table + bridge traps + provenance migration
  - `notes/ui-iframe-and-os.md` — remove `clientStorage`, add `126.11.11` non-secure-context API traps, migrate provenance
  - `notes/dynamic-page-and-events.md` — stamp live-probed `loadAllPagesAsync()` error, refresh anchors, migrate provenance
  - `notes/nodes-layout-and-text.md` — add `Array.isArray(node.fills)` guard, empty `TextNode` safe pattern, refresh anchors, migrate provenance
  - `notes/variables-and-tokens.md`, `notes/components-and-slots.md` — migrate provenance bullets, drop `Toko Relay`
  - `SKILL.md`, `README.md` — update router, red flags, inclusion bar, topic table, probe instructions, and roadmap

---

### Task 1: Repo Integrity Checker (`scripts/check.py`), Unit Tests (`tests/test_check.py`), and CI Workflow

**Files:**
- Create: `scripts/check.py`
- Create: `tests/test_check.py`
- Create: `.github/workflows/check.yml`

**Interfaces:**
- Produces in `scripts/check.py`:
  - `IMPORT_SCANNER_RE: re.Pattern` (`r"^(.*)\bimport\s*(\(|//|/\*|<!--|-->)"`, `re.MULTILINE`)
  - `extract_html_scripts(html_text: str) -> list[str]`
  - `check_probes(root: Path, require_node: bool = False) -> list[str]`
  - `check_repo(root: Path, require_node: bool = False, allow_pending: bool = False) -> list[str]`
  - CLI: `python3 scripts/check.py [--require-node] [--allow-pending] [--probes-only] [--root PATH]` (exit `0` when error list is empty, `1` otherwise)

- [ ] **Step 1: Write failing unit tests in `tests/test_check.py`**

Create `tests/test_check.py` using `unittest` and `tempfile.TemporaryDirectory` with a small helper that builds a minimal valid fixture repo (`SKILL.md`, `README.md`, `notes/sample.md`, `probes/sample.js`, `probes/ui-iframe/code.js`, `probes/ui-iframe/ui.html`), and pin all 5 Review Focus cases plus happy path:

```python
def test_valid_fixture_passes(self):
    self.assertEqual(check_repo(self.root), [])

def test_html_inline_script_import_regex_fails(self):
    # ui.html inline <script> containing "// token-import\n// next"
    errors = check_repo(self.root)
    self.assertTrue(any("ui.html" in e and "import" in e for e in errors))

def test_probe_anchor_not_on_numbered_comment_fails(self):
    # notes/sample.md links to #L3 which is "try {" instead of "// 1. ..."
    errors = check_repo(self.root)
    self.assertTrue(any("#L3" in e for e in errors))

def test_pending_live_probe_fails_default_and_passes_allow_pending(self):
    # notes/sample.md entry has "- **Pending live probe:** waiting"
    self.assertTrue(any("Pending live probe" in e for e in check_repo(self.root)))
    self.assertEqual(check_repo(self.root, allow_pending=True), [])

def test_live_probed_missing_probe_link_and_undated_field_observed_fail(self):
    # Entry A: "- **Live-probed:** 2026-12-03" without "- **Probe:**"
    # Entry B: "- **Field-observed:** Figma Desktop" without YYYY-MM date
    errors = check_repo(self.root)
    self.assertEqual(len(errors), 2)

def test_orphan_note_and_skill_over_100_lines_fail(self):
    # notes/orphan.md not linked in SKILL.md, and SKILL.md has 101 lines
    errors = check_repo(self.root)
    self.assertTrue(any("orphan.md" in e for e in errors))
    self.assertTrue(any("SKILL.md" in e and "100" in e for e in errors))

def test_top_level_probe_calling_showui_fails(self):
    # probes/sample.js contains "figma.showUI("
    errors = check_repo(self.root)
    self.assertTrue(any("showUI" in e for e in errors))
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest discover -s tests -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'scripts'` or `check`)

- [ ] **Step 3: Implement `scripts/check.py`**

Implement `scripts/check.py` using only Python 3 stdlib (`argparse`, `html.parser`, `pathlib`, `re`, `shutil`, `subprocess`, `sys`):
- `extract_html_scripts(html_text)`: use `HTMLParser` to capture text inside non-`src` `<script>` tags.
- `check_probes(root, require_node=False)`:
  - Scan `probes/*.js`, `probes/ui-iframe/code.js`, and inline `<script>` blocks from `probes/ui-iframe/ui.html` against `IMPORT_SCANNER_RE`.
  - Reject `figma.showUI(` in top-level `probes/*.js` (allowed only inside `probes/ui-iframe/`).
  - If `shutil.which("node")` exists, validate each `.js` file and extracted `<script>` block with `node -e "const vm=require('vm'),fs=require('fs'); new vm.Script(fs.readFileSync(0,'utf8'),{filename:process.argv[1]});" <label>` via stdin. If `node` is missing and `require_node=True`, append an error.
- `check_repo(root, require_node=False, allow_pending=False)`:
  - Run `check_probes(root, require_node)`.
  - Check `SKILL.md` exists and has `<= 100` lines.
  - Check every `notes/*.md` filename appears in both `SKILL.md` and `README.md`.
  - Parse every `### ` section in `notes/*.md`:
    - Require a provenance bullet matching one of:
      - `^- \*\*Live-probed:\*\* \d{4}-\d{2}-\d{2}\b` (must also contain a `- **Probe:**` link in that section)
      - `^- \*\*Field-observed:\*\* \d{4}-\d{2}(-\d{2})?\b`
      - `^- \*\*Pending live probe:\*\*` (error unless `allow_pending=True`)
    - Validate every `(../probes/<relpath>#L<num>)` link in `notes/*.md`: target file exists, `1 <= num <= len(lines)`, and the target line (trimmed) matches `^//\s*\d+\.\s+\S`.
- CLI entrypoint supports `--require-node`, `--allow-pending`, `--probes-only`, `--root`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m unittest discover -s tests -v`
Expected: All 7 tests PASS.

- [ ] **Step 5: Add `.github/workflows/check.yml`**

Create `.github/workflows/check.yml` triggering on `push` to `main` and `pull_request`, running on `ubuntu-latest`:
- `actions/checkout@v4`
- `python3 -m unittest discover -s tests -v`
- `python3 scripts/check.py --require-node`

- [ ] **Step 6: Verify existing probes pass `--probes-only` right now**

Run: `python3 scripts/check.py --probes-only`
Expected: Exit 0 (`OK`).

- [ ] **Step 7: Commit**

```bash
git add scripts/check.py tests/test_check.py .github/workflows/check.yml
git commit -m "chore: add zero-dependency repo integrity checker, tests, and CI workflow"
```

---

### Task 2: UI-less Storage Probe, Existing Probe Additions, and `probes/manifest.example.json`

**Files:**
- Create: `probes/storage-and-plugin-data.js`
- Create: `probes/manifest.example.json`
- Modify: `probes/dynamic-page-and-events.js:55-86`
- Modify: `probes/nodes-layout-and-text.js:90-115`

**Interfaces:**
- Consumes: `python3 scripts/check.py --probes-only` (Task 1)
- Produces:
  - `probes/storage-and-plugin-data.js` numbered checks `// 1.` through `// 6.`
  - Updated numbered checks in `probes/dynamic-page-and-events.js` and `probes/nodes-layout-and-text.js`
  - `probes/manifest.example.json` (`"api": "1.0.0"`, `"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`)

- [ ] **Step 1: Create `probes/manifest.example.json`**

Write a minimal valid manifest pointing `"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`, `"name": "Field Notes Probe Runner"`, `"api": "1.0.0"`, `"id": "field-notes-probe-runner"`.

- [ ] **Step 2: Create `probes/storage-and-plugin-data.js`**

Follow the exact classic-JS `async function runProbe()` convention of existing `probes/*.js` (no `figma.showUI()`, `var` declarations, full cleanup in `finally` setting `scratchCleanupOk`, `console.log(JSON.stringify(results, null, 2))`). Include numbered section comments `// 1.` through `// 6.`:
1. `// 1. setPluginData & setSharedPluginData string-only enforcement and "" key deletion` — test passing `123`, `{ a: 1 }`, and `null` to `node.setPluginData('k', ...)` (capturing exact errors); set `'a'`, confirm key in `getPluginDataKeys()`, set `''`, confirm key removed from `getPluginDataKeys()`. Repeat deletion check for `setSharedPluginData('fn_probe_ns', 'k', '')`.
2. `// 2. getPluginData / getSharedPluginData on missing key` — read nonexistent key and record exact return value + `typeof` + `getPluginDataKeys()`.
3. `// 3. setSharedPluginData namespace validation rules` — test namespaces `""`, `"bad space"`, `"a"`, `"ab"`, `"bad/slash"`, `"fn_valid_ns.1-2"` and record which succeed vs. exact error strings.
4. `// 4. node.clone() inheritance of pluginData and sharedPluginData` — set both on a rectangle, call `rect.clone()`, read both back on the clone.
5. `// 5. Practical per-entry size ceiling (~100 KB boundary) for pluginData and sharedPluginData` — test strings of sizes `64 * 1024`, `95 * 1024`, `100 * 1024`, `128 * 1024` (using `new Array(n + 1).join('x')`), recording accepted/rejected + exact error message, and delete probe keys immediately.
6. `// 6. figma.clientStorage round-trip, undefined, Uint8Array, and non-cloneable value` — use a unique key `'__field_notes_probe_cs__'` cleaned up in `finally` via `await figma.clientStorage.deleteAsync(csKey)`; test plain object, `new Uint8Array([1, 2, 3])`, `undefined`, and `function() {}`, recording round-trip shapes and any errors plus `keysAsync()` presence before/after delete.

- [ ] **Step 3: Add pre-`loadAllPagesAsync()` check to `probes/dynamic-page-and-events.js`**

Insert a new numbered check `// 6. figma.on('documentchange') before loadAllPagesAsync()` right before the existing `loadAllPagesAsync()` call (renumbering the unbound-variable check to `// 7.` and detached-node check to `// 8.`):
- Try `figma.on('documentchange', noop)` *before* `await figma.loadAllPagesAsync()`.
- Record `{ threw: true, error: ... }` if it throws, or `{ threw: false, note: 'pages may already be loaded in this session' }` (calling `figma.off('documentchange', noop)` in `finally`) if it doesn't.

- [ ] **Step 4: Add empty `TextNode` `getRangeAllFontNames(0, 0)` check to `probes/nodes-layout-and-text.js`**

Inside `probes/nodes-layout-and-text.js`, add a new numbered check `// 6. Empty TextNode getRangeAllFontNames(0, 0) and unloaded default font` right after check `// 5.` (renumbering reparenting to `// 7.` and `absoluteRenderBounds` to `// 8.`):
- Create a fresh `TextNode` (`emptyText = figma.createText()`; do NOT load its default font unless it's already Inter Regular — also check `emptyText.fontName` and `emptyText.getRangeAllFontNames(0, emptyText.characters.length)`).
- Record `charactersLength`, `rangeFontsLength`, `fontName`, and whether setting `emptyText.characters = 'x'` throws when only `getRangeAllFontNames(0, 0)` is loaded (note: if Inter Regular was already loaded earlier in check 5, run the empty-node check *with a freshly created node before check 5* OR set a different unloaded font? Better: capture `emptyRangeFonts: emptyText.getRangeAllFontNames(0, 0)` AND run the empty `TextNode` write attempt **before** `await figma.loadFontAsync(regularFont)` in check 5 so the default font is genuinely unloaded!).

- [ ] **Step 5: Validate all probes with `scripts/check.py --probes-only`**

Run: `python3 scripts/check.py --probes-only`
Expected: Exit 0 (`OK`).

- [ ] **Step 6: Commit**

```bash
git add probes/manifest.example.json probes/storage-and-plugin-data.js probes/dynamic-page-and-events.js probes/nodes-layout-and-text.js
git commit -m "feat: add storage probe, example manifest, and dynamic-page/empty-text checks"
```

---

### Task 3: Dev-Plugin-Only UI Bridge Probe (`probes/ui-iframe/`)

**Files:**
- Create: `probes/ui-iframe/manifest.json`
- Create: `probes/ui-iframe/code.js`
- Create: `probes/ui-iframe/ui.html`

**Interfaces:**
- Consumes: `python3 scripts/check.py --probes-only` (Task 1)
- Produces:
  - Self-contained 3-file dev plugin (`probes/ui-iframe/{manifest.json,code.js,ui.html}`) with numbered section comments `// 1.`..`// 5.` in `ui.html` / `code.js` so `notes/sandbox-and-loader.md` and `notes/ui-iframe-and-os.md` can link exact `#L...` anchors.

- [ ] **Step 1: Create `probes/ui-iframe/manifest.json`**

Include `"name": "Field Notes UI Iframe Probe (Dev Plugin Only)"`, `"id": "field-notes-ui-iframe-probe"`, `"api": "1.0.0"`, `"main": "code.js"`, `"ui": "ui.html"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`.

- [ ] **Step 2: Create `probes/ui-iframe/code.js`**

Classic JS with top warning comment (`// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI)`):
- `// 1. Open UI iframe and wait for UI_READY handshake` — calls `figma.showUI(__html__, { width: 520, height: 420, themeColors: true })`.
- `// 2. Send SceneNode proxy and Uint8Array across postMessage` — on `UI_READY`, creates one temp frame `__field_notes_probe_ui__`, sends `{ type: 'RUN_UI_CHECKS', node: tempFrame, bytes: new Uint8Array([1, 2, 3]), plain: { ok: true } }`, and tracks whether an unwrapped `parent.postMessage({ type: 'UNWRAPPED_TEST' }, '*')` message ever reaches `figma.ui.onmessage`.
- On `UI_RESULTS`, removes `tempFrame` inside `try/finally`, merges `meta` (`editorType`, `apiVersion`, `unwrappedMessageReceived`, `scratchCleanupOk`) into the JSON payload, logs `JSON.stringify(fullResults, null, 2)` to console, and sends `SHOW_FINAL_JSON` back to `ui.html`.
- On `CLOSE_PLUGIN`, calls `figma.closePlugin()`.

- [ ] **Step 3: Create `probes/ui-iframe/ui.html`**

Minimal self-contained HTML + inline classic-JS `<script>` (no external assets, no `import` regex matches) with numbered comments:
- `// 1. Iframe origin, location protocol, and secure-context metadata` — records `userAgent`, `window.origin`, `window.location.protocol`, `window.isSecureContext`, and `document.documentElement.className`.
- `// 2. Received SceneNode proxy vs Uint8Array postMessage serialization` — records `Object.keys(msg.node)`, `msg.node.id`, `msg.node.name`, `msg.bytes instanceof Uint8Array`, `Array.from(msg.bytes)`, and `msg.plain`.
- `// 3. Non-secure-context crypto API availability (crypto vs crypto.subtle & randomUUID)` — records `typeof crypto`, `typeof crypto.getRandomValues` + test call, `typeof crypto.subtle`, `typeof crypto.randomUUID`.
- `// 4. Browser storage APIs in data:-URL null-origin iframe (localStorage, sessionStorage, indexedDB)` — tries accessing `window.localStorage.setItem/getItem`, `window.sessionStorage.setItem/getItem`, checks `'indexedDB' in window`, tries `indexedDB.open('__fn_probe__', 1)` (capturing exact sync or async error), and records `'storage' in navigator`.
- `// 5. Browser worker, network, and rendering APIs + unwrapped postMessage envelope check` — records `typeof WebSocket`, `URL`, `TextEncoder`, `Worker`, `HTMLCanvasElement`; sends an unwrapped `parent.postMessage({ type: 'UNWRAPPED_TEST' }, '*')` right before sending `{ pluginMessage: { type: 'UI_RESULTS', checks } }` (after a short 50 ms tick so `code.js` can detect if the unwrapped message arrived).
- Renders a compact `<pre>` showing the final JSON + "Copy JSON" (using the `:focus-visible`-safe textarea fallback) + "Close" button.

- [ ] **Step 4: Validate with `scripts/check.py --probes-only`**

Run: `python3 scripts/check.py --probes-only`
Expected: Exit 0 (`OK`), confirming both `code.js` and inline `<script>` in `ui.html` pass Figma's loader regex.

- [ ] **Step 5: Commit**

```bash
git add probes/ui-iframe/manifest.json probes/ui-iframe/code.js probes/ui-iframe/ui.html
git commit -m "feat: add dev-plugin-only UI iframe & postMessage bridge probe"
```

---

### Task 4: Live-Probe Checkpoint on Figma Desktop `126.11.11`

**Files:**
- None modified during the pause (evidence-gathering gate before Tasks 5–6).

**Interfaces:**
- Consumes: Probes from Tasks 2 & 3.
- Produces: Live JSON outputs from Figma Desktop `126.11.11` for:
  1. `probes/storage-and-plugin-data.js`
  2. `probes/ui-iframe/` (imported via **Plugins → Development → Import plugin from manifest…**)
  3. `probes/dynamic-page-and-events.js` (specifically check 6: pre-`loadAllPagesAsync()` error)
  4. `probes/nodes-layout-and-text.js` (specifically check 5/6: empty `TextNode` `getRangeAllFontNames(0, 0)` + unloaded font error)

- [ ] **Step 1: Pause and request live Figma Desktop `126.11.11` runs from the maintainer**

Provide concise, copy-paste-free instructions to run all 4 probes in a scratch file on Figma Desktop `126.11.11` and paste back the 4 JSON outputs.

- [ ] **Step 2: Verify `scratchCleanupOk: true` and capture exact error strings & shapes from all 4 JSON outputs**

Confirm every new runtime claim has exact observed output (no guessed errors) before writing Tasks 5 & 6.

---

### Task 5: Migrate Existing Notes to Two-Tier Provenance & Apply Dual-Architecture / Live-Probed Updates

**Files:**
- Modify: `notes/sandbox-and-loader.md`
- Modify: `notes/ui-iframe-and-os.md`
- Modify: `notes/dynamic-page-and-events.md`
- Modify: `notes/nodes-layout-and-text.md`
- Modify: `notes/variables-and-tokens.md`
- Modify: `notes/components-and-slots.md`

**Interfaces:**
- Consumes: Exact live-probed `126.11.11` outputs from Task 4 + numbered line anchors in `probes/*.js` and `probes/ui-iframe/{code.js,ui.html}`.
- Produces: All 6 existing `notes/*.md` files conforming to the two-tier provenance standard (`- **Live-probed:**` / `- **Field-observed:**`) with zero `Toko Relay` references and exact `#L...` anchors.

- [ ] **Step 1: Update `notes/sandbox-and-loader.md`**

- Retitle `# Dual architecture, sandbox & loader`.
- Add the opening **Dual-Sandbox Capability Map** table (`code.js` QuickJS worker vs. `ui.html` `data:` URL `null`-origin Chromium iframe, grounded in Task 4's `126.11.11` probe results).
- Add entries:
  - Asymmetric `postMessage` envelope (`figma.ui.postMessage(payload)` → `e.data.pluginMessage` vs. `parent.postMessage({ pluginMessage: payload }, '*')`) + `data:` URL `null` origin (`Live-probed: 2026-12-03 · Figma Desktop 126.11.11`, linked to `probes/ui-iframe/`).
  - Hidden iframe (`{ visible: false }`) worker pattern & `figma.closePlugin()` tearing down in-flight iframe work (`Field-observed: 2026-12`).
- Expand `SceneNode` proxy entry to pair with `Uint8Array` intact receipt verified by `probes/ui-iframe/`.
- Sharpen dev-plugin caching entry (re-running reloads `code.js`/`ui.html` from disk; already-open sessions keep loaded bundles and `manifest.json` changes require re-import; `Field-observed: 2026-12`).
- Migrate all existing `- **Verified:**` bullets to `- **Live-probed:**` or `- **Field-observed:**` (dropping `Toko Relay`; `Field-observed: 2026-08-25` for bundle-extracted loader regex).

- [ ] **Step 2: Update `notes/ui-iframe-and-os.md`**

- Remove the `figma.clientStorage` entry (moved to `notes/storage-and-plugin-data.md` in Task 6).
- Add the `126.11.11` live-probed entry on `ui.html` non-secure-context feature-detection traps (`crypto.subtle`/`crypto.randomUUID()` and `indexedDB.open()` vs. globals being defined, linked to `probes/ui-iframe/ui.html#L...`).
- Migrate remaining 3 entries to `- **Field-observed:** 2026-12 · ...` (dropping `Toko Relay`).

- [ ] **Step 3: Update `notes/dynamic-page-and-events.md` and `notes/nodes-layout-and-text.md`**

- In `notes/dynamic-page-and-events.md`: update `figma.on('documentchange')` entry with exact `126.11.11` error from Task 4 + updated `#L...` anchor; refresh anchors for renumbered checks; migrate all provenance bullets (dropping `Toko Relay`).
- In `notes/nodes-layout-and-text.md`: add `Array.isArray(node.fills)` guard to the frozen `fills` snippet; update `figma.mixed` text-font entry with the `126.11.11`-probed empty `TextNode` `getRangeAllFontNames(0, 0)` fallback + refreshed `#L...` anchors; migrate all provenance bullets to `- **Live-probed:**`.

- [ ] **Step 4: Migrate provenance in `notes/variables-and-tokens.md` and `notes/components-and-slots.md`**

- Convert `- **Verified:**` → `- **Live-probed:**` (on probed entries) and `- **Field-observed:** 2026-12 · Multi-editor plugin ...` (for the `editorType` entry, dropping `Toko Relay`).

- [ ] **Step 5: Verify probes + anchors check**

Run: `python3 scripts/check.py`
Expected: Passes all 6 updated files (only pending Task 6's `notes/storage-and-plugin-data.md` addition if not yet created; zero errors on existing 6 notes).

- [ ] **Step 6: Commit**

```bash
git add notes/sandbox-and-loader.md notes/ui-iframe-and-os.md notes/dynamic-page-and-events.md notes/nodes-layout-and-text.md notes/variables-and-tokens.md notes/components-and-slots.md
git commit -m "docs: add dual-architecture map, refresh live-probed traps, and standardize provenance"
```

---

### Task 6: Add `notes/storage-and-plugin-data.md`, Update `SKILL.md` & `README.md`, and Run Full Verification

**Files:**
- Create: `notes/storage-and-plugin-data.md`
- Modify: `SKILL.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 4 `126.11.11` probe outputs from `probes/storage-and-plugin-data.js` and `probes/ui-iframe/ui.html`, plus `scripts/check.py` (Task 1).
- Produces: Complete, CI-passing repo with `SKILL.md` ≤ 100 lines and zero errors from `scripts/check.py` and `unittest`.

- [ ] **Step 1: Create `notes/storage-and-plugin-data.md`**

Structure:
- Opening **Storage Decision Matrix** table comparing `figma.clientStorage`, `node.setPluginData` / `figma.root.setPluginData`, `node.setSharedPluginData`, `node.setRelaunchData`, and blocked `ui.html` `localStorage`/`sessionStorage`/`indexedDB`.
- Live-probed `126.11.11` entries (exact error messages and `#L...` anchors into `probes/storage-and-plugin-data.js` and `probes/ui-iframe/ui.html`):
  1. `setPluginData` & `setSharedPluginData` are string-only and writing `""` deletes the key.
  2. `getPluginData(missingKey)` returns `""` (not `undefined`/`null`).
  3. `setSharedPluginData` namespace validation rules.
  4. `node.clone()` copies `pluginData` and `sharedPluginData` (trap for unique IDs).
  5. Per-entry size ceiling (~100 KB) on `pluginData` / `sharedPluginData` and `clientStorage` scope/serialization/ceiling (`~5 MB`).
  6. `localStorage`, `sessionStorage`, and `indexedDB.open()` fail in `ui.html`'s `data:` URL `null`-origin iframe (linked to `probes/ui-iframe/ui.html#L...`).

- [ ] **Step 2: Update `SKILL.md` (must remain ≤ 100 lines)**

- Add concise storage red flag (string-only `setPluginData`, `""` deletes keys, `localStorage`/`indexedDB` fail in `ui.html`) — keeping total red flags ≤ 12.
- Update routing table:
  - Update `notes/sandbox-and-loader.md` row to lead with Dual Architecture map + `postMessage` envelope + hidden-iframe `closePlugin()`.
  - Update `notes/ui-iframe-and-os.md` row (remove `clientStorage`, add `crypto.subtle`/`indexedDB` non-secure-context traps).
  - Add `notes/storage-and-plugin-data.md` row.
- Fix line 46 ("top-10 item" → "an existing red flag").

- [ ] **Step 3: Update `README.md`**

- Update **Inclusion bar** to include compact cross-cutting mental models/decision matrices alongside empirical runtime traps.
- Update **Topics** table (7 topics, including Storage & plugin data and updated Dual architecture & UI descriptions).
- Document the **two-tier provenance standard** (`Live-probed` vs. `Field-observed`).
- Update **Running the probes** section:
  - Reference `probes/manifest.example.json` for top-level UI-less `probes/*.js` and note that probes omit `figma.closePlugin()` for Scripter/MCP compatibility.
  - Add a clearly separated subsection for the **dev-plugin-only** `probes/ui-iframe/` probe (warning not to run it in Scripter/MCP).
  - Document `python3 scripts/check.py` (and `--allow-pending` for local WIP).
- Add a short **Planned & welcome topics** section (`manifest.json` `networkAccess` & CORS, images/exports & binary limits, styles/effects/paints, multi-editor FigJam/Slides/Dev Mode quirks) without creating empty placeholder files.

- [ ] **Step 4: Run full strict verification**

Run:
```bash
python3 -m unittest discover -s tests -v
python3 scripts/check.py
wc -l SKILL.md notes/*.md
```
Expected:
- All `unittest` tests PASS.
- `python3 scripts/check.py` exits `0` with zero errors (strict mode, no `--allow-pending`).
- `SKILL.md` ≤ 100 lines.

- [ ] **Step 5: Commit**

```bash
git add notes/storage-and-plugin-data.md SKILL.md README.md
git commit -m "docs: add storage-and-plugin-data notes and update SKILL.md and README.md"
```
