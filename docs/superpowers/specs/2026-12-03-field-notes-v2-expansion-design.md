# Figma Plugin Field Notes — v2 Expansion Design

**Date:** 2026-12-03
**Target Verification Runtime:** Figma Desktop `126.11.11` (Plugin API `1.0.0`)
**Status:** Approved (superseded on execution details by [the revised v2 plan](../plans/2026-12-03-field-notes-v2-expansion.md) and the live Figma Desktop `126.12.8` checkpoint — specifically `<id>` normalization in `diffShape()`, `finishProbe()`, split `ui-iframe` payload messages, binary-search storage ceiling probe, table `Source` columns, CI workflow timing, and `126.12.8` verification outputs)
**Revised:** 2026-12-03 after review: every probe re-runs at the checkpoint, the latest outputs are committed (overwritten each checkpoint), probes check their own results, probe output records the run context, the UI-less `postMessage` check is removed, and `node` parse checks run by default.

## Intent & Why

Official Figma plugin documentation and `@figma/plugin-typings` cover happy-path API signatures, while real-world runtime boundaries, silent failures, and cross-context quirks live as scattered team lore.

This project expands `figma-plugin-field-notes` into the de facto "missing Figma Plugin dev docs" for **both human plugin developers and AI coding agents**: keeping the lean progressive-disclosure skill architecture while broadening coverage from isolated bug notes to **compact mental models + live-verified runtime traps**, backed by reproducible probes (for both QuickJS `code.js` and the Chromium `ui.html` iframe) and strict CI integrity checks.

## Goals, Non-Goals & Anti-Goals

### Goals
1. **Broaden the inclusion bar cleanly:** Allow compact, high-leverage orientation tables/mental models at the top of a domain note (e.g., dual-sandbox capability split, storage decision matrix), followed by verified runtime traps. Still zero happy-path API mirrors.
2. **Map Figma's dual architecture:** Document the `code.js` (QuickJS worker) ↔ `ui.html` (`data:` URL `null`-origin Chromium iframe) boundary, capability split, `postMessage` asymmetries, `Uint8Array` vs. `SceneNode` serialization, hidden-iframe worker pattern, `closePlugin()` teardown, and `ui.html` non-secure-context API traps inside `notes/sandbox-and-loader.md` and `notes/ui-iframe-and-os.md`.
3. **Add a dedicated Storage & Plugin Data domain:** Create `notes/storage-and-plugin-data.md` and `probes/storage-and-plugin-data.js` covering `figma.clientStorage`, `setPluginData`, `setSharedPluginData`, `setRelaunchData`, and blocked browser storage in `ui.html`, moving `clientStorage` out of `notes/ui-iframe-and-os.md`.
4. **Add a dev-plugin-only UI bridge probe (`probes/ui-iframe/`):** Keep all top-level `probes/*.js` strictly UI-less (safe for Scripter and MCP bridges), and add a small standalone dev-plugin probe (`probes/ui-iframe/{manifest.json,code.js,ui.html}`) to live-revalidate `ui.html` iframe traps and `code.js` ↔ `ui.html` `postMessage` round-trips against Figma Desktop `126.11.11` (rather than assuming `125.7.5` prior-art survey data still holds).
5. **Standardize honest two-tier provenance:** Replace undated internal project references (`Toko Relay`) with explicit `Live-probed: YYYY-MM-DD` (always linked to a probe) vs. `Field-observed: YYYY-MM` (for OS/UI behaviors like fractional-DPI scrollbars or dev-plugin caching that cannot be asserted purely by a script).
6. **Close existing accuracy & probe gaps:** Fix the empty-`TextNode` `getRangeAllFontNames` edge case, `figma.mixed` guard on `fills.slice()`, pre-`loadAllPagesAsync()` failure check in `probes/dynamic-page-and-events.js`, dev-plugin caching wording, the undated `~1 minute` `documentchange` lag claim, the dead `figma.ui.postMessage` check in UI-less `probes/sandbox-and-loader.js` (superseded by `probes/ui-iframe/`), and the `SKILL.md` top-10 vs. 11 mismatch.
7. **Add a strict reference & CI harness:** Ship a zero-dependency integrity checker (`scripts/check.py`) + GitHub Actions workflow (strict on `main` — fails on `Pending live probe`), a copy-ready `probes/manifest.example.json`, and a concise roadmap in `README.md` for future community topics.
8. **Make probes self-checking, with the latest outputs committed:** Every probe carries the expected results of its checks and reports behavior drift separately from error-message drift. The latest checkpoint output of every probe is committed to `probes/results/<probe>.json` (overwritten at each checkpoint) as the evidence behind each `Live-probed` stamp; git history keeps earlier runs, so comparing two Figma Desktop releases is a diff between two commits rather than a by-eye comparison against the notes.

### Non-Goals
- No full tutorials, UI framework/bundler cookbooks (React, Vite, Webpack), or mirrors of `@figma/plugin-typings`.
- No `package.json` or `node_modules` dependency tree.
- No empty placeholder `notes/*.md` files for future roadmap topics.
- No stamping prior-art (`125.7.5`) findings or remembered error strings as `Live-probed` without live re-validation on Figma Desktop `126.11.11`.

### Anti-Goals
- **Context bloat:** Growing `SKILL.md` past 100 lines or splitting a single domain across multiple files so agents must load two files per task.
- **Broken links:** Renaming or deleting existing `notes/*.md` files that external `AGENTS.md` / `CLAUDE.md` configs may already link to.
- **Breaking Scripter / MCP compatibility in `probes/*.js`:** Calling `figma.showUI()` inside top-level `probes/*.js` scripts.
- **Unverified claims on `main`:** Allowing `Pending live probe` entries to pass CI on `main`.

## Constraints

- **Skill router budget:** `SKILL.md` must stay ≤ 100 lines and keep `name: figma-plugin-field-notes`.
- **Topic file size:** Keep each `notes/*.md` file focused (~80–160 lines).
- **Preserve existing filenames:** Keep `notes/sandbox-and-loader.md` (retitle rather than rename) and all other existing `notes/*.md` paths.
- **Probe hygiene:**
  - All top-level `probes/*.js` stay strictly UI-less (Scripter/MCP/scratch-dev-plugin compatible).
  - `probes/ui-iframe/` is explicitly labeled **dev-plugin-only** (not for Scripter/MCP).
  - Every probe `.js` file and every inline `<script>` block in `probes/ui-iframe/ui.html` must parse as classic JS (`new vm.Script(code)`) and must not match Figma's raw-text loader regex `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m`.
  - Every probe must clean up all created scratch nodes, variable collections, root pluginData keys, and `clientStorage` probe keys in `finally`, reporting `scratchCleanupOk`.
  - Every probe self-checks its results (§7): each `results.checks[name]` becomes `{ expected, actual, drift }` with `drift` of `'behavior'`, `'message'`, or `null`, and `results.summary` is `{ total, matched, behaviorDrift, messageDrift, noExpectation }`, so a future Figma Desktop release surfaces drift without manual diffing against markdown. New checks ship with no expectation and get exact expectations from the `126.11.11` checkpoint output, so nothing is guessed.
  - **Run context is part of the output.** `probes/dynamic-page-and-events.js` records `meta.detectedDocumentAccess`, and checks whose result depends on state left by an earlier run in the same session (fonts or pages already loaded) carry `validOnlyInFreshDevPluginRun: true`. A probe run in the wrong context must never look like evidence that a note is wrong.
  - The latest output of each probe is committed to `probes/results/<probe>.json`, overwritten at each checkpoint, wrapping the verbatim probe output with the run's Figma Desktop version, date, and host.
- **Two-step live-probe verification gate (strict on `main`):**
  - Because this coding environment has no live Figma Desktop bridge attached, implementation splits around a **live-probe checkpoint**:
    1. Build/update all probes (`probes/storage-and-plugin-data.js`, `probes/ui-iframe/`, the self-check block across all 6 `probes/*.js`, and additions to `probes/dynamic-page-and-events.js` & `probes/nodes-layout-and-text.js`) and the check harness first.
    2. Pause at the checkpoint for the maintainer to run **all 7 probes** (all 6 UI-less `probes/*.js` + `probes/ui-iframe/`) in Figma Desktop `126.11.11`, each as a fresh dev-plugin run, and return the JSON outputs plus the Desktop version from Figma's About dialog (probes cannot read it; `figma.apiVersion` is the manifest API version). The outputs are committed to `probes/results/`.
    3. Stamp exact observed outputs, error messages, and `Live-probed: YYYY-MM-DD · Figma Desktop 126.11.11 ...` metadata across **all** `Live-probed` entries in `notes/*.md`, lock exact expectations for the new checks, and finalize the new `SKILL.md` red flags so `scripts/check.py` passes cleanly in strict mode before landing on `main`. An entry whose check shows behavior drift is rewritten from the new output rather than stamped.
- **Node `vm.Script` runtime availability:** Node (`v26.7.0` via `mise`) is available on the host machine and in GitHub Actions (`ubuntu-latest`), though non-login sandboxes may omit it from `PATH`. `scripts/check.py` runs `node` `vm.Script` validation **by default** (failing if `node` is absent unless `--skip-node` is explicitly passed for node-less sandboxes; CI never passes `--skip-node`).

## Approaches Considered

### Approach A — Lean flat expansion (two new topics + polish)
Add Dual Architecture and Storage & Plugin Data to `notes/`, fix existing edge cases, no scripts/CI.
- *Tradeoff:* Fastest, but `#L...` probe anchors, loader regex compliance, and provenance discipline rely solely on manual checks.

### Approach B — Split `architecture/` mental models from `notes/` gotchas
Separate orientation docs (`architecture/*.md`) from runtime traps (`notes/*.md`), with `SKILL.md` routing to both.
- *Tradeoff:* Forces coding agents to load two files for one domain and introduces drift between mental models and traps.

### Approach C — Unified per-topic files + de facto reference harness *(Selected)*
Keep one file per domain in `notes/*.md` (compact mental model table at top + live-verified traps below), add the dev-plugin-only UI bridge probe (`probes/ui-iframe/`) alongside UI-less `probes/*.js`, and enforce repo integrity with `scripts/check.py` + GitHub Actions (strict on `main`).
- *Tradeoff:* Slightly more upfront harness work, in exchange for single-file-per-task agent ergonomics, live re-validation across both halves of Figma's dual architecture, and drift-proof maintenance.

## Detailed Design

### 1. Editorial Bar & Two-Tier Provenance Standard

Update `README.md` to define:
- **Inclusion bar:** An entry belongs if it (a) maps a cross-cutting runtime boundary or decision matrix that official docs scatter across pages, (b) contradicts `@figma/plugin-typings` or reasonable expectation, (c) is undocumented or buried in forum threads, or (d) fails silently or surprisingly at runtime.
- **Two-tier provenance format** (enforced by `scripts/check.py` on every `### ` entry in `notes/*.md`):
  - `- **Live-probed:** YYYY-MM-DD · <Figma Desktop version / API context> · <editorType / flags>` — must be paired with `- **Probe:** [\`probes/<path>#L<line>\`](../probes/<path>#L<line>)`.
  - `- **Field-observed:** YYYY-MM · <environment / context>` — for behaviors that cannot be asserted purely by a probe (e.g., fractional-DPI visual scrollbars, focus-ring UX, dev-plugin caching, bundle-extracted loader regex, manual-edit `documentchange` lag).
  - `- **Pending live probe:** ...` — permitted only locally with `python3 scripts/check.py --allow-pending` during WIP; **fails CI on `main`**.
- **Migration of existing undated entries *(builder's call)*:** Convert the 9 undated `Observed in Toko Relay...` entries across `ui-iframe-and-os.md`, `sandbox-and-loader.md`, `dynamic-page-and-events.md`, and `variables-and-tokens.md` to `Field-observed: 2026-12` (and `Field-observed: 2026-08-25` for the bundle-extracted loader regex), dropping the unexplained `Toko Relay` project name.

### 2. Dual Architecture Map (`notes/sandbox-and-loader.md` + `probes/ui-iframe/`)

Keep filename `notes/sandbox-and-loader.md`, retitle `# Dual architecture, sandbox & loader`.

1. **Opening mental model — Dual-Sandbox Capability Map (table):**
   Compare `code.js` (QuickJS worker) vs. `ui.html` (`data:` URL `null`-origin Chromium iframe):
   - `figma.*` scene graph, `clientStorage`, `pluginData` / `sharedPluginData` — `code.js` only
   - DOM, Canvas / WebGL, `WebSocket`, `URL`, `URLSearchParams`, `TextEncoder` / `TextDecoder`, `WebWorkers`, `Audio` — `ui.html` only
   - `crypto` — absent in `code.js`; in `ui.html`, re-validate on `126.11.11` whether `crypto.getRandomValues` works while `crypto.subtle` and `crypto.randomUUID()` remain `undefined` due to non-secure `null`-origin `data:` URL context (observed on `125.7.5`)
   - `fetch` — both (`code.js` worker `fetch` and `ui.html` browser `fetch`, both gated by `manifest.json` `networkAccess.allowedDomains`; `ui.html` also subject to browser CORS from `null` origin)
   - `localStorage` / `sessionStorage` / `indexedDB` — unavailable in `code.js`; in `ui.html`, re-validate on `126.11.11` whether `localStorage`/`sessionStorage` throw security errors and `indexedDB` exists as a global while `indexedDB.open()` throws
   - Cross-context communication — `postMessage` only (no shared memory or imports)
2. **Dual-architecture entries (re-validated via `probes/ui-iframe/` on `126.11.11`):**
   - **Asymmetric `postMessage` envelope & `data:` URL `null` origin:** `figma.ui.postMessage(payload)` delivers `event.data.pluginMessage` to `ui.html`, while `ui.html` must wrap replies as `parent.postMessage({ pluginMessage: payload }, '*')` (forgetting `{ pluginMessage }` drops the message silently). Also record actual `window.location.protocol`, `window.origin`, and `window.isSecureContext` from `probes/ui-iframe/`.
   - **Binary `Uint8Array` round-trip vs. `SceneNode` proxy stripping:** Keep `probes/sandbox-and-loader.js` UI-less (checking `Object.keys(node)` / `JSON.stringify(node)`), and let `probes/ui-iframe/` live-verify what `ui.html` *actually receives* for both `{ node }` (stripped to `{ id }`) and `{ bytes: new Uint8Array([1, 2, 3]) }` (intact `Uint8Array` without base64 overhead).
   - **Hidden iframe (`{ visible: false }`) worker & `closePlugin()` teardown (`Field-observed`):** UI-less plugins that need browser APIs spin up `figma.showUI(__html__, { visible: false })`, wait for `UI_READY`, and must not call `figma.closePlugin()` until the iframe finishes — `closePlugin()` tears down the iframe immediately.
   - **Sharpen dev-plugin caching entry (`Field-observed`):** Clarify that closing and re-running a dev plugin reloads `code.js`/`ui.html` from disk, whereas an already-open session keeps its loaded bundle and `manifest.json` changes require re-import.
3. **`ui.html` non-secure-context traps in `notes/ui-iframe-and-os.md` (backed by `probes/ui-iframe/`):**
   - **Feature-detection trap for `crypto.subtle`, `crypto.randomUUID()`, and `indexedDB`:** Live-revalidated on `126.11.11` via `probes/ui-iframe/` — testing `typeof crypto !== 'undefined'` or `'indexedDB' in window` passes even when `crypto.subtle` / `crypto.randomUUID()` are `undefined` and `indexedDB.open()` throws.

### 3. Dev-Plugin-Only UI Bridge Probe (`probes/ui-iframe/`)

A self-contained 3-file scratch dev plugin (`probes/ui-iframe/manifest.json`, `code.js`, `ui.html`) — clearly marked **dev-plugin-only (do not run in Scripter or MCP)**:
- `code.js` opens `ui.html`, waits for `UI_READY`, sends a test bundle (`SceneNode` proxy + `Uint8Array([1, 2, 3])` + plain object), also tests an unwrapped `parent.postMessage({ raw: true }, '*')` vs. `{ pluginMessage: ... }` reply from `ui.html`, and cleans up its temporary frame in `finally`.
- `ui.html` inspects and reports back:
  1. Context metadata (`navigator.userAgent`, `window.origin`, `window.location.protocol`, `window.isSecureContext`).
  2. Received `SceneNode` proxy shape (`Object.keys`, `name`, `id`) and `Uint8Array` integrity (`instanceof Uint8Array`, byte length, values).
  3. Non-secure-context API traps (`typeof crypto`, `typeof crypto.getRandomValues`, `typeof crypto.subtle`, `typeof crypto.randomUUID`).
  4. Browser storage traps (`localStorage`, `sessionStorage`, `'indexedDB' in window` + `indexedDB.open()` exact error, `'storage' in navigator`).
  5. Browser worker/media capabilities (`WebSocket`, `URL`, `TextEncoder`, `Canvas`, `WebWorkers`).
  6. Displays copyable JSON in the plugin UI window *and* logs it in `code.js` console (plus a Close button that calls `figma.closePlugin()`).
- `code.js` runs the same self-check helper as the top-level probes over the merged results (see §7). Its expectations stay empty until the checkpoint output exists.
- The probe can never hang or leak its temp frame: `code.js` times out after 5 seconds without `UI_RESULTS` (logging partial results and the handshake stage reached) and removes the frame in a `figma.on('close')` handler; `ui.html` runs each check in its own `try/catch`, reads `localStorage`/`sessionStorage` inside the `try`, and settles `indexedDB.open()` on its first callback or a 2-second timeout (deleting the database if `onsuccess` ever fires).

### 4. Storage & Plugin Data (`notes/storage-and-plugin-data.md` + `probes/storage-and-plugin-data.js`)

Create `notes/storage-and-plugin-data.md` and UI-less `probes/storage-and-plugin-data.js`. Move `clientStorage` out of `notes/ui-iframe-and-os.md`.

1. **Opening mental model — Storage Decision Matrix (table):**
   Compare `figma.clientStorage`, `node.setPluginData` / `figma.root.setPluginData`, `node.setSharedPluginData`, `node.setRelaunchData`, and blocked `ui.html` `localStorage`/`sessionStorage`/`indexedDB` across scope, sync behavior, value types, visibility, and measured ceilings.
2. **Live-probed traps via `probes/storage-and-plugin-data.js` (re-validated on `126.11.11`):**
   1. `setPluginData` / `setSharedPluginData` string-only enforcement (exact error on number/object/`null`) and `""` empty string deleting the key from `getPluginDataKeys()` / `getSharedPluginDataKeys()`.
   2. `getPluginData(missingKey)` returning `""` (indistinguishable from empty string without `getPluginDataKeys()`).
   3. `setSharedPluginData` namespace validation rules (empty string, spaces, punctuation, length — capturing exact error messages).
   4. `node.clone()` inheritance of `pluginData` and `sharedPluginData` (trap when storing unique external IDs on nodes).
   5. Practical size ceilings (fast targeted boundary probe around `~100 KB` for `setPluginData`/`setSharedPluginData`, rather than a 60-second exhaustive binary search, plus noting the `~5 MB` `clientStorage` ceiling and key-count scaling).
   6. `figma.clientStorage` round-trip (`setAsync`/`getAsync`/`keysAsync`/`deleteAsync` with plain objects, `Uint8Array`, `undefined`, and non-cloneable functions) under a unique `__field_notes_probe__` key deleted in `finally`.
3. **UI storage trap cross-reference:** Link to `probes/ui-iframe/` for `localStorage`, `sessionStorage`, and `indexedDB.open()` failing in `ui.html` and route persistence through `code.js`.

### 5. Existing Notes & Probes Fixes

1. **`notes/nodes-layout-and-text.md` & `probes/nodes-layout-and-text.js`:**
   - Guard the `fills` cloning safe pattern with `Array.isArray(node.fills)` (for `figma.mixed` fills on `TextNode`).
   - Add a probe check for an empty `TextNode` (`characters === ""`) calling `getRangeAllFontNames(0, 0)` and writing `characters` without loading `textNode.fontName`; update the `figma.mixed` safe pattern to handle the empty-string fallback. The check runs before the probe's first `figma.loadFontAsync()` so the new node's default font is genuinely unloaded, and is flagged `validOnlyInFreshDevPluginRun` (a long-lived host may already have that font loaded).
2. **`notes/dynamic-page-and-events.md` & `probes/dynamic-page-and-events.js`:**
   - Record `meta.detectedDocumentAccess` (derived from whether sync `figma.getNodeById` throws the `dynamic-page` error) so running the probe in a non-`dynamic-page` host is visibly flagged rather than silently disagreeing with the notes.
   - Add a probe check calling `figma.on('documentchange', handler)` **before** `await figma.loadAllPagesAsync()` (inside `try/catch`, removing the listener if it didn't throw) so the entry's probe verifies the failure and captures the exact error message. Flag it `validOnlyInFreshDevPluginRun`: in a long-lived host (Scripter, an MCP bridge) an earlier run may already have loaded every page, so `threw: false` there proves nothing.
   - Soften the undated `~1 minute` `documentchange` delay claim to describe noticeable async delivery delay without an unverified hard number (unless specific repro context is provided).
3. **`probes/sandbox-and-loader.js`:**
   - Remove check 5 (`figma.ui.postMessage` from a UI-less probe). It can only skip in a dev plugin or report on the host's own UI in Scripter/MCP; `probes/ui-iframe/` replaces it. It is the last numbered check, so no existing anchor moves.
4. **`SKILL.md` (keep ≤ 100 lines):**
   - Fix line 46 ("top-10 item" vs. 11 items) to "an existing red flag" and cap red flags at ≤ 12.
   - Fix line 45, which still tells agents to add `- **Verified:**` metadata that `scripts/check.py` rejects, to the two-tier provenance format.
   - Widen line 39's "do not load" rule from `probes/*.js` to everything under `probes/` (including `results/*.json`), except when actively re-verifying.
   - Add a concise red flag for storage (`localStorage`/`indexedDB` fail in `ui.html`; `setPluginData` is string-only and `""` deletes keys) — finalized at the live-probe checkpoint.
   - Update routing table: add `notes/storage-and-plugin-data.md`, update `notes/sandbox-and-loader.md` to lead with the dual architecture map, and update `notes/ui-iframe-and-os.md` (removing `clientStorage`, noting `crypto.subtle`/`indexedDB` non-secure-context traps).

### 6. Integrity Checker, CI & Probe Runner Ergonomics

1. **`scripts/check.py` (zero-dependency Python 3):**
   - Scans all `probes/*.js`, `probes/ui-iframe/code.js`, and extracted `<script>` blocks from `probes/ui-iframe/ui.html`:
     - Fails if any matches Figma's loader regex `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m`.
     - Runs `node` `new vm.Script(code)` **by default** (fails if `node` is missing unless `--skip-node` is explicitly passed for node-less sandboxes).
   - Validates every `(../probes/<path>#L<line>)` anchor in `notes/*.md` points to an existing probe file and an in-range numbered section comment (`// <n>.`), catching silent line drift.
   - Validates every `### ` entry in `notes/*.md` has a valid provenance bullet:
     - `- **Live-probed:** YYYY-MM-DD ...` (requires a `- **Probe:**` link)
     - `- **Field-observed:** YYYY-MM ...` (or `YYYY-MM-DD`)
     - `- **Pending live probe:** ...` — **fails by default (strict on `main`)**; permitted only when `--allow-pending` is explicitly passed locally.
   - Enforces `SKILL.md` ≤ 100 lines and verifies every `notes/*.md` file is linked from both `SKILL.md` and `README.md` (no orphan notes).
2. **`.github/workflows/check.yml`:**
   Runs `python3 -m unittest discover -s tests -v` and `python3 scripts/check.py` (with `node` `vm.Script` enabled by default) on pushes to `main` and pull requests (`ubuntu-latest`).
3. **`probes/manifest.example.json`:**
   Minimal valid scratch dev-plugin manifest for running any top-level `probes/*.js` file (`"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`).
4. **`README.md`:**
   - Updated inclusion bar, topic table, two-tier provenance guide, probe running instructions (top-level UI-less `probes/*.js` + `probes/manifest.example.json` + note on omitting `figma.closePlugin()`, plus separate instructions for the dev-plugin-only `probes/ui-iframe/` probe).
   - How to read a probe's `summary` (behavior vs. message drift, `noExpectation`), where the latest committed outputs live (`probes/results/`), and that checks flagged `validOnlyInFreshDevPluginRun` (and the whole of `probes/dynamic-page-and-events.js`) need a fresh dev-plugin run from `probes/manifest.example.json`.
   - Short **Planned & Welcome Topics** roadmap (`manifest.json` `networkAccess` & CORS, images/exports & binary limits, styles/effects/paints, multi-editor FigJam/Slides/Dev Mode quirks) without creating empty placeholder files.

### 7. Self-Checking Probes & Committed Latest Outputs

1. **Placement:** Each probe defines an `EXPECTED` object (partial result shapes keyed by `results.checks` name) and a `selfCheck()` helper **after** `runProbe`'s definition and before the final `runProbe()` call, and calls `selfCheck(results, EXPECTED)` just before logging. Nothing is inserted between numbered checks, so adding self-checks never moves an existing `#L...` anchor. The helper is copied verbatim into each probe rather than shared, because probes must stay standalone scripts that can be pasted anywhere.
2. **Output shape:** `selfCheck()` rewrites each `results.checks[name]` as `{ expected, actual, drift }` (plus `mismatches` when drifted) and sets `results.summary = { total, matched, behaviorDrift: [names], messageDrift: [names], noExpectation: [names] }`. Anything derived from raw check values (such as `meta.detectedDocumentAccess`) is computed before `selfCheck()` runs.
3. **Comparison:** Only keys present in `EXPECTED` are compared. A mismatch on a key named `error` or ending in `Error` is **message drift**; any other mismatch is **behavior drift**. Message drift is suppressed for a check that already shows behavior drift, so a reworded Figma error message never reads as a behavior change and a real change is never reported twice. `EXPECTED` holds only stable fields: never node IDs, generated property-key suffixes, or timings. Because classification goes by key name, every result field holding error text is named `error` or ends in `Error` in every probe (the existing `cleanRoundTripErr` key in `probes/components-and-slots.js` is renamed).
4. **Where expectations come from:** For existing checks, from the values and error strings quoted in the notes. The first checkpoint run confirms them: message drift there means a note paraphrased, and both the note and `EXPECTED` take the exact observed string. New checks ship with no expectation and get one from checkpoint output, so nothing is guessed.
5. **Committed latest outputs:** `probes/results/<probe>.json` (`ui-iframe.json` for the dev-plugin probe) holds the latest checkpoint run as `{ "figmaDesktopVersion", "runDate", "host", "output" }`, with `output` verbatim. Each checkpoint overwrites the files; git history keeps earlier runs, so comparing two Desktop releases is `git diff <old> <new> -- probes/results/`. Volatile fields (node IDs, generated keys, user agent) will show up in that diff; read past them, since `summary` is the drift signal and the raw diff is for changes nobody pinned.

## Decisions Made as Builder Calls (for Your Check)

- **Filename stability:** Keep `notes/sandbox-and-loader.md` (retitled `# Dual architecture, sandbox & loader`) rather than renaming it, so existing links don't break.
- **Provenance cleanup:** Migrate the 9 undated `Toko Relay` entries to `Field-observed: 2026-12` (and `2026-08-25` for the bundle-extracted loader regex), dropping the internal project name.
- **Fast storage size probe:** Use targeted boundary checks around `~100 KB` in `probes/storage-and-plugin-data.js` rather than porting `fig-ui-survey`'s 60-second exhaustive binary search, keeping probe runs snappy (~1–2 seconds).
- **Zero-dependency Python checker:** Implement `scripts/check.py` in stdlib Python 3 invoking `node` `vm.Script` by default (`--skip-node` opt-out for node-less sandboxes), keeping the repo free of `package.json` / `node_modules`.
- **Self-checking probes + committed latest outputs:** Embed `{ expected, actual, drift }` + `summary` in every probe, and commit only the latest checkpoint output per probe (overwritten each time, older runs kept by git history) so every `Live-probed` stamp has evidence in the repo without version folders piling up.
- **Per-probe copy of the self-check helper:** Duplicated in each probe (about 45 lines, placed after `runProbe`) instead of shared, so every probe stays pasteable on its own and no `#L...` anchor moves.
- **Drift split:** Behavior and message drift are reported separately so a reworded Figma error message does not read as a behavior change.

## What's Left to the Builder

- Exact prose wording, markdown table layout, and concise phrasing of red flags and safe patterns.
- Exact implementation structure of `scripts/check.py`, `probes/storage-and-plugin-data.js`, and `probes/ui-iframe/*`.
- Exact `#L...` line anchors after live-probe verification on Figma Desktop `126.11.11`.
