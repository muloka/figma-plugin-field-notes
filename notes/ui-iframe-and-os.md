# UI iframe & OS quirks

Behaviors observed in Figma Desktop's sandboxed `data:` URL `null`-origin Chromium plugin iframe (`ui.html`), non-secure-context API traps, theme injection, resizing, and clipboard focus.

---

### Non-secure-context feature-detection traps (`crypto.subtle`, `crypto.randomUUID`, `indexedDB`)

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Chrome 152 / Electron 44) · `ui.html` (`data:` `null`-origin iframe)
- **Probe:** [`probes/ui-iframe/ui.html#L90`](../probes/ui-iframe/ui.html#L90) (`uiOrigin`), [`probes/ui-iframe/ui.html#L180`](../probes/ui-iframe/ui.html#L180) (`cryptoApi`), [`probes/ui-iframe/ui.html#L203`](../probes/ui-iframe/ui.html#L203) (`browserStorage`)
- **APIs:** `figma.clientStorage`, `PluginDataMixin.setPluginData`

**What happens:** Because `ui.html` loads on a `data:` URL with `window.origin === "null"` and `window.isSecureContext === false`, standard top-level feature checks mislead libraries:
- `typeof crypto` is `'object'` and `crypto.getRandomValues()` works, but `crypto.subtle` and `crypto.randomUUID` are both **`undefined`**.
- `'indexedDB' in window` is **`true`**, yet calling `indexedDB.open(...)` synchronously throws `Failed to execute 'open' on 'IDBFactory': access to the Indexed Database API is denied in this context.` (and `'storage' in navigator` is `false`).

**Safe pattern:** Check the exact method (`typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined'`), generate UUIDs from `crypto.getRandomValues()` instead of `crypto.randomUUID()`, and route persistence to `code.js` (`figma.clientStorage` / `setPluginData`) instead of browser storage APIs.

---

### `themeColors: true` injects `figma-light`/`figma-dark` onto `<html>` asynchronously (observe with `MutationObserver`)

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Chrome 152 / Electron 44) · `ui.html` (`data:` `null`-origin iframe)
- **Probe:** [`probes/ui-iframe/ui.html#L301`](../probes/ui-iframe/ui.html#L301) (`themeColorsTiming`)
- **APIs:** `figma.showUI`, `ShowUIOptions.themeColors`

**What happens:** With `figma.showUI(__html__, { themeColors: true })`, synchronous `<script>` execution sees `document.documentElement.className === ""` (`syncHasClass: false`), and Figma injects `figma-light` or `figma-dark` onto `<html>` asynchronously via DOM mutation shortly after load (`mutatedBefore100ms: true`, `after100msHasClass: true`). Per Figma docs and field observation, `themeColors: true` also injects `--figma-color-*` CSS variables and updates the `<html>` class when the user switches themes — whereas `@media (prefers-color-scheme: ...)` follows the OS theme and drifts when Figma's theme differs.

**Safe pattern:** Read `document.documentElement.classList` (`figma-light` / `figma-dark`), use `var(--figma-color-bg, ...)` for the window background, and watch `<html>` with a `MutationObserver` on `attributeFilter: ['class']`:

```js
applyTheme(); // in case the class arrived before this code ran
new MutationObserver(applyTheme).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['class']
});
```

---

### `figma.ui.resize()` clips by 1 px at fractional display scaling if measured with `offsetHeight`

- **Field-observed:** 2026-12 · Figma Desktop Chromium iframe (fractional DPI scaling) · `ui.html`
- **APIs:** `figma.ui.resize`

**What happens:** `element.offsetHeight` rounds fractional CSS pixels to an integer. At fractional display scaling (such as 125% or 150%), rounding down by a fraction of a pixel makes the plugin window 1 px shorter than its content, triggering an unwanted vertical scrollbar. Measuring `document.body.scrollHeight` also fails when shrinking because it stays pinned at the previous larger iframe height.

**Safe pattern:** Measure an inner content wrapper with `getBoundingClientRect().height`, add body vertical padding, `Math.ceil` the total, and send a custom resize message to `code.js` (where `figma.ui.onmessage` calls `figma.ui.resize(msg.width, msg.height)`):

```js
// ui.html (handled in code.js via figma.ui.resize(msg.width, msg.height))
const h = wrap.getBoundingClientRect().height + padTop + padBottom;
parent.postMessage({ pluginMessage: { type: 'RESIZE_UI', width: 240, height: Math.ceil(h) } }, '*');
```

Pair with a `ResizeObserver` on the wrapper so collapsible panels resize cleanly in both directions.

---

### Textarea clipboard copy in the plugin iframe moves focus off the Copy button

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Chrome 152 / Electron 44) · `ui.html` (`data:` `null`-origin iframe)
- **Probe:** [`probes/ui-iframe/ui.html#L323`](../probes/ui-iframe/ui.html#L323) (`copyFocus`, `copyFocusRefocusBeforeRemove`)
- **APIs:** none

**What happens:** After a real mouse click on a Copy button, an offscreen `<textarea>` with `ta.select()` + `document.execCommand('copy')` works inside Figma's `null`-origin plugin iframe: `execCommand` returns `true` and the `copy` event fires (the clipboard contents weren't read back). `ta.select()` moves focus from the button to the textarea, and removing the textarea leaves focus on `<body>`, so keyboard users lose their place. An earlier field observation said that calling `copyBtn.focus()` afterwards flashes a keyboard focus ring after a mouse click. In two live mouse clicks it didn't: the refocused button didn't match `:focus-visible`, whether it was refocused after removing the textarea or while the textarea still had focus.

**Safe pattern:** Note whether the button had focus before copying, and give it back after removing the textarea:

```js
const hadFocus = document.activeElement === btn;
// ... append hidden textarea, select(), document.execCommand('copy'), remove ...
if (hadFocus) btn.focus();
```
