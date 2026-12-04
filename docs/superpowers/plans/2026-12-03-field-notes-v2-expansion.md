# Figma Plugin Field Notes v2 Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand `figma-plugin-field-notes` with a Dual Architecture map, a Storage & Plugin Data domain, a dev-plugin-only UI bridge probe (`probes/ui-iframe/`), two-tier provenance cleanup, existing-note fixes, self-checking probes with their latest live outputs committed, and a strict zero-dependency CI integrity checker (`scripts/check.py`).

**Architecture:** Preserve the single-file-per-domain layout (`SKILL.md` router + `notes/*.md` + `probes/*.js`), placing each domain's compact mental-model table at the top of its note file followed by live-verified runtime traps. Keep all top-level `probes/*.js` UI-less (Scripter/MCP-safe) while isolating browser/iframe probing in a standalone dev-plugin-only `probes/ui-iframe/` folder, gated by a live-probe checkpoint on Figma Desktop `126.11.11` before landing strict `Live-probed` entries.

**Tech Stack:** Markdown, Classic JavaScript (Figma QuickJS sandbox & Chromium iframe), Python 3 stdlib (`unittest`, `re`, `pathlib`, `subprocess`, `html.parser`), GitHub Actions (`ubuntu-latest` with Python 3 + Node).

**Execution Method:** Native (paused — awaiting user go-ahead before execution)

**Spec:** `docs/superpowers/specs/2026-12-03-field-notes-v2-expansion-design.md`

**Revised 2026-12-04:** Folds in two pre-execution reviews (Review Focus items 7–9 and the changes they drive). Where this plan and the spec disagree — split `ui-iframe` payload messages, `<id>` normalization in `diffShape()`, `finishProbe()`, the exact storage size search, table `Source` columns, CI workflow timing, `<desktop-version>` — follow this plan until the spec is synced.

## Global Constraints

- `SKILL.md` must stay ≤ 100 lines and keep `name: figma-plugin-field-notes` frontmatter.
- Keep each `notes/*.md` file focused (~80–160 lines) and preserve all existing `notes/*.md` filenames (retitle `notes/sandbox-and-loader.md` rather than renaming it).
- Zero `package.json` or `node_modules` dependencies.
- All top-level `probes/*.js` must stay strictly UI-less (never call `figma.showUI()`).
- Every `.js` probe file and every inline `<script>` block in `probes/ui-iframe/ui.html` must parse as classic JS (`new vm.Script(code)`) and must NOT match `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m`.
- Every probe must clean up all created scratch nodes, variable collections, root pluginData keys, and `clientStorage` probe keys in `finally`, and report `scratchCleanupOk`.
- Every probe ends with the verbatim self-check block (Task 2, Step 5): `var PROBE` and `var EXPECTED`, then `finishProbe()`/`selfCheck()`/`diffShape()`/`normalizeIds()` between the `// Self-check block:` and `// End self-check block` markers, placed **after** `runProbe`'s definition and before the final `runProbe()` call, so adding it never moves an existing `#L...` anchor. Each `results.checks[name]` becomes `{ expected, actual, drift }` (`drift`: `'behavior'`, `'message'`, or `null`) and `results.summary` is `{ total, matched, behaviorDrift, messageDrift, noExpectation }`. `scripts/check.py` fails if the block is missing from, or differs between, any of the 7 probe scripts.
- **A live run never loses its output.** In each probe, the outer `} finally {` of `runProbe` becomes `} catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {`, every `console.log(JSON.stringify(results, null, 2));` inside `runProbe` becomes `finishProbe(results);`, and the final `runProbe();` becomes `runProbe().catch(...)` — each on its existing line, so no anchor moves. `finishProbe()` stamps `meta.probe` (so a stale cached dev-plugin run is caught), runs `selfCheck()` inside `try/catch` (`results.selfCheckError`), and always logs.
- New checks ship with **no** `EXPECTED` entry until the Task 4 checkpoint output exists. Never guess an expected value or error string.
- `EXPECTED` holds only values that are stable across runs, accounts, and themes. Figma IDs (`digits:digits` — node, instance, variable, and mode IDs, and component-property key suffixes) are written as `<id>`; `diffShape()` normalizes them on both sides before comparing. Never include plan-tier values (`modeLimit`), timings, user agents, or theme class names.
- Every result field that holds error text is named `error` or ends in `Error` (never `*Err` or `*Msg`), in existing and new probes alike, so `diffShape()` classifies a changed message as message drift rather than behavior drift.
- Checks whose result depends on state left by an earlier run in the same session (fonts or pages already loaded) set `validOnlyInFreshDevPluginRun: true` in their raw result.
- The latest checkpoint output of each probe is committed to `probes/results/<probe>.json` (overwritten at each checkpoint; git history keeps earlier runs).
- **`<desktop-version>`** is the Figma Desktop version read from Figma's About dialog at the Task 4 run. `126.11.11` is expected, but Figma Desktop updates itself; every stamp, results wrapper, and commit message below uses the version actually read, and where this plan says `126.11.11` it means `<desktop-version>`.
- Two-tier provenance on every `### ` entry in `notes/*.md`: `- **Live-probed:** YYYY-MM-DD · Figma Desktop <desktop-version> ...` (with a `- **Probe:**` link to a probe **file** and `#L<num>`) or `- **Field-observed:** YYYY-MM ...`; `- **Pending live probe:**` fails strict default CI and is allowed only locally with `--allow-pending`; a leftover `- **Verified:**` bullet always fails.
- Opening mental-model tables (Dual-Sandbox Capability Map, Storage Decision Matrix) sit under a `## ` heading, never `### `, and carry a `Source` column naming each row's evidence: `probe: <file> <check name>`, `docs`, or `field-observed YYYY-MM`. A row never cites a probe check that doesn't test it.
- Never stamp `125.7.5` prior-art findings or unverified error strings as `Live-probed` without real Figma Desktop `<desktop-version>` probe output.

## Review Focus

1. **Inline `<script>` loader-regex bypass in `ui.html`:** A multi-line comment ending in `import` inside `probes/ui-iframe/ui.html`'s `<script>` block breaks Figma's loader just like in `code.js` — `scripts/check.py` must extract and scan inline `<script>` tags, not only `.js` files.
2. **Silently drifted `#L...` probe anchors:** Linking to a non-section line (such as a `try {` line) or shifting probe line numbers without updating `notes/*.md` must fail `scripts/check.py` immediately.
3. **`Pending live probe` leaking onto `main`:** `scripts/check.py` must exit non-zero on `Pending live probe` by default, and pass only when `--allow-pending` is explicitly supplied.
4. **Malformed provenance metadata:** A `Live-probed` entry missing its `- **Probe:**` link (or whose link names a folder or has no `#L<num>`), a `Field-observed` entry missing a `YYYY-MM` date, or a `- **Verified:**` bullet anywhere in a note — even beside a valid `Live-probed` bullet — must fail `scripts/check.py`. Headings inside fenced code blocks are not entries.
5. **Orphaned topic notes or bloated `SKILL.md`:** A `notes/*.md` file missing from either `SKILL.md` or `README.md`, or a `SKILL.md` exceeding 100 lines, must fail `scripts/check.py`.
6. **Run context and drift honesty in probe output (manual review):** A probe run under a non-`dynamic-page` host or in a long-lived session must say so in its own output (`meta.detectedDocumentAccess`, `validOnlyInFreshDevPluginRun`), and no `EXPECTED` value may be written before checkpoint output backs it. Self-check block parity is enforced by `scripts/check.py`.
7. **IDs and account-dependent values in `EXPECTED`:** Error strings that embed a node or mode ID (`detachedNodeRead.nameError`, `variableAlias.bareStringOnColorError`) and results that hold variable IDs (`variableAlias.aliasObjectStored`, `bareStringOnStringStored`) would report drift on every run if copied verbatim. `diffShape()` normalizes `digits:digits` to `<id>`, and plan-tier results (`modeLimit`) stay out of `EXPECTED`.
8. **Never lose a live run:** An unexpected throw outside a check's own `try` (`dynamic-page-and-events.js:62` `loadAllPagesAsync`, `nodes-layout-and-text.js:78` and `:94–95` font load and `characters` write) or inside `selfCheck()` must still log output carrying `fatalError` / `selfCheckError`. Every output names its probe (`meta.probe`) so a stale cached dev-plugin run is caught in Task 4, and the `ui-iframe` probe posts each payload separately so one failing `postMessage` can't sink the UI run.
9. **Every table claim has a source:** Opening tables sit outside `### ` entries, so their `Source` column is their only provenance; `scripts/check.py` fails a notes table without one, and Task 5/6 review confirms each `probe:` cell names a check that actually tests it.

---

## File Structure

- **Create:**
  - `.gitignore` — ignore `__pycache__/`, `.DS_Store`, and stray probe-runner copies `/probes/probe.js` and `/probes/manifest.json` (probe outputs in `probes/results/` **are** committed)
  - `scripts/check.py` — repo integrity validator CLI + importable `check_repo()` function
  - `tests/test_check.py` — `unittest` suite covering all checks and Review Focus cases
  - `.github/workflows/check.yml` (Task 6, so every commit on the branch stays green) — CI running `python3 -m unittest discover -s tests -v` and `python3 scripts/check.py`
  - `probes/manifest.example.json` — minimal scratch dev-plugin manifest for top-level `probes/*.js`
  - `probes/storage-and-plugin-data.js` — UI-less self-checking probe for `pluginData`, `sharedPluginData`, `clone()`, `~100 KB` boundary, and `clientStorage`
  - `probes/ui-iframe/manifest.json`, `probes/ui-iframe/code.js`, `probes/ui-iframe/ui.html` — dev-plugin-only self-checking UI bridge probe
  - `notes/storage-and-plugin-data.md` — Storage Decision Matrix + live-probed traps
  - `probes/results/<probe>.json` (7 files, Task 4) — latest checkpoint output per probe, wrapped with Desktop version, date, and host
- **Modify:**
  - `probes/sandbox-and-loader.js` — add the self-check block; replace the superseded UI-less `figma.ui.postMessage` check 5 with a browser-only-globals check (Task 3)
  - `probes/variables-and-tokens.js`, `probes/components-and-slots.js` — add the self-check block
  - `probes/dynamic-page-and-events.js` — add `meta.detectedDocumentAccess`, pre-`loadAllPagesAsync()` `documentchange` check (`validOnlyInFreshDevPluginRun`), and the self-check block
  - `probes/nodes-layout-and-text.js` — add empty `TextNode` `getRangeAllFontNames(0, 0)` check before the first `loadFontAsync()` (`validOnlyInFreshDevPluginRun`), and the self-check block
  - `notes/sandbox-and-loader.md` — retitle `# Dual architecture, sandbox & loader`, add capability table + bridge traps + provenance migration
  - `notes/ui-iframe-and-os.md` — add `<desktop-version>` non-secure-context API traps and migrate provenance (Task 5); move the `clientStorage` entry out (Task 6, same commit that creates its new home)
  - `notes/dynamic-page-and-events.md` — stamp live-probed `loadAllPagesAsync()` error, refresh anchors, migrate provenance
  - `notes/nodes-layout-and-text.md` — add `Array.isArray(node.fills)` guard, empty `TextNode` safe pattern, refresh anchors, migrate provenance
  - `notes/variables-and-tokens.md`, `notes/components-and-slots.md` — migrate provenance bullets, drop `Toko Relay`
  - `SKILL.md`, `README.md` — update router, red flags, inclusion bar, topic table, probe instructions, and roadmap

---

### Task 1: Repo Integrity Checker (`scripts/check.py`) and Unit Tests (`tests/test_check.py`)

**Files:**
- Create: `scripts/check.py`
- Create: `tests/test_check.py`

The CI workflow is added in Task 6: strict mode fails on the existing `- **Verified:**` bullets until Task 5 migrates them, so adding it now would leave every commit on the branch red.

**Interfaces:**
- Produces in `scripts/check.py`:
  - `IMPORT_SCANNER_RE: re.Pattern` (`r"^(.*)\bimport\s*(\(|//|/\*|<!--|-->)"`, `re.MULTILINE`)
  - `extract_html_scripts(html_text: str) -> list[str]`
  - `check_probes(root: Path, skip_node: bool = False) -> list[str]`
  - `check_repo(root: Path, skip_node: bool = False, allow_pending: bool = False) -> list[str]`
  - CLI: `python3 scripts/check.py [--skip-node] [--allow-pending] [--probes-only] [--root PATH]` (`node` `vm.Script` validation runs by default; exit `0` when error list is empty, `1` otherwise)

- [ ] **Step 1: Write failing unit tests in `tests/test_check.py`**

Create `tests/test_check.py` using `unittest` and `tempfile.TemporaryDirectory` with a small helper that builds a minimal valid fixture repo (`SKILL.md`, `README.md`, `notes/sample.md` with one `## ` table carrying a `Source` column, `probes/sample.js`, `probes/ui-iframe/code.js`, `probes/ui-iframe/ui.html`; `sample.js` and `code.js` carry an identical minimal block between `// Self-check block:` and `// End self-check block`), calling `check_repo(..., skip_node=True)` for fast fixture tests plus a dedicated `vm.Script` test (skipped only when `node` is not on `PATH`), and pin the Review Focus cases plus happy path:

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

def test_verified_bullet_fails_even_beside_live_probed(self):
    # Entry has a valid Live-probed + Probe pair AND a "- **Verified:** ..." bullet
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("Verified" in e for e in errors))

def test_probe_link_without_line_anchor_fails(self):
    # Live-probed entry whose Probe link is "(../probes/ui-iframe/)"
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("#L" in e for e in errors))

def test_headings_inside_code_fences_are_not_entries(self):
    # A fenced ```md block inside an entry contains "### Not an entry"
    self.assertEqual(check_repo(self.root, skip_node=True), [])

def test_notes_table_without_source_column_fails(self):
    # "## Capability map" table whose header row has no "Source" cell
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("Source" in e for e in errors))

def test_self_check_block_missing_or_different_fails(self):
    # Case A: probes/ui-iframe/code.js block differs by one character
    # Case B: probes/sample.js has no block markers at all
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("self-check block" in e for e in errors))

def test_scratch_runner_copy_is_ignored(self):
    # probes/probe.js (a probe-runner copy) contains "figma.showUI(" and would fail if scanned
    self.assertEqual(check_repo(self.root, skip_node=True), [])

def test_bad_results_file_fails(self):
    # probes/results/sample.json: output.meta.probe "other", scratchCleanupOk false, fatalError set
    errors = check_repo(self.root, skip_node=True)
    self.assertTrue(any("sample.json" in e and "meta.probe" in e for e in errors))
    self.assertTrue(any("sample.json" in e and "scratchCleanupOk" in e for e in errors))
    self.assertTrue(any("sample.json" in e and "fatalError" in e for e in errors))
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m unittest discover -s tests -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'scripts'` or `check`)

- [ ] **Step 3: Implement `scripts/check.py`**

Implement `scripts/check.py` using only Python 3 stdlib (`argparse`, `html.parser`, `json`, `pathlib`, `re`, `shutil`, `subprocess`, `sys`):
- `extract_html_scripts(html_text)`: use `HTMLParser` to capture text inside non-`src` `<script>` tags.
- `check_probes(root, skip_node=False)`:
  - Scan `probes/*.js` (skipping `probes/probe.js`, a probe-runner copy), `probes/ui-iframe/code.js`, and inline `<script>` blocks from `probes/ui-iframe/ui.html` (each only if present) against `IMPORT_SCANNER_RE`.
  - Reject `figma.showUI(` in top-level `probes/*.js` (allowed only inside `probes/ui-iframe/`).
  - Unless `skip_node=True`, locate `node` via `shutil.which("node")` and validate each `.js` file and extracted `<script>` block with `node -e "const vm=require('vm'),fs=require('fs'); new vm.Script(fs.readFileSync(0,'utf8'),{filename:process.argv[1]});" <label>` via stdin. If `node` is missing and `skip_node=False`, append an error instructing to install Node or pass `--skip-node`.
  - **Self-check block parity:** in every scanned `probes/*.js` and `probes/ui-iframe/code.js`, extract the text from the `// Self-check block:` line through the `// End self-check block` line. Error `missing self-check block` if either marker is absent, and `self-check block differs from <first file>` if any extracted block is not identical to the first.
  - **Committed results:** if `probes/results/` exists, for each `*.json`: it parses; it has `figmaDesktopVersion`, `runDate` (`YYYY-MM-DD`), `host`, and `output`; `output.meta.probe` equals the file stem; `output.scratchCleanupOk is True`; `output` has no `fatalError` or `selfCheckError`. Also require one results file per probe (each top-level `probes/*.js` stem, plus `ui-iframe` when `probes/ui-iframe/` exists).
- `check_repo(root, skip_node=False, allow_pending=False)`:
  - Run `check_probes(root, skip_node)`.
  - Check `SKILL.md` exists and has `<= 100` lines.
  - Check every `notes/*.md` filename appears in both `SKILL.md` and `README.md`.
  - Parse `notes/*.md` line by line, **ignoring everything inside fenced code blocks** (```` ``` ```` toggles). Entries are `### ` headings; `#`/`## ` headings are not entries. Include the heading text in error messages so failures pinpoint the entry:
    - Fail any `- **Verified:**` bullet anywhere in a note, even beside a valid provenance bullet.
    - Each entry requires a provenance bullet matching one of:
      - `^- \*\*Live-probed:\*\* \d{4}-\d{2}-\d{2}\b`, which also requires a `- **Probe:**` bullet in that entry containing at least one file link with a line anchor: `\(\.\./probes/[^)#\s]+\.(js|html)#L\d+\)` (subfolders such as `ui-iframe/ui.html` allowed; a folder link like `(../probes/ui-iframe/)` fails).
      - `^- \*\*Field-observed:\*\* \d{4}-\d{2}(-\d{2})?\b`
      - `^- \*\*Pending live probe:\*\*` (error unless `allow_pending=True`)
    - Every markdown table (a `|` header row followed by a `|---` separator row) must have a header cell named `Source`.
    - Validate every `(../probes/<relpath>#L<num>)` link in `notes/*.md`: target file exists, `1 <= num <= len(lines)`, and the target line (trimmed) matches `^//\s*\d+\.\s+\S`. (This cannot catch a link to the *wrong* numbered check; Task 5 confirms those by reading.)
- CLI entrypoint supports `--skip-node`, `--allow-pending`, `--probes-only`, `--root`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m unittest discover -s tests -v`
Expected: All unit tests PASS.

- [ ] **Step 5: Run `--probes-only` against the existing probes**

Run: `bash -lc 'python3 scripts/check.py --probes-only'` (or `python3 scripts/check.py --probes-only --skip-node` in a node-less sandbox)
Expected: Exit 1 with exactly five errors, `missing self-check block` for each existing `probes/*.js` (Task 2 adds the block). Any other error — loader regex, `showUI`, `vm.Script` — is a real problem to fix before Task 2.

- [ ] **Step 6: Commit**

```bash
git add scripts/check.py tests/test_check.py
git commit -m "chore: add zero-dependency repo integrity checker and tests"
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
  - `.gitignore` (`__pycache__/`, `.DS_Store`, `/probes/probe.js`, `/probes/manifest.json`)
  - The same verbatim self-check block at the end of all 6 `probes/*.js`: `results.checks[name] = { expected, actual, drift }` (`drift`: `'behavior'`, `'message'`, or `null`), `results.summary = { total, matched, behaviorDrift, messageDrift, noExpectation }`, `results.meta.probe`, and `results.fatalError` / `results.selfCheckError` when something broke. Existing checks get `EXPECTED` entries taken from the notes; new checks get none until Task 4.
  - `probes/storage-and-plugin-data.js` numbered checks `// 1.` through `// 6.`
  - `meta.detectedDocumentAccess` + pre-`loadAllPagesAsync()` check in `probes/dynamic-page-and-events.js`
  - Empty `TextNode` check (before loading `Inter Regular`) in `probes/nodes-layout-and-text.js`
  - `probes/manifest.example.json` (`"api": "1.0.0"`, `"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`)

- [ ] **Step 1: Create `.gitignore` and `probes/manifest.example.json`**

- Create `.gitignore` with `__pycache__/`, `.DS_Store`, `/probes/probe.js`, and `/probes/manifest.json` (stray probe-runner copies; Task 4 runs probes from a folder outside the repo, this is the backstop). Do **not** ignore `probes/results/`: Task 4 commits the latest probe outputs there.
- Create `probes/manifest.example.json` with `"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`, `"name": "Field Notes Probe Runner"`, `"api": "1.0.0"`, `"id": "field-notes-probe-runner"`.

- [ ] **Step 2: Create `probes/storage-and-plugin-data.js`**

Follow the classic-JS `async function runProbe()` convention of existing `probes/*.js` (no `figma.showUI()`, `var` declarations, raw results in `results.checks[name]`, error-text fields named `error` or `*Error`, `} catch (e) { results.fatalError = ... } finally {` with full cleanup setting `scratchCleanupOk`, then `finishProbe(results);`, and a final `runProbe().catch(...)`), and end the file with `var PROBE = 'storage-and-plugin-data';`, an **empty** `var EXPECTED = {};` (filled from checkpoint output in Task 5), and the self-check block from Step 5. Record values that `JSON.stringify` would drop or distort (`undefined`, `Uint8Array`, functions) as descriptive fields, never as raw values. Include numbered section comments `// 1.` through `// 6.`:
1. `// 1. setPluginData & setSharedPluginData string-only enforcement and "" key deletion` — test passing `123`, `{ a: 1 }`, and `null` to `node.setPluginData('k', ...)` (capturing exact errors); set `'a'`, confirm key in `getPluginDataKeys()`, set `''`, confirm key removed from `getPluginDataKeys()`. Repeat deletion check for `setSharedPluginData('fn_probe_ns', 'k', '')`.
2. `// 2. getPluginData / getSharedPluginData on missing key` — read nonexistent key and record exact return value + `typeof` + `getPluginDataKeys()`.
3. `// 3. setSharedPluginData namespace validation rules` — test namespaces `""`, `"bad space"`, `"a"`, `"ab"`, `"bad/slash"`, `"fn_valid_ns.1-2"` and record which succeed vs. exact error strings.
4. `// 4. node.clone() inheritance of pluginData and sharedPluginData` — set both on a rectangle, call `rect.clone()`, read both back on the clone.
5. `// 5. Exact size ceiling for pluginData and sharedPluginData, per entry vs per node` — for each API, using one key on one rectangle and strings built with `new Array(n + 1).join('x')`, deleting the key after every attempt:
   - Try `64 * 1024`. If accepted, double upward until a write is rejected (cap at `8 * 1024 * 1024`; record `noLimitBelowCap: true` if the cap is reached). If rejected, search between `0` and `64 * 1024`.
   - Binary-search between the last accepted and first rejected length until they differ by 1 (about 17 writes, well under a second). Record `{ maxAcceptedLength, rejectedAtLength, rejectError }`. This pins the ceiling whether it is `100000`, `102400`, or neither, rather than only straddling them.
   - **Per entry vs per node:** only when `!noLimitBelowCap && maxAcceptedLength > 0`, write two values of `Math.ceil(maxAcceptedLength * 0.6)` under two keys on the same node, cleaning up both keys afterward. Record `{ keyName, firstAccepted, secondAccepted, secondError }`: a rejected second write means the limit is a per-node total, not per entry.
6. `// 6. figma.clientStorage round-trip, undefined, Uint8Array, and non-cloneable value` — use a unique key `'__field_notes_probe_cs__'` cleaned up in `finally` via `await figma.clientStorage.deleteAsync(csKey)`; test plain object, `new Uint8Array([1, 2, 3])`, `undefined`, and `function() {}`. For each, record `{ setThrew, setError, gotTypeof, gotIsUndefined, gotIsUint8Array, gotConstructorName, gotValues }` (`gotValues` = `Array.from` for typed arrays, the object itself for plain objects) rather than the raw value, because `JSON.stringify` drops `undefined` and functions and turns a `Uint8Array` into `{"0":1,...}`. Also record `keysAsync().indexOf(csKey) !== -1` before/after delete (never total key count, so a shared-host run with other keys stays valid).

- [ ] **Step 3: Update `probes/dynamic-page-and-events.js`**

- Add `meta.detectedDocumentAccess` derived from check 1 (`'dynamic-page'` if `figma.getNodeById` threw with `'dynamic-page'` in the message, otherwise `'legacy-or-full-document'`). Compute it at the end of `runProbe`, on the line before `finishProbe(results);`, so it reads the raw check value and adds no lines between numbered checks.
- Insert a new numbered check `// 6. figma.on('documentchange') before loadAllPagesAsync()` as a new block **above line 61** — the existing `// 6. documentchange: does editing an unbound variable fire documentchange?` comment. Do not insert it between that comment and `await figma.loadAllPagesAsync()` on line 62: the `loadAllPagesAsync()` call stays the first line of the renumbered unbound-variable check `// 7.`, and the detached-node check becomes `// 8.`. In the new check, try `figma.on('documentchange', noop)` inside `try/catch`, removing `noop` in `finally` if it didn't throw, and record `{ threw, error, validOnlyInFreshDevPluginRun: true }`. No earlier check loads pages (checks 1–5 only make sync calls), so in a fresh dev-plugin run nothing has loaded them yet; in a long-lived host (Scripter, an MCP bridge) an earlier run may already have, so `threw: false` there proves nothing.
- The self-check block is added in Step 5. This new check gets no `EXPECTED` entry until Task 5.

- [ ] **Step 4: Update `probes/nodes-layout-and-text.js`**

- Insert a new numbered check `// 5. Empty TextNode getRangeAllFontNames(0, 0) and unloaded default font` **before** the existing font-loading check (renumbering multi-style text + font spacing to `// 6.`, reparenting to `// 7.`, and `absoluteRenderBounds` to `// 8.`):
  1. Create a fresh `TextNode` (`emptyText = figma.createText()`; append to `root`) before any `figma.loadFontAsync()` call runs in this probe.
  2. Record `charactersLength` (`0`), `rangeFonts` (`emptyText.getRangeAllFontNames(0, emptyText.characters.length)`), `fontName` (`emptyText.fontName`), and try `emptyText.characters = 'x'` without loading `emptyText.fontName`, recording `{ threw, error }`.
  3. Set `validOnlyInFreshDevPluginRun: true` on the result: in a long-lived host, an earlier run may already have loaded the default font.
- The self-check block is added in Step 5. This new check gets no `EXPECTED` entry until Task 5.

- [ ] **Step 5: Add the self-check block to all 6 top-level probes**

In each of the 6 `probes/*.js`, make these same-line replacements inside `runProbe` (none adds a line, so no `#L...` anchor moves):
- Replace every `console.log(JSON.stringify(results, null, 2));` with `finishProbe(results);`. That includes the early return in `probes/variables-and-tokens.js:18` (non-Design editor), which would otherwise skip the self-check.
- Replace the **outer** `} finally {` of `runProbe` with `} catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {`. In `probes/dynamic-page-and-events.js` that is line 104, not the inner `} finally {` on line 83. An unexpected throw — exactly what a Figma behavior change can cause in an unguarded call such as `dynamic-page-and-events.js:62` or `nodes-layout-and-text.js:78`/`:94–95` — then still cleans up and logs every check that ran, instead of losing the whole output.
- Replace the final `runProbe();` with `runProbe().catch(function (e) { console.error('[field-notes probe] ' + PROBE + ' failed outside its checks: ' + (e && e.message ? e.message : String(e))); });`.

Between the closing `}` of `runProbe` and the final `runProbe()` line, add `var PROBE = '<probe file stem>';` (for example `'dynamic-page-and-events'`), then `var EXPECTED = { ... };`, then this block, copied **verbatim** (identical in every probe; `scripts/check.py` enforces it):

```js
// Self-check block: copy verbatim into every probe, after runProbe() is defined.
// Needs PROBE (this probe's name) and EXPECTED defined just above it.
// finishProbe() stamps meta.probe, runs selfCheck() without ever losing the raw
// output, and logs. selfCheck() wraps each results.checks entry as
// { expected, actual, drift }, where drift is 'behavior', 'message', or null.
// A mismatch on a key named "error" or ending in "Error" is message drift; any
// other mismatch is behavior drift. Figma IDs (digits:digits) compare as <id>.
function finishProbe(results) {
  results.meta.probe = PROBE;
  try {
    selfCheck(results, EXPECTED);
  } catch (e) {
    results.selfCheckError = e && e.message ? e.message : String(e);
  }
  console.log(JSON.stringify(results, null, 2));
  return results;
}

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
  if (normalizeIds(JSON.stringify(actual)) === normalizeIds(JSON.stringify(want))) return;
  var leaf = path.slice(path.lastIndexOf('.') + 1);
  var bucket = leaf === 'error' || /Error$/.test(leaf) ? found.message : found.behavior;
  bucket.push({ path: path, expected: want, actual: actual });
}

function normalizeIds(json) {
  return typeof json === 'string' ? json.replace(/\d+:\d+/g, '<id>') : json;
}
// End self-check block
```

- `EXPECTED` maps check names to **partial** shapes; only listed keys are compared. Fill entries for existing checks from the values and error strings quoted in the matching `notes/*.md` entry. Write any Figma ID as `<id>` (node, instance, variable, and mode IDs, and property-key suffixes such as `Label#<id>`); `normalizeIds()` makes the run's real IDs compare equal to it. Never include timings, user agents, theme class names, or plan-tier values: leave `modeLimit` (`probes/variables-and-tokens.js:94`) out entirely, because `modesReached` and `Limited to 10 modes only` reflect the account's Figma plan, and a higher tier stops at the probe's safety cap of 12 with `hitLimit: false`. Example for `probes/dynamic-page-and-events.js`:

```js
var PROBE = 'dynamic-page-and-events';
var EXPECTED = {
  syncGetNodeById: { threw: true, error: 'Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.' },
  skipInvisibleInstanceChildren: { defaultValue: false },
  documentChangeOnUnboundVariable: { capturedCount: 0 },
  detachedNodeRead: { removedFlag: true, nameError: 'The node with id "<id>" does not exist' }
};
```

- If a note paraphrases an error rather than quoting it (for example `Mismatched variable resolved type for mode ...` in `notes/variables-and-tokens.md`), still use the note's text. The Task 4 run will report it as message drift, and Task 5 replaces both the note and `EXPECTED` with the exact observed string, IDs written as `<id>`.
- Leave new checks (storage probe, dynamic check 6, nodes check 5) out of `EXPECTED` so they show up under `noExpectation`.
- In `probes/components-and-slots.js`, rename the `cleanRoundTripErr` result key (line 191) to `cleanRoundTripError` so it follows the error-field naming rule. The local variable can keep its name; this is a same-line change, so no anchor moves.

- [ ] **Step 6: Validate all probes with `scripts/check.py --probes-only`**

Run: `bash -lc 'python3 scripts/check.py --probes-only'`
Expected: Exit 0 (`OK`), including `node` `vm.Script` parse validation on all 6 probes and self-check block parity across them.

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
- Modify: `probes/sandbox-and-loader.js` (replace the superseded check 5)

**Interfaces:**
- Consumes: `python3 scripts/check.py --probes-only` (Task 1), the self-check block (Task 2, Step 5)
- Produces:
  - Self-contained 3-file dev plugin (`probes/ui-iframe/{manifest.json,code.js,ui.html}`) with numbered section comments (`// 1.`..`// 3.` in `code.js`, `// 1.`..`// 6.` in `ui.html`) so `notes/sandbox-and-loader.md` and `notes/ui-iframe-and-os.md` can link exact `#L...` anchors.
  - A new `// 5.` browser-only-globals check in `probes/sandbox-and-loader.js`, so the capability map's `code.js` column is probed.

- [ ] **Step 1: Create `probes/ui-iframe/manifest.json`**

Include `"name": "Field Notes UI Iframe Probe (Dev Plugin Only)"`, `"id": "field-notes-ui-iframe-probe"`, `"api": "1.0.0"`, `"main": "code.js"`, `"ui": "ui.html"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`.

- [ ] **Step 2: Create `probes/ui-iframe/code.js`**

Classic JS with top warning comment (`// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI)`). It keeps one `results = { meta: {...}, checks: {}, scratchCleanupOk: true }` object:
- `// 1. Open UI iframe and wait for UI_READY handshake` — calls `figma.showUI(__html__, { width: 520, height: 420, themeColors: true })`.
- `// 2. Post each payload in its own message (SceneNode proxy, Uint8Array, plain object)` — on `UI_READY`, create one temp frame `__field_notes_probe_ui__`, then post `{ type: 'PAYLOAD', kind: 'node', value: tempFrame }`, `{ type: 'PAYLOAD', kind: 'bytes', value: new Uint8Array([1, 2, 3]) }`, and `{ type: 'PAYLOAD', kind: 'plain', value: { ok: true } }`, **each in its own `try/catch`**, recording `results.checks.postFromCodeJs = { node: { threw, error }, bytes: {...}, plain: {...} }`; then post `{ type: 'PAYLOADS_DONE' }`. Separate messages matter: `probes/sandbox-and-loader.js:77–87` already allows for posting a node to throw, and with one combined message that throw would keep every payload — and every UI check waiting on them — from arriving.
- `// 3. Reply envelope: does an unwrapped parent.postMessage reach figma.ui.onmessage?` — if a message with `type: 'UNWRAPPED_TEST'` ever arrives, note it. When `UI_RESULTS` arrives, record `results.checks.unwrappedEnvelope = { received }` in `checks` (not `meta`) so `selfCheck()` compares it; the wrapped `UI_RESULTS` arriving is the control showing the channel works.
- On `UI_RESULTS`: clear the timeout, merge the UI's `checks` into `results.checks` and its volatile `context` into `results.meta.ui`, remove `tempFrame` inside `try/catch` (updating `scratchCleanupOk`), call `finishProbe(results)`, and post `SHOW_FINAL_JSON` with the result back to `ui.html`.
- Ends with `var PROBE = 'ui-iframe';`, an empty `var EXPECTED = {};` (filled from checkpoint output in Task 5), and the verbatim self-check block from Task 2, Step 5. `EXPECTED` lives in `code.js`, not `ui.html`.
- On `CLOSE_PLUGIN`, calls `figma.closePlugin()`.
- **Never hang, never leak the temp frame, never lose the output:**
  - Start a 5-second timeout right after `figma.showUI()`. If `UI_RESULTS` has not arrived when it fires, remove `tempFrame` (if created), set `meta.timedOut: true` and `meta.handshakeStage` (`'awaiting-ui-ready'` or `'awaiting-ui-results'`), call `finishProbe(results)` on whatever arrived, and post `SHOW_FINAL_JSON`.
  - Guard `finishProbe(results)` behind a `var finished = false` flag so a race between the 5-second timeout, `UI_RESULTS`, and an `onmessage` `catch` can never double-wrap `results.checks`.
  - Wrap each `figma.ui.onmessage` branch in `try/catch` that records `results.fatalError` and still calls `finishProbe(results)`.
  - Register `figma.on('close', ...)` to remove `tempFrame` if it still exists, covering the case where the window is closed mid-run. Keep that handler synchronous.
  - `scratchCleanupOk` reflects whichever path removed the frame.

- [ ] **Step 3: Create `probes/ui-iframe/ui.html`**

Minimal self-contained HTML + inline classic-JS `<script>` (no external assets, no `import` regex matches). Checks 1, 3, 4, and 5 run **on load**, independent of anything `code.js` sends, and `UI_READY` is posted immediately on load without waiting for them. Stable results go in `checks`; volatile run context goes in `context`. Numbered comments:
- `// 1. Iframe origin, location protocol, and secure-context metadata` — `checks.uiOrigin = { origin: window.origin, protocol: window.location.protocol, isSecureContext: window.isSecureContext, hasFigmaThemeClass: /figma-(light|dark)/.test(document.documentElement.className) }`; `context = { userAgent, themeClassName }` (these change with the machine and the light/dark theme, so they never enter `EXPECTED`).
- `// 2. Received SceneNode proxy vs Uint8Array postMessage serialization` — handles each `PAYLOAD` message as it arrives: `node` → `{ keys: Object.keys(value), idType: typeof value.id, nameType: typeof value.name }`; `bytes` → `{ isUint8Array: value instanceof Uint8Array, byteLength, values: Array.from(value) }`; `plain` → the value. On `PAYLOADS_DONE`, record `missingPayloads` (kinds never received).
- `// 3. Non-secure-context crypto API availability (crypto vs crypto.subtle & randomUUID)` — records `typeof crypto`, `typeof crypto.getRandomValues` + test call, `typeof crypto.subtle`, `typeof crypto.randomUUID`.
- `// 4. Browser storage APIs in data:-URL null-origin iframe (localStorage, sessionStorage, indexedDB)` — for `localStorage` and `sessionStorage`, put the **property read itself** (`window.localStorage`) inside the `try`, not only `setItem`/`getItem`, because reading the property can throw in a `data:`-URL page. Check `'indexedDB' in window`, then call `indexedDB.open('__fn_probe__', 1)` inside a sync `try/catch` and attach `onerror`, `onsuccess`, and `onblocked`; settle after the first callback or a 2-second timeout (recording `{ settled: false }` on timeout). If `onsuccess` ever fires, close the database and call `indexedDB.deleteDatabase('__fn_probe__')`. Record `'storage' in navigator`. The 2-second limit stays under `code.js`'s 5-second timeout.
- `// 5. Browser worker, network, media, and rendering APIs` — records `typeof` for `WebSocket`, `URL`, `TextEncoder`, `Worker`, `fetch`, `Audio`, `HTMLCanvasElement`, plus `webgl: !!document.createElement('canvas').getContext('webgl')`, so every `ui.html` cell of the capability map is probed.
- `// 6. Reply envelope: unwrapped message first, then the wrapped UI_RESULTS` — once `PAYLOADS_DONE` has arrived **and** check 4 has settled, send an unwrapped `parent.postMessage({ type: 'UNWRAPPED_TEST' }, '*')`, wait 50 ms, then send `{ pluginMessage: { type: 'UI_RESULTS', checks, context } }`.
- Each numbered check runs in its own `try/catch`, so one failing check never blocks `UI_RESULTS`. Error-text fields are named `error` or `*Error`.
- Renders a compact `<pre>` showing the final JSON sent back by `code.js` (with `{ expected, actual, drift }` per check and the `summary`) + "Copy JSON" (using the `:focus-visible`-safe textarea fallback) + "Close" button.

- [ ] **Step 4: Replace the superseded UI-less `postMessage` check in `probes/sandbox-and-loader.js`**

Delete check `// 5. Posting a SceneNode or Uint8Array via figma.ui.postMessage (requires an open UI)` and its two `try/catch` blocks. In a UI-less probe it can only skip (dev plugin) or report on the host's own UI (Scripter/MCP); `probes/ui-iframe/` now verifies what `ui.html` actually receives.

In its place, add `// 5. Browser-only globals absent from the code.js worker (storage, workers, media, DOM)`, recording `results.checks.browserOnlyGlobals` with `typeof` for `localStorage`, `sessionStorage`, `indexedDB`, `Worker`, `Audio`, `XMLHttpRequest`, `document`, `window`, and `navigator`. Check 1 (`globals`) doesn't cover these, and without them the capability map's `code.js` column would rest on assumption. It takes the removed check's number and position after the last linked check, so no `#L...` anchor in `notes/sandbox-and-loader.md` moves. It is a new check: no `EXPECTED` entry until Task 5.

- [ ] **Step 5: Validate with `scripts/check.py --probes-only`**

Run: `bash -lc 'python3 scripts/check.py --probes-only'`
Expected: Exit 0 (`OK`), confirming both `code.js` and inline `<script>` in `ui.html` pass Figma's loader regex and `node` `vm.Script`, and that `code.js` carries the same self-check block as the 6 top-level probes.

- [ ] **Step 6: Commit**

```bash
git add probes/ui-iframe/manifest.json probes/ui-iframe/code.js probes/ui-iframe/ui.html probes/sandbox-and-loader.js
git commit -m "feat: add dev-plugin-only UI iframe & postMessage bridge probe"
```

---

### Task 4: Live-Probe Checkpoint on Figma Desktop `<desktop-version>` (expected `126.11.11`; All 7 Probes)

**Files:**
- Create: `probes/results/storage-and-plugin-data.json`, `probes/results/dynamic-page-and-events.json`, `probes/results/nodes-layout-and-text.json`, `probes/results/sandbox-and-loader.json`, `probes/results/variables-and-tokens.json`, `probes/results/components-and-slots.json`, `probes/results/ui-iframe.json`

**Interfaces:**
- Consumes: All 7 probes from Tasks 2 & 3.
- Produces: Live JSON outputs from Figma Desktop `<desktop-version>` for all 7 probes:
  1. `probes/storage-and-plugin-data.js`
  2. `probes/ui-iframe/` (imported via **Plugins → Development → Import plugin from manifest…**)
  3. `probes/dynamic-page-and-events.js` (including `meta.detectedDocumentAccess` and check 6 pre-`loadAllPagesAsync()` error)
  4. `probes/nodes-layout-and-text.js` (including check 5 empty `TextNode` `getRangeAllFontNames(0, 0)` + unloaded font error)
  5. `probes/sandbox-and-loader.js`
  6. `probes/variables-and-tokens.js`
  7. `probes/components-and-slots.js`

- [ ] **Step 1: Run the 4 stateless probes via `localhost:3333` MCP bridge, then pause for the 3 fresh dev-plugin runs**

Execute the 4 probes that do not depend on fresh-session page/font state or `figma.showUI()` against Figma Desktop via the local MCP HTTP bridge (`MCP_HTTP_PORT=3333`, `figma-console-mcp` / Toko Relay, `"documentAccess": "dynamic-page"`):
- `probes/sandbox-and-loader.js`
- `probes/storage-and-plugin-data.js`
- `probes/variables-and-tokens.js`
- `probes/components-and-slots.js`

Then provide concise instructions to run the remaining 3 probes as fresh standalone dev plugins in a scratch file:
- **First, read the exact Figma Desktop version from Figma's About dialog.** That is `<desktop-version>` for the rest of the plan; if it isn't `126.11.11`, say so before going on. Probes cannot read it; `figma.apiVersion` is the manifest API version.
- **Set up the runner outside the repo**, for example `~/figma-probe-runner/`: copy `probes/manifest.example.json` there as `manifest.json`, import it once via **Plugins → Development → Import plugin from manifest…**, and never create `probe.js` or `manifest.json` inside `probes/` (`scripts/check.py` would scan them and a `git add` could commit them).
- Run `probes/dynamic-page-and-events.js` and `probes/nodes-layout-and-text.js` each as a **fresh dev-plugin run**: copy it over `~/figma-probe-runner/probe.js`, run the plugin, save the console output, then stop the run (it never calls `figma.closePlugin()`) before copying the next probe. (Toko Relay calls `loadAllPagesAsync()` on startup and may cache `Inter Regular` across runs, so these two must run standalone.)
- Import and run `probes/ui-iframe/` as its own dev plugin (it calls `figma.showUI()`).
- Return the 3 JSON outputs (from **Plugins → Development → Open Console**), `<desktop-version>`, and the Figma plan tier of the team that owns the scratch file (it sets the variable-mode ceiling that `modeLimit` reports).
- Ask whether the maintainer has context for the `~1 minute` `documentchange` lag entry (file size, plugin, focused vs. background). If not, Task 5 softens it.

- [ ] **Step 2: Check the outputs before anything is stamped**

For each output:
- `meta.probe` names the probe that was supposed to run. A mismatch means the dev plugin served a stale cached `probe.js`: re-import the runner manifest and re-run before continuing.
- No `fatalError` or `selfCheckError`. Either one means part of the run is missing or unchecked; read the message before deciding whether to fix the probe and re-run.
- `scratchCleanupOk` is `true`.
- `probes/ui-iframe/`: no `meta.timedOut`, an empty `missingPayloads`, and the `postFromCodeJs` entries recorded.
- `probes/dynamic-page-and-events.js`: `meta.detectedDocumentAccess === 'dynamic-page'`. Anything else means the run used the wrong host; re-run before continuing.
- `summary.behaviorDrift` on an existing check: Figma's behavior changed (or the note was wrong). Task 5 rewrites that entry from the new output instead of stamping it.
- `summary.messageDrift`: the note paraphrased or Figma reworded the error. Task 5 copies the exact observed string into both the note and `EXPECTED`.
- `summary.noExpectation` lists exactly the new checks (storage probe, `browserOnlyGlobals`, dynamic check 6, nodes check 5, all of `ui-iframe`) plus `modeLimit` (intentionally left out of `EXPECTED` as plan-tier-dependent).

- [ ] **Step 3: Save and commit the outputs**

Write each output to `probes/results/<probe>.json` (`ui-iframe.json` for the dev-plugin probe), wrapping the verbatim console output:

```json
{
  "figmaDesktopVersion": "<desktop-version>",
  "runDate": "YYYY-MM-DD of the run",
  "host": "fresh dev plugin (probes/manifest.example.json)",
  "figmaPlan": "plan tier of the scratch file's team",
  "output": { "...": "verbatim probe output" }
}
```

These files are overwritten at each future checkpoint; git history keeps earlier runs.

Run `bash -lc 'python3 scripts/check.py --probes-only'`: it must exit 0, which confirms every results file parses, names its own probe, cleaned up, and has no `fatalError` / `selfCheckError`, and that all 7 probes have one.

```bash
git add probes/results/
git commit -m "chore: record Figma Desktop <desktop-version> probe outputs"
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
- Consumes: Exact live-probed `<desktop-version>` outputs committed in `probes/results/` (Task 4) + numbered line anchors in `probes/*.js` and `probes/ui-iframe/{code.js,ui.html}`. Stamp dates come from each output's `runDate`; the `2026-12-03` examples below assume the run happened that day, and `126.11.11` in them stands for `<desktop-version>`.
- Produces: All 6 existing `notes/*.md` files conforming to the two-tier provenance standard (`- **Live-probed:**` / `- **Field-observed:**`) with zero `Toko Relay` references and exact `#L...` anchors.

- [ ] **Step 1: Update `notes/sandbox-and-loader.md`**

- Retitle `# Dual architecture, sandbox & loader`.
- Add the opening **Dual-Sandbox Capability Map** table under a `## ` heading (never `### `), comparing `code.js` QuickJS worker vs. `ui.html` `data:` URL `null`-origin Chromium iframe, with a `Source` column. Ground the `code.js` column in `probes/sandbox-and-loader.js` checks 1 (`globals`) and 5 (`browserOnlyGlobals`), and the `ui.html` column in `probes/ui-iframe/ui.html` checks 3–5. A row no probe tests (for example, `fetch` being gated by `networkAccess.allowedDomains`) cites `docs` or `field-observed YYYY-MM`, never a probe.
- Add entries:
  - Asymmetric `postMessage` envelope (`figma.ui.postMessage(payload)` → `e.data.pluginMessage` vs. `parent.postMessage({ pluginMessage: payload }, '*')`) + `data:` URL `null` origin (`Live-probed: 2026-12-03 · Figma Desktop 126.11.11`), with `- **Probe:**` links to the files, not the folder: `probes/ui-iframe/code.js#L<n>` (the `// 3.` reply-envelope check) and `probes/ui-iframe/ui.html#L<n>` (the `// 1.` origin check).
  - Hidden iframe (`{ visible: false }`) worker pattern & `figma.closePlugin()` tearing down in-flight iframe work (`Field-observed: 2026-12`).
- Expand `SceneNode` proxy entry to pair with `Uint8Array` intact receipt verified by `probes/ui-iframe/ui.html#L<n>` (the `// 2.` payload check), and note whether posting the node threw (`postFromCodeJs.node`).
- Sharpen dev-plugin caching entry (re-running reloads `code.js`/`ui.html` from disk; already-open sessions keep loaded bundles and `manifest.json` changes require re-import; `Field-observed: 2026-12`).
- Migrate all existing `- **Verified:**` bullets to `- **Live-probed:**` or `- **Field-observed:**` (dropping `Toko Relay`; `Field-observed: 2026-08-25` for bundle-extracted loader regex).

- [ ] **Step 2: Update `notes/ui-iframe-and-os.md`**

- Keep the `figma.clientStorage` entry here for now: Task 6 moves it in the same commit that creates its new home, so no commit lacks it.
- Add the `<desktop-version>` live-probed entry on `ui.html` non-secure-context feature-detection traps (`crypto.subtle`/`crypto.randomUUID()` and `indexedDB.open()` vs. globals being defined, linked to `probes/ui-iframe/ui.html#L...`).
- Migrate all 4 existing entries (including `clientStorage`) to `- **Field-observed:** 2026-12 · ...` (dropping `Toko Relay`).

- [ ] **Step 3: Update `notes/dynamic-page-and-events.md` and `notes/nodes-layout-and-text.md`**

- In `notes/dynamic-page-and-events.md`: update `figma.on('documentchange')` entry with exact `<desktop-version>` error from Task 4; for the undated `~1 minute` `documentchange` lag entry, attach the maintainer's context from Task 4 if given, otherwise soften it to describe noticeable async delivery delay without an unverified hard number; stamp all probed entries `Live-probed: 2026-12-03 · Figma Desktop 126.11.11 ...` and drop `Toko Relay`. Relink by meaning, not just by number — `scripts/check.py` only confirms a link lands on *some* numbered check: the `documentchange`-requires-`loadAllPagesAsync()` entry (now linking `#L61`, the old unbound-variable check) moves to the new `// 6.`; the unbound-variable entry moves to `// 7.`; the removed-node entry moves to `// 8.`.
- In `notes/nodes-layout-and-text.md`: add `Array.isArray(node.fills)` guard to the frozen `fills` snippet; update `figma.mixed` text-font entry with the `126.11.11`-probed empty `TextNode` `getRangeAllFontNames(0, 0)` fallback + refreshed `#L...` anchors; stamp all entries `Live-probed: 2026-12-03 · Figma Desktop 126.11.11 ...`.

- [ ] **Step 4: Migrate provenance in `notes/variables-and-tokens.md` and `notes/components-and-slots.md`**

- Convert `- **Verified:**` → `- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11 ...` (on all re-validated probed entries from Task 4) and `- **Field-observed:** 2026-12 · Multi-editor plugin ...` (for the `editorType` entry, dropping `Toko Relay`).
- Also stamp `Figma Desktop 126.11.11` on re-validated entries in `notes/sandbox-and-loader.md`. The self-check block moves no anchors; only the renumbered checks in `probes/dynamic-page-and-events.js` and `probes/nodes-layout-and-text.js` need refreshed `#L...` anchors.
- Any entry whose check showed `behaviorDrift` in Task 4 is rewritten from the new output rather than stamped.

- [ ] **Step 5: Lock expectations from the checkpoint output**

- Add `EXPECTED` entries for every check listed under `summary.noExpectation` in `probes/results/*.json`, in the 6 `probes/*.js` and `probes/ui-iframe/code.js`. Copy observed values, writing every Figma ID as `<id>`. Leave out timings, `meta.ui` / `context` fields (user agent, theme class), and plan-tier results (`modeLimit`). For `clientStorage`, expect the descriptive fields (`gotTypeof`, `gotIsUint8Array`, ...), which survive JSON.
- For every check under `summary.messageDrift`, replace the expected string with the exact observed one, IDs written as `<id>` (and fix the matching note in Steps 1–4). An error string that embeds an ID, such as `detachedNodeRead.nameError` or `variableAlias.bareStringOnColorError`, would otherwise drift on every run.
- `EXPECTED` sits below `runProbe`, so these edits move no anchors. Re-running the probes now would report zero drift; that is confirmed at the next checkpoint, not now.

- [ ] **Step 6: Verify probes + anchors check**

Run: `bash -lc 'python3 scripts/check.py'`
Expected: Passes all 6 updated files (zero errors on existing 6 notes and all 7 probes). Then read each `#L...` link once and confirm it lands on the check the entry describes, and that each table `probe:` cell names a check that tests that row.

- [ ] **Step 7: Commit**

Stage files by name (a `probes/*.js` glob could pick up a stray runner copy):

```bash
git add notes/sandbox-and-loader.md notes/ui-iframe-and-os.md notes/dynamic-page-and-events.md notes/nodes-layout-and-text.md notes/variables-and-tokens.md notes/components-and-slots.md \
  probes/sandbox-and-loader.js probes/variables-and-tokens.js probes/components-and-slots.js probes/dynamic-page-and-events.js probes/nodes-layout-and-text.js probes/storage-and-plugin-data.js probes/ui-iframe/code.js
git commit -m "docs: add dual-architecture map, refresh <desktop-version> live-probed traps, and standardize provenance"
```

---

### Task 6: Add `notes/storage-and-plugin-data.md`, Update `SKILL.md` & `README.md`, Add CI, and Run Full Verification

**Files:**
- Create: `notes/storage-and-plugin-data.md`
- Create: `.github/workflows/check.yml`
- Modify: `notes/ui-iframe-and-os.md` (move the `clientStorage` entry out)
- Modify: `SKILL.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 4 `<desktop-version>` probe outputs from `probes/storage-and-plugin-data.js` and `probes/ui-iframe/ui.html`, plus `scripts/check.py` (Task 1).
- Produces: Complete, CI-passing repo with `SKILL.md` ≤ 100 lines and zero errors from `scripts/check.py` and `unittest`.

- [ ] **Step 1: Create `notes/storage-and-plugin-data.md` and move the `clientStorage` entry into it**

Structure:
- Opening **Storage Decision Matrix** table under a `## ` heading (never `### `), comparing `figma.clientStorage`, `node.setPluginData` / `figma.root.setPluginData`, `node.setSharedPluginData`, `node.setRelaunchData`, and blocked `ui.html` `localStorage`/`sessionStorage`/`indexedDB`, with a `Source` column. Rows backed by `probes/storage-and-plugin-data.js` or `probes/ui-iframe/ui.html` cite the check; the `~5 MB` `clientStorage` ceiling and `setRelaunchData` rows cite `docs`; `clientStorage`'s cross-file, per-machine scope cites `field-observed 2026-12`.
- Live-probed `<desktop-version>` entries (exact error messages and `#L...` anchors into `probes/storage-and-plugin-data.js` and `probes/ui-iframe/ui.html`):
  1. `setPluginData` & `setSharedPluginData` are string-only and writing `""` deletes the key.
  2. `getPluginData(missingKey)` returns `""` (not `undefined`/`null`).
  3. `setSharedPluginData` namespace validation rules.
  4. `node.clone()` copies `pluginData` and `sharedPluginData` (trap for unique IDs).
  5. The exact measured size ceiling (`maxAcceptedLength`) for `pluginData` / `sharedPluginData` and whether it is per entry or a per-node total, plus `clientStorage` value serialization (`undefined`, `Uint8Array`, functions) from check 6. Claims no probe measured (the `~5 MB` ceiling) stay out of this entry and live in the matrix as `docs`.
  6. `localStorage`, `sessionStorage`, and `indexedDB.open()` fail in `ui.html`'s `data:` URL `null`-origin iframe (linked to `probes/ui-iframe/ui.html#L...`).
- The `figma.clientStorage is local-only and shared across all files for that plugin` entry, moved from `notes/ui-iframe-and-os.md` as its own `### ` entry, keeping its `- **Field-observed:** 2026-12` bullet: a single probe run can't show cross-file or cross-machine scope, so it must not merge into a `Live-probed` entry. Remove it from `notes/ui-iframe-and-os.md` in this same step.

- [ ] **Step 2: Update `SKILL.md` (must remain ≤ 100 lines)**

- Add concise storage red flag (string-only `setPluginData`, `""` deletes keys, `localStorage`/`indexedDB` fail in `ui.html`) — keeping total red flags ≤ 12.
- Update routing table:
  - Update `notes/sandbox-and-loader.md` row to lead with Dual Architecture map + `postMessage` envelope + hidden-iframe `closePlugin()`.
  - Update `notes/ui-iframe-and-os.md` row (remove `clientStorage`, add `crypto.subtle`/`indexedDB` non-secure-context traps).
  - Add `notes/storage-and-plugin-data.md` row.
- Widen line 39 from `probes/*.js` to everything under `probes/` (`*.js`, `ui-iframe/`, `results/*.json`): agents do not load any of it into context unless actively re-verifying against live Figma Desktop, and when re-verifying they compare against `probes/results/<probe>.json`.
- Fix line 45 ("Adding New Notes"), which still tells agents to add `- **Verified:**` metadata that `scripts/check.py` now rejects: say `- **Live-probed:** YYYY-MM-DD · Figma Desktop <version> ...` with a `- **Probe:**` link to a probe file and `#L<num>`, or `- **Field-observed:** YYYY-MM ...`, and say to add the check's `EXPECTED` entry only from live output (IDs as `<id>`).
- Fix line 46 ("top-10 item" → "an existing red flag").

- [ ] **Step 3: Update `README.md`**

- Update **Inclusion bar** to include compact cross-cutting mental models/decision matrices alongside empirical runtime traps.
- Update **Topics** table (7 topics, including Storage & plugin data and updated Dual architecture & UI descriptions).
- Document the **two-tier provenance standard** (`Live-probed` vs. `Field-observed`).
- Update **Running the probes** section:
  - Reference `probes/manifest.example.json` for top-level UI-less `probes/*.js`, run from a runner folder outside the repo (copy it as `manifest.json`, swap each probe in as `probe.js`), and note that probes omit `figma.closePlugin()` for Scripter/MCP compatibility, so each run must be stopped before the next.
  - Explain the output's safety fields: `meta.probe` (confirms which probe actually ran), `fatalError` (a check threw outside its own `try`; checks before it are still reported), and `selfCheckError`.
  - Add a clearly separated subsection for the **dev-plugin-only** `probes/ui-iframe/` probe (warning not to run it in Scripter/MCP).
  - Explain how to read a probe's `summary` (`behaviorDrift` vs. `messageDrift`, `noExpectation`), that the latest outputs live in `probes/results/` (overwritten per checkpoint; `git diff <old> <new> -- probes/results/` compares releases), and that `validOnlyInFreshDevPluginRun` checks and all of `probes/dynamic-page-and-events.js` need a fresh dev-plugin run.
  - Document `python3 scripts/check.py` (and `--allow-pending` for local WIP, `--skip-node` for node-less sandboxes).
- Update **Contributing** to match: the two-tier provenance format instead of free-form "record the date" guidance, the `Source` column on opening tables, the error-field naming rule (`error` / `*Error`), adding a check's `EXPECTED` entry only from live output (IDs as `<id>`, no plan-tier or theme-dependent values), and committing the run's output to `probes/results/`.
- Add a short **Planned & welcome topics** section (`manifest.json` `networkAccess` & CORS, images/exports & binary limits, styles/effects/paints, multi-editor FigJam/Slides/Dev Mode quirks) without creating empty placeholder files.

- [ ] **Step 4: Add `.github/workflows/check.yml`**

Added only now, once strict mode can pass, so no commit on the branch is red. Create `.github/workflows/check.yml` triggering on `push` to `main` and `pull_request`, running on `ubuntu-latest`:
- `actions/checkout@v4`
- `python3 -m unittest discover -s tests -v`
- `python3 scripts/check.py`

- [ ] **Step 5: Run full strict verification**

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

- [ ] **Step 6: Commit**

```bash
git add notes/storage-and-plugin-data.md notes/ui-iframe-and-os.md SKILL.md README.md .github/workflows/check.yml
git commit -m "docs: add storage-and-plugin-data notes, update SKILL.md and README.md, and add CI"
```
