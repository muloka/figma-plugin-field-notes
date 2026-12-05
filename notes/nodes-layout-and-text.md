# Nodes, layout & text

Runtime traps with Auto Layout sizing order, frozen paint/effect arrays, `figma.mixed` and empty `TextNode` fonts, font naming, reparenting coordinates, and render bounds.

---

### `layoutSizingHorizontal = 'FILL'` throws before appending, and `'HUG'` throws on non-auto-layout frames

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L19`](../probes/nodes-layout-and-text.js#L19) (`fillBeforeAppend`), [`probes/nodes-layout-and-text.js#L28`](../probes/nodes-layout-and-text.js#L28) (`hugOnNonAutoLayout`)

**What happens:** Setting `node.layoutSizingHorizontal = 'FILL'` before appending `node` to an auto-layout parent — or setting `'HUG'` on a frame whose `layoutMode` is `'NONE'` — throws `in set_layoutSizingHorizontal: node must be an auto-layout frame or a child of an auto-layout frame` (the same ordering rule applies to `layoutSizingVertical` per `@figma/plugin-typings`).

**Safe pattern:** Always set `parent.layoutMode` and call `parent.appendChild(child)` **before** assigning `FILL` or `HUG`:

```js
parent.layoutMode = 'HORIZONTAL';
parent.appendChild(child);
child.layoutSizingHorizontal = 'FILL';
```

---

### A width-changing `node.resize()` silently resets `FILL` back to `FIXED`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L38`](../probes/nodes-layout-and-text.js#L38) (`resizeResetsSizing`)

**What happens:** Calling `child.resize(120, 40)` on an auto-layout child whose `layoutSizingHorizontal` is `'FILL'` succeeds without warning — and silently flips `layoutSizingHorizontal` back to `'FIXED'`. Only a resize that changes the width was probed; a resize that keeps the width wasn't. (The probe also resized a `'HUG'` auto-layout parent and it stayed `'HUG'`, but it didn't record the width before and after, so that doesn't show whether a width-changing `resize()` keeps `HUG`.)

**Safe pattern:** Call `resize()` first for initial dimensions, then set `layoutSizingHorizontal` / `layoutSizingVertical = 'FILL'` afterwards.

---

### `fills`, `strokes`, and `effects` are frozen arrays (and `node.fills` can be `figma.mixed`)

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L61`](../probes/nodes-layout-and-text.js#L61) (`frozenArrays`)

**What happens:** Figma freezes both the array and the paint objects inside `node.fills`, `node.strokes`, and `node.effects`. Assigning `rect.fills[0].color.r = 0` throws `'r' is read-only`, and calling `.push(...)` on `fills`, `strokes`, or `effects` throws `object is not extensible`. Per `@figma/plugin-typings`, `node.fills` can also be the `figma.mixed` Symbol on `TextNode` rather than an array.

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

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L74`](../probes/nodes-layout-and-text.js#L74) (`emptyTextNodeFont`), [`probes/nodes-layout-and-text.js#L101`](../probes/nodes-layout-and-text.js#L101) (`textMixedFontName`)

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

---

### Font style names are exact and space-sensitive

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L101`](../probes/nodes-layout-and-text.js#L101) (`fontNoSpace`, `fontWithSpace`)

**What happens:** `figma.loadFontAsync({ family: 'Inter', style: 'SemiBold' })` throws `The font "Inter SemiBold" could not be loaded`, while `{ family: 'Inter', style: 'Semi Bold' }` succeeds. Figma matches exact style names verbatim, including spaces. Only Inter was probed, and other families may spell their weights differently, so don't "fix" a `"SemiBold"` that a family actually uses.

**Safe pattern:** Inspect available fonts with `await figma.listAvailableFontsAsync()` (or read existing style strings from the file) rather than guessing camelCase weight names.

---

### `parent.appendChild(node)` preserves local `x`/`y` (causing visual jumps on reparenting)

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L141`](../probes/nodes-layout-and-text.js#L141) (`reparentCoordinates`)

**What happens:** Reparenting a node from Frame A (`x=100, y=50`) to Frame B (`x=250, y=80`) via `boxB.appendChild(dot)` keeps `dot.x === 10, dot.y === 20`, shifting its absolute canvas position from `(110, 70)` to `(260, 100)`.

**Safe pattern:** If you want the node to stay visually in place when reparenting across non-auto-layout frames, record `absoluteBoundingBox` (or `absoluteTransform`) before `appendChild` and recompute local `x`/`y` relative to the new parent afterwards.

---

### `absoluteRenderBounds` is `null` on hidden nodes (even when `absoluteBoundingBox` is non-null)

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L165`](../probes/nodes-layout-and-text.js#L165) (`renderBounds`)

**What happens:** A node with `visible = false` still reports a non-null `absoluteBoundingBox`, but its `absoluteRenderBounds` is `null`. (Note: a visible empty `FrameNode` with `fills = []` still has a non-null `absoluteRenderBounds`.)

**Safe pattern:** Null-check `node.absoluteRenderBounds` before reading `.x`/`.y`/`.width`/`.height`, and fall back to `node.absoluteBoundingBox` when geometry is needed for hidden nodes.
