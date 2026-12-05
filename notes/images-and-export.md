# Images & `exportAsync`

Image creation limits (`createImage` 4096 px cap) and `exportAsync` return shapes and silent edge cases.

## `exportAsync` Return Shapes by Format

| `format` | Return type | Notes | Source |
|---|---|---|---|
| `'PNG'` | `Uint8Array` | Raw PNG bytes (`89 50 4E 47`) | probe: images-and-export.js exportFormats |
| `'JPG'` | `Uint8Array` | Raw JPEG bytes (`FF D8`) | probe: images-and-export.js exportFormats |
| `'SVG'` | `Uint8Array` | UTF-8 encoded SVG bytes (not a JS string) | probe: images-and-export.js exportFormats |
| `'SVG_STRING'` | `string` | Raw `<svg...` markup string (no `TextDecoder` needed in `code.js`) | probe: images-and-export.js exportFormats |
| `'PDF'` | `Uint8Array` | Raw PDF bytes (`%PDF`) | probe: images-and-export.js exportFormats |
| `'JSON_REST_V1'` | `object` | Already-parsed JS object with `.document` (not a `Uint8Array` or JSON string) | probe: images-and-export.js exportFormats |

---

### `figma.createImage()` caps dimensions at 4096 px and rejects empty or invalid bytes

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/images-and-export.js#L92`](../probes/images-and-export.js#L92) (`createImageApi`), [`probes/images-and-export.js#L126`](../probes/images-and-export.js#L126) (`imageDimensionLimit`)

**What happens:** `figma.createImage(bytes)` accepts images up to **4096 px** (`4096×1` succeeds and `await img.getSizeAsync()` returns `{ width: 4096, height: 1 }`), and rejects `4097×1` immediately with `in createImage: Image is too large`. Empty `new Uint8Array(0)` or unrecognized byte headers throw `in createImage: Image type is unsupported`. On success, `img.hash` is a 40-character SHA-1 string and `await img.getBytesAsync()` returns a `Uint8Array`.

**Safe pattern:** Validate byte length and downscale images exceeding 4096 px on either axis (using `<canvas>` in `ui.html`) before calling `figma.createImage(bytes)`, and catch `Image is too large` / `Image type is unsupported` explicitly.

---

### `exportAsync` returns `Uint8Array`, `string`, or an `object` depending on `format`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/images-and-export.js#L145`](../probes/images-and-export.js#L145) (`exportFormats`)

**What happens:** `node.exportAsync({ format })` does not always return a `Uint8Array`: `'PNG'`, `'JPG'`, `'SVG'`, and `'PDF'` return `Uint8Array`, `'SVG_STRING'` returns a JS `string`, and `'JSON_REST_V1'` returns an already-parsed JS `object` (`'document' in result === true`). Treating `'SVG'` as a string (or trying to `TextDecoder`-decode `'SVG_STRING'` in `code.js`, where `TextDecoder` is `undefined`) breaks immediately.

**Safe pattern:** Use `{ format: 'SVG_STRING' }` whenever you need SVG markup in `code.js` (avoiding `TextDecoder` altogether), handle `'JSON_REST_V1'` as a plain JS object, and pass `Uint8Array` exports directly over `figma.ui.postMessage()` without base64 encoding.

---

### `exportAsync` exports hidden nodes, empty frames, and `scale <= 0` silently without throwing

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/images-and-export.js#L214`](../probes/images-and-export.js#L214) (`exportEdgeCases`)

**What happens:** Unlike `absoluteRenderBounds` (which is `null` on hidden nodes), calling `node.exportAsync({ format: 'PNG' })` on a node with `visible = false` does **not** throw and still returns a non-empty `Uint8Array` PNG. Likewise, empty transparent frames (`fills = []`) and invalid scale constraints (`{ type: 'SCALE', value: 0 }` and `{ type: 'SCALE', value: -1 }`) succeed silently instead of throwing validation errors.

**Safe pattern:** Filter out `node.visible === false` yourself if hidden layers should not be exported, and validate `constraint.value > 0` before calling `exportAsync()`.
