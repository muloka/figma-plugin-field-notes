# Figma Plugin Field Notes v2 Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand `figma-plugin-field-notes` with a Dual Architecture map, a Storage & Plugin Data domain, a dev-plugin-only UI bridge probe (`probes/ui-iframe/`), two-tier provenance cleanup, existing-note fixes, self-checking probes with their latest live outputs committed, and a strict zero-dependency CI integrity checker (`scripts/check.py`).

**Architecture:** Preserve the single-file-per-domain layout (`SKILL.md` router + `notes/*.md` + `probes/*.js`), placing each domain's compact mental-model table at the top of its note file followed by live-verified runtime traps. Keep all top-level `probes/*.js` UI-less (Scripter/MCP-safe) while isolating browser/iframe probing in a standalone dev-plugin-only `probes/ui-iframe/` folder, gated by a live-probe checkpoint on Figma Desktop `126.11.11` before landing strict `Live-probed` entries.

**Tech Stack:** Markdown, Classic JavaScript (Figma QuickJS sandbox & Chromium iframe), Python 3 stdlib (`unittest`, `re`, `pathlib`, `subprocess`, `html.parser`), GitHub Actions (`ubuntu-latest` with Python 3 + Node).

**Execution Method:** Native (paused — awaiting user go-ahead before execution)

**Spec:** `docs/superpowers/specs/2026-12-03-field-notes-v2-expansion-design.md`

## Global Constraints

- `SKILL.md` must stay ≤ 100 lines and keep `name: figma-plugin-field-notes` frontmatter.
- Keep each `notes/*.md` file focused (~80–160 lines) and preserve all existing `notes/*.md` filenames (retitle `notes/sandbox-and-loader.md` rather than renaming it).
- Zero `package.json` or `node_modules` dependencies.
- All top-level `probes/*.js` must stay strictly UI-less (never call `figma.showUI()`).
- Every `.js` probe file and every inline `<script>` block in `probes/ui-iframe/ui.html` must parse as classic JS (`new vm.Script(code)`) and must NOT match `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m`.
- Every probe must clean up all created scratch nodes, variable collections, root pluginData keys, and `clientStorage` probe keys in `finally`, and report `scratchCleanupOk`.
- Every probe ends with the verbatim self-check block (Task 2, Step 5): an `EXPECTED` object plus `selfCheck()`/`diffShape()`, placed **after** `runProbe`'s definition and before the final `runProbe()` call, so adding it never moves an existing `#L...` anchor. Each `results.checks[name]` becomes `{ expected, actual, drift }` (`drift`: `'behavior'`, `'message'`, or `null`) and `results.summary` is `{ total, matched, behaviorDrift, messageDrift, noExpectation }`.
- New checks ship with **no** `EXPECTED` entry until the Task 4 checkpoint output exists. Never guess an expected value or error string.
- Every result field that holds error text is named `error` or ends in `Error` (never `*Err` or `*Msg`), in existing and new probes alike, so `diffShape()` classifies a changed message as message drift rather than behavior drift.
- Checks whose result depends on state left by an earlier run in the same session (fonts or pages already loaded) set `validOnlyInFreshDevPluginRun: true` in their raw result.
- The latest checkpoint output of each probe is committed to `probes/results/<probe>.json` (overwritten at each checkpoint; git history keeps earlier runs).
- Two-tier provenance on every `### ` entry in `notes/*.md`: `- **Live-probed:** YYYY-MM-DD · Figma Desktop 126.11.11 ...` (with `- **Probe:**` link) or `- **Field-observed:** YYYY-MM ...`; `- **Pending live probe:**` fails strict default CI and is allowed only locally with `--allow-pending`.
- Never stamp `125.7.5` prior-art findings or unverified error strings as `Live-probed` without real Figma Desktop `126.11.11` probe output.

## Review Focus

1. **Inline `<script>` loader-regex bypass in `ui.html`:** A multi-line comment ending in `import` inside `probes/ui-iframe/ui.html`'s `<script>` block breaks Figma's loader just like in `code.js` — `scripts/check.py` must extract and scan inline `<script>` tags, not only `.js` files.
2. **Silently drifted `#L...` probe anchors:** Linking to a non-section line (such as a `try {` line) or shifting probe line numbers without updating `notes/*.md` must fail `scripts/check.py` immediately.
3. **`Pending live probe` leaking onto `main`:** `scripts/check.py` must exit non-zero on `Pending live probe` by default, and pass only when `--allow-pending` is explicitly supplied.
4. **Malformed provenance metadata:** A `Live-probed` entry missing its `- **Probe:**` link, a `Field-observed` entry missing a `YYYY-MM` date, or a legacy `- **Verified:**` bullet must fail `scripts/check.py`.
5. **Orphaned topic notes or bloated `SKILL.md`:** A `notes/*.md` file missing from either `SKILL.md` or `README.md`, or a `SKILL.md` exceeding 100 lines, must fail `scripts/check.py`.
6. **Run context and drift honesty in probe output (manual review):** A probe run under a non-`dynamic-page` host or in a long-lived session must say so in its own output (`meta.detectedDocumentAccess`, `validOnlyInFreshDevPluginRun`), no `EXPECTED` value may be written before checkpoint output backs it, and the self-check block must be byte-identical across probes.

---

## File Structure

- **Create:**
  - `.gitignore` — ignore `__pycache__/` and `.DS_Store` (probe outputs in `probes/results/` **are** committed)
  - `scripts/check.py` — repo integrity validator CLI + importable `check_repo()` function
  - `tests/test_check.py` — `unittest` suite covering all checks and Review Focus cases
  - `.github/workflows/check.yml` — CI running `python3 -m unittest discover -s tests -v` and `python3 scripts/check.py`
  - `probes/manifest.example.json` — minimal scratch dev-plugin manifest for top-level `probes/*.js`
  - `probes/storage-and-plugin-data.js` — UI-less self-checking probe for `pluginData`, `sharedPluginData`, `clone()`, `~100 KB` boundary, and `clientStorage`
  - `probes/ui-iframe/manifest.json`, `probes/ui-iframe/code.js`, `probes/ui-iframe/ui.html` — dev-plugin-only self-checking UI bridge probe
  - `notes/storage-and-plugin-data.md` — Storage Decision Matrix + live-probed traps
  - `probes/results/<probe>.json` (7 files, Task 4) — latest checkpoint output per probe, wrapped with Desktop version, date, and host
- **Modify:**
  - `probes/sandbox-and-loader.js` — add the self-check block; remove the superseded UI-less `figma.ui.postMessage` check 5 (Task 3)
  - `probes/variables-and-tokens.js`, `probes/components-and-slots.js` — add the self-check block
  - `probes/dynamic-page-and-events.js` — add `meta.detectedDocumentAccess`, pre-`loadAllPagesAsync()` `documentchange` check (`validOnlyInFreshDevPluginRun`), and the self-check block
  - `probes/nodes-layout-and-text.js` — add empty `TextNode` `getRangeAllFontNames(0, 0)` check before the first `loadFontAsync()` (`validOnlyInFreshDevPluginRun`), and the self-check block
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
  - `check_probes(root: Path, skip_node: bool = False) -> list[str]`
  - `check_repo(root: Path, skip_node: bool = False, allow_pending: bool = False) -> list[str]`
  - CLI: `python3 scripts/check.py [--skip-node] [--allow-pending] [--probes-only] [--root PATH]` (`node` `vm.Script` validation runs by default; exit `0` when error list is empty, `1` otherwise)

- [ ] **Step 1: Write failing unit tests in `tests/test_check.py`**

Create `tests/test_check.py` using `unittest` and `tempfile.TemporaryDirectory` with a small helper that builds a minimal valid fixture repo (`SKILL.md`, `README.md`, `notes/sample.md`, `probes/sample.js`, `probes/ui-iframe/code.js`, `probes/ui-iframe/ui.html`), calling `check_repo(..., skip_node=True)` for fast fixture tests plus a dedicated `vm.Script` test (skipped only when `node` is not on `PATH`), and pin all 5 Review Focus cases plus happy path:

```python
def test_valid_fixture_passes(self):
    self.assertEqual(check_repo(self.root, skip_node=True), [])

def test_html_inline_script_import_regex_fails(self):
    # ui.html inline <script> containing "// token-import\n// next"
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("ui.html" in e and "import" in e for e in errors))

def test_probe_anchor_not_on_numbered_comment_fails(self):
    # notes/sample.md links to #L3 which is "try {" instead of "// 1. ..."
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("#L3" in e for e in errors))

def test_pending_live_probe_fails_default_and_passes_allow_pending(self):
    # notes/sample.md entry has "- **Pending live probe:** waiting"
    self.assertTrue(any("Pending live probe" in e for e in check_repo(self.root, skip_node=True)))
    self.assertEqual(check_repo(self.root, skip_node=True, allow_pending=True), [])

def test_live_probed_missing_probe_link_and_undated_field_observed_fail(self):
    # Entry A: "- **Live-probed:** 2026-12-03" without "- **Probe:**"
    # Entry B: "- **Field-observed:** Figma Desktop" without YYYY-MM date
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("Entry A" in e and "Probe" in e for e in errors))
    self.assertTrue(any("Entry B" in e and "Field-observed" in e for e in errors))

def test_orphan_note_and_skill_over_100_lines_fail(self):
    # notes/orphan.md not linked in SKILL.md, and SKILL.md has 101 lines
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("orphan.md" in e for e in errors))
    self.assertTrue(any("SKILL.md" in e and "100" in e for e in errors))

def test_top_level_probe_calling_showui_fails(self):
    # probes/sample.js contains "figma.showUI("
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("showUI" in e for e in errors))
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest discover -s tests -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'scripts'` or `check`)

- [ ] **Step 3: Implement `scripts/check.py`**

Implement `scripts/check.py` using only Python 3 stdlib (`argparse`, `html.parser`, `pathlib`, `re`, `shutil`, `subprocess`, `sys`):
- `extract_html_scripts(html_text)`: use `HTMLParser` to capture text inside non-`src` `<script>` tags.
- `check_probes(root, skip_node=False)`:
  - Scan `probes/*.js`, `probes/ui-iframe/code.js`, and inline `<script>` blocks from `probes/ui-iframe/ui.html` against `IMPORT_SCANNER_RE`.
  - Reject `figma.showUI(` in top-level `probes/*.js` (allowed only inside `probes/ui-iframe/`).
  - Unless `skip_node=True`, locate `node` via `shutil.which("node")` and validate each `.js` file and extracted `<script>` block with `node -e "const vm=require('vm'),fs=require('fs'); new vm.Script(fs.readFileSync(0,'utf8'),{filename:process.argv[1]});" <label>` via stdin. If `node` is missing and `skip_node=False`, append an error instructing to install Node or pass `--skip-node`.
- `check_repo(root, skip_node=False, allow_pending=False)`:
  - Run `check_probes(root, skip_node)`.
  - Check `SKILL.md` exists and has `<= 100` lines.
  - Check every `notes/*.md` filename appears in both `SKILL.md` and `README.md`.
  - Parse every `### ` section in `notes/*.md` (including the heading text in error messages so failures pinpoint the entry):
    - Require a provenance bullet matching one of:
      - `^- \*\*Live-probed:\*\* \d{4}-\d{2}-\d{2}\b` (must also contain a `- **Probe:**` link in that section)
      - `^- \*\*Field-observed:\*\* \d{4}-\d{2}(-\d{2})?\b`
      - `^- \*\*Pending live probe:\*\*` (error unless `allow_pending=True`)
    - Validate every `(../probes/<relpath>#L<num>)` link in `notes/*.md`: target file exists, `1 <= num <= len(lines)`, and the target line (trimmed) matches `^//\s*\d+\.\s+\S`.
- CLI entrypoint supports `--skip-node`, `--allow-pending`, `--probes-only`, `--root`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m unittest discover -s tests -v`
Expected: All unit tests PASS.

- [ ] **Step 5: Add `.github/workflows/check.yml`**

Create `.github/workflows/check.yml` triggering on `push` to `main` and `pull_request`, running on `ubuntu-latest`:
- `actions/checkout@v4`
- `python3 -m unittest discover -s tests -v`
- `python3 scripts/check.py`

- [ ] **Step 6: Verify existing probes pass `--probes-only` right now**

Run: `bash -lc 'python3 scripts/check.py --probes-only'` (or `python3 scripts/check.py --probes-only --skip-node` in a node-less sandbox)
Expected: Exit 0 (`OK`).

- [ ] **Step 7: Commit**

```bash
git add scripts/check.py tests/test_check.py .github/workflows/check.yml
git commit -m "chore: add zero-dependency repo integrity checker, tests, and CI workflow"
```

---

### Task 2: UI-less Storage Probe, Self-Checking Drift Output Across Probes, Existing Probe Additions, `.gitignore`, and `probes/manifest.example.json`

**Files:**
- Create: `.gitignore`
- Create: `probes/storage-and-plugin-data.js`
- Create: `probes/manifest.example.json`
- Modify: `probes/dynamic-page-and-events.js`
- Modify: `probes/nodes-layout-and-text.js`
- Modify: `probes/sandbox-and-loader.js`
- Modify: `probes/variables-and-tokens.js`
- Modify: `probes/components-and-slots.js`

**Interfaces:**
- Consumes: `python3 scripts/check.py --probes-only` (Task 1)
- Produces:
  - `.gitignore` (`__pycache__/`, `.DS_Store`)
  - The same verbatim self-check block at the end of all 6 `probes/*.js`: `results.checks[name] = { expected, actual, drift }` (`drift`: `'behavior'`, `'message'`, or `null`) and `results.summary = { total, matched, behaviorDrift, messageDrift, noExpectation }`. Existing checks get `EXPECTED` entries taken from the notes; new checks get none until Task 4.
  - `probes/storage-and-plugin-data.js` numbered checks `// 1.` through `// 6.`
  - `meta.detectedDocumentAccess` + pre-`loadAllPagesAsync()` check in `probes/dynamic-page-and-events.js`
  - Empty `TextNode` check (before loading `Inter Regular`) in `probes/nodes-layout-and-text.js`
  - `probes/manifest.example.json` (`"api": "1.0.0"`, `"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`)

- [ ] **Step 1: Create `.gitignore` and `probes/manifest.example.json`**

- Create `.gitignore` with `__pycache__/` and `.DS_Store`. Do **not** ignore `probes/results/`: Task 4 commits the latest probe outputs there.
- Create `probes/manifest.example.json` with `"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`, `"name": "Field Notes Probe Runner"`, `"api": "1.0.0"`, `"id": "field-notes-probe-runner"`.

- [ ] **Step 2: Create `probes/storage-and-plugin-data.js`**

Follow the classic-JS `async function runProbe()` convention of existing `probes/*.js` (no `figma.showUI()`, `var` declarations, raw results in `results.checks[name]`, error-text fields named `error` or `*Error`, full cleanup in `finally` setting `scratchCleanupOk`, `console.log(JSON.stringify(results, null, 2))`), and end the file with the self-check block from Step 5 with an **empty** `EXPECTED = {}` (filled from checkpoint output in Task 5). Include numbered section comments `// 1.` through `// 6.`:
1. `// 1. setPluginData & setSharedPluginData string-only enforcement and "" key deletion` — test passing `123`, `{ a: 1 }`, and `null` to `node.setPluginData('k', ...)` (capturing exact errors); set `'a'`, confirm key in `getPluginDataKeys()`, set `''`, confirm key removed from `getPluginDataKeys()`. Repeat deletion check for `setSharedPluginData('fn_probe_ns', 'k', '')`.
2. `// 2. getPluginData / getSharedPluginData on missing key` — read nonexistent key and record exact return value + `typeof` + `getPluginDataKeys()`.
3. `// 3. setSharedPluginData namespace validation rules` — test namespaces `""`, `"bad space"`, `"a"`, `"ab"`, `"bad/slash"`, `"fn_valid_ns.1-2"` and record which succeed vs. exact error strings.
4. `// 4. node.clone() inheritance of pluginData and sharedPluginData` — set both on a rectangle, call `rect.clone()`, read both back on the clone.
5. `// 5. Practical per-entry size ceiling (~100 KB boundary) for pluginData and sharedPluginData` — test strings of sizes `64 * 1024`, `95 * 1024`, `100 * 1024`, `128 * 1024` (using `new Array(n + 1).join('x')`), recording accepted/rejected + exact error message, and delete probe keys immediately.
6. `// 6. figma.clientStorage round-trip, undefined, Uint8Array, and non-cloneable value` — use a unique key `'__field_notes_probe_cs__'` cleaned up in `finally` via `await figma.clientStorage.deleteAsync(csKey)`; test plain object, `new Uint8Array([1, 2, 3])`, `undefined`, and `function() {}`, recording round-trip shapes and any errors plus `keysAsync()` presence before/after delete.

- [ ] **Step 3: Update `probes/dynamic-page-and-events.js`**

- Add `meta.detectedDocumentAccess` derived from check 1 (`'dynamic-page'` if `figma.getNodeById` threw with `'dynamic-page'` in the message, otherwise `'legacy-or-full-document'`). Compute it at the end of `runProbe`, on the line before `selfCheck(results, EXPECTED)`, so it reads the raw check value and adds no lines between numbered checks.
- Insert a new numbered check `// 6. figma.on('documentchange') before loadAllPagesAsync()` right before `await figma.loadAllPagesAsync()` (renumbering the unbound-variable check to `// 7.` and detached-node check to `// 8.`): try `figma.on('documentchange', noop)` inside `try/catch`, removing `noop` in `finally` if it didn't throw, and record `{ threw, error, validOnlyInFreshDevPluginRun: true }`. In a long-lived host (Scripter, an MCP bridge) an earlier run may already have loaded every page, so `threw: false` there proves nothing.
- The self-check block is added in Step 5. This new check gets no `EXPECTED` entry until Task 5.

- [ ] **Step 4: Update `probes/nodes-layout-and-text.js`**

- Insert a new numbered check `// 5. Empty TextNode getRangeAllFontNames(0, 0) and unloaded default font` **before** the existing font-loading check (renumbering multi-style text + font spacing to `// 6.`, reparenting to `// 7.`, and `absoluteRenderBounds` to `// 8.`):
  1. Create a fresh `TextNode` (`emptyText = figma.createText()`; append to `root`) before any `figma.loadFontAsync()` call runs in this probe.
  2. Record `charactersLength` (`0`), `rangeFonts` (`emptyText.getRangeAllFontNames(0, emptyText.characters.length)`), `fontName` (`emptyText.fontName`), and try `emptyText.characters = 'x'` without loading `emptyText.fontName`, recording `{ threw, error }`.
  3. Set `validOnlyInFreshDevPluginRun: true` on the result: in a long-lived host, an earlier run may already have loaded the default font.
- The self-check block is added in Step 5. This new check gets no `EXPECTED` entry until Task 5.

- [ ] **Step 5: Add the self-check block to all 6 top-level probes**

In each of the 6 `probes/*.js`:
- Add `selfCheck(results, EXPECTED);` inside `runProbe`, after the `finally` block and immediately before `console.log(JSON.stringify(results, null, 2))`. Every probe already has this line after all of its numbered checks, so no `#L...` anchor moves.
- Between the closing `}` of `runProbe` and the final `runProbe();` line, add a `var EXPECTED = { ... };` object and then this helper, copied **verbatim** (identical in every probe):

```js
// Self-check block: copy verbatim into every probe, after runProbe() is defined.
// Wraps each results.checks entry as { expected, actual, drift }, where drift is
// 'behavior', 'message', or null. A mismatch on a key named "error" or ending in
// "Error" is message drift; any other mismatch is behavior drift.
function selfCheck(results, expectedByCheck) {
  var summary = { total: 0, matched: 0, behaviorDrift: [], messageDrift: [], noExpectation: [] };
  for (var name in results.checks) {
    var actual = results.checks[name];
    var hasExpectation = Object.prototype.hasOwnProperty.call(expectedByCheck, name);
    var entry = { expected: hasExpectation ? expectedByCheck[name] : null, actual: actual, drift: null };
    summary.total++;
    if (!hasExpectation) {
      summary.noExpectation.push(name);
    } else {
      var found = { behavior: [], message: [] };
      diffShape(name, actual, expectedByCheck[name], found);
      if (found.behavior.length) {
        entry.drift = 'behavior';
        entry.mismatches = found.behavior;
        summary.behaviorDrift.push(name);
      } else if (found.message.length) {
        entry.drift = 'message';
        entry.mismatches = found.message;
        summary.messageDrift.push(name);
      } else {
        summary.matched++;
      }
    }
    results.checks[name] = entry;
  }
  results.summary = summary;
}

function diffShape(path, actual, want, found) {
  if (want !== null && typeof want === 'object' && !Array.isArray(want)) {
    for (var key in want) {
      diffShape(path + '.' + key, actual !== null && actual !== undefined ? actual[key] : undefined, want[key], found);
    }
    return;
  }
  if (JSON.stringify(actual) === JSON.stringify(want)) return;
  var leaf = path.slice(path.lastIndexOf('.') + 1);
  var bucket = leaf === 'error' || /Error$/.test(leaf) ? found.message : found.behavior;
  bucket.push({ path: path, expected: want, actual: actual });
}
```

- `EXPECTED` maps check names to **partial** shapes; only listed keys are compared. Fill entries for existing checks from the values and error strings quoted in the matching `notes/*.md` entry, and include only stable fields: never node IDs, generated property-key suffixes (`Label#2031:27`), variable IDs, or timings. Example for `probes/dynamic-page-and-events.js`:

```js
var EXPECTED = {
  syncGetNodeById: { threw: true, error: 'Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.' },
  skipInvisibleInstanceChildren: { defaultValue: false },
  documentChangeOnUnboundVariable: { capturedCount: 0 }
};
```

- If a note paraphrases an error rather than quoting it, still use the note's text. The Task 4 run will report it as message drift, and Task 5 replaces both the note and `EXPECTED` with the exact observed string.
- Leave new checks (storage probe, dynamic check 6, nodes check 5) out of `EXPECTED` so they show up under `noExpectation`.
- In `probes/components-and-slots.js`, rename the `cleanRoundTripErr` result key (line 191) to `cleanRoundTripError` so it follows the error-field naming rule. The local variable can keep its name; this is a same-line change, so no anchor moves.

- [ ] **Step 6: Validate all probes with `scripts/check.py --probes-only`**

Run: `bash -lc 'python3 scripts/check.py --probes-only'`
Expected: Exit 0 (`OK`), including `node` `vm.Script` parse validation on all 6 probes. Also confirm the self-check block is identical everywhere (the `awk` range stops at the block's second top-level `}`, so whatever follows the block doesn't matter):

```bash
for f in probes/*.js; do awk '/^\/\/ Self-check block/{f=1} f{print} f&&/^}$/{if(++n==2)exit}' "$f" | md5sum; done
```

Expected: one hash, six times.

- [ ] **Step 7: Commit**

```bash
git add .gitignore probes/manifest.example.json probes/storage-and-plugin-data.js probes/dynamic-page-and-events.js probes/nodes-layout-and-text.js probes/sandbox-and-loader.js probes/variables-and-tokens.js probes/components-and-slots.js
git commit -m "feat: add storage probe, self-checks across probes, and example manifest"
```

---

### Task 3: Dev-Plugin-Only UI Bridge Probe (`probes/ui-iframe/`)

**Files:**
- Create: `probes/ui-iframe/manifest.json`
- Create: `probes/ui-iframe/code.js`
- Create: `probes/ui-iframe/ui.html`
- Modify: `probes/sandbox-and-loader.js` (remove the superseded check 5)

**Interfaces:**
- Consumes: `python3 scripts/check.py --probes-only` (Task 1), the self-check block (Task 2, Step 5)
- Produces:
  - Self-contained 3-file dev plugin (`probes/ui-iframe/{manifest.json,code.js,ui.html}`) with numbered section comments `// 1.`..`// 5.` in `ui.html` / `code.js` so `notes/sandbox-and-loader.md` and `notes/ui-iframe-and-os.md` can link exact `#L...` anchors.

- [ ] **Step 1: Create `probes/ui-iframe/manifest.json`**

Include `"name": "Field Notes UI Iframe Probe (Dev Plugin Only)"`, `"id": "field-notes-ui-iframe-probe"`, `"api": "1.0.0"`, `"main": "code.js"`, `"ui": "ui.html"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`.

- [ ] **Step 2: Create `probes/ui-iframe/code.js`**

Classic JS with top warning comment (`// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI)`):
- `// 1. Open UI iframe and wait for UI_READY handshake` — calls `figma.showUI(__html__, { width: 520, height: 420, themeColors: true })`.
- `// 2. Send SceneNode proxy and Uint8Array across postMessage` — on `UI_READY`, creates one temp frame `__field_notes_probe_ui__`, sends `{ type: 'RUN_UI_CHECKS', node: tempFrame, bytes: new Uint8Array([1, 2, 3]), plain: { ok: true } }`, and tracks whether an unwrapped `parent.postMessage({ type: 'UNWRAPPED_TEST' }, '*')` message ever reaches `figma.ui.onmessage`.
- On `UI_RESULTS`, removes `tempFrame` inside `try/finally`, merges `meta` (`editorType`, `apiVersion`, `unwrappedMessageReceived`, `scratchCleanupOk`) into the JSON payload, runs `selfCheck(fullResults, EXPECTED)`, logs `JSON.stringify(fullResults, null, 2)` to console, and sends `SHOW_FINAL_JSON` back to `ui.html`.
- Ends with the verbatim self-check block from Task 2, Step 5, with an empty `var EXPECTED = {};` (filled from checkpoint output in Task 5). `EXPECTED` lives in `code.js`, not `ui.html`.
- On `CLOSE_PLUGIN`, calls `figma.closePlugin()`.
- **Never hang, never leak the temp frame:**
  - Start a 5-second timeout right after `figma.showUI()`. If `UI_RESULTS` has not arrived when it fires, remove `tempFrame` (if created), set `meta.timedOut: true` and `meta.handshakeStage` (`'awaiting-ui-ready'` or `'awaiting-ui-results'`), run `selfCheck()` on whatever arrived, and log it. Clear the timeout when `UI_RESULTS` arrives.
  - Register `figma.on('close', ...)` to remove `tempFrame` if it still exists, covering the case where the window is closed mid-run. Keep that handler synchronous.
  - `scratchCleanupOk` reflects whichever path removed the frame.

- [ ] **Step 3: Create `probes/ui-iframe/ui.html`**

Minimal self-contained HTML + inline classic-JS `<script>` (no external assets, no `import` regex matches) with numbered comments:
- `// 1. Iframe origin, location protocol, and secure-context metadata` — records `userAgent`, `window.origin`, `window.location.protocol`, `window.isSecureContext`, and `document.documentElement.className`.
- `// 2. Received SceneNode proxy vs Uint8Array postMessage serialization` — records `Object.keys(msg.node)`, `msg.node.id`, `msg.node.name`, `msg.bytes instanceof Uint8Array`, `Array.from(msg.bytes)`, and `msg.plain`.
- `// 3. Non-secure-context crypto API availability (crypto vs crypto.subtle & randomUUID)` — records `typeof crypto`, `typeof crypto.getRandomValues` + test call, `typeof crypto.subtle`, `typeof crypto.randomUUID`.
- `// 4. Browser storage APIs in data:-URL null-origin iframe (localStorage, sessionStorage, indexedDB)` — for `localStorage` and `sessionStorage`, put the **property read itself** (`window.localStorage`) inside the `try`, not only `setItem`/`getItem`, because reading the property can throw in a `data:`-URL page. Check `'indexedDB' in window`, then call `indexedDB.open('__fn_probe__', 1)` inside a sync `try/catch` and attach `onerror`, `onsuccess`, and `onblocked`; settle after the first callback or a 2-second timeout (recording `{ settled: false }` on timeout). If `onsuccess` ever fires, close the database and call `indexedDB.deleteDatabase('__fn_probe__')`. Record `'storage' in navigator`. The 2-second limit stays under `code.js`'s 5-second timeout.
- Each numbered check runs in its own `try/catch`, so one failing check never blocks `UI_RESULTS`. Error-text fields are named `error` or `*Error`.
- `// 5. Browser worker, network, and rendering APIs + unwrapped postMessage envelope check` — records `typeof WebSocket`, `URL`, `TextEncoder`, `Worker`, `HTMLCanvasElement`; sends an unwrapped `parent.postMessage({ type: 'UNWRAPPED_TEST' }, '*')` right before sending `{ pluginMessage: { type: 'UI_RESULTS', checks } }` (after a short 50 ms tick so `code.js` can detect if the unwrapped message arrived).
- Renders a compact `<pre>` showing the final JSON sent back by `code.js` (with `{ expected, actual, drift }` per check and the `summary`) + "Copy JSON" (using the `:focus-visible`-safe textarea fallback) + "Close" button.

- [ ] **Step 4: Remove the superseded UI-less `postMessage` check from `probes/sandbox-and-loader.js`**

Delete check `// 5. Posting a SceneNode or Uint8Array via figma.ui.postMessage (requires an open UI)` and its two `try/catch` blocks. In a UI-less probe it can only skip (dev plugin) or report on the host's own UI (Scripter/MCP); `probes/ui-iframe/` now verifies what `ui.html` actually receives. It is the last numbered check, so no `#L...` anchor in `notes/sandbox-and-loader.md` moves.

- [ ] **Step 5: Validate with `scripts/check.py --probes-only`**

Run: `bash -lc 'python3 scripts/check.py --probes-only'`
Expected: Exit 0 (`OK`), confirming both `code.js` and inline `<script>` in `ui.html` pass Figma's loader regex and `node` `vm.Script`. Then confirm `code.js` carries the identical self-check block:

```bash
for f in probes/*.js probes/ui-iframe/code.js; do awk '/^\/\/ Self-check block/{f=1} f{print} f&&/^}$/{if(++n==2)exit}' "$f" | md5sum; done
```

Expected: one hash, seven times.

- [ ] **Step 6: Commit**

```bash
git add probes/ui-iframe/manifest.json probes/ui-iframe/code.js probes/ui-iframe/ui.html probes/sandbox-and-loader.js
git commit -m "feat: add dev-plugin-only UI iframe & postMessage bridge probe"
```

---

### Task 4: Live-Probe Checkpoint on Figma Desktop `126.11.11` (All 7 Probes)

**Files:**
- Create: `probes/results/storage-and-plugin-data.json`, `probes/results/dynamic-page-and-events.json`, `probes/results/nodes-layout-and-text.json`, `probes/results/sandbox-and-loader.json`, `probes/results/variables-and-tokens.json`, `probes/results/components-and-slots.json`, `probes/results/ui-iframe.json`

**Interfaces:**
- Consumes: All 7 probes from Tasks 2 & 3.
- Produces: Live JSON outputs from Figma Desktop `126.11.11` for all 7 probes:
  1. `probes/storage-and-plugin-data.js`
  2. `probes/ui-iframe/` (imported via **Plugins → Development → Import plugin from manifest…**)
  3. `probes/dynamic-page-and-events.js` (including `meta.detectedDocumentAccess` and check 6 pre-`loadAllPagesAsync()` error)
  4. `probes/nodes-layout-and-text.js` (including check 5 empty `TextNode` `getRangeAllFontNames(0, 0)` + unloaded font error)
  5. `probes/sandbox-and-loader.js`
  6. `probes/variables-and-tokens.js`
  7. `probes/components-and-slots.js`

- [ ] **Step 1: Pause and request live Figma Desktop `126.11.11` runs from the maintainer**

Provide concise instructions to run all 7 probes in a scratch file on Figma Desktop `126.11.11`:
- Run each top-level probe as a **fresh dev-plugin run** from `probes/manifest.example.json` (copy the probe to `probe.js`), stopping the previous run before starting the next. Do not use Scripter or an MCP bridge for the checkpoint: their host `documentAccess` and already-loaded fonts/pages make `validOnlyInFreshDevPluginRun` checks meaningless.
- Import and run `probes/ui-iframe/` as its own dev plugin.
- Return the 7 JSON outputs (from **Plugins → Development → Open Console**) plus the exact Figma Desktop version from Figma's About dialog. Probes cannot read it; `figma.apiVersion` is the manifest API version.
- Ask whether the maintainer has context for the `~1 minute` `documentchange` lag entry (file size, plugin, focused vs. background). If not, Task 5 softens it.

- [ ] **Step 2: Check the outputs before anything is stamped**

For each output:
- `scratchCleanupOk` is `true`.
- `probes/dynamic-page-and-events.js`: `meta.detectedDocumentAccess === 'dynamic-page'`. Anything else means the run used the wrong host; re-run before continuing.
- `summary.behaviorDrift` on an existing check: Figma's behavior changed (or the note was wrong). Task 5 rewrites that entry from the new output instead of stamping it.
- `summary.messageDrift`: the note paraphrased or Figma reworded the error. Task 5 copies the exact observed string into both the note and `EXPECTED`.
- `summary.noExpectation` lists exactly the new checks (storage probe, dynamic check 6, nodes check 5, all of `ui-iframe`).

- [ ] **Step 3: Save and commit the outputs**

Write each output to `probes/results/<probe>.json` (`ui-iframe.json` for the dev-plugin probe), wrapping the verbatim console output:

```json
{
  "figmaDesktopVersion": "126.11.11",
  "runDate": "YYYY-MM-DD of the run",
  "host": "fresh dev plugin (probes/manifest.example.json)",
  "output": { "...": "verbatim probe output" }
}
```

These files are overwritten at each future checkpoint; git history keeps earlier runs.

```bash
git add probes/results/
git commit -m "chore: record Figma Desktop 126.11.11 probe outputs"
```

---

### Task 5: Migrate Existing Notes to Two-Tier Provenance & Apply Dual-Architecture / Live-Probed Updates

**Files:**
- Modify: `notes/sandbox-and-loader.md`
- Modify: `notes/ui-iframe-and-os.md`
- Modify: `notes/dynamic-page-and-events.md`
- Modify: `notes/nodes-layout-and-text.md`
- Modify: `notes/variables-and-tokens.md`
- Modify: `notes/components-and-slots.md`
- Modify: all 6 `probes/*.js` and `probes/ui-iframe/code.js` (`EXPECTED` entries only)

**Interfaces:**
- Consumes: Exact live-probed `126.11.11` outputs committed in `probes/results/` (Task 4) + numbered line anchors in `probes/*.js` and `probes/ui-iframe/{code.js,ui.html}`. Stamp dates come from each output's `runDate`; the `2026-12-03` examples below assume the run happened that day.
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

- In `notes/dynamic-page-and-events.md`: update `figma.on('documentchange')` entry with exact `126.11.11` error from Task 4 + updated `#L...` anchor; for the undated `~1 minute` `documentchange` lag entry, attach the maintainer's context from Task 4 if given, otherwise soften it to describe noticeable async delivery delay without an unverified hard number; refresh anchors for renumbered checks; stamp all probed entries `Live-probed: 2026-12-03 · Figma Desktop 126.11.11 ...` and drop `Toko Relay`.
- In `notes/nodes-layout-and-text.md`: add `Array.isArray(node.fills)` guard to the frozen `fills` snippet; update `figma.mixed` text-font entry with the `126.11.11`-probed empty `TextNode` `getRangeAllFontNames(0, 0)` fallback + refreshed `#L...` anchors; stamp all entries `Live-probed: 2026-12-03 · Figma Desktop 126.11.11 ...`.

- [ ] **Step 4: Migrate provenance in `notes/variables-and-tokens.md` and `notes/components-and-slots.md`**

- Convert `- **Verified:**` → `- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11 ...` (on all re-validated probed entries from Task 4) and `- **Field-observed:** 2026-12 · Multi-editor plugin ...` (for the `editorType` entry, dropping `Toko Relay`).
- Also stamp `Figma Desktop 126.11.11` on re-validated entries in `notes/sandbox-and-loader.md`. The self-check block moves no anchors; only the renumbered checks in `probes/dynamic-page-and-events.js` and `probes/nodes-layout-and-text.js` need refreshed `#L...` anchors.
- Any entry whose check showed `behaviorDrift` in Task 4 is rewritten from the new output rather than stamped.

- [ ] **Step 5: Lock expectations from the checkpoint output**

- Add `EXPECTED` entries for every check listed under `summary.noExpectation` in `probes/results/*.json` (stable fields only: no node IDs, generated keys, variable IDs, or timings), in the 6 `probes/*.js` and `probes/ui-iframe/code.js`.
- For every check under `summary.messageDrift`, replace the expected string with the exact observed one (and fix the matching note in Steps 1–4).
- `EXPECTED` sits below `runProbe`, so these edits move no anchors. Re-running the probes now would report zero drift; that is confirmed at the next checkpoint, not now.

- [ ] **Step 6: Verify probes + anchors check**

Run: `bash -lc 'python3 scripts/check.py'`
Expected: Passes all 6 updated files (zero errors on existing 6 notes and all 7 probes).

- [ ] **Step 7: Commit**

```bash
git add notes/sandbox-and-loader.md notes/ui-iframe-and-os.md notes/dynamic-page-and-events.md notes/nodes-layout-and-text.md notes/variables-and-tokens.md notes/components-and-slots.md probes/*.js probes/ui-iframe/code.js
git commit -m "docs: add dual-architecture map, refresh 126.11.11 live-probed traps, and standardize provenance"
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
- Widen line 39 from `probes/*.js` to everything under `probes/` (`*.js`, `ui-iframe/`, `results/*.json`): agents do not load any of it into context unless actively re-verifying against live Figma Desktop, and when re-verifying they compare against `probes/results/<probe>.json`.
- Fix line 45 ("Adding New Notes"), which still tells agents to add `- **Verified:**` metadata that `scripts/check.py` now rejects: say `- **Live-probed:** YYYY-MM-DD · Figma Desktop <version> ...` with a `- **Probe:**` link, or `- **Field-observed:** YYYY-MM ...`, and say to add the check's `EXPECTED` entry only from live output.
- Fix line 46 ("top-10 item" → "an existing red flag").

- [ ] **Step 3: Update `README.md`**

- Update **Inclusion bar** to include compact cross-cutting mental models/decision matrices alongside empirical runtime traps.
- Update **Topics** table (7 topics, including Storage & plugin data and updated Dual architecture & UI descriptions).
- Document the **two-tier provenance standard** (`Live-probed` vs. `Field-observed`).
- Update **Running the probes** section:
  - Reference `probes/manifest.example.json` for top-level UI-less `probes/*.js` and note that probes omit `figma.closePlugin()` for Scripter/MCP compatibility.
  - Add a clearly separated subsection for the **dev-plugin-only** `probes/ui-iframe/` probe (warning not to run it in Scripter/MCP).
  - Explain how to read a probe's `summary` (`behaviorDrift` vs. `messageDrift`, `noExpectation`), that the latest outputs live in `probes/results/` (overwritten per checkpoint; `git diff <old> <new> -- probes/results/` compares releases), and that `validOnlyInFreshDevPluginRun` checks and all of `probes/dynamic-page-and-events.js` need a fresh dev-plugin run.
  - Document `python3 scripts/check.py` (and `--allow-pending` for local WIP, `--skip-node` for node-less sandboxes).
- Update **Contributing** to match: the two-tier provenance format instead of free-form "record the date" guidance, the error-field naming rule (`error` / `*Error`), adding a check's `EXPECTED` entry only from live output, and committing the run's output to `probes/results/`.
- Add a short **Planned & welcome topics** section (`manifest.json` `networkAccess` & CORS, images/exports & binary limits, styles/effects/paints, multi-editor FigJam/Slides/Dev Mode quirks) without creating empty placeholder files.

- [ ] **Step 4: Run full strict verification**

Run:
```bash
python3 -m unittest discover -s tests -v
bash -lc 'python3 scripts/check.py'
wc -l SKILL.md notes/*.md
```
Expected:
- All `unittest` tests PASS.
- `python3 scripts/check.py` exits `0` with zero errors (strict mode with `node` `vm.Script` enabled and no `--allow-pending`).
- `SKILL.md` ≤ 100 lines.

- [ ] **Step 5: Commit**

```bash
git add notes/storage-and-plugin-data.md SKILL.md README.md
git commit -m "docs: add storage-and-plugin-data notes and update SKILL.md and README.md"
```
