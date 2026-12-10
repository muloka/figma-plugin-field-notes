# Rich text ranges & `TextNode` geometry

Runtime traps with `textAutoResize` resets, UTF-16 surrogate-pair range indexing, `getStyledTextSegments()`, `getRangeHyperlink()` returning primitive `1` instead of `null`, and range setters detaching a text style.

## `TextNode` Range & Sizing Quirks

| API / Behavior | Actual runtime behavior | Source |
|---|---|---|
| `text.resize(w, h)` | Resets `textAutoResize` from `'WIDTH_AND_HEIGHT'` to `'NONE'`; in `'HEIGHT'` mode, changing `h` resets to `'NONE'` while `resize(w, text.height)` keeps `'HEIGHT'` | probe: text-ranges-and-geometry.js textAutoResizeAndResize |
| `text.layoutSizingHorizontal = 'FILL'` | Switches `textAutoResize` from `'WIDTH_AND_HEIGHT'` to `'HEIGHT'` | probe: text-ranges-and-geometry.js textAutoResizeAndResize |
| `setRange*` on emoji / surrogate pairs | Uses UTF-16 code units (`'A😀B'.length === 4`); splitting a surrogate pair `(1, 2)` expands across `(1, 3)`; `start >= end` and `end > length` throw | probe: text-ranges-and-geometry.js utf16RangeIndexing |
| `setRangeFills` + `getStyledTextSegments` | Turns `text.fills` into `figma.mixed`; `getStyledTextSegments()` returns `[]` cleanly on empty text | probe: text-ranges-and-geometry.js mixedFillsAndSegments |
| `getStyledTextSegments(['fontName'])` on multi-font text | Each segment has one font, never `figma.mixed`; a field you didn't ask for is `undefined` on the segments | probe: text-ranges-and-geometry.js segmentFontNames |
| `getRangeHyperlink()` & `setRangeHyperlink()` | `getRangeHyperlink()` returns primitive number **`1`** (not `null`) on untouched, cleared, or invalid-`NODE` ranges; `getStyledTextSegments(['hyperlink'])` returns segments with `hyperlink: null` | probe: text-ranges-and-geometry.js hyperlinkValidation |
| `setRangeFontName`, `setRangeFontSize`, `setRangeLineHeight`, `setRangeParagraphSpacing` on styled text | Detach the text style from that range only, even with the style's own value; the node's `textStyleId` then reads `figma.mixed` | probe: text-ranges-and-geometry.js rangeSetterTextStyle |

---

### Changing height with `text.resize()` resets `textAutoResize` to `'NONE'`, while `layoutSizingHorizontal = 'FILL'` sets `'HEIGHT'`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L26`](../probes/text-ranges-and-geometry.js#L26) (`textAutoResizeAndResize`)
- **APIs:** `TextNode.resize`, `TextNode.textAutoResize`, `TextNode.layoutSizingHorizontal`

**What happens:** A newly created `TextNode` starts with `textAutoResize === 'WIDTH_AND_HEIGHT'`. Calling `text.resize(200, 50)` resets `textAutoResize` to `'NONE'`. When `textAutoResize` is `'HEIGHT'`, calling `text.resize(150, text.height)` (preserving the current height) keeps `'HEIGHT'`, whereas passing a different height (`text.resize(150, 50)`) silently resets `textAutoResize` back to `'NONE'`. Inside a horizontal Auto Layout frame, assigning `text.layoutSizingHorizontal = 'FILL'` switches `textAutoResize` from `'WIDTH_AND_HEIGHT'` to `'HEIGHT'`.

**Safe pattern:** Either call `text.resize(wrapWidth, height)` **before** setting `text.textAutoResize = 'HEIGHT'`, or pass `text.height` as the second argument when resizing width in `'HEIGHT'` mode:

```js
text.textAutoResize = 'HEIGHT';
text.resize(240, text.height);
```

---

### `setRange*` uses UTF-16 code units, silently expands split surrogate pairs, and throws on `start >= end` or out-of-bounds

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L62`](../probes/text-ranges-and-geometry.js#L62) (`utf16RangeIndexing`)
- **APIs:** `TextNode.setRangeFontSize`, `TextNode.characters`

**What happens:** `TextNode` range APIs index by JavaScript UTF-16 code units (`'A😀B'.length === 4`, with `'😀'` spanning indices `[1, 3)`). Calling `setRangeFontSize(1, 2, 24)` — slicing halfway through the surrogate pair — does **not** throw and expands the style across the whole emoji (`getRangeFontSize(1, 3) === 24`). Passing `end > characters.length` throws `in setRangeFontSize: Range outside of available characters. 'start' must be less than node.characters.length and 'end' must be less than or equal to node.characters.length`, and passing either `start === end` (`(2, 2)`) or `start > end` (`(3, 1)`) throws `in setRangeFontSize: Empty range selected. 'end' must be greater than 'start'`.

**Safe pattern:** Compute offsets against `text.characters.length` (UTF-16 code units, not Unicode code points or grapheme counts), clamp `0 <= start < end <= text.characters.length`, and avoid slicing inside surrogate pairs.

---

### `getStyledTextSegments()` safely returns `[]` on empty text and handles `figma.mixed` range fills cleanly

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L115`](../probes/text-ranges-and-geometry.js#L115) (`mixedFillsAndSegments`)
- **APIs:** `TextNode.getStyledTextSegments`, `TextNode.setRangeFills`, `TextNode.fills`, `figma.mixed`

**What happens:** Styling character ranges with `setRangeFills()` makes `text.fills === figma.mixed` (`Array.isArray(text.fills) === false`; see [nodes-layout-and-text.md](nodes-layout-and-text.md)). Calling `text.getStyledTextSegments(['fills'])` partitions `'Hello World'` into 3 segments (`[0, 5]`, `[5, 6]`, `[6, 11]`) with keys `['characters', 'end', 'fills', 'start']` — and unlike `getRangeAllFontNames(0, 0)` (which throws on empty text), `getStyledTextSegments(['fills', 'fontName'])` returns `[]` without throwing on an empty `TextNode`.

**Safe pattern:** Prefer `text.getStyledTextSegments(['fills', 'fontName', 'hyperlink'])` when inspecting styled runs across mixed or potentially empty `TextNode`s.

---

### Each segment from `getStyledTextSegments(['fontName'])` has one font, and fields you didn't ask for are missing

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L343`](../probes/text-ranges-and-geometry.js#L343) (`segmentFontNames`)
- **APIs:** `TextNode.getStyledTextSegments`, `StyledTextSegment`, `figma.loadFontAsync`, `TextNode.fontName`

**What happens:** On text nodes mixing Inter Regular and Inter Bold, where `text.fontName` is `figma.mixed`, no segment's `fontName` was `figma.mixed`:
- 'Regular Bold Regular', with the middle word Bold, gave three segments: Regular, Bold, Regular.
- Every other character Bold gave ten one-character segments.
- Asked for `['fontName', 'fontSize']`, with a size change inside both fonts' runs, it gave five segments. They split wherever either field changes, and each had one font.

`figma.loadFontAsync()` succeeded on every segment's `fontName`. A node with one font gave one segment, and an empty node gave `[]`.

Asked for `['fontSize']` only, `seg.fontName` was `undefined`. Asked for `['fills']`, the segments' keys were `characters`, `end`, `fills` and `start` only ([previous entry](#getstyledtextsegments-safely-returns--on-empty-text-and-handles-figmamixed-range-fills-cleanly)).

**Not tested:** fonts from different families, a font missing on the machine (`hasMissingFont`), and text with a text style applied.

**Safe pattern:** To load every font a text node uses, ask for `'fontName'` and load each segment's font once:

```js
const seen = new Set();
for (const seg of node.getStyledTextSegments(['fontName'])) {
  const key = seg.fontName.family + '/' + seg.fontName.style;
  if (seen.has(key)) continue;
  seen.add(key);
  await figma.loadFontAsync(seg.fontName);
}
```

Keep `'fontName'` in the field list, or `seg.fontName` is `undefined`. On empty text this loads nothing, so load `text.fontName` before writing `characters` (see [nodes-layout-and-text.md](nodes-layout-and-text.md#textfontname-returns-figmamixed-on-multi-style-text-and-getrangeallfontnames0-0-throws-on-empty-text)).

The `mixed-font-load-direct` lint rule doesn't flag a `loadFontAsync(x.fontName)` on the same line as a `getStyledTextSegments(` call or up to 12 lines below it. It can't tell which fields the call asks for, or whether the load uses a segment at all.

---

### `getRangeHyperlink()` returns primitive `1` (not `null`) when no link is set — and `setRangeHyperlink()` silently drops invalid `NODE` IDs

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L142`](../probes/text-ranges-and-geometry.js#L142) (`hyperlinkValidation`)
- **APIs:** `TextNode.getRangeHyperlink`, `TextNode.setRangeHyperlink`, `HyperlinkTarget`, `TextNode.getStyledTextSegments`, `figma.getNodeByIdAsync`

**What happens:** Contradicting `@figma/plugin-typings` (`HyperlinkTarget | null | typeof figma.mixed`), `text.getRangeHyperlink(start, end)` returns the **truthy primitive number `1`** (`typeof === 'number'`, `=== null` is `false`, `Object.prototype.toString.call(v) === '[object Number]'`) whenever a range has no hyperlink — on a brand-new untouched `TextNode`, after clearing a valid `URL` link with `setRangeHyperlink(0, 5, null)`, and after passing an invalid `NODE` ID (`{ type: 'NODE', value: 'invalid-id' }`). That invalid ID doesn't throw, and no link shows up afterwards: `getStyledTextSegments(['hyperlink'])` reports a single segment over the whole text with `hyperlink: null`. `text.getStyledTextSegments(['hyperlink'])` reports `hyperlink: null` accurately for text without a link: the unlinked part of a partly linked node, a range cleared with `null`, and the invalid `NODE` ID case. For `URL` links, both schemeless (`'figma.com'`) and `javascript:` URLs throw `in setRangeHyperlink: Unsupported or invalid hyperlink url`.

**Safe pattern:** Never check `if (text.getRangeHyperlink(s, e))` or `!== null` (both are truthy for `1`) — check `link && typeof link === 'object' && 'type' in link`, or read hyperlinks via `text.getStyledTextSegments(['hyperlink'])`. Always include an explicit `https://` scheme on `URL` links and validate `NODE` IDs with `await figma.getNodeByIdAsync(id)` first.

The `hyperlink-null-check` lint rule flags `getRangeHyperlink(…)` compared with `null` on either side, and the call tested directly in an `if`: `if (x.getRangeHyperlink(…))`, `if (!x.getRangeHyperlink(…))`, or followed by `&&` or `||`. It misses other forms, such as a result stored in a variable and tested later, the call after another `&&` operand, `!!`, a cast such as `(node as TextNode).getRangeHyperlink(…)`, or `?.`.

---

### Range setters for text-style properties detach the style from that range only, even when the value is the style's own

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/text-ranges-and-geometry.js#L237`](../probes/text-ranges-and-geometry.js#L237) (`rangeSetterTextStyle`)
- **APIs:** `TextNode.setRangeFontName`, `TextNode.setRangeFontSize`, `TextNode.setRangeLineHeight`, `TextNode.setRangeParagraphSpacing`, `TextNode.setRangeListOptions`, `TextNode.setRangeIndentation`, `TextNode.setRangeHyperlink`, `TextNode.setRangeFills`, `TextNode.insertCharacters`, `TextNode.setRangeTextStyleIdAsync`, `TextNode.textStyleId`, `figma.mixed`, `TextNode.getRangeTextStyleId`, `TextNode.getStyledTextSegments`

**What happens:** The probe applied a text style to three lines of text (`Heading`, `First item`, `Second item`), then called one setter on the middle line.
- **`setRangeFontName`, `setRangeFontSize`, `setRangeLineHeight` and `setRangeParagraphSpacing`:** `getRangeTextStyleId()` on the middle line returned `''`, the other lines kept the style, and the node's `textStyleId` read `figma.mixed`. This happened even with the style's own value, for example `Inter Regular` on a style set to `Inter Regular`.
- **`setRangeListOptions` (`UNORDERED` or `NONE`), `setRangeIndentation`, `setRangeHyperlink`, `setRangeFills` and `insertCharacters` (which appended a line at the end, with `'BEFORE'`):** the style stayed on every line.
- **Inside an instance:** on a text layer bound to a `TEXT` component property, `setRangeFontName` detached the style from the range, and `setRangeListOptions` and `setRangeHyperlink` didn't, as on plain text. The main component's text kept its style.
- **`setRangeTextStyleIdAsync(start, end, '')`:** removed the style from that range without an error.

**Field-observed, not reproduced by the probe:** a field report said these setters detached the style from the whole node, and so did the list, indentation and link setters. A whole-node read of `textStyleId` returns `figma.mixed` after a single range detaches, which looks like the whole node lost its style.

**Safe pattern:**
- Check styles per range, with `getRangeTextStyleId()` or `getStyledTextSegments(['textStyleId'])`. `textStyleId === figma.mixed` doesn't mean the style has gone from the whole node.
- Before calling one of the four detaching setters on styled text, compare the range's current value and skip the call if it already matches, because an unchanged value still detaches.
- If a range loses its style by accident, reapply it with `await node.setRangeTextStyleIdAsync(start, end, styleId)`. That's the documented call; the probe only called it with `''`.
