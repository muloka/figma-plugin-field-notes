# Multi-editor: Design, FigJam, Slides & Dev Mode

How the same `code.js` behaves when one plugin's `manifest.json` lists `"editorType": ["figma", "figjam", "slides", "dev"]`: which `figma.*` APIs exist in each editor, which exist but throw, and which `typeof` checks you can trust.

## Editor Capability Matrix

Probe manifest: `"capabilities": ["inspect"]`, `"documentAccess": "dynamic-page"`, plus one `relaunchButtons` command. Dev Mode runs come from the Plugins tab of Dev Mode's right-hand panel.

| API | Design (`figma`) | Dev Mode (`dev`) | FigJam (`figjam`) | Slides (`slides`) | Source |
|---|---|---|---|---|---|
| `figma.editorType` · `figma.mode` | `'figma'` · `'default'` | `'dev'` · `'inspect'` | `'figjam'` · `'default'` | `'slides'` · `'default'` | probe: multi-editor/code.js editorSurface |
| `figma.createRectangle()` | Works (`RECTANGLE`) | `typeof` is `'function'`, but the call throws (read-only mode) | Works (`RECTANGLE`) | Works (`RECTANGLE`) | probe: multi-editor/code.js editorSurface, designApis |
| `figma.createComponent()` | Works (`COMPONENT`) | `typeof` is `'function'`, but the call throws (read-only mode) | `undefined` | `undefined` | probe: multi-editor/code.js editorSurface, designApis |
| `figma.createPaintStyle()` | Works (`PAINT`) | `typeof` is `'function'`, but the call throws (read-only mode) | `undefined` | Works (`PAINT`) | probe: multi-editor/code.js editorSurface, designApis |
| `figma.variables.getLocalVariablesAsync()` | Resolves to an array | Resolves to an array | `figma.variables` itself is `undefined` (`TypeError`) | Resolves to an array | probe: multi-editor/code.js editorSurface, variablesApis |
| `figma.variables.createVariableCollection()` | Works | Throws (read-only mode) | `figma.variables` itself is `undefined` (`TypeError`) | Works | probe: multi-editor/code.js variablesApis |
| `createSticky()` · `createConnector()` · `createShapeWithText()` | `undefined` | `undefined` | Work | `undefined` | probe: multi-editor/code.js editorSurface, figjamApis |
| `createTable` · `createCodeBlock` (`typeof` only, not called) | `undefined` | `undefined` | `'function'` | `undefined` | probe: multi-editor/code.js editorSurface |
| `figma.getSlideGrid()` · `figma.createSlide()` | `undefined` | `undefined` | `undefined` | Array · `SLIDE` node | probe: multi-editor/code.js editorSurface, slidesApis |
| `figma.codegen` (manifest without `"codegen"` capability) | Getter throws | Getter throws | Getter throws | Getter throws | probe: multi-editor/code.js editorSurface, inspectAndCodegen |
| `figma.currentPage.type` · `.children` | `'PAGE'` · array | `'PAGE'` · array | `'PAGE'` · array | `'PAGE'` · array | probe: multi-editor/code.js inspectAndCodegen |
| `figma.currentPage.setPluginData()` · `.setRelaunchData()` | Work | **Work** (despite read-only mode) | Work | Work | probe: multi-editor/code.js pluginDataWrites |

---

### Dev Mode keeps create APIs as `function`s, then throws `Can't call "<fn>" in read-only mode` (but page plugin-data writes went through)

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Dev Mode (`editorType: "dev"`, `mode: "inspect"`), launched from Dev Mode's Plugins panel
- **Probe:** [`probes/multi-editor/code.js#L22`](../probes/multi-editor/code.js#L22) (`editorSurface`), [`probes/multi-editor/code.js#L48`](../probes/multi-editor/code.js#L48) (`designApis`), [`probes/multi-editor/code.js#L75`](../probes/multi-editor/code.js#L75) (`variablesApis`), [`probes/multi-editor/code.js#L290`](../probes/multi-editor/code.js#L290) (`inspectAndCodegen`), [`probes/multi-editor/code.js#L305`](../probes/multi-editor/code.js#L305) (`pluginDataWrites`)
- **APIs:** `figma.createRectangle`, `figma.createComponent`, `figma.createPaintStyle`, `figma.variables.createVariableCollection`, `PageNode.setPluginData`, `PageNode.setRelaunchData`, `figma.editorType`

**What happens:** In Dev Mode, `typeof figma.createRectangle`, `typeof figma.createComponent` and `typeof figma.createPaintStyle` are all `'function'`, and `typeof figma.variables` is `'object'`, exactly as in Design. Calling any of them throws `in createRectangle: Can't call "createRectangle" in read-only mode` (with the same wording for `createComponent`, `createPaintStyle` and `figma.variables.createVariableCollection`). Reads still work: `figma.variables.getLocalVariablesAsync()` resolves to an array, and `figma.currentPage.children` is an array. A `typeof` check passes in Dev Mode, so it can't tell you whether a write will throw there. "Read-only" doesn't cover every write, though: `figma.currentPage.setPluginData('fn_probe_key', 'v1')` and `figma.currentPage.setRelaunchData({ fn_probe_relaunch: '…' })` both succeed in Dev Mode and read back in the same run, as in Design, FigJam, and Slides. Those six calls (four creates, two data writes on the page) are the only writes probed in Dev Mode. Writes to other nodes, `setSharedPluginData`, whether the data is still there after the plugin closes, and files you can only view weren't tested.

**Safe pattern:** Gate creation on the editor, not on `typeof`. Don't assume every other write fails in Dev Mode either: page-level plugin data and relaunch data went through. Test any write you depend on in Dev Mode, including whether it persists, before relying on it:

```js
const readOnly = figma.editorType === 'dev'; // figma.mode === 'inspect' in the Inspect panel
if (!readOnly) {
  const rect = figma.createRectangle();
}
```

---

### FigJam has no `figma.variables`; Slides has variables and paint styles but no `createComponent`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · FigJam (`editorType: "figjam"`) and Slides (`editorType: "slides"`), compared against Design
- **Probe:** [`probes/multi-editor/code.js#L22`](../probes/multi-editor/code.js#L22) (`editorSurface`), [`probes/multi-editor/code.js#L48`](../probes/multi-editor/code.js#L48) (`designApis`), [`probes/multi-editor/code.js#L75`](../probes/multi-editor/code.js#L75) (`variablesApis`), [`probes/multi-editor/code.js#L96`](../probes/multi-editor/code.js#L96) (`figjamApis`), [`probes/multi-editor/code.js#L269`](../probes/multi-editor/code.js#L269) (`slidesApis`)
- **APIs:** `figma.variables`, `figma.createComponent`, `figma.createPaintStyle`, `figma.createSticky`, `figma.createConnector`, `figma.createShapeWithText`, `figma.createTable`, `figma.createCodeBlock`, `figma.createSlide`, `figma.getSlideGrid`

**What happens:** Unlike Dev Mode, FigJam and Slides leave out the APIs they don't support (the property is `undefined`), so the call fails with `not a function`:
1. **FigJam:** `figma.variables` itself is `undefined`, so `figma.variables.getLocalVariablesAsync()` throws `cannot read property 'getLocalVariablesAsync' of undefined`. `figma.createComponent` and `figma.createPaintStyle` are `undefined`. `figma.createRectangle()` still works.
2. **Slides:** `figma.createComponent` is `undefined`, but `figma.createPaintStyle()`, `figma.variables.getLocalVariablesAsync()` and `figma.variables.createVariableCollection()` all work. `figma.getSlideGrid()` returns an array and `figma.createSlide()` returns a `SLIDE` node.
3. **Editor-only creators:** `createSticky`, `createConnector`, `createShapeWithText`, `createTable` and `createCodeBlock` exist only in FigJam. `createSlide` and `getSlideGrid` exist only in Slides. Everywhere else they are `undefined`.

**Safe pattern:** In FigJam and Slides, an existence check matched what the probe could call, apart from `figma.codegen`, whose getter throws even under `typeof` (see [below](#reading-figmacodegen-throws-in-every-editor-when-the-manifest-doesnt-declare-codegen-and-that-includes-typeof-figmacodegen)). `createTable` and `createCodeBlock` were only checked with `typeof`, not called. Check the namespace before its members, because `typeof figma.variables.getLocalVariablesAsync` itself throws in FigJam. Then add the Dev Mode write gate from the entry above:

```js
const hasVariables = !!figma.variables;              // false in FigJam
const canCreate = figma.editorType !== 'dev';        // Dev Mode: create functions exist but throw
if (hasVariables && canCreate) {
  figma.variables.createVariableCollection('Tokens');
}
```

---

### A new FigJam connector reports its label font as `{ family: "", style: "" }`, and a font assigned before the label has text reads back as Inter Medium

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · FigJam (`editorType: "figjam"`), fresh plugin run; the first write ran before any font was loaded
- **Probe:** [`probes/multi-editor/code.js#L96`](../probes/multi-editor/code.js#L96) (`figjamApis`)
- **APIs:** `figma.createConnector`, `ConnectorNode.text`, `TextSublayerNode.fontName`, `TextSublayerNode.characters`, `TextSublayerNode.getRangeFontName`, `TextSublayerNode.getStyledTextSegments`, `figma.loadFontAsync`

**What happens:** A new sticky (`figma.createSticky()`) and a new shape with text (`figma.createShapeWithText()`) report `text.fontName` as `{ family: "Inter", style: "Medium" }`, and loading that font works. A new connector (`figma.createConnector()`) reports `{ family: "", style: "" }` instead, which misleads in two ways:
1. The usual "load the node's current font, then write text" step fails, because `figma.loadFontAsync(conn.text.fontName)` throws `Cannot load font family "": family is not available. Pass a specific style with figma.loadFontAsync({ family: "", style: "Regular" }).`
2. The write doesn't actually use an empty font. With no font loaded, `conn.text.characters = '…'` throws `in set_characters: Cannot write to node with unloaded font "Inter Medium". Please call figma.loadFontAsync({ family: "Inter", style: "Medium" }) and await the returned promise first.`

Loading Inter Medium is enough: after that, setting `characters` works, and `fontName` reads back as `{ family: "Inter", style: "Medium" }`. Assigning Inter Medium to `conn.text.fontName` before setting `characters` also works.

Assigning a *different* font to the empty label gives contradictory answers. In that run only Inter Regular was loaded, not Inter Medium:
- `conn.text.fontName = { family: 'Inter', style: 'Regular' }` followed by `conn.text.characters = '…'` doesn't throw.
- Every reader then reports Inter Medium: `fontName`, `getRangeFontName()` and `getStyledTextSegments(['fontName'])`.
- A second `characters` write, still without Inter Medium loaded, also succeeds. A label really set in Inter Medium would reject that write.

What the canvas rendered wasn't checked.

Restyling after the label has text is consistent. A label written in Inter Medium and then assigned Inter Regular reads back as Inter Regular in `fontName`, `getRangeFontName()` and `getStyledTextSegments()`.

**Safe pattern:** Don't trust `conn.text.fontName` on a new connector, and don't assign a font to the label before it has text. Load Inter Medium and write `characters` first. For a different font, load it and assign it after the label has text (only Inter Regular was probed):

```js
await figma.loadFontAsync({ family: 'Inter', style: 'Medium' }); // the empty label's real font
conn.text.characters = 'depends on';
const font = { family: 'Inter', style: 'Regular' };
await figma.loadFontAsync(font);
conn.text.fontName = font; // reads back as Inter Regular
```

---

### Reading `figma.codegen` throws in every editor when the manifest doesn't declare `"codegen"`, and that includes `typeof figma.codegen`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, Dev Mode, FigJam and Slides (manifest `"capabilities": ["inspect"]`)
- **Probe:** [`probes/multi-editor/code.js#L22`](../probes/multi-editor/code.js#L22) (`editorSurface`), [`probes/multi-editor/code.js#L290`](../probes/multi-editor/code.js#L290) (`inspectAndCodegen`)
- **APIs:** `figma.codegen`

**What happens:** `figma.codegen` is a getter that throws when `manifest.json` doesn't list `"codegen"` in `capabilities`. That happens in all four editors, Dev Mode included, and even for `typeof figma.codegen`: `in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.` A shared feature-detection helper that touches `figma.codegen` therefore crashes every plugin that doesn't do codegen.

**Safe pattern:** Read `figma.codegen` only in a plugin whose manifest declares `"capabilities": ["codegen"]` (a manifest that declares it hasn't been probed here; the error message is what says it fixes the throw). If shared code must detect it, wrap the read in `try/catch`, because `typeof` won't protect you here.
