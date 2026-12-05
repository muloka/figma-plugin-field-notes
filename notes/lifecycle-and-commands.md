# Plugin lifecycle, commands, parameters & error surfacing

Runtime behavior of `figma.on('run')`, `figma.command`, optional `parameters`, `setRelaunchData`, `figma.notify()`, and error/rejection surfacing inside `code.js`.

## Lifecycle & Command Surface

| API / Event | Actual runtime behavior | Source |
|---|---|---|
| `figma.on('run', handler)` | Fires asynchronously after top-level sync code; listeners attached after an `await` miss it | probe: lifecycle-and-commands/code.js runEventAndCommand |
| `RunEvent.parameters` (`parameterOnly: false`) | Omitted (`undefined`, not `{}`) when launched without parameters | probe: lifecycle-and-commands/code.js runEventAndCommand |
| `node.setRelaunchData()` | Accepts undeclared commands & `""` keys silently, rejects non-string descriptions, copies on `node.clone()`, clears with `{}` | probe: lifecycle-and-commands/code.js relaunchData |
| `figma.notify()` | Returns `{ cancel() }`, accepts `""` and `timeout: Infinity`, rejects non-strings and negative timeouts | probe: lifecycle-and-commands/code.js notifyApi |
| `figma.closePlugin()` & `figma.on('close')` | Does **not** halt execution immediately — code after `closePlugin()` runs synchronously, and `close` fires afterwards | field-observed 2026-12-04 |
| QuickJS unhandled rejection hooks | `globalThis.onunhandledrejection` and `globalThis.addEventListener` are `undefined`; Figma API errors are `Error` instances with `.stack` | probe: lifecycle-and-commands/code.js parametersAndErrors |

---

### `figma.on('run')` misses late listeners registered after `await`, and omits `event.parameters` when none are passed

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design (`menu` + optional `parameters`, `parameterOnly: false`)
- **Probe:** [`probes/lifecycle-and-commands/code.js#L11`](../probes/lifecycle-and-commands/code.js#L11) (`runEventAndCommand`)

**What happens:** Two traps around plugin startup:
1. `figma.on('run', handler)` fires asynchronously after synchronous top-level execution (`earlyRunFired: true`, `earlyRunFiredSync: false`), and registering a `run` listener **after** an `await` (e.g. after reading `figma.clientStorage`) misses the event completely (`lateListenerFired: false`).
2. Even when a manifest command declares `"parameters"` with `"parameterOnly": false`, launching the command normally delivers `event` with only `Object.keys(event) === ["command"]` — **`event.parameters` is `undefined`** (not `{}`), so reading `event.parameters.mode` throws `TypeError`.

**Safe pattern:** Register `figma.on('run', ...)` synchronously at module top level (before any `await`), do async setup inside the callback, and always default `const params = event.parameters || {}`:

```js
figma.on('run', async ({ command, parameters }) => {
  const params = parameters || {};
  // async initialization goes here
});
```

---

### `setRelaunchData()` silently accepts undeclared commands and copies on `node.clone()`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/lifecycle-and-commands/code.js#L116`](../probes/lifecycle-and-commands/code.js#L116) (`relaunchData`)

**What happens:** `node.setRelaunchData({ 'undeclared-cmd': 'Not in manifest' })` and even `node.setRelaunchData({ '': 'Empty key' })` succeed without throwing — Figma does **not** validate command keys against `manifest.json`'s `relaunchButtons`, so a typo silently stores dead relaunch data that never appears in the inspector. Non-string descriptions throw `in setRelaunchData: Property "relaunchData" failed validation: Expected string, received number at .<command>`. Like `pluginData`, calling `node.clone()` copies `relaunchData` verbatim onto the clone (`clonedReadBack` matches the original), and passing `{}` clears all keys (`keysAfterClear: []`).

**Safe pattern:** Share command-name constants between your code and `manifest.json`'s `relaunchButtons`, always pass string descriptions (`""` is valid for no description), and call `clone.setRelaunchData({})` if cloned nodes should not inherit relaunch buttons.

---

### `figma.notify()` rejects non-strings and negative timeouts, but accepts `""` and `timeout: Infinity`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/lifecycle-and-commands/code.js#L62`](../probes/lifecycle-and-commands/code.js#L62) (`notifyApi`)

**What happens:** `figma.notify(message, options)` returns a handle with `.cancel()` (`typeof handle.cancel === 'function'`), accepts an empty string `""` and `{ timeout: Infinity }` without throwing, and rejects non-string messages (`in notify: Property "notify message" failed validation: Expected string, received number`) as well as negative timeouts (`in notify: Property "notify options" failed validation: Too small: expected number to be >=0 at .timeout`).

**Safe pattern:** Coerce dynamic values with `String(msg)` before calling `figma.notify()`, keep the returned handle when using long or `Infinity` timeouts so you can call `handle.cancel()` in `finally`, and guard non-negative timeout durations.

---

### QuickJS has no global unhandled-rejection hook — wrap every async entrypoint in `try/catch`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/lifecycle-and-commands/code.js#L183`](../probes/lifecycle-and-commands/code.js#L183) (`parametersAndErrors`)

**What happens:** In `code.js`, both `globalThis.onunhandledrejection` and `globalThis.addEventListener` are **`undefined`**, so you cannot install a global catch-all for rejected promises in the plugin worker. Thrown Figma API errors are standard `Error` instances (`instanceof Error === true`, `name === 'Error'`, non-empty `.stack`).

**Safe pattern:** Attach `.catch(...)` to top-level async calls and wrap every `figma.on(...)` / `figma.ui.onmessage` async handler in `try/catch` (surfacing failures via `figma.notify(..., { error: true })` or `figma.ui.postMessage(...)` and calling `figma.closePlugin()` when appropriate in UI-less plugins).

---

### `figma.closePlugin()` does not halt execution immediately — always `return` after it

- **Field-observed:** 2026-12-04 · Figma Desktop 126.12.8 · Console output from `probes/lifecycle-and-commands/code.js` (runs after `finishProbe()`)

**What happens:** Calling `figma.closePlugin()` schedules teardown rather than throwing or aborting the current stack like `process.exit()`. Synchronous statements after `figma.closePlugin()` continue running (`line after figma.closePlugin() executed synchronously`), and `figma.on('close', ...)` fires **after** that synchronous turn finishes (`afterCloseRan=true`). Guard clauses like `if (!selection.length) figma.closePlugin('Select a node');` without `return` keep executing the rest of the function.

**Safe pattern:** Always pair early `figma.closePlugin(...)` calls with `return`:

```js
if (figma.currentPage.selection.length === 0) {
  figma.closePlugin('Select at least one layer.');
  return;
}
```
