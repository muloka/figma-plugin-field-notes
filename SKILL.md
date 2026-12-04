---
name: figma-plugin-field-notes
description: Live-verified Figma plugin runtime gotchas and safe patterns for code.js, ui.html, manifest.json, and Figma Plugin API scripts. Use when writing, debugging, or reviewing Figma plugins.
---

# Figma Plugin Field Notes

Empirical, live-verified runtime quirks of Figma Desktop's plugin environment (`code.js` QuickJS worker, `ui.html` Chromium iframe, and `manifest.json`). Use this index to avoid common silent failures and read only the topic file relevant to the task at hand.

## High-Cost Red Flags (Check Before Writing Code)

1. **Figma's raw-text loader regex blocks comments too:** Never write the standalone word `import` followed by `(`, `//`, `/*`, `<!--`, or `-->` (even across a newline in comments) in `code.js` or inline `ui.html` scripts — Figma rejects the file with a bogus line-1 `SyntaxError`.
2. **Never call sync lookup/page APIs under `documentAccess: "dynamic-page"`:** Use `getNodeByIdAsync`, `getMainComponentAsync`, `getStyleByIdAsync`, `setCurrentPageAsync`, and `await page.loadAsync()` before scanning non-current pages.
3. **Call `await figma.loadAllPagesAsync()` before `figma.on('documentchange', ...)`:** And guard property reads on `change.node` with `!change.node.removed` + `try/catch`; removed nodes throw on property access, and unbound variable edits fire **0** `documentchange` events.
4. **Append to an auto-layout parent before setting `FILL`, and set `FILL`/`HUG` after `resize()`:** Setting `layoutSizingHorizontal = 'FILL'` before `appendChild` throws, and calling `node.resize()` silently resets `FILL`/`HUG` back to `FIXED`.
5. **Clone before mutating `fills`, `strokes`, `effects`, `layoutGrids`, or `exportSettings`:** Both the arrays and the paint objects inside them are frozen; in-place edits throw `read-only` or `not extensible`.
6. **Never pass `textNode.fontName` straight to `figma.loadFontAsync()`:** Multi-style text returns the `figma.mixed` Symbol and throws `Cannot unwrap symbol`. Load `textNode.getRangeAllFontNames(0, textNode.characters.length)` instead, and remember style names are space-sensitive (`"Semi Bold"`, not `"SemiBold"`).
7. **Bind paint variables with `setBoundVariableForPaint()`, not `node.setBoundVariable('fills', v)`:** Clone `fills`, bind onto the paint object, and reassign. Remember `node.boundVariables` returns a single alias object for scalar fields (`width`) and an array for paint fields (`fills`).
8. **Use suffixed keys for `TEXT`/`BOOLEAN`/`INSTANCE_SWAP` in `instance.setProperties()`:** Only `VARIANT` keys are unsuffixed; read exact keys from `componentPropertyDefinitions` on the `COMPONENT_SET` or standalone `COMPONENT` (reading `componentPropertyDefinitions` on a variant inside a set throws).
9. **Populate Figma Slots (`SlotNode`) by mutating children, not `setProperties()`:** `createSlot()` exists on `COMPONENT` (not `COMPONENT_SET`), `setProperties()` rejects slot edits, and clones appended to a `NONE`-layout slot keep their old `(x, y)` coordinates until reset to `(0, 0)`.
10. **Strip `label` when writing `annotations` that have `labelMarkdown`:** Figma returns both `label` and `labelMarkdown` on read, but rejects writing both back.
11. **Don't pass raw `SceneNode` proxies over `postMessage` or `JSON.stringify`:** `Object.keys(node)` is `["id"]`, so every other property is silently dropped without throwing. Also wait for a `ui-ready` message from `ui.html` before sending initial `figma.ui.postMessage()` data.

## Topic Routing Table

Read only the file(s) relevant to your task:

| When working on… | Read |
|---|---|
| `code.js` globals (`URL`/`TextEncoder`/`crypto` missing; `fetch`/`atob`/`?.` present), loader `import` regex, `postMessage` handshake/serialization, `closePlugin()`, dev-plugin caching | [notes/sandbox-and-loader.md](notes/sandbox-and-loader.md) |
| `ui.html` theme mirroring (`themeColors: true`), `figma.ui.resize()` 1 px fractional-DPI scrollbars, `null`-origin clipboard fallback, `clientStorage` scope | [notes/ui-iframe-and-os.md](notes/ui-iframe-and-os.md) |
| `documentAccess: "dynamic-page"` async APIs, `skipInvisibleInstanceChildren`, `documentchange` setup, variable blind spot, removed-node throws, background lag | [notes/dynamic-page-and-events.md](notes/dynamic-page-and-events.md) |
| Auto Layout `FILL`/`HUG` ordering and `resize()` resets, frozen paint arrays, `figma.mixed` text fonts, font style spacing, reparenting `x`/`y`, `absoluteRenderBounds` | [notes/nodes-layout-and-text.md](notes/nodes-layout-and-text.md) |
| Paint variable binding (`setBoundVariableForPaint`), `boundVariables` shapes, `VARIABLE_ALIAS`, `addMode` runtime ceilings + rollback, `editorType` gating | [notes/variables-and-tokens.md](notes/variables-and-tokens.md) |
| Suffixed component property keys, `componentPropertyDefinitions` on variants, `addComponentProperty` defaults, `combineAsVariants` parsing, Slots (`SlotNode`), annotations | [notes/components-and-slots.md](notes/components-and-slots.md) |

## Live Verification Probes

Standalone verification scripts live in `probes/` and are linked from individual entries in `notes/*.md`. Do **not** load `probes/*.js` into context unless you are actively re-verifying behavior against a live Figma Desktop file.

## Adding New Notes

When you discover a new runtime quirk while working on a Figma plugin:
1. Verify it live against Figma Desktop and capture the exact error message or return shape.
2. Add the entry to the matching `notes/*.md` file (with `- **Verified:**` metadata) and add a cleanup-safe check to the matching `probes/*.js` file.
3. Leave this `SKILL.md` file untouched unless a new topic file is added or a red flag replaces an existing top-10 item.
