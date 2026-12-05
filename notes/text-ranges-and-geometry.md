# Rich text ranges & `TextNode` geometry

Runtime traps with `textAutoResize` resets, UTF-16 surrogate-pair range indexing, `setRangeFills` / `getStyledTextSegments()`, and `setRangeHyperlink()` validation and clear read-back.

## `TextNode` Range & Sizing Quirks

| API / Behavior | Actual runtime behavior | Source |
|---|---|---|
| `text.resize(w, h)` | Resets `textAutoResize` from both `'WIDTH_AND_HEIGHT'` and `'HEIGHT'` back to `'NONE'` | probe: text-ranges-and-geometry.js textAutoResizeAndResize |
| `text.layoutSizingHorizontal = 'FILL'` | Switches `textAutoResize` from `'WIDTH_AND_HEIGHT'` to `'HEIGHT'` | probe: text-ranges-and-geometry.js textAutoResizeAndResize |
| `setRange*` on emoji / surrogate pairs | Uses UTF-16 code units (`'A😀B'.length === 4`); splitting a surrogate pair `(1, 2)` expands across the whole emoji `(1, 3)` | probe: text-ranges-and-geometry.js utf16RangeIndexing |
| `setRangeFills` + `getStyledTextSegments` | Turns `text.fills` into `figma.mixed`; `getStyledTextSegments()` returns `[]` cleanly on empty text | probe: text-ranges-and-geometry.js mixedFillsAndSegments |
| `setRangeHyperlink()` | Rejects schemeless & `javascript:` URLs, accepts invalid `NODE` IDs without throwing, and `getRangeHyperlink()` reads back `1` (not `null`) after clearing with `null` | probe: text-ranges-and-geometry.js hyperlinkValidation |

---

### `text.resize()` silently resets `textAutoResize` to `'NONE'`, while `layoutSizingHorizontal = 'FILL'` sets `'HEIGHT'`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L26`](../probes/text-ranges-and-geometry.js#L26) (`textAutoResizeAndResize`)

**What happens:** A newly created `TextNode` starts with `textAutoResize === 'WIDTH_AND_HEIGHT'`. Calling `text.resize(w, h)` silently resets `textAutoResize` to **`'NONE'`** — even if you explicitly set `text.textAutoResize = 'HEIGHT'` right before `resize()` to establish a wrap width. Inside a horizontal Auto Layout frame, setting `text.layoutSizingHorizontal = 'FILL'` automatically changes `textAutoResize` from `'WIDTH_AND_HEIGHT'` to `'HEIGHT'`.

**Safe pattern:** Always call `text.resize(wrapWidth, height)` **before** setting `text.textAutoResize = 'HEIGHT'` (and in Auto Layout, set `layoutSizingHorizontal = 'FILL'` after `appendChild()`):

```js
text.resize(240, 20);
text.textAutoResize = 'HEIGHT';
```

---

### `setRange*` uses UTF-16 code units, silently expands split surrogate pairs, and throws on out-of-bounds or reversed ranges

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L57`](../probes/text-ranges-and-geometry.js#L57) (`utf16RangeIndexing`)

**What happens:** `TextNode` range APIs index by JavaScript UTF-16 code units (`'A😀B'.length === 4`, with `'😀'` spanning indices `[1, 3)`). Calling `setRangeFontSize(1, 2, 24)` — slicing halfway through the surrogate pair — does **not** throw and expands the style to cover the whole emoji (`getRangeFontSize(1, 3) === 24`). Passing `end > characters.length` throws `in setRangeFontSize: Range outside of available characters. 'start' must be less than node.characters.length and 'end' must be less than or equal to node.characters.length`, and passing `start >= end` throws `in setRangeFontSize: Empty range selected. 'end' must be greater than 'start'`.

**Safe pattern:** Compute offsets against `text.characters.length` (UTF-16 code units, not Unicode code points or grapheme counts), clamp `0 <= start < end <= text.characters.length`, and avoid slicing inside surrogate pairs.

---

### `setRangeFills()` turns `text.fills` into `figma.mixed`, and `getStyledTextSegments()` safely returns `[]` on empty text

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L103`](../probes/text-ranges-and-geometry.js#L103) (`mixedFillsAndSegments`)

**What happens:** Styling different character ranges with `setRangeFills()` makes `text.fills === figma.mixed` (`Array.isArray(text.fills) === false`), breaking naive `text.fills.slice()` reads. Calling `text.getStyledTextSegments(['fills'])` returns cleanly partitioned runs with keys `['characters', 'end', 'fills', 'start']` — and unlike `getRangeAllFontNames(0, 0)` (which throws on empty text), calling `getStyledTextSegments(['fills', 'fontName'])` on an empty `TextNode` returns `[]` without throwing.

**Safe pattern:** Guard `Array.isArray(text.fills)` before slicing, or use `text.getStyledTextSegments(['fills', 'fontName'])` to inspect styled runs cleanly across both mixed and empty `TextNode`s.

---

### `setRangeHyperlink()` rejects schemeless/`javascript:` URLs, ignores invalid `NODE` IDs, and reads back `1` after clearing with `null`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L130`](../probes/text-ranges-and-geometry.js#L130) (`hyperlinkValidation`)

**What happens:** `setRangeHyperlink(start, end, target)` has three sharp edges on Figma Desktop `126.12.8`:
1. Both schemeless URLs (`{ type: 'URL', value: 'figma.com' }`) and `javascript:` URLs throw `in setRangeHyperlink: Unsupported or invalid hyperlink url`; full `https://...` URLs succeed.
2. `{ type: 'NODE', value: 'invalid-id' }` does **not** throw (`threw: false`), silently accepting a bogus node ID.
3. Clearing a hyperlink with `setRangeHyperlink(0, 5, null)` succeeds (`threw: false`), but reading `getRangeHyperlink(0, 5)` back returns the number **`1`** rather than `null` (a QuickJS binding quirk on `126.12.8`).

**Safe pattern:** Include an explicit `https://` scheme on `URL` links, validate target node IDs with `await figma.getNodeByIdAsync(id)` before setting `NODE` links, and check `link && typeof link === 'object' && 'type' in link` (not merely `link !== null`) when reading `getRangeHyperlink()`.
