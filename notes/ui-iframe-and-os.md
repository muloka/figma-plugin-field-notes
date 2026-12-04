# UI iframe & OS quirks

Behaviors specific to Figma's sandboxed `null`-origin Chromium plugin iframe (`ui.html`), theme injection, resizing, clipboard access, and `clientStorage`.

---

### Mirroring Figma's light/dark theme live with `themeColors: true`

- **Verified:** 2026-12-03 · Figma Desktop (Chromium plugin iframe) · macOS & Windows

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

- **Verified:** 2026-12-03 · Figma Desktop (Chromium plugin iframe) · Windows 125%/150% & macOS Retina

**What happens:** `element.offsetHeight` rounds fractional CSS pixels to an integer. At 125% or 150% display scaling, rounding down by a fraction of a pixel makes the plugin window 1 px shorter than its content, triggering an unwanted vertical scrollbar.

**Safe pattern:** Measure your inner wrapper element (not `document.body.scrollHeight`, which sticks at the previous larger iframe height) with `getBoundingClientRect().height`, add body vertical padding, and `Math.ceil` before posting to `figma.ui.resize(w, h)`:

```js
const h = wrap.getBoundingClientRect().height + padTop + padBottom;
parent.postMessage({ pluginMessage: { type: 'RESIZE_UI', width: 240, height: Math.ceil(h) } }, '*');
```

Pair with a `ResizeObserver` on the wrapper so collapsible panels resize cleanly in both directions.

---

### `navigator.clipboard.writeText()` fails in the sandboxed `null`-origin iframe

- **Verified:** 2026-12-03 · Figma Desktop (Chromium plugin iframe) · macOS & Windows

**What happens:** Figma's plugin iframe runs under a `null` origin without clipboard Permissions Policy grants, so `navigator.clipboard.writeText()` rejects. Falling back to a temporary `<textarea>` with `document.execCommand('copy')` works, but calling `textarea.select()` steals focus from the Copy button — and blindly calling `copyBtn.focus()` afterwards flashes a keyboard focus ring after a mouse click.

**Safe pattern:** Check `copyBtn.matches(':focus-visible')` before creating the offscreen textarea, run `document.execCommand('copy')`, remove the textarea, and restore focus to `copyBtn` only when it had keyboard focus:

```js
const hadKeyFocus = document.activeElement === btn && btn.matches(':focus-visible');
// ... append hidden textarea, select(), document.execCommand('copy'), remove ...
if (hadKeyFocus) btn.focus();
```

---

### `figma.clientStorage` is local-only and persists across files and restarts

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · `code.js`

**What happens:** `figma.clientStorage` is keyed per plugin ID and stored locally on the user's machine — it is shared across all Figma files the user opens on that machine, survives Figma restarts, and does **not** sync across devices or Figma accounts. It is also asynchronous (`getAsync`/`setAsync`) and accepts only JSON-serializable values.

**Safe pattern:** Use `clientStorage` for per-user window/UI preferences (such as minimized state), never for per-file state (use `node.setPluginData` / `figma.root.setPluginData` for data that belongs to a document and syncs with the file).
