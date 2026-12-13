# Styles, effects & paints

Runtime validation rules for `dynamic-page` style APIs, gradient paints, effects (`DROP_SHADOW` / `LAYER_BLUR`), where a shadow's `spread` is drawn, shadow stacking order, `IMAGE` paints, and reordering local styles.

## Paints, Effects & Styles Shape Quirks

| Feature | Runtime requirement / surprise | Source |
|---|---|---|
| Local styles & node style-ID setters (`dynamic-page`) | Sync `getLocal*Styles()` and `node.*StyleId = id` throw; use `*Async` variants | probe: styles-and-paints.js syncStyleApis |
| `GRADIENT_LINEAR` paint | Requires 2×3 `gradientTransform` and RGBA stop colors (`color.a`); 1-stop gradients are accepted | probe: styles-and-paints.js gradientValidation |
| `Effect` (`DROP_SHADOW`, `LAYER_BLUR`, etc.) | Requires `visible` (plus `blendMode` & RGBA `color` on shadows); errors dump a 7-type union diff | probe: styles-and-paints.js effectValidation |
| Shadow `spread` | Drawn only on rectangles, ellipses, and frames, components, instances and component sets with Clip content on and a visible fill. The other nodes tried read it back as 0, or keep it without drawing it | probe: shadow-spread.js spreadOnShapes, spreadOnFrames, spreadOnComponents |
| `IMAGE` paint | Validates `imageHash` as SHA-1, requires `scaleMode`, and keeps an `imageTransform` passed with `FILL` (read back unchanged; rendering unverified) | probe: styles-and-paints.js imagePaintValidation |

---

### Sync local style getters and node style-ID setters throw under `documentAccess: "dynamic-page"`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/styles-and-paints.js#L33`](../probes/styles-and-paints.js#L33) (`syncStyleApis`)
- **APIs:** `figma.getLocalPaintStyles`, `figma.getLocalTextStyles`, `figma.getLocalEffectStyles`, `MinimalFillsMixin.fillStyleId`, `MinimalStrokesMixin.strokeStyleId`, `BlendMixin.effectStyleId`, `TextNode.textStyleId`, `figma.getLocalPaintStylesAsync`, `figma.getLocalTextStylesAsync`, `figma.getLocalEffectStylesAsync`, `MinimalFillsMixin.setFillStyleIdAsync`, `MinimalStrokesMixin.setStrokeStyleIdAsync`, `BlendMixin.setEffectStyleIdAsync`, `TextNode.setTextStyleIdAsync`

**What happens:** Under `documentAccess: "dynamic-page"`, both local style list getters and property assignments for style IDs throw immediately:
- `figma.getLocalPaintStyles()` → `in getLocalPaintStyles: Cannot call with documentAccess: dynamic-page. Use figma.getLocalPaintStylesAsync instead.` (same for `getLocalTextStyles` and `getLocalEffectStyles`)
- `rect.fillStyleId = id` → `in set_fillStyleId: Cannot call with documentAccess: dynamic-page. Use node.setFillStyleIdAsync instead.` (same for `strokeStyleId`, `effectStyleId`, and `textStyleId`)

**Safe pattern:** Use `await figma.getLocalPaintStylesAsync()` / `getLocalTextStylesAsync()` / `getLocalEffectStylesAsync()` and `await node.setFillStyleIdAsync(id)` / `setStrokeStyleIdAsync(id)` / `setEffectStyleIdAsync(id)` / `setTextStyleIdAsync(id)`. (For `setTextStyleIdAsync`, load the fonts of both the node and the style first; the probe loaded Inter Regular, which both used, so it doesn't show which one is required.)

---

### Gradient paints require a 2×3 `gradientTransform` and RGBA stop colors (and allow 1 stop)

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/styles-and-paints.js#L123`](../probes/styles-and-paints.js#L123) (`gradientValidation`)
- **APIs:** `GradientPaint`, `GradientPaint.gradientTransform`, `GradientPaint.gradientStops`, `ColorStop`, `MinimalFillsMixin.fills`

**What happens:** Unlike `SOLID` paints (whose `color` is `{ r, g, b }` with a separate paint-level `opacity`), gradient stops require **`RGBA`** (`{ r, g, b, a }`) — omitting `a` throws `in set_fills: Property "fills" failed validation: Required value missing at [0].gradientStops[0].color.a`. `gradientTransform` is also required and strictly a **2×3** affine matrix (passing a 3×3 matrix throws `Too big: expected array to have exactly 2 items at [0].gradientTransform`). Contrary to common assumptions, Figma accepts a 1-stop gradient (`singleStop.threw === false`). Every check used `GRADIENT_LINEAR`; the other gradient types weren't tried.

**Safe pattern:** Always include `a` on every `gradientStops[i].color` and pass a 2-row, 3-column `gradientTransform` (default identity `[[1, 0, 0], [0, 1, 0]]`):

```js
node.fills = [{
  type: 'GRADIENT_LINEAR',
  gradientTransform: [[1, 0, 0], [0, 1, 0]],
  gradientStops: [
    { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
    { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }
  ]
}];
```

The `missing-required-field` lint rule flags a gradient literal without `gradientTransform` when it is the first item of `node.fills = [{ … }]` or `node.strokes = [{ … }]`. The probe tried only `GRADIENT_LINEAR` fills; the rule also flags the other three gradient types and strokes, which the typings declare with the same required `gradientTransform`. It skips a literal with a spread (`...`) anywhere in it, and doesn't check the stop colors.

---

### `Effect` objects require `visible` (and `blendMode` + RGBA `color` on shadows), or fail with a giant 7-type union error

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/styles-and-paints.js#L200`](../probes/styles-and-paints.js#L200) (`effectValidation`)
- **APIs:** `Effect`, `DropShadowEffect`, `InnerShadowEffect`, `BlurEffect`, `BlendMixin.effects`

**What happens:** Omitting `visible` on `LAYER_BLUR` — or omitting `visible`, `blendMode`, or `color.a` (RGBA alpha) on `DROP_SHADOW` — fails validation and dumps a multi-kilobyte union error listing mismatches against all 7 effect schemas (`INNER_SHADOW`, `DROP_SHADOW`, `LAYER_BLUR`/`BACKGROUND_BLUR`, `NOISE`, `TEXTURE`, `GLASS`, `SHADER`), burying the actual missing field in the middle of the message. On read-back, the `DROP_SHADOW` had gained more keys (`boundVariables`, `showShadowBehindNode`, `spread`). Only the drop shadow's keys were recorded.

**Safe pattern:** Always specify `visible: true` on every effect, and include `blendMode: 'NORMAL'` plus 4-channel RGBA `color: { r, g, b, a }` on `DROP_SHADOW` / `INNER_SHADOW`:

```js
node.effects = [{
  type: 'DROP_SHADOW',
  color: { r: 0, g: 0, b: 0, a: 0.25 },
  offset: { x: 0, y: 4 },
  radius: 8,
  visible: true,
  blendMode: 'NORMAL'
}];
```

The `missing-required-field` lint rule flags a `DROP_SHADOW`, `INNER_SHADOW`, `LAYER_BLUR` or `BACKGROUND_BLUR` literal without `visible` when it is the first item of `node.effects = [{ … }]`. It reads only that first literal, skips one with a spread (`...`) anywhere in it, even in a nested object, and doesn't check `blendMode` or `color.a`.

---

### A shadow's `spread` is drawn only on rectangles, ellipses and clipped frames with a visible fill, and reads can report one that isn't drawn

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/shadow-spread.js#L434`](../probes/shadow-spread.js#L434) (`spreadOnShapes`), [`probes/shadow-spread.js#L497`](../probes/shadow-spread.js#L497) (`spreadOnFrames`), [`probes/shadow-spread.js#L542`](../probes/shadow-spread.js#L542) (`spreadOnComponents`), [`probes/shadow-spread.js#L593`](../probes/shadow-spread.js#L593) (`clipToggle`), [`probes/shadow-spread.js#L654`](../probes/shadow-spread.js#L654) (`warningCapture`)
- **APIs:** `DropShadowEffect.spread`, `InnerShadowEffect.spread`, `BlendMixin.effects`, `BaseFrameMixin.clipsContent`, `MinimalFillsMixin.fills`, `LayoutMixin.absoluteRenderBounds`, `BaseNodeMixin.getCSSAsync`, `ExportMixin.exportAsync`

**What happens:** The typings say `spread` "values are only accepted on rectangles and ellipses, or on frames, components, and instances with visible fill paints and `clipsContent` enabled". Figma's Help Center article "Apply shadow or blur effects" names rectangles, ellipses, frames and components, and doesn't mention Clip content (`clipsContent`) or fills. The probe put each node alone in a clipped white frame and gave it an opaque red drop shadow, then an inner shadow, at offset 0, blur 0 and spread 8. "Drawn" means the white frame's 1× PNG export changed between spread 0 and spread 8. No write threw, although the typings say other values aren't accepted. A clipped component set with a visible fill, which the typings don't name, drew the spread too. After writing spread 8:

| Node | `spread` read back | Spread drawn | `absoluteRenderBounds` with a drop shadow | Source |
| --- | --- | --- | --- | --- |
| Rectangle, ellipse | 8 | Yes | 8 px out on each side | probe: shadow-spread.js spreadOnShapes |
| Frame, component, instance or component set with Clip content on and a visible fill | 8 | Yes | 8 px out on each side | probe: shadow-spread.js spreadOnFrames, spreadOnComponents |
| Frame, component or instance with Clip content off and a visible fill | 8 | No | 8 px out on each side | probe: shadow-spread.js spreadOnFrames, spreadOnComponents |
| Frame without a visible fill, Clip content on or off | 8 | No | 8 px out with no fills and a child that fills the frame; unchanged when empty, or with a child 20 px inside each edge | probe: shadow-spread.js spreadOnFrames |
| Component or instance with no fills and no children, Clip content on | 8 | No | Unchanged | probe: shadow-spread.js spreadOnComponents |
| Component set as `combineAsVariants()` made it: no fills, Clip content on, variants reaching its edges | 8 | No | 8 px out on each side | probe: shadow-spread.js spreadOnComponents |
| Group of one rectangle | 8 | No | 8 px out on each side | probe: shadow-spread.js spreadOnShapes |
| Vector, boolean, polygon, star, text | 0 | No | Unchanged | probe: shadow-spread.js spreadOnShapes |

Drop and inner shadows gave the same read-back and drawn results. With a drop shadow, a kept spread grew `absoluteRenderBounds` on some nodes that don't draw it, as the table shows. With an inner shadow, `absoluteRenderBounds` never changed.
- **A visible fill:** a fill at opacity 0, or with `visible: false`, counted as no fill. Only `SOLID` fills were tried.
- **Drawing follows Clip content as it is now, whatever it was when `spread` was written:** a spread written once was drawn while Clip content was on and not while it was off, through on → off → on and off → on → off, for both shadow types. `spread` read 8 throughout.
- **`JSON_REST_V1`:** the node's export matched `effects[0].spread`: 8 wherever it was kept, drawn or not. Where it read 0, the export left `spread` out.
- **`getCSSAsync()`:**
  - rectangles, ellipses, and frames, components and instances without children: `box-shadow: 0 0 0 8px #F00` for a drop shadow and `box-shadow: 0 0 0 8px #F00 inset` for an inner one, whether the spread was drawn or not;
  - a frame with a child, a group, a vector or a boolean: a drop shadow came back as `filter: drop-shadow(0 0 0 #F00)`, without the spread. That includes a clipped frame with a visible fill, which draws the spread. CSS `drop-shadow()` has no spread value;
  - the same nodes' inner shadow: `box-shadow: 0 0 0 8px #F00 inset` on the frame and the group, and `box-shadow: 0 0 0 0 #F00 inset` on the vector and the boolean;
  - text: `text-shadow: 0 0 0 #F00` for a drop shadow, and no shadow property for an inner one;
  - polygons, stars and component sets: `{}`, no CSS at all.
- **Without a visible fill, the shadow comes from the children:** an inner shadow with no spread on a clipped frame whose fill is at opacity 0, hidden or missing is drawn only on the frame's children, and not at all when it has none. On a frame with no visible fill and no stroke, an offset shadow (4, 4, spread 0) exported the same bytes as that shadow put on its child instead. This held for drop and inner shadows, with Clip content on or off, for a 20×20 child 20 px inside each edge, and, with no fills, for a child that fills the frame. The one difference was a drop shadow on a clipped frame that its child fills, where the frame clips the shadow put on the child. The group matched its rectangle the same way. An empty frame without a visible fill, and an empty component or instance with no fills, drew no shadow at all.
- **Controls:** spread 0 exported the same bytes as no effect; two spread-0 exports, before and after spread 8, matched; spread 2 and spread 8 differed exactly where spread 8 was drawn; every export stayed 160×160, in the clip-toggle steps too.

**Field-observed in Figma's console during the 2026-12-13 run (Figma Desktop 126.12.8), not in the results JSON:** Figma logged warnings, not errors. Each write of spread 2 or 8 that isn't drawn got one warning for each reason, and writes of spread 0 got none:
- `Spread is not supported for node type REGULAR_POLYGON` on a polygon, and the same with `STAR`, `VECTOR`, `BOOLEAN_OPERATION` and `TEXT`;
- `The 'spread' parameter is not supported when frames or components have no visible fills` on frames, components and instances without a visible fill, the component set as made, and the group;
- `The 'spread' parameter is not supported when frames or components have "Clips content" disabled.` with Clip content off. A frame with neither got both.

A warning doesn't mean the spread is lost: a spread written with Clip content off warned, and was drawn once Clip content was turned on. Turning Clip content off after the write gave no warning. `getCSSAsync()` on text with an inner shadow logged one more, `Inner shadow is not supported on text`, although an offset inner shadow on text was drawn. These warnings come from Figma's own code. The probe replaced `console.warn` for the whole run, and only its own test warning arrived (`warningCapture`), so plugin code can't catch them. They were matched to the probe's steps by the markers it logs.

**Not tested:** negative spreads; blur above 0, and more than one effect; `showShadowBehindNode: true`; strokes (such as a clipped frame with only a stroke); rectangles and ellipses without a visible fill; fills other than `SOLID`, and fill opacities between 0 and 1; components and instances with children, with a fill at opacity 0 or hidden, or without fills and with Clip content off; a child that fills a frame whose fill is at opacity 0 or hidden; fills changed after the write; component sets with Clip content off; sections, slots and lines; FigJam and Slides; and the canvas itself, since only exports were compared.

**Safe pattern:** Work out whether a spread shows from the node itself, when you write the shadow and again when you read it, since Clip content can change in between (and fills probably can, though only Clip content was tried). Figma's warnings don't reach the plugin, so the plugin has to check:

```js
// From the cases above. Rectangles and ellipses were tried only with a visible SOLID fill. Untested: other
// fill types, fill opacity between 0 and 1, and components and instances with children.
function spreadIsDrawn(node) {
  if (node.type === 'RECTANGLE' || node.type === 'ELLIPSE') return true;
  var clipped = ['FRAME', 'COMPONENT', 'INSTANCE', 'COMPONENT_SET'].indexOf(node.type) !== -1 && node.clipsContent;
  if (!clipped || !Array.isArray(node.fills)) return false;
  return node.fills.some(function (p) { return p.visible !== false && (p.opacity === undefined || p.opacity > 0); });
}
```

When it returns `false`, a tool that writes shadow tokens should tell the user the spread won't show, and a tool that turns effects into CSS or specs should leave the spread out. On a frame without a visible fill, or a component or instance with no fills, the shadow comes from the children, and an empty one draws none, so a `box-shadow` on its box is wrong even at spread 0. When it returns `true`, write the CSS yourself as a `box-shadow` with the spread, adding `inset` for an inner shadow. `getCSSAsync()` gives a drop shadow on a frame with children as `drop-shadow()`, without the spread, and gives no CSS for a component set. Don't take `effects[0].spread`, the `JSON_REST_V1` export or `absoluteRenderBounds` as proof that a spread is drawn. `getCSSAsync()` is wrong both ways: it reports a spread on frames that don't draw it, and drops it from drop shadows on frames with children that do.

---

### `IMAGE` paints validate `imageHash` as SHA-1, require `scaleMode`, and keep an `imageTransform` passed with `FILL`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/styles-and-paints.js#L256`](../probes/styles-and-paints.js#L256) (`imagePaintValidation`)
- **APIs:** `ImagePaint`, `ImagePaint.imageHash`, `ImagePaint.scaleMode`, `ImagePaint.imageTransform`, `MinimalFillsMixin.fills`, `figma.createImage`, `figma.createImageAsync`, `Image.hash`

**What happens:** Assigning an `IMAGE` paint with an arbitrary non-hash string throws `in set_fills: Invalid SHA1 hash`, and omitting `scaleMode` throws `Invalid option: expected one of "FILL"|"FIT"|"CROP"|"TILE" at [0].scaleMode`. Passing `imageTransform` alongside `scaleMode: 'FILL'` does **not** throw, whereas per `@figma/plugin-typings` `imageTransform` is documented only for `scaleMode: 'CROP'`. Figma also keeps it: a non-identity `[[0.5, 0, 0.25], [0, 0.5, 0.25]]` passed with `FILL` reads back unchanged from `node.fills[0].imageTransform`, the same as with `CROP`. A `FILL` paint passed without a transform read back with the identity `[[1, 0, 0], [0, 1, 0]]` (the node's previous paint also carried the identity, so it may have been carried over rather than added). The probe only reads the paint back, so whether a `FILL` paint *renders* differently with a stored transform is unverified.

**Safe pattern:** Obtain `imageHash` from `figma.createImage(bytes).hash` (or `(await figma.createImageAsync(url)).hash`, which wasn't probed), always set an explicit `scaleMode`, and use `scaleMode: 'CROP'` whenever you intend `imageTransform` to take effect. Don't read `imageTransform` on a `FILL` paint as a sign that the image is cropped: Figma keeps whatever transform you passed.

The `missing-required-field` lint rule flags an `IMAGE` literal without `scaleMode` when it is the first item of `node.fills = [{ … }]` or `node.strokes = [{ … }]`; strokes weren't probed. It skips a literal with a spread (`...`) anywhere in it.

---

### `moveLocalEffectStyleAfter()` throws across `/` folders, and a `null` reference moves the style to the start of its folder

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/styles-and-paints.js#L332`](../probes/styles-and-paints.js#L332) (`styleMoveAcrossFolders`)
- **APIs:** `figma.moveLocalEffectStyleAfter`, `figma.moveLocalPaintStyleAfter`, `figma.getLocalEffectStylesAsync`, `BaseStyleMixin.name`

**What happens:** The probe made effect styles `A/one`, `A/two`, `B/three` and one with no folder, then reordered them:
- Within one folder (`A/one` after `A/two`), the move worked.
- Across folders (`A/one` after `B/three`), and between the style with no folder and a style in a folder in either direction, it threw `in moveLocalEffectStyleAfter: Target and reference node must live in the same folder.` and the order didn't change. `moveLocalPaintStyleAfter()` threw the same way across folders.
- With `null` as the reference, the second style in folder `A` moved to the start of folder `A`. The style with no folder stayed ahead of it.
- Renaming a style into the reference's folder first (`A/one` to `B/one`) and then moving it worked.
- `getLocalEffectStylesAsync()` listed the style with no folder before the folders' styles, though it was created last.

**Safe pattern:** Moving a style to another folder is a rename. Rename it into the reference's folder first, then reorder it within that folder. The probe tried effect and paint styles only.

```js
style.name = 'B/' + style.name.split('/').pop();
figma.moveLocalEffectStyleAfter(style, referenceInB); // null moves it to the start of folder B
```

---

### Shadows stack in array order: the last one in `effects` is drawn on top

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L168`](../probes/pixel-sampling/code.js#L168) (`effectStackOrder`), [`probes/pixel-sampling/code.js#L1833`](../probes/pixel-sampling/code.js#L1833) (`shadowLayerOrder`)
- **APIs:** `BlendMixin.effects`, `DropShadowEffect`, `InnerShadowEffect`, `EffectStyle.effects`, `BlendMixin.setEffectStyleIdAsync`, `BaseNodeMixin.getCSSAsync`, `ExportMixin.exportAsync`

**What happens:** A green square had two opaque drop shadows at the same offset, radius 0. With red listed first and blue second, the overlap was blue, both in a 1× PNG from `exportAsync()` and on the canvas, which was checked by eye. With blue first and red second, it was red. So `effects[0]` is at the bottom of the stack.

A second section of the probe repeated this in four setups, each in both orders, on a fresh green rectangle in its own clipped frame, and compared 1× PNG exports:
- two drop shadows in the rectangle's own `effects`;
- two drop shadows in an effect style, applied with `setEffectStyleIdAsync()`;
- two inner shadows at the same offset (30, 30), in `effects` and in an effect style.

In all four, the shadow listed last was drawn on top where the two overlapped. `effects` on the rectangle, and on the style, read back in the order written. On the same rectangles:
- **`getCSSAsync()`** listed the shadows in reverse. With `effects` red then blue, it gave `box-shadow: 60px 60px 0 0 #00F, 60px 60px 0 0 #F00`, and for the inner shadows `box-shadow: 30px 30px 0 0 #00F inset, 30px 30px 0 0 #F00 inset`. CSS draws the first shadow in a `box-shadow` list on top (CSS Backgrounds and Borders spec), so this matches what Figma draws.
- **`JSON_REST_V1`:** the export's `effects` was in the same order as the node's, last on top, with the shadows set directly or through a style.

**Safe pattern:** To put one shadow on top of another, add it after the other in `effects`, on a node or in an effect style. To write `box-shadow` yourself, reverse `effects`; on the rectangles tried, `getCSSAsync()`'s order was already reversed. On frames with children it can give `filter: drop-shadow()` instead ([spread entry](#a-shadows-spread-is-drawn-only-on-rectangles-ellipses-and-clipped-frames-with-a-visible-fill-and-reads-can-report-one-that-isnt-drawn)). Read the REST JSON's `effects` like a node's: last on top. This only shows where shadows overlap, as with opaque shadows at the same offset. On the canvas, both drop shadows were drawn behind the square's fill in either order (checked in the first probe only).

**Not tested:** a drop shadow and an inner shadow together, blurs and other effect types; more than two shadows; shadows with blur or transparency; nodes other than rectangles; the canvas for the four setups, since only exports were compared; FigJam and Slides.
