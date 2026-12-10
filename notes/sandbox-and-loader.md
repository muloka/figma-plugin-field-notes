# Dual architecture, sandbox & loader

Capability split between Figma's QuickJS plugin worker (`code.js`) and `data:` URL `null`-origin Chromium iframe (`ui.html`), plus Figma's pre-load syntax scanner, `postMessage` bridge traps, and when development plugins reload.

## Dual-Sandbox Capability Map

| Capability | `code.js` (QuickJS worker) | `ui.html` (`data:` `null`-origin iframe) | Source |
|---|---|---|---|
| `figma.*` scene graph, `clientStorage`, `pluginData` / `sharedPluginData` | Available | Unavailable | docs |
| `fetch`, `atob`, `btoa`, `setTimeout`, `?.` / `??` | Available (`fetch` enforces both `networkAccess.allowedDomains` and CORS; requests carry `Origin: null`) | Available (`fetch` enforces both `networkAccess.allowedDomains` and CORS; requests carry `Origin: null`) | probe: sandbox-and-loader.js globals, optionalChaining; ui-iframe/ui.html browserApis (fetch); network-access/code.js workerFetch; network-access/ui.html uiFetch |
| DOM, `HTMLCanvasElement`, WebGL, `WebSocket`, `URL`, `TextEncoder`, `Worker`, `Audio` | `undefined` | Present. A `WebSocket` to a listed local server opened (see [network-access-and-cors.md](network-access-and-cors.md)); `Worker` and `Audio` weren't exercised | probe: sandbox-and-loader.js globals, browserOnlyGlobals; ui-iframe/ui.html browserApis; websocket-access/code.js portEntriesOnly; docs |
| `crypto` | `undefined` | `crypto.getRandomValues` works; `crypto.subtle` & `crypto.randomUUID` are `undefined` (`isSecureContext === false`) | probe: sandbox-and-loader.js globals; ui-iframe/ui.html cryptoApi, uiOrigin |
| `localStorage`, `sessionStorage`, `indexedDB` | `undefined` | Blocked (throws on property read / `indexedDB.open()`) | probe: sandbox-and-loader.js browserOnlyGlobals; ui-iframe/ui.html browserStorage |
| `structuredClone` | `undefined` | Standard Chromium | probe: sandbox-and-loader.js globals; docs |
| Cross-context communication | `figma.ui.postMessage(payload)` / `figma.ui.onmessage` | `parent.postMessage({ pluginMessage: payload }, '*')` / `window.onmessage` | probe: ui-iframe/code.js postFromCodeJs, unwrappedEnvelope; ui-iframe/ui.html receivedPayloads |

---

### Raw-text `import`-expression loader scanner matches comments and reports line 1

- **Field-observed:** 2026-12-04 · Figma Desktop 126.12.8 · Live repro via `probes/loader-regex/` (load-time crash cannot emit probe JSON; regex originally extracted from Figma Desktop bundle)
- **APIs:** none

**What happens:** Before executing a plugin, Figma's loader runs `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m` against the **raw source text** (comments included) and rejects the file with `Error: SyntaxError: possible import expression rejected around line 1`. A harmless comment ending in the word `import` (such as `// token-import` on line 6 of `probes/loader-regex/code.js`) directly above another `//` comment line matches across the newline — and Figma reports `around line 1` because `(.*)` does not span newlines.

**Safe pattern:** Never end a comment line with the standalone word `import` above another comment, and guard `code.js` in CI with both `vm.Script` and Figma's exact regex. The rejection was reproduced on `code.js` only; checking extracted `<script>` blocks from `ui.html` too is a precaution:

```js
const scanner = /^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m;
if (scanner.test(source)) throw new Error('Blocked by Figma loader');
new vm.Script(source, { filename: 'code.js' });
```

---

### QuickJS worker globals: what is actually missing (and what isn't)

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/sandbox-and-loader.js#L18`](../probes/sandbox-and-loader.js#L18) (`globals`), [`probes/sandbox-and-loader.js#L35`](../probes/sandbox-and-loader.js#L35) (`optionalChaining`), [`probes/sandbox-and-loader.js#L50`](../probes/sandbox-and-loader.js#L50) (`figmaBase64`), [`probes/sandbox-and-loader.js#L76`](../probes/sandbox-and-loader.js#L76) (`browserOnlyGlobals`)
- **APIs:** `figma.base64Encode`, `figma.base64Decode`

**What happens:** Older forum threads claim `code.js` lacks `fetch`, `atob`, `btoa`, or optional chaining (`?.`). On Figma Desktop `126.12.8`, `figma.base64Encode`, `figma.base64Decode`, `?.`, and `??` **all work**, and `fetch`, `atob`, `btoa`, and `setTimeout` exist as globals (`typeof === 'function'`). What is genuinely `undefined` in the QuickJS worker is `WebSocket`, `URL`, `URLSearchParams`, `TextEncoder`, `TextDecoder`, `crypto`, `structuredClone`, `localStorage`, `sessionStorage`, `indexedDB`, `Worker`, `Audio`, `XMLHttpRequest`, `document`, `window`, and `navigator`.

**Safe pattern:** Use `figma.base64Encode` / `figma.base64Decode` for binary↔base64 in `code.js`, and delegate `URL`, `TextEncoder`, `crypto.getRandomValues()` (the only `crypto` method `ui.html` has), or DOM work to `ui.html` over `postMessage`.

The `worker-missing-global` lint rule flags `new TextEncoder()`, `new TextDecoder()`, `new URL()`, `new URLSearchParams()`, `structuredClone()`, `crypto.getRandomValues()`, `crypto.randomUUID()`, `crypto.subtle`, `new WebSocket()` and `new XMLHttpRequest()` in worker code. Inside a `try` it still flags them, since the call always lands in the `catch`. Except for `WebSocket` and `XMLHttpRequest`, it skips a call with a `typeof` check of that same global on its line or up to 10 lines above, such as `typeof crypto !== 'undefined'`. `typeof crypto.randomUUID` isn't such a check: it reads `crypto` first, which throws in the worker too. For `crypto`, a check of `globalThis.crypto` counts as well: `globalThis.crypto &&`, `globalThis.crypto?.` or `if (globalThis.crypto)`. It also skips a global that the file declares or imports above the call, such as `crypto` from `node:crypto`, `URL` from `url`, or `structuredClone` from a polyfill package, and `new URL()` on a line with `import.meta`, which Node and bundler code have and `code.js` doesn't. It skips `WebSocket` and `XMLHttpRequest` everywhere when any file linted as worker code imports or requires them at run time, as Node code such as an MCP bridge server does. To check a plugin's own `code.js` in such a repository, lint the plugin folder by itself. The rule can't see a polyfill installed on the global object; ignore that pattern's id with `--ignore-rule` there. Any JS or TS file that uses neither the DOM nor `parent.postMessage` is linted as worker code, including tests, Node scripts and build configs.

---

### Asymmetric `postMessage` envelope and `data:` URL `null` origin in `ui.html`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` ↔ `ui.html`
- **Probe:** [`probes/ui-iframe/code.js#L137`](../probes/ui-iframe/code.js#L137) (`unwrappedEnvelope`), [`probes/ui-iframe/ui.html#L90`](../probes/ui-iframe/ui.html#L90) (`uiOrigin`)
- **APIs:** `figma.ui.postMessage`, `figma.ui.onmessage`

**What happens:** `ui.html` runs inside a `data:` URL iframe (`window.location.protocol === "data:"`, `window.origin === "null"`, `window.isSecureContext === false`). Message envelopes are asymmetric: `figma.ui.postMessage(payload)` arrives in `ui.html` as `event.data.pluginMessage`, while replies from `ui.html` must be wrapped as `parent.postMessage({ pluginMessage: payload }, '*')`. An unwrapped `parent.postMessage(payload, '*')` never reaches `figma.ui.onmessage` as a usable message (`unwrappedEnvelope.received === false`), and no error is thrown. (The probe can't tell whether `onmessage` is skipped or called with `undefined`.)

**Safe pattern:** Always unwrap `event.data.pluginMessage` in `ui.html` and always wrap outgoing replies in `{ pluginMessage: ... }` with targetOrigin `'*'`.

---

### `SceneNode` proxies strip silently to `{ id }` over `postMessage`, while `Uint8Array` crosses intact

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` ↔ `ui.html`
- **Probe:** [`probes/sandbox-and-loader.js#L64`](../probes/sandbox-and-loader.js#L64) (`sceneNodeSerialization`), [`probes/ui-iframe/code.js#L89`](../probes/ui-iframe/code.js#L89) (`postFromCodeJs`), [`probes/ui-iframe/ui.html#L105`](../probes/ui-iframe/ui.html#L105) (`receivedPayloads`)
- **APIs:** `figma.ui.postMessage`, `SceneNode`

**What happens:** `SceneNode` properties (`name`, `type`, `x`, `y`, `fills`, etc.) live on prototype getters rather than own enumerable properties — `Object.keys(node)` is `["id"]`, and `JSON.stringify(node)` produces `{"id":"..."}`. Passing a `SceneNode` to `figma.ui.postMessage({ value: node })` does **not** throw (`postFromCodeJs.node.threw === false`), and `ui.html` silently receives `{ id }` (`keys: ["id"]`, `nameType: "undefined"`). By contrast, `new Uint8Array([1, 2, 3])` crosses `postMessage` intact (`instanceof Uint8Array === true`, `byteLength: 3`) without base64 encoding.

**Safe pattern:** Extract plain data objects explicitly before crossing `postMessage` or serializing, and send binary buffers directly as `Uint8Array`:

```js
figma.ui.postMessage({
  type: 'NODE_SELECTED',
  node: { id: node.id, name: node.name, type: node.type, width: node.width, height: node.height }
});
```

---

### `figma.ui.postMessage()` sends `Map`, `Set` and `Date` as `{}`, and throws on functions and `figma.mixed`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` ↔ `ui.html`
- **Probe:** [`probes/ui-iframe/code.js#L89`](../probes/ui-iframe/code.js#L89) (`postFromCodeJs`), [`probes/ui-iframe/ui.html#L105`](../probes/ui-iframe/ui.html#L105) (`receivedPayloads`)
- **APIs:** `figma.ui.postMessage`, `figma.mixed`, `PageNode`, `Variable`, `VariableCollection`

**What happens:** `figma.ui.postMessage()` from `code.js` doesn't behave like the browser's structured clone, which keeps a `Map`, `Set` or `Date` and rejects a function with a `DataCloneError`:
- A `Map`, `Set` or `Date` is posted without an error and arrives in `ui.html` as an empty plain object `{}`.
- A function or `figma.mixed` (a symbol) as a property of the message throws: `in postMessage: Cannot unwrap function` / `in postMessage: Cannot unwrap symbol`. By inference, posting `node.fontName` or `node.fontSize` read from mixed-style text throws too.
- A page, a variable and a variable collection arrive as `{ id }`, like scene nodes, and so do nodes nested inside objects or arrays.
- A property whose value is `undefined` keeps its key.

**Safe pattern:** Convert values before posting: `Array.from(map)` (or `Object.fromEntries(map)` when the keys are strings), `Array.from(set)`, `date.toISOString()`, and replace `figma.mixed` with a marker you choose (check `value === figma.mixed`). Build plain objects from nodes, pages and variables as shown above.

---

### `postMessage` right after `figma.showUI()` is queued for sync listeners (still handshake for async UI setup)

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` ↔ `ui.html`
- **Probe:** [`probes/ui-iframe/ui.html#L301`](../probes/ui-iframe/ui.html#L301) (`immediatePostBeforeReady`)
- **APIs:** `figma.showUI`, `figma.ui.postMessage`, `figma.ui.onmessage`

**What happens:** Calling `figma.ui.postMessage(...)` immediately after `figma.showUI(__html__)` is queued by Figma and delivered when `ui.html` attaches `window.onmessage` synchronously during initial `<script>` execution (`immediatePostBeforeReady.received === true`). Even so, relying on queue timing is fragile when a UI framework registers its `message` listener asynchronously (such as inside a component mount hook or after async initialization).

**Safe pattern:** Have `ui.html` send an explicit `UI_READY` message after its listener is mounted, and let `code.js` send initial state from `figma.ui.onmessage`:

```js
// ui.html (after assigning window.onmessage)
parent.postMessage({ pluginMessage: { type: 'UI_READY' } }, '*');
```

---

### Hidden iframe (`{ visible: false }`) work is cut off by `figma.closePlugin()`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/hidden-iframe/code.js#L196`](../probes/hidden-iframe/code.js#L196) (`closeAfterShowUI`), [`probes/hidden-iframe/code.js#L211`](../probes/hidden-iframe/code.js#L211) (`closeDuringWork`), [`probes/hidden-iframe/code.js#L248`](../probes/hidden-iframe/code.js#L248) (`safePattern`), [`probes/hidden-iframe/code.js#L255`](../probes/hidden-iframe/code.js#L255) (`safePatternVisible`)
- **APIs:** `figma.showUI`, `ShowUIOptions.visible`, `figma.closePlugin`, `figma.ui.onmessage`, `figma.ui.postMessage`

**What happens:** A plugin with no UI can use browser APIs (Canvas, WebSocket, `TextEncoder`, `crypto.getRandomValues`) in a hidden iframe opened with `figma.showUI(__html__, { visible: false })`. Nothing can log after `figma.closePlugin()`, so the probe's iframe reported each step to a local server, and sent a beacon on `pagehide`. Two runs matched on every check; only which requests in flight at close got through varied:
- **`closePlugin()` in the same turn as `showUI()`:** the iframe's script never ran. Neither the request at the top of the script nor a `pagehide` beacon reached the server.
- **`closePlugin()` while the iframe was working:** the iframe was torn down about 1 ms after `closePlugin()`, going by its `pagehide` beacon. Nothing it had scheduled ran:
  - timers at 100 ms (calling `crypto.getRandomValues()`), 200 ms and 2 s never fired;
  - a `fetch()` the server answered after 1.5 s never resolved in the iframe. In one run the server's reply failed with a broken pipe; in the other the short reply was written, but the iframe never reported it;
  - a request the iframe started a few ms before close reached the server in one run and was lost in the other;
  - the iframe never reported getting the message `code.js` posted just before `closePlugin()`.
- **No message reached `code.js` after `closePlugin()`,** in any of the probe's scenarios. In these runs, the iframe was gone before its timers could post anything, so whether `code.js` would still receive a later message couldn't be tested.
- **The safe pattern got every result through:** waiting for `UI_READY`, sending 5 jobs and calling `closePlugin()` only after all 5 results arrived, in both runs and in a visible control. The iframe was torn down within 6 ms of `closePlugin()`. In two of those three runs, a request the iframe started straight after posting its last result was lost.
- **Timers ran late in the hidden iframe:** the jobs' timers, set for 300, 400, 500, 600 and 700 ms, fired in two batches 1 s apart. The first four fired together at about 620–660 ms, and the last at about 1,620–1,660 ms, in both runs. In one run with a small visible UI, the same timers fired on time (301–600 ms; the last one's report was lost at close). So the pattern took about 1.6 s hidden, against 0.7 s visible. This fits Chromium's throttling of timers in hidden frames, but the probe didn't look for the cause.

**Not tested:** FigJam and other editors; `figma.ui.close()` or `figma.ui.hide()` in place of `closePlugin()`; WebSocket or Canvas work in the iframe; `requestAnimationFrame` and other timer lengths in a hidden iframe.

**Safe pattern:** Wait for a `UI_READY` handshake, exchange work over `postMessage`, and call `figma.closePlugin()` only after the iframe posts its last result, with a timeout fallback so an error never leaves the plugin open:

```js
figma.showUI(__html__, { visible: false });
const fallback = setTimeout(() => figma.closePlugin('Timed out'), 10000);
figma.ui.onmessage = (msg) => {
  if (msg.type === 'UI_READY') figma.ui.postMessage({ type: 'WORK', jobs });
  if (msg.type === 'DONE') {
    clearTimeout(fallback);
    figma.closePlugin();
  }
};
```

In the iframe, finish everything, network requests included, before posting that last message: the iframe goes within a few ms of `closePlugin()`, and a request started after the last message was lost. Allow for late timers when choosing the timeout: in the hidden iframe, they fired up to about 1 s late.

---

### Development plugins re-read `manifest.json` and their files on every run; an open one restarts only with hot reload

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`manifest.json`)
- **Probe:** [`probes/manifest-caching/code.js#L63`](../probes/manifest-caching/code.js#L63) (`manifestBaseline`, `manifestRerunWithoutImport`, `manifestSecondEditWithoutImport`, `localhostRemoved`), [`probes/manifest-caching/code.js#L159`](../probes/manifest-caching/code.js#L159) (`openSessionAfterFileEditHotReloadOff`, `openSessionAfterFileEditHotReloadOn`)
- **APIs:** none

**What happens:**
- Closing an imported development plugin and running it again from the menu picked up each `manifest.json` edit the probe made, without **Import plugin from manifest…**. **Plugins → Development → Hot reload plugin** was off for these runs, except the one that removed a domain, which had it on with the plugin closed:
  - new `main` and `ui` file names (each run also loaded the current contents of those files);
  - removing `"documentAccess": "dynamic-page"`, then restoring it;
  - adding `networkAccess` domains, and later removing one;
  - adding the `currentuser` permission, then removing it;
  - a new two-command `menu`: the run before any import got `figma.command === 'run'` from the new submenu. The menu also showed the new `name`, in a screenshot whose timing relative to an import wasn't recorded.
- With hot reload off, a window left open kept running the code and UI it started with after its files changed on disk. Nothing changed in the 5 s after the edit, and a Report clicked after that still came from the original code and UI.
- With hot reload on, editing the code, UI and `manifest.json` together closed the open plugin and started a new run within about a second. The new run used the edited files, including the `manifest.json` change (its `documentAccess` was gone), and the same menu command.
- Not probed: other manifest fields (such as `editorType`, `capabilities`, `parameters` and `relaunchButtons`), whether an edit to `manifest.json` or `ui.html` alone triggers hot reload, and editors other than Design on macOS. An earlier field observation said `manifest.json` edits were ignored until the plugin was imported again; that didn't hold in 126.12.8.

**Safe pattern:** After editing `code.js`, `ui.html` or `manifest.json`, close the plugin and run it again; importing again wasn't needed for any field the probe changed. If an edit to another field doesn't show up, import the manifest again. With **Hot reload plugin** on, rewriting the plugin's files restarts an open plugin, so a build in watch mode will restart a run that's in progress; turn hot reload off while you need a run to finish.

---

### `code.js` runs in strict mode: assigning to an undeclared name throws

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/sandbox-and-loader.js#L89`](../probes/sandbox-and-loader.js#L89) (`strictMode`)
- **APIs:** none

**What happens:** In a development plugin's `code.js`, `this` inside a plain function call was `undefined`, and assigning to a name that was never declared threw `'fnProbeUndeclaredName' is not defined` instead of creating a global. Both are strict-mode behaviour. One of this repo's probes hit it: a variable was assigned inside `try` without `var`, so that line threw. Reading the same name in `finally` then threw again, and that second `ReferenceError` was the only error the run reported. Scripts run through a bridge's `eval` weren't tested.

**Safe pattern:** Declare every variable with `var`, `let` or `const`. Declare anything that `finally` or `catch` reads before the `try`:

```js
let style = null;
try {
  style = figma.createEffectStyle();
  // ...
} finally {
  if (style) style.remove();
}
```
