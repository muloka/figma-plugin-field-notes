# Nodes, layout & text

Runtime traps with Auto Layout sizing order, frozen paint/effect arrays, `figma.mixed` and empty `TextNode` fonts, font naming, reparenting coordinates, and render bounds.

---

### `layoutSizingHorizontal = 'FILL'` throws before appending, and `'HUG'` throws on non-auto-layout frames

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L19`](../probes/nodes-layout-and-text.js#L19) (`fillBeforeAppend`), [`probes/nodes-layout-and-text.js#L28`](../probes/nodes-layout-and-text.js#L28) (`hugOnNonAutoLayout`)
- **APIs:** `FrameNode.layoutSizingHorizontal`, `FrameNode.layoutSizingVertical`, `FrameNode.layoutMode`, `FrameNode.appendChild`

**What happens:** Setting `node.layoutSizingHorizontal = 'FILL'` before appending `node` to an auto-layout parent — or setting `'HUG'` on a frame whose `layoutMode` is `'NONE'` — throws `in set_layoutSizingHorizontal: node must be an auto-layout frame or a child of an auto-layout frame` (the same ordering rule applies to `layoutSizingVertical` per `@figma/plugin-typings`).

**Safe pattern:** The two values need different things done first:
- For `'FILL'`, set `parent.layoutMode` and call `parent.appendChild(child)` **before** assigning it.
- For `'HUG'` on a frame, give that frame its own `layoutMode` (`'HORIZONTAL'` or `'VERTICAL'`) first, as the probe did. Setting `'HUG'` on a frame without auto layout, inside an auto-layout parent, wasn't tried.

```js
parent.layoutMode = 'HORIZONTAL';
parent.appendChild(child);
child.layoutSizingHorizontal = 'FILL';

frame.layoutMode = 'HORIZONTAL';
frame.layoutSizingHorizontal = 'HUG';
```

The `fill-before-append` lint rule flags a node created with `figma.create…()` or `.createInstance()` and set to `'FILL'` on either axis in the next 800 characters, before the node is passed to any call, such as `appendChild(node)`, `insertChild(0, node)` or a helper. It reports the line that creates the node. It stops at a reassignment of the node, a `return` or the start of a function (`=>`, `function`), so it misses `'FILL'` set inside a callback, and those words inside a string stop it too. It doesn't check `'HUG'`. The probe set `'FILL'` on a new frame without auto layout; the rule also flags auto-layout frames and other node types, for which the typings say the same thing: `'FILL'` is only valid on auto-layout children.

---

### A width-changing `node.resize()` silently resets `FILL` and `HUG` to `FIXED`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L38`](../probes/nodes-layout-and-text.js#L38) (`resizeResetsSizing`)
- **APIs:** `FrameNode.resize`, `FrameNode.layoutSizingHorizontal`, `FrameNode.layoutSizingVertical`

**What happens:** `node.resize()` succeeds without warning, but when it changes the node's width it silently sets `layoutSizingHorizontal` to `'FIXED'`. In controlled pairs, each node got the same height change (100 → 120), and only the width differed:
- A `'FILL'` child, 300 wide in a fixed 300 px auto-layout parent: `resize(300, 120)` stayed `'FILL'`, and `resize(200, 120)` became `'FIXED'` at width 200.
- A `'HUG'` auto-layout frame, 50 wide around a 50 px child: `resize(50, 120)` stayed `'HUG'`, and `resize(150, 120)` became `'FIXED'` at width 150.

The probe's older single checks agree: a `'FILL'` child resized from width 100 to 120 became `'FIXED'`, and a `'FILL'` child resized to its current width (only the height changing, to 40) stayed `'FILL'`. Only `layoutSizingHorizontal` was recorded, so whether a height change resets `layoutSizingVertical` wasn't checked.

**Safe pattern:** Call `resize()` first for initial dimensions, then set `layoutSizingHorizontal` / `layoutSizingVertical` (`'FILL'` or `'HUG'`) afterwards. After any later `resize()` that may change the width, set the sizing again.

---

### `fills`, `strokes`, and `effects` are frozen arrays (and `node.fills` can be `figma.mixed`)

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L157`](../probes/nodes-layout-and-text.js#L157) (`frozenArrays`)
- **APIs:** `MinimalFillsMixin.fills`, `MinimalStrokesMixin.strokes`, `BlendMixin.effects`, `figma.mixed`

**What happens:** Figma freezes the `node.fills`, `node.strokes` and `node.effects` arrays, and the objects inside them. Calling `.push(...)` on `fills`, `strokes`, or `effects` throws `object is not extensible`. Assigning `rect.fills[0].color.r = 0` throws `'r' is read-only`; that nested write was only tried on a fill. On a `TextNode` with ranges styled differently, `node.fills` is the `figma.mixed` Symbol rather than an array (live-probed in [text-ranges-and-geometry.md](text-ranges-and-geometry.md#getstyledtextsegments-safely-returns--on-empty-text-and-handles-figmamixed-range-fills-cleanly)).

**Safe pattern:** Guard with `Array.isArray(node.fills)` (for `TextNode` mixed fills), clone both the array and any paint/effect object you modify, then reassign the whole property:

```js
if (Array.isArray(node.fills) && node.fills.length > 0 && node.fills[0].type === 'SOLID') {
  const fills = node.fills.slice();
  fills[0] = Object.assign({}, fills[0], { color: { r: 0, g: 0.5, b: 1 } });
  node.fills = fills;
}
```

---

### `text.fontName` returns `figma.mixed` on multi-style text, and `getRangeAllFontNames(0, 0)` throws on empty text

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design and FigJam
- **Probe:** [`probes/nodes-layout-and-text.js#L170`](../probes/nodes-layout-and-text.js#L170) (`emptyTextNodeFont`), [`probes/nodes-layout-and-text.js#L197`](../probes/nodes-layout-and-text.js#L197) (`textMixedFontName`), [`probes/multi-editor/code.js#L96`](../probes/multi-editor/code.js#L96) (`figjamApis`)
- **APIs:** `TextNode.fontName`, `figma.loadFontAsync`, `TextNode.getRangeAllFontNames`, `TextNode.characters`, `figma.mixed`, `TextNode.hasMissingFont`, `TextNode.getStyledTextSegments`

**What happens:** Two complementary traps when loading fonts before mutating a `TextNode`:
1. On multi-style text, `textNode.fontName` returns `figma.mixed` (`typeof === 'symbol'`), and passing it to `figma.loadFontAsync(textNode.fontName)` throws `in loadFontAsync: Cannot unwrap symbol`.
2. On an **empty** `TextNode` (`characters.length === 0`), calling `textNode.getRangeAllFontNames(0, 0)` throws `in getRangeAllFontNames: Empty range selected. 'end' must be greater than 'start'` — and writing `textNode.characters = 'x'` without first loading its default `textNode.fontName` (`Inter Regular`) throws `in set_characters: Cannot write to node with unloaded font "Inter Regular". Please call figma.loadFontAsync({ family: "Inter", style: "Regular" }) and await the returned promise first.`. (Variable fonts like Inter also include `variationSettings` on returned `FontName` objects.)

**Safe pattern:** Branch on `textNode.characters.length` (and check `textNode.hasMissingFont` before mutating):

```js
const fonts = textNode.characters.length > 0
  ? textNode.getRangeAllFontNames(0, textNode.characters.length)
  : (textNode.fontName !== figma.mixed ? [textNode.fontName] : []);
for (const font of fonts) await figma.loadFontAsync(font);
```

On text that isn't empty, loading the font of each segment from `textNode.getStyledTextSegments(['fontName'])` works too: no segment's `fontName` was `figma.mixed`. On empty text it returns `[]` and loads nothing, so still load `textNode.fontName` before writing `characters` (see [text-ranges-and-geometry.md](text-ranges-and-geometry.md#each-segment-from-getstyledtextsegmentsfontname-has-one-font-and-fields-you-didnt-ask-for-are-missing)).

Text your code has just created had a single font in the probes, so `figma.mixed` didn't come up: a new `figma.createText()` node reported `fontName` as `Inter Regular` (loading that value wasn't probed in Design), and in FigJam the text of a new sticky or shape with text reported `Inter Medium`, which loaded without error. A new connector's label is the exception: its `fontName` reads as `{ family: "", style: "" }`, and loading it throws (see [multi-editor-and-dev-mode.md](multi-editor-and-dev-mode.md#a-new-figjam-connector-reports-its-label-font-as--family--style---and-a-font-assigned-before-the-label-has-text-reads-back-as-inter-medium)).

---

### Font style names are exact and space-sensitive

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L197`](../probes/nodes-layout-and-text.js#L197) (`fontNoSpace`, `fontWithSpace`)
- **APIs:** `figma.loadFontAsync`, `FontName.style`, `figma.listAvailableFontsAsync`

**What happens:** `figma.loadFontAsync({ family: 'Inter', style: 'SemiBold' })` throws `The font "Inter SemiBold" could not be loaded`, while `{ family: 'Inter', style: 'Semi Bold' }` succeeds. Figma matches exact style names verbatim, including spaces. Only Inter was probed, and other families may spell their weights differently, so don't "fix" a `"SemiBold"` that a family actually uses.

**Safe pattern:** Inspect available fonts with `await figma.listAvailableFontsAsync()` (or read existing style strings from the file) rather than guessing camelCase weight names.

---

### `parent.appendChild(node)` preserves local `x`/`y` (causing visual jumps on reparenting)

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L237`](../probes/nodes-layout-and-text.js#L237) (`reparentCoordinates`)
- **APIs:** `ChildrenMixin.appendChild`, `DimensionAndPositionMixin.x`, `DimensionAndPositionMixin.y`, `DimensionAndPositionMixin.absoluteBoundingBox`, `DimensionAndPositionMixin.absoluteTransform`

**What happens:** Reparenting a node from Frame A (`x=100, y=50`) to Frame B (`x=250, y=80`) via `boxB.appendChild(dot)` keeps `dot.x === 10, dot.y === 20`, shifting its absolute canvas position from `(110, 70)` to `(260, 100)`.

**Safe pattern:** If you want the node to stay visually in place when reparenting across non-auto-layout frames, record `absoluteBoundingBox` (or `absoluteTransform`) before `appendChild` and recompute local `x`/`y` relative to the new parent afterwards.

---

### `absoluteRenderBounds` is `null` on hidden nodes (even when `absoluteBoundingBox` is non-null)

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L261`](../probes/nodes-layout-and-text.js#L261) (`renderBounds`)
- **APIs:** `LayoutMixin.absoluteRenderBounds`, `DimensionAndPositionMixin.absoluteBoundingBox`

**What happens:** A node with `visible = false` still reports a non-null `absoluteBoundingBox`, but its `absoluteRenderBounds` is `null`. (Note: a visible empty `FrameNode` with `fills = []` still has a non-null `absoluteRenderBounds`.)

**Safe pattern:** Null-check `node.absoluteRenderBounds` before reading `.x`/`.y`/`.width`/`.height`, and fall back to `node.absoluteBoundingBox` when geometry is needed for hidden nodes.
