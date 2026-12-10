# Plugin lifecycle, commands, parameters & error surfacing

Runtime behavior of `figma.on('run')`, `figma.command`, optional `parameters`, `setRelaunchData`, `figma.notify()`, `figma.closePlugin()`, and error/rejection surfacing inside `code.js`.

## Lifecycle & Command Surface

| API / Event | Actual runtime behavior | Source |
|---|---|---|
| `figma.on('run', handler)` | Fires after top-level sync code & initial microtasks (`Promise.resolve().then(...)` catches it); listeners attached after `run` has fired miss it (not replayed) | probe: lifecycle-and-commands/code.js runEventAndCommand |
| `RunEvent.parameters` (`parameterOnly: false`) | Omitted (`undefined`, not `{}`) when launched from menu without parameters | probe: lifecycle-and-commands/code.js runEventAndCommand |
| `node.setRelaunchData()` | Accepts undeclared commands, `""` keys, and `""` descriptions; rejects non-string descriptions; copies on `node.clone()`; clears with `{}` | probe: lifecycle-and-commands/code.js relaunchData |
| `figma.notify()` | Returns `{ cancel() }`, accepts `""` and `timeout: Infinity`, rejects non-strings and negative timeouts | probe: lifecycle-and-commands/code.js notifyApi |
| `figma.closePlugin()` & `figma.on('close')` | Does **not** halt execution: the rest of the synchronous code runs (API reads still work), then pending microtasks, then `close` fires; a `setTimeout(…, 0)` callback hadn't run by then | probe: lifecycle-and-commands/code.js closePluginContinuation; docs |
| QuickJS unhandled rejection globals | `globalThis.onunhandledrejection` and `globalThis.addEventListener` are `undefined`; Figma API errors are `Error` instances with `.stack` | probe: lifecycle-and-commands/code.js parametersAndErrors |

---

### `figma.on('run')` is not replayed to late listeners, and omits `event.parameters` when launched without parameters

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design (`menu` + optional `parameters`, `parameterOnly: false`)
- **Probe:** [`probes/lifecycle-and-commands/code.js#L10`](../probes/lifecycle-and-commands/code.js#L10) (`runEventAndCommand`)
- **APIs:** `figma.on`, `RunParametersEvent.parameters`

**What happens:** Two startup traps:
1. `figma.on('run', handler)` dispatches once after top-level sync code and initial microtasks (`earlyRunFired: true`, `microtaskListenerFired: true`), and is **not replayed** — any listener registered after `run` has fired (such as after an async timer or IPC wait) silently misses it (`lateListenerFired: false`).
2. Even when a manifest command declares `"parameters"` with `"parameterOnly": false`, launching the command normally from the menu delivers `event` with only `Object.keys(event) === ["command"]` — **`event.parameters` is `undefined`** (not `{}`), so reading `event.parameters.mode` throws `TypeError`.

**Safe pattern:** Register `figma.on('run', ...)` synchronously at module top level (before any async setup), perform async work inside the callback, and always default `const params = event.parameters || {}`:

```js
figma.on('run', async ({ command, parameters }) => {
  try {
    const params = parameters || {};
    // async initialization goes here
  } catch (err) {
    figma.notify(String(err), { error: true });
  }
});
```

---

### `setRelaunchData()` silently accepts undeclared commands and `""` keys, and copies on `node.clone()`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/lifecycle-and-commands/code.js#L118`](../probes/lifecycle-and-commands/code.js#L118) (`relaunchData`)
- **APIs:** `BaseNodeMixin.setRelaunchData`, `RectangleNode.clone`

**What happens:** `node.setRelaunchData({ 'undeclared-cmd': 'Not in manifest' })` and even `node.setRelaunchData({ '': 'Empty key' })` succeed without throwing and read back verbatim — Figma does **not** validate command keys against `manifest.json`'s `relaunchButtons`, so a typo silently stores dead relaunch data. Empty string descriptions (`{ 'relaunch-test': '' }`) are valid, while non-string descriptions throw `in setRelaunchData: Property "relaunchData" failed validation: Expected string, received number at .<command>`. Like `pluginData`, `node.clone()` copies `relaunchData` verbatim onto the clone (`clonedReadBack` matches the original), and passing `{}` clears all keys (`keysAfterClear: []`).

**Safe pattern:** Share command-name constants between your code and `manifest.json`'s `relaunchButtons`, always pass string descriptions, and call `clone.setRelaunchData({})` if cloned nodes should not inherit relaunch data.

---

### `figma.notify()` rejects non-strings and negative timeouts, but accepts `""` and `timeout: Infinity`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/lifecycle-and-commands/code.js#L64`](../probes/lifecycle-and-commands/code.js#L64) (`notifyApi`)
- **APIs:** `figma.notify`, `NotificationOptions.timeout`, `NotificationHandler.cancel`

**What happens:** `figma.notify(message, options)` returns a handle with `.cancel()` (`typeof handle.cancel === 'function'`), accepts an empty string `""` and `{ timeout: Infinity }` without throwing, and rejects non-string messages (`in notify: Property "notify message" failed validation: Expected string, received number`) as well as negative timeouts (`in notify: Property "notify options" failed validation: Too small: expected number to be >=0 at .timeout`).

**Safe pattern:** Coerce dynamic values with `String(msg)` before calling `figma.notify()`, keep the returned handle when using long or `Infinity` timeouts so you can call `handle.cancel()` in `finally`, and guard non-negative timeout durations.

---

### QuickJS exposes no `onunhandledrejection` / `addEventListener` global — wrap every async entrypoint in `try/catch`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` (QuickJS)
- **Probe:** [`probes/lifecycle-and-commands/code.js#L192`](../probes/lifecycle-and-commands/code.js#L192) (`parametersAndErrors`)
- **APIs:** `figma.on`, `figma.ui.onmessage`

**What happens:** In `code.js`, both `globalThis.onunhandledrejection` and `globalThis.addEventListener` are **`undefined`**, so standard browser/Node global rejection hooks are absent (`figma.parameters` is exposed as an object with `on`/`once`/`off`, and thrown Figma API errors are standard `Error` instances with `name === 'Error'` and non-empty `.stack`).

**Safe pattern:** Attach `.catch(...)` to top-level async calls and wrap every `figma.on(...)` / `figma.ui.onmessage` async handler in `try/catch` (surfacing failures via `figma.notify(..., { error: true })` or `figma.ui.postMessage(...)` and calling `figma.closePlugin()` when appropriate in UI-less plugins).

---

### `figma.closePlugin()` does not halt execution immediately — always `return` after it

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/lifecycle-and-commands/code.js#L220`](../probes/lifecycle-and-commands/code.js#L220) (`closePluginContinuation`)
- **APIs:** `figma.closePlugin`, `figma.on`

**What happens:** Calling `figma.closePlugin()` schedules teardown rather than aborting the current stack like `process.exit()`. In order:
1. The rest of the synchronous code runs, and a Plugin API read still worked (`figma.currentPage.name` returned a string).
2. Pending microtasks (`.then` callbacks) run.
3. `figma.on('close', ...)` fires. A `setTimeout(…, 0)` scheduled after `closePlugin()` hadn't run by then; the probe can't tell whether it runs at all.

So a guard clause like `if (!selection.length) figma.closePlugin('Select a node');` without `return` keeps executing at least the rest of the synchronous code, where Plugin API reads still work. Writes after `closePlugin()`, and code after an `await`, weren't tested.

**Safe pattern:** Always pair early `figma.closePlugin(...)` calls with `return`:

```js
if (figma.currentPage.selection.length === 0) {
  figma.closePlugin('Select at least one layer.');
  return;
}
```

The `close-plugin-without-return` lint rule flags `figma.closePlugin()` that is the body of an `if` or `else`, or is in its braces after up to 4 other lines or statements, when more code follows. It doesn't flag the call when `return`, `break`, `continue`, `throw`, another `closePlugin()`, a function or class declaration, `else` or an enclosing `}` comes next. After the closing `}`, a sibling `if`, `case`, `default` or `export` doesn't count either, since a message handler often tests its next message type with a sibling `if`. So it misses a guard clause followed by another `if` or by a declaration, and a `closePlugin()` outside an `if`. At the top level of `code.js`, `return` doesn't compile (TypeScript reports TS1108, and `new vm.Script()` throws `Illegal return statement`), so put the code that follows in an `else` or move it into a function.
