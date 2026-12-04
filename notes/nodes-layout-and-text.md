# Nodes, layout & text

Runtime traps with Auto Layout sizing order, frozen paint/effect arrays, `figma.mixed` text styles, font naming, reparenting coordinates, and render bounds.

---

### `layoutSizingHorizontal = 'FILL'` throws before appending, and `'HUG'` throws on non-auto-layout frames

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L17`](../probes/nodes-layout-and-text.js#L17)

**What happens:** Setting `node.layoutSizingHorizontal = 'FILL'` (or `layoutSizingVertical`) before appending `node` to an auto-layout parent — or setting `'HUG'` on a frame whose `layoutMode` is `'NONE'` — throws `node must be an auto-layout frame or a child of an auto-layout frame`.

**Safe pattern:** Always set `parent.layoutMode` and call `parent.appendChild(child)` **before** assigning `FILL` or `HUG`:

```js
parent.layoutMode = 'HORIZONTAL';
parent.appendChild(child);
child.layoutSizingHorizontal = 'FILL';
```

---

### `node.resize()` silently resets `FILL` and `HUG` back to `FIXED`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L37`](../probes/nodes-layout-and-text.js#L37)

**What happens:** Calling `child.resize(w, h)` on an auto-layout child whose `layoutSizingHorizontal` is `'FILL'` succeeds without warning — and silently flips `layoutSizingHorizontal` back to `'FIXED'`.

**Safe pattern:** Call `resize()` first for initial dimensions, then set `layoutSizingHorizontal` / `layoutSizingVertical` last.

---

### `fills`, `strokes`, `effects`, `layoutGrids`, and `exportSettings` are frozen arrays

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L53`](../probes/nodes-layout-and-text.js#L53)

**What happens:** Figma freezes both the array and the paint objects inside `node.fills` (and `strokes`, `effects`, `layoutGrids`, `exportSettings`). Assigning `rect.fills[0].color.r = 0` throws `'r' is read-only`, and `rect.fills.push(...)` throws `object is not extensible`.

**Safe pattern:** Clone both the array and any paint object you modify, then reassign the whole property:

```js
const fills = rect.fills.slice();
fills[0] = Object.assign({}, fills[0], { color: { r: 0, g: 0.5, b: 1 } });
rect.fills = fills;
```

---

### `text.fontName` returns the `figma.mixed` Symbol on multi-style text and crashes `loadFontAsync()`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L70`](../probes/nodes-layout-and-text.js#L70)

**What happens:** When a `TextNode` uses more than one font or weight across its characters, `textNode.fontName` returns `figma.mixed` (`typeof === 'symbol'`). Passing that directly to `figma.loadFontAsync(textNode.fontName)` throws `in loadFontAsync: Cannot unwrap symbol`.

**Safe pattern:** Always load every distinct font returned by `getRangeAllFontNames(0, textNode.characters.length)` (and check `textNode.hasMissingFont` before mutating):

```js
const fonts = textNode.getRangeAllFontNames(0, textNode.characters.length);
for (const font of fonts) await figma.loadFontAsync(font);
```

---

### Font style names are exact and space-sensitive

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L70`](../probes/nodes-layout-and-text.js#L70)

**What happens:** `figma.loadFontAsync({ family: 'Inter', style: 'SemiBold' })` throws `The font "Inter SemiBold" could not be loaded`, while `{ family: 'Inter', style: 'Semi Bold' }` succeeds. Figma matches exact PostScript/family style names verbatim, including spaces.

**Safe pattern:** Inspect available fonts with `await figma.listAvailableFontsAsync()` (or read existing style strings from the file) rather than guessing camelCase weight names.

---

### `parent.appendChild(node)` preserves local `x`/`y` (causing visual jumps on reparenting)

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L113`](../probes/nodes-layout-and-text.js#L113)

**What happens:** Reparenting a node from Frame A (`x=100, y=50`) to Frame B (`x=250, y=80`) via `boxB.appendChild(dot)` keeps `dot.x === 10, dot.y === 20`, shifting its absolute canvas position from `(110, 70)` to `(260, 100)`.

**Safe pattern:** If you want the node to stay visually in place when reparenting across non-auto-layout frames, record `absoluteBoundingBox` (or `absoluteTransform`) before `appendChild` and recompute local `x`/`y` relative to the new parent afterwards.

---

### `absoluteRenderBounds` is `null` on hidden nodes (even when `absoluteBoundingBox` is non-null)

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/nodes-layout-and-text.js#L135`](../probes/nodes-layout-and-text.js#L135)

**What happens:** A node with `visible = false` still reports a non-null `absoluteBoundingBox`, but its `absoluteRenderBounds` is `null`. (Note: a visible empty `FrameNode` with `fills = []` still has a non-null `absoluteRenderBounds`.)

**Safe pattern:** Null-check `node.absoluteRenderBounds` before reading `.x`/`.y`/`.width`/`.height`, and fall back to `node.absoluteBoundingBox` when geometry is needed for hidden nodes.
