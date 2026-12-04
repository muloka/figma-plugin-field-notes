# UI iframe & OS quirks

Behaviors observed in Figma Desktop's sandboxed `null`-origin Chromium plugin iframe (`ui.html`), theme injection, resizing, clipboard focus, and `clientStorage`.

---

### Mirroring Figma's light/dark theme live with `themeColors: true`

- **Verified:** Observed in Toko Relay plugin UI · Figma Desktop Chromium iframe

**What happens:** Passing `{ themeColors: true }` to `figma.showUI(__html__, { themeColors: true })` injects Figma CSS variables (such as `--figma-color-bg`) and sets a `figma-light` or `figma-dark` class on `<html>` — updating that class live when the user switches themes. Relying only on `@media (prefers-color-scheme: ...)` drifts whenever Figma's theme differs from the OS theme.

**Safe pattern:** Read `document.documentElement.classList` (`figma-light` / `figma-dark`), use `var(--figma-color-bg, ...)` for the window background, and watch `<html>` with a `MutationObserver` on `attributeFilter: ['class']`:

```js
new MutationObserver(applyTheme).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['class']
});
```

---

### `figma.ui.resize()` clips by 1 px at fractional display scaling if measured with `offsetHeight`

- **Verified:** Observed in Toko Relay plugin UI · Figma Desktop Chromium iframe (fractional DPI scaling)

**What happens:** `element.offsetHeight` rounds fractional CSS pixels to an integer. At fractional display scaling (such as 125% or 150%), rounding down by a fraction of a pixel makes the plugin window 1 px shorter than its content, triggering an unwanted vertical scrollbar. Measuring `document.body.scrollHeight` also fails when shrinking because it stays pinned at the previous larger iframe height.

**Safe pattern:** Measure an inner content wrapper with `getBoundingClientRect().height`, add body vertical padding, `Math.ceil` the total, and send a custom resize message to `code.js` (where `figma.ui.onmessage` calls `figma.ui.resize(msg.width, msg.height)`):

```js
// ui.html (handled in code.js via figma.ui.resize(msg.width, msg.height))
const h = wrap.getBoundingClientRect().height + padTop + padBottom;
parent.postMessage({ pluginMessage: { type: 'RESIZE_UI', width: 240, height: Math.ceil(h) } }, '*');
```

Pair with a `ResizeObserver` on the wrapper so collapsible panels resize cleanly in both directions.

---

### Textarea clipboard copy in the plugin iframe steals focus and can flash a focus ring

- **Verified:** Observed in Toko Relay plugin UI · Figma Desktop Chromium iframe

**What happens:** Using an offscreen `<textarea>` with `ta.select()` + `document.execCommand('copy')` works inside Figma's `null`-origin plugin iframe, but `ta.select()` takes focus away from the Copy button. Blindly calling `copyBtn.focus()` afterwards flashes a keyboard focus ring after a mouse click.

**Safe pattern:** Check `copyBtn.matches(':focus-visible')` before creating the offscreen textarea, run `document.execCommand('copy')`, remove the textarea, and restore focus to `copyBtn` only when it had keyboard focus:

```js
const hadKeyFocus = document.activeElement === btn && btn.matches(':focus-visible');
// ... append hidden textarea, select(), document.execCommand('copy'), remove ...
if (hadKeyFocus) btn.focus();
```

---

### `figma.clientStorage` is local-only and shared across all files for that plugin

- **Verified:** Observed in Toko Relay plugin · Figma Desktop (Plugin API 1.0.0)

**What happens:** `figma.clientStorage` is keyed per plugin ID and stored locally on the user's machine — it is shared across every Figma file the user opens on that machine, survives Figma restarts, and does not travel with the document or sync across machines.

**Safe pattern:** Use `clientStorage` (`getAsync`/`setAsync`) for per-user window/UI preferences (such as minimized state), and use `node.setPluginData` / `figma.root.setPluginData` for data that belongs to a specific file.
