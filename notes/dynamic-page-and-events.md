# Dynamic page & document events

Runtime traps introduced by `documentAccess: "dynamic-page"` (required for modern plugins) and Figma's `documentchange` event stream.

---

### Sync lookup and page APIs throw under `documentAccess: "dynamic-page"`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L23`](../probes/dynamic-page-and-events.js#L23)

**What happens:** Calling legacy synchronous methods under `documentAccess: "dynamic-page"` throws immediately at runtime, even though older snippets and AI training data still generate them:
- `figma.getNodeById(id)` → `Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.`
- `instance.mainComponent` → `Cannot call with documentAccess: dynamic-page. Use node.getMainComponentAsync instead.`
- `figma.getStyleById(id)` → `Cannot call with documentAccess: dynamic-page. Use figma.getStyleByIdAsync instead.`
- `figma.currentPage = page` → `Cannot call with documentAccess: dynamic-page. Use figma.setCurrentPageAsync instead.`

Traversing an unloaded page (such as `otherPage.findAll(...)`) also throws unless `await otherPage.loadAsync()` has been called first.

**Safe pattern:** Use the `*Async` variants everywhere under `dynamic-page`, and call `await page.loadAsync()` before reading children of any page other than `figma.currentPage`.

---

### `figma.skipInvisibleInstanceChildren` defaults to `false`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L56`](../probes/dynamic-page-and-events.js#L56)

**What happens:** `figma.skipInvisibleInstanceChildren` starts as `false`, so `findAll` / `findOne` walks every hidden layer inside component instances across the page — often the single biggest source of plugin freezes on large design systems.

**Safe pattern:** Set `figma.skipInvisibleInstanceChildren = true;` before tree scans that only care about visible nodes (reset it afterwards if another code path inspects hidden instance layers).

---

### `figma.on('documentchange')` requires `await figma.loadAllPagesAsync()` first

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L62`](../probes/dynamic-page-and-events.js#L62)

**What happens:** Under `documentAccess: "dynamic-page"`, registering a `documentchange` listener before all pages are loaded fails. Figma requires the document to be fully loaded before subscribing to document-wide change events.

**Safe pattern:** Always `await figma.loadAllPagesAsync()` before calling `figma.on('documentchange', handler)`:

```js
await figma.loadAllPagesAsync();
figma.on('documentchange', handler);
```

---

### `documentchange` has no variable-change event type

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L62`](../probes/dynamic-page-and-events.js#L62)

**What happens:** Creating a variable collection, creating a variable, and calling `setValueForMode()` on an unbound variable produces **0 `documentchange` events**. Figma has no dedicated variable-change event; variable edits only surface indirectly as node `PROPERTY_CHANGE` events when a bound node updates.

**Safe pattern:** Never rely solely on `documentchange` to invalidate variable caches. Invalidate explicitly after your own variable writes, and offer a manual refresh path for edits the user makes by hand in Figma's Variables panel.

---

### Reading properties on a removed node throws inside `documentchange`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L85`](../probes/dynamic-page-and-events.js#L85)

**What happens:** After a node is removed (`node.removed === true`), reading properties such as `node.name` or `node.fills` throws `The node with id "<id>" does not exist`. In a `documentchange` batch where a node is edited and deleted in the same tick, `change.node` can already be detached when your handler inspects it.

**Safe pattern:** Check `change.node && !change.node.removed` and wrap property reads inside `documentchange` handlers in `try/catch`.

---

### `documentchange` events lag when Figma Desktop is in the background

- **Verified:** 2026-12-03 · Figma Desktop · Design, `dynamic-page`

**What happens:** When Figma Desktop is unfocused or minimized, `documentchange` delivery can be delayed by up to ~1 minute before reaching your plugin handler.

**Safe pattern:** If your plugin or companion tool needs immediate post-edit consistency, trigger a live read on demand rather than assuming `documentchange` arrived synchronously.
