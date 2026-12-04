# Sandbox & loader

Runtime boundaries of Figma's QuickJS plugin worker (`code.js`), Figma's pre-load syntax scanner, and the `postMessage` bridge to `ui.html`.

---

### Raw-text `import`-expression loader scanner matches comments and reports line 1

- **Verified:** 2026-08-25 · Extracted from Figma Desktop bundle (`2672-34a06396b425865c.min.js`) & CI guard · Load-time check (`code.js` and inline `<script>` in `ui.html`)

**What happens:** Before executing a plugin, Figma's loader runs `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m` against the **raw source text** (comments included) and rejects the file with `SyntaxError: possible import expression rejected`. A harmless comment ending in the word `import` (such as `// token-import`) directly above another `//` comment line matches across the newline — and Figma reports line 1 because `(.*)` does not span newlines.

**Safe pattern:** Never end a comment line with the standalone word `import` above another comment, and guard `code.js` (and extracted `<script>` blocks from `ui.html`) in CI with both `vm.Script` and Figma's exact regex:

```js
const scanner = /^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m;
if (scanner.test(source)) throw new Error('Blocked by Figma loader');
new vm.Script(source, { filename: 'code.js' });
```

---

### QuickJS worker globals: what is actually missing (and what isn't)

- **Verified:** 2026-12-03 · Live probe in Figma Desktop (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/sandbox-and-loader.js#L18`](../probes/sandbox-and-loader.js#L18)

**What happens:** Older forum threads claim `code.js` lacks `fetch`, `atob`, `btoa`, or optional chaining (`?.`). On current Figma Desktop, `fetch`, `atob`, `btoa`, `setTimeout`, `figma.base64Encode`, `figma.base64Decode`, `?.`, and `??` **all exist and work**. What is genuinely `undefined` in the QuickJS worker is `WebSocket`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `crypto`, `structuredClone`, and all DOM APIs.

**Safe pattern:** Use `figma.base64Encode` / `figma.base64Decode` for binary↔base64 in `code.js`, and delegate `WebSocket`, `URL`, `TextEncoder`, `crypto`, or DOM work to `ui.html` over `postMessage`.

---

### `SceneNode` proxies only expose `id` as an own enumerable key

- **Verified:** 2026-12-03 · Live probe in Figma Desktop (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/sandbox-and-loader.js#L64`](../probes/sandbox-and-loader.js#L64)

**What happens:** `SceneNode` properties (`name`, `type`, `x`, `y`, `fills`, etc.) live on prototype getters rather than own enumerable properties — `Object.keys(node)` is `["id"]`, and `JSON.stringify(node)` silently produces `{"id":"..."}` with every other property stripped. Passing a `SceneNode` to `figma.ui.postMessage({ node })` also does not throw when a UI is open, making accidental proxy serialization easy to miss.

**Safe pattern:** Extract plain data objects explicitly before crossing `postMessage` or serializing:

```js
figma.ui.postMessage({
  type: 'NODE_SELECTED',
  node: { id: node.id, name: node.name, type: node.type, width: node.width, height: node.height }
});
```

---

### `postMessage` fired immediately after `figma.showUI()` can race iframe startup

- **Verified:** Observed in Toko Relay plugin development · `code.js` ↔ `ui.html`

**What happens:** `figma.showUI(__html__)` creates the iframe asynchronously. Calling `figma.ui.postMessage(...)` synchronously right after `showUI()` can fire before `ui.html` finishes parsing and attaches `window.onmessage`, dropping initial state.

**Safe pattern:** Have `ui.html` send a ready/request message once its `window.onmessage` listener is attached, and let `code.js` reply from `figma.ui.onmessage`:

```js
// ui.html (after assigning window.onmessage)
parent.postMessage({ pluginMessage: { type: 'UI_READY' } }, '*');
```

---

### Development plugin caching requires re-import to pick up bundled updates

- **Verified:** Observed in Figma Desktop plugin development · Development plugins (`manifest.json`)

**What happens:** Figma caches imported development plugin assets at the application level, and an open plugin window keeps running its loaded bundle even if files change on disk.

**Safe pattern:** Re-import `manifest.json` (**Plugins → Development → Import plugin from manifest…**) when shipping plugin updates to users or after changing `manifest.json`.
