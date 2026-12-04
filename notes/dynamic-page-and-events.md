# Dynamic page & document events

Runtime traps under `documentAccess: "dynamic-page"` (required for modern plugins) and Figma's `documentchange` event stream.

---

### Sync lookup and page APIs throw under `documentAccess: "dynamic-page"`

- **Verified:** 2026-12-03 · Live probe in Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L23`](../probes/dynamic-page-and-events.js#L23)

**What happens:** Calling legacy synchronous methods under `documentAccess: "dynamic-page"` throws immediately at runtime, even though older snippets and AI training data still generate them:
- `figma.getNodeById(id)` → `Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.`
- `instance.mainComponent` → `Cannot call with documentAccess: dynamic-page. Use node.getMainComponentAsync instead.`
- `figma.getStyleById(id)` → `Cannot call with documentAccess: dynamic-page. Use figma.getStyleByIdAsync instead.`
- `figma.currentPage = page` → `Cannot call with documentAccess: dynamic-page. Use figma.setCurrentPageAsync instead.`

**Safe pattern:** Use the `*Async` variants everywhere under `dynamic-page`, and call `await page.loadAsync()` before traversing pages other than `figma.currentPage`.

---

### `figma.skipInvisibleInstanceChildren` defaults to `false`

- **Verified:** 2026-12-03 · Live probe in Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L55`](../probes/dynamic-page-and-events.js#L55)

**What happens:** `figma.skipInvisibleInstanceChildren` starts as `false`, so `findAll` / `findOne` walks every hidden layer inside component instances across the page — often the biggest source of plugin stalls on large design systems.

**Safe pattern:** Set `figma.skipInvisibleInstanceChildren = true;` before tree scans that only care about visible nodes (reset it afterwards if another code path inspects hidden instance layers).

---

### `figma.on('documentchange')` requires `await figma.loadAllPagesAsync()` first

- **Verified:** Observed in Toko Relay plugin (`code.js`) · `documentAccess: "dynamic-page"`
- **Probe:** [`probes/dynamic-page-and-events.js#L61`](../probes/dynamic-page-and-events.js#L61)

**What happens:** Under `documentAccess: "dynamic-page"`, Figma requires all pages to be loaded before subscribing to document-wide `documentchange` events.

**Safe pattern:** Call `await figma.loadAllPagesAsync()` before registering `figma.on('documentchange', handler)`:

```js
await figma.loadAllPagesAsync();
figma.on('documentchange', handler);
```

---

### `documentchange` does not fire for unbound variable edits

- **Verified:** 2026-12-03 · Live probe in Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L61`](../probes/dynamic-page-and-events.js#L61)

**What happens:** Creating a variable collection, creating a variable, and calling `setValueForMode()` on an unbound variable produces **0 `documentchange` events**. Figma has no dedicated variable-change event type.

**Safe pattern:** Never rely solely on `documentchange` to invalidate variable caches. Invalidate explicitly after your own variable writes, and provide a manual refresh path for edits the user makes by hand in Figma's Variables panel.

---

### Reading properties on a removed node throws inside `documentchange`

- **Verified:** 2026-12-03 · Live probe in Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L87`](../probes/dynamic-page-and-events.js#L87)

**What happens:** After a node is removed (`node.removed === true`), reading properties such as `node.name` or `node.fills` throws `The node with id "<id>" does not exist`. In a `documentchange` batch where a node is edited and deleted before your handler inspects it, reading `change.node[prop]` throws.

**Safe pattern:** Check `change.node && !change.node.removed` and wrap property reads inside `documentchange` handlers in `try/catch`.

---

### `documentchange` events can arrive late

- **Verified:** Observed in Figma Desktop · Design, `dynamic-page`

**What happens:** Manual edit `documentchange` notifications can arrive up to ~1 minute after the edit in Figma Desktop.

**Safe pattern:** If a plugin or companion tool needs guaranteed-fresh state immediately after an edit, trigger a live read on demand rather than assuming `documentchange` arrived instantaneously.
