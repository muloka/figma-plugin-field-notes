# Sandbox & loader

Runtime boundaries of Figma's QuickJS plugin worker (`code.js`), Figma's pre-load syntax scanner, and the `postMessage` bridge to `ui.html`.

---

### Raw-text `import`-expression loader scanner matches comments and reports line 1

- **Verified:** 2026-08-25 · Figma Desktop bundle (`2672-34a06396b425865c.min.js`) · Load-time check (`code.js` and inline `<script>` in `ui.html`)

**What happens:** Before executing a plugin, Figma's loader runs `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m` against the **raw source text** (comments included) and rejects the file with `SyntaxError: possible import expression rejected`. A harmless comment ending in the word `import` (such as `// token-import`) directly above another `//` comment line matches across the newline — and Figma reports line 1 because `(.*)` does not span newlines.

**Safe pattern:** Never end a comment line with the standalone word `import` above another comment, and guard `code.js` and inline `ui.html` scripts in CI with both `vm.Script` and Figma's exact regex:

```js
const scanner = /^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m;
if (scanner.test(source)) throw new Error('Blocked by Figma loader');
new vm.Script(source, { filename: 'code.js' });
```

---

### QuickJS worker globals: what is actually missing (and what isn't)

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/sandbox-and-loader.js#L17`](../probes/sandbox-and-loader.js#L17)

**What happens:** Older forum threads claim `code.js` lacks `fetch`, `atob`, `btoa`, or optional chaining (`?.`). On current Figma Desktop, `fetch`, `atob`, `btoa`, `setTimeout`, `figma.base64Encode`, `figma.base64Decode`, `?.`, and `??` **all exist and work** (`fetch` is governed by `manifest.json`'s `networkAccess` and supports a subset of the browser Fetch API). What is genuinely `undefined` in the QuickJS worker is `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `crypto`, `structuredClone`, `WebSocket`, and all DOM APIs.

**Safe pattern:** Use `figma.base64Encode` / `figma.base64Decode` for binary↔base64 in `code.js`, and delegate `WebSocket`, `URL`, `TextEncoder`, `crypto`, or DOM work to `ui.html` over `postMessage`.

---

### `SceneNode` proxies silently strip all fields except `id` on `JSON.stringify` and `postMessage`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/sandbox-and-loader.js#L61`](../probes/sandbox-and-loader.js#L61)

**What happens:** `SceneNode` properties (`name`, `type`, `x`, `y`, `fills`, etc.) live on prototype getters rather than own enumerable properties — `Object.keys(node)` is `["id"]`. Passing a `SceneNode` to `JSON.stringify(node)` or `figma.ui.postMessage({ node })` does **not** throw; it silently serializes to `{"id":"..."}` and drops every other field.

**Safe pattern:** Extract plain data objects explicitly before crossing `postMessage` or serializing:

```js
figma.ui.postMessage({
  type: 'NODE_SELECTED',
  node: { id: node.id, name: node.name, type: node.type, width: node.width, height: node.height }
});
```

---

### `postMessage` fired immediately after `figma.showUI()` can be dropped

- **Verified:** 2026-12-03 · Figma Desktop · `code.js` ↔ `ui.html`

**What happens:** `figma.showUI(__html__)` creates the iframe asynchronously. Calling `figma.ui.postMessage(...)` synchronously right after `showUI()` can deliver the message before `ui.html` has finished parsing and attached `window.onmessage`, silently losing initial state.

**Safe pattern:** Have `ui.html` send a ready/request message once its `window.onmessage` listener is attached, and let `code.js` reply from `figma.ui.onmessage`:

```js
// ui.html (after assigning window.onmessage)
parent.postMessage({ pluginMessage: { type: 'UI_READY' } }, '*');
```

---

### `figma.closePlugin()` cuts off unawaited async work

- **Verified:** 2026-12-03 · Figma Desktop · `code.js` (QuickJS)

**What happens:** Calling `figma.closePlugin()` immediately tears down the plugin sandbox and UI iframe. Any in-flight `figma.clientStorage.setAsync()`, `fetch()`, or `figma.ui.postMessage()` that hasn't settled is aborted without an error.

**Safe pattern:** Always `await` async persistence or network calls (and any required UI ack) before calling `figma.closePlugin()`.

---

### Development plugin caching vs. re-import

- **Verified:** 2026-12-03 · Figma Desktop · Development plugins (`manifest.json`)

**What happens:** While closing and re-running a development plugin picks up edits to `code.js` and `ui.html` in most setups, Figma caches `manifest.json` metadata (plugin name, ID, `networkAccess`, `editorType`, `documentAccess`) at the app level, and a plugin window that stays open continues running the old code until closed and reopened — or until `manifest.json` is re-imported.

**Safe pattern:** Re-import `manifest.json` (**Plugins → Development → Import plugin from manifest…**) whenever `manifest.json` changes or when shipping a bundled plugin update to users who may keep the plugin window open.
