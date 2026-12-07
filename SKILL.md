---
name: figma-plugin-field-notes
description: Live-verified Figma plugin runtime gotchas and safe patterns for code.js, ui.html, manifest.json, and Figma Plugin API scripts. Use when writing, debugging, or reviewing Figma plugins or running Figma Plugin API scripts (including via figma_execute / MCP bridges).
---

# Figma Plugin Field Notes

Empirical, live-verified runtime quirks of Figma Desktop's plugin environment (`code.js` QuickJS worker, `ui.html` Chromium iframe, and `manifest.json`). Use this index to avoid common silent failures and read only the topic file relevant to the task at hand.

## High-Cost Red Flags (Check Before Writing Code)

1. **Figma's raw-text loader regex blocks comments too:** Never write the standalone word `import` followed by `(`, `//`, `/*`, `<!--`, or `-->` (even across a newline in comments) in `code.js` — Figma rejects the file with a bogus line-1 `SyntaxError` (guard inline `ui.html` scripts with the same regex in CI too).
2. **Never call sync lookup, page, or style APIs under `documentAccess: "dynamic-page"`:** Use `getNodeByIdAsync`, `getMainComponentAsync`, `getStyleByIdAsync`, `setCurrentPageAsync`, `getLocal*StylesAsync`, `set*StyleIdAsync`, and `await page.loadAsync()` before scanning non-current pages.
3. **Call `await figma.loadAllPagesAsync()` before `figma.on('documentchange', ...)`:** And guard property reads on `change.node` with `!change.node.removed` + `try/catch`; removed nodes throw on property access, and don't rely on `documentchange` for variable edits (none arrived within 1 s of an unbound variable edit, while a node rename in the same listener did).
4. **Append to an auto-layout parent before setting `FILL` (give a frame a `layoutMode` before `HUG`), and set sizing after `resize()`:** Setting `layoutSizingHorizontal = 'FILL'` before `appendChild` throws, and a `node.resize()` that changes the width silently resets `FILL` and `HUG` to `FIXED`.
5. **Clone before mutating `fills`, `strokes`, or `effects`:** Both the arrays and the paint objects inside them are frozen (and `TextNode.fills` can be `figma.mixed`, so check `Array.isArray(node.fills)` first).
6. **Never pass `textNode.fontName` straight to `figma.loadFontAsync()` — or call `getRangeAllFontNames(0, 0)` on empty text:** Multi-style text returns `figma.mixed` (`Cannot unwrap symbol`), empty text throws `Empty range selected` on `getRangeAllFontNames(0, 0)`, and style names must match exactly (Inter uses `"Semi Bold"`, not `"SemiBold"`; read real names from `listAvailableFontsAsync()`).
7. **Bind paint variables with `setBoundVariableForPaint()`, not `node.setBoundVariable('fills', v)`:** Clone `fills`, bind onto the paint object, and reassign. Remember `node.boundVariables` returns a single alias object for scalar fields (`width`) and an array for paint fields (`fills`).
8. **Use suffixed keys for `TEXT`/`BOOLEAN`/`INSTANCE_SWAP` in `instance.setProperties()`:** Only `VARIANT` keys are unsuffixed; read exact keys from `componentPropertyDefinitions` on the `COMPONENT_SET` or standalone `COMPONENT` (reading `componentPropertyDefinitions` on a variant inside a set throws).
9. **Populate Figma Slots (`SlotNode`) by mutating children, not `setProperties()`:** `createSlot()` exists on `COMPONENT` (not `COMPONENT_SET`), `setProperties()` rejects slot edits, and nodes appended to a `NONE`-layout slot keep their old `(x, y)` (as with any reparent), so reset them to `(0, 0)`.
10. **Strip `label` when writing `annotations` that have `labelMarkdown`:** Figma returns both `label` and `labelMarkdown` on read, but rejects writing both back.
11. **Don't pass raw `SceneNode` proxies over `postMessage` or `JSON.stringify`:** `Object.keys(node)` is `["id"]`, so `ui.html` silently receives `{ id }` (whereas `Uint8Array` crosses intact); from `code.js`, `Map`, `Set` and `Date` arrive as `{}`, and functions or `figma.mixed` throw. Always wrap `ui.html` replies in `{ pluginMessage }` and wait for `UI_READY`.
12. **Route `ui.html` persistence through `code.js`, and treat `setPluginData` as string-only:** `localStorage`, `sessionStorage`, and `indexedDB.open()` throw in `ui.html`'s `data:` `null`-origin iframe; `setPluginData` rejects non-strings, deletes keys on `""`, copies on `node.clone()`, shows up on instances of a tagged component, and caps each entry at 102,400 UTF-8 bytes counting the key; `clientStorage` caps all of a plugin's keys together at 5 MB.

## Topic Routing Table

Read only the file(s) relevant to your task:

| When working on… | Read |
|---|---|
| Dual-Sandbox Capability Map (`code.js` vs `ui.html`), asymmetric `postMessage` envelope & `null` origin, `SceneNode` vs `Uint8Array`, hidden-iframe `closePlugin()`, loader `import` regex, QuickJS globals, dev plugins re-reading `manifest.json` each run & hot reload, strict mode in `code.js` | [notes/sandbox-and-loader.md](notes/sandbox-and-loader.md) |
| Storage Decision Matrix, `setPluginData`/`setSharedPluginData` (string-only, `""` deletion, namespace rules, `clone()`, instance inheritance, 102,400-byte entries incl. key), `clientStorage` 5 MB quota, serialization & local scope, blocked `ui.html` storage, cleared keys dropping out of the key lists at once | [notes/storage-and-plugin-data.md](notes/storage-and-plugin-data.md) |
| `ui.html` non-secure-context traps (`crypto.subtle`/`randomUUID`/`indexedDB`), live `themeColors` mirroring, `figma.ui.resize()` 1 px fractional-DPI scrollbars, `null`-origin clipboard focus fix | [notes/ui-iframe-and-os.md](notes/ui-iframe-and-os.md) |
| `documentAccess: "dynamic-page"` async APIs, `skipInvisibleInstanceChildren`, `documentchange` setup, variable blind spot, removed-node throws, `annotations`/`description` change names, same-turn merging, `getNodeByIdAsync` `null` vs. a 10 s throw, deleted components still resolving (`parent: null`, `removed: false`) | [notes/dynamic-page-and-events.md](notes/dynamic-page-and-events.md) |
| Auto Layout `FILL`/`HUG` ordering and `resize()` resets, frozen paint arrays + `figma.mixed` fills, `figma.mixed` & empty `TextNode` fonts, font style spacing, reparenting `x`/`y`, `absoluteRenderBounds` | [notes/nodes-layout-and-text.md](notes/nodes-layout-and-text.md) |
| Paint variable binding (`setBoundVariableForPaint`), `boundVariables` shapes, `VARIABLE_ALIAS`, `addMode` runtime ceilings + rollback, `editorType` gating, `setBoundVariableForEffect` dropping `spread`, `cornerRadius` per-corner bindings & unbinding, clearing per-range text bindings | [notes/variables-and-tokens.md](notes/variables-and-tokens.md) |
| Suffixed component property keys, `componentPropertyDefinitions` on variants, `addComponentProperty` defaults, `combineAsVariants` parsing, Slots (`SlotNode`), annotations, `clone()` on a variant losing property references | [notes/components-and-slots.md](notes/components-and-slots.md) |
| `manifest.json` `networkAccess.allowedDomains` & `devAllowedDomains`, `code.js` & `ui.html` CORS enforcement, generic `"Failed to fetch"` ambiguity, `ws://` and port-specific entries | [notes/network-access-and-cors.md](notes/network-access-and-cors.md) |
| `dynamic-page` async style APIs, `GRADIENT_*` 2×3 `gradientTransform` & RGBA stops, `Effect` required fields (`visible`/`blendMode`/RGBA), `IMAGE` paint SHA-1 & `scaleMode` | [notes/styles-and-paints.md](notes/styles-and-paints.md) |
| `createImage` 4096 px limit & byte errors, `exportAsync` return shapes (`Uint8Array` vs `SVG_STRING` vs `JSON_REST_V1`), silent hidden/empty/`scale <= 0` exports | [notes/images-and-export.md](notes/images-and-export.md) |
| `figma.on('run')` non-replayed listeners & omitted `event.parameters`, `setRelaunchData()` undeclared keys & `clone()`, `figma.notify()`, `closePlugin()` non-halting execution, missing QuickJS rejection globals | [notes/lifecycle-and-commands.md](notes/lifecycle-and-commands.md) |
| `vectorPaths` accepting only `M`/`L`/`Q`/`C`/`Z` SVG commands, `rotation` top-left counter-clockwise pivot & frozen `relativeTransform`, `group`/`union`/`flatten` lifecycle, `rescale(0)` no-op & `rescale(-1)` 180° flip | [notes/vectors-and-transforms.md](notes/vectors-and-transforms.md) |
| `textAutoResize` resets on `resize()` (while `FILL` sets `'HEIGHT'`), UTF-16 `setRange*` surrogate pairs, `getStyledTextSegments()`, `getRangeHyperlink()` returning truthy `1` instead of `null`, range setters detaching a text style | [notes/text-ranges-and-geometry.md](notes/text-ranges-and-geometry.md) |
| Multi-editor plugins (Design/FigJam/Slides/Dev Mode): Dev Mode create APIs that are `function` but throw `read-only mode` (page `setPluginData`/`setRelaunchData` still went through), FigJam's missing `figma.variables`, Slides' missing `createComponent`, empty-font FigJam connectors, `figma.codegen` getter throws | [notes/multi-editor-and-dev-mode.md](notes/multi-editor-and-dev-mode.md) |

## Static Linter & Live Verification Probes

- **Static plugin linter:** Run `python3 scripts/lint_plugin.py <plugin-dir>` (zero dependencies, Python 3 stdlib) on Figma plugin code you write or review to statically catch `import`-scanner traps, `dynamic-page` sync APIs/style setters, `documentchange` without `loadAllPagesAsync`, frozen paint mutations, unchecked `loadFontAsync`/`getRangeAllFontNames(0, 0)`, `setBoundVariable('fills'|'strokes')`, invalid shared namespaces, blocked UI storage/`crypto.subtle`/`randomUUID`, and unwrapped `parent.postMessage`.
- **Optional: [toko-atlas](https://github.com/muloka/toko-atlas)** (Node 22+; run as `npx -y toko-atlas@0.6.0 ...`, or as an MCP server whose `atlas_lookup`, `atlas_search` and `atlas_check` tools do the same): `lookup <figma.a.b>` and `search <question>` give exact signatures, deprecations, the entries here that apply and Figma's guide pages. `check <plugin-dir>`, or `check` with a script on stdin (such as one you'll send through `figma_execute`), runs these lint rules and also flags calls `@figma/plugin-typings` lacks or marks deprecated. Exit codes: 0 clean; 1 findings, or a `lookup` name isn't in the typings; 2 a usage error or something it couldn't check. 0.6.0 bundles field-notes v5.2.0, so where it and these notes differ, these notes win.
- **Live verification probes:** Standalone verification scripts (`probes/*.js`), dev-plugin-only probe folders (`probes/*/`), and committed latest outputs (`probes/results/*.json`) live under `probes/`. Do **not** load anything under `probes/` into context unless you are actively re-verifying behavior against live Figma Desktop (ingest with `scripts/ingest.py`, restamp with `scripts/restamp.py`).

## Adding New Notes

When you discover a new runtime quirk while working on a Figma plugin:
1. Verify it live against Figma Desktop and capture the exact error message or return shape.
2. Add the entry to the matching `notes/*.md` file with `- **Live-probed:** YYYY-MM-DD · Figma Desktop <version> ...` plus a `- **Probe:**` link to a probe file and `#L<num>` naming its check key(s) in backticks (e.g. ``(`checkKey`)``), or `- **Field-observed:** YYYY-MM ...` for UI/OS behaviors a probe cannot assert; add a cleanup-safe check to the matching probe, lock its `EXPECTED` entry from live output (Figma IDs as `<id>`), ingest with `scripts/ingest.py`, and run `python3 scripts/check.py`.
3. Leave this `SKILL.md` file untouched unless a new topic file is added or a red flag replaces an existing red flag (keep ≤ 100 lines).
