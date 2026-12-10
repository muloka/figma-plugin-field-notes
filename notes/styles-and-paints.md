# Styles, effects & paints

Runtime validation rules for `dynamic-page` style APIs, gradient paints, effects (`DROP_SHADOW` / `LAYER_BLUR`) and their stacking order, `IMAGE` paints, and reordering local styles.

## Paints, Effects & Styles Shape Quirks

| Feature | Runtime requirement / surprise | Source |
|---|---|---|
| Local styles & node style-ID setters (`dynamic-page`) | Sync `getLocal*Styles()` and `node.*StyleId = id` throw; use `*Async` variants | probe: styles-and-paints.js syncStyleApis |
| `GRADIENT_LINEAR` paint | Requires 2×3 `gradientTransform` and RGBA stop colors (`color.a`); 1-stop gradients are accepted | probe: styles-and-paints.js gradientValidation |
| `Effect` (`DROP_SHADOW`, `LAYER_BLUR`, etc.) | Requires `visible` (plus `blendMode` & RGBA `color` on shadows); errors dump a 7-type union diff | probe: styles-and-paints.js effectValidation |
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

### Drop shadows stack in array order: the last one in `effects` is drawn on top

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L168`](../probes/pixel-sampling/code.js#L168) (`effectStackOrder`)
- **APIs:** `BlendMixin.effects`, `DropShadowEffect`

**What happens:** A green square had two opaque drop shadows at the same offset, radius 0. With red listed first and blue second, the overlap was blue, both in a 1× PNG from `exportAsync()` and on the canvas, which was checked by eye. With blue first and red second, it was red. So `effects[0]` is at the bottom of the stack.

**Safe pattern:** To put one drop shadow on top of another, add it after the other in `effects`. This only shows where shadows overlap, as with opaque shadows at the same offset. The probe tried two drop shadows only: inner shadows, blurs and mixed effect types weren't tested. On the canvas, both shadows were drawn behind the square's fill in either order.
