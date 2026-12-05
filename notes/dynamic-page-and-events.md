# Dynamic page & document events

Runtime traps under `documentAccess: "dynamic-page"` (required for modern plugins) and Figma's `documentchange` event stream.

---

### Sync lookup, page, and style APIs throw under `documentAccess: "dynamic-page"`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L23`](../probes/dynamic-page-and-events.js#L23) (`syncGetNodeById`), [`probes/dynamic-page-and-events.js#L31`](../probes/dynamic-page-and-events.js#L31) (`syncMainComponent`), [`probes/dynamic-page-and-events.js#L39`](../probes/dynamic-page-and-events.js#L39) (`syncGetStyleById`), [`probes/dynamic-page-and-events.js#L47`](../probes/dynamic-page-and-events.js#L47) (`syncCurrentPageSetter`), [`probes/dynamic-page-and-events.js#L149`](../probes/dynamic-page-and-events.js#L149) (`syncStyleSetters`)

**What happens:** Calling legacy synchronous methods under `documentAccess: "dynamic-page"` throws immediately at runtime, even though older snippets and AI training data still generate them:
- `figma.getNodeById(id)` → `in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.`
- `instance.mainComponent` → `in get_mainComponent: Cannot call with documentAccess: dynamic-page. Use node.getMainComponentAsync instead.`
- `figma.getStyleById(id)` → `in getStyleById: Cannot call with documentAccess: dynamic-page. Use figma.getStyleByIdAsync instead.`
- `figma.currentPage = page` → `in set_currentPage: Cannot call with documentAccess: dynamic-page. Use figma.setCurrentPageAsync instead.`
- `node.fillStyleId = styleId` (plus `strokeStyleId`, `effectStyleId`, and `textStyleId`) → `in set_fillStyleId: Cannot call with documentAccess: dynamic-page. Use node.setFillStyleIdAsync instead.` The `getLocal*Styles()` getters throw their own message, e.g. `in getLocalPaintStyles: Cannot call with documentAccess: dynamic-page. Use figma.getLocalPaintStylesAsync instead.` (see [styles-and-paints.md](styles-and-paints.md) for the full style list)

**Safe pattern:** Use the `*Async` variants everywhere under `dynamic-page`, and call `await page.loadAsync()` before traversing pages other than `figma.currentPage`.

---

### `figma.skipInvisibleInstanceChildren` defaults to `false`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L55`](../probes/dynamic-page-and-events.js#L55) (`skipInvisibleInstanceChildren`)

**What happens:** `figma.skipInvisibleInstanceChildren` starts as `false`, so `findAll` / `findOne` walks every hidden layer inside component instances across the page — often the biggest source of plugin stalls on large design systems.

**Safe pattern:** Set `figma.skipInvisibleInstanceChildren = true;` before tree scans that only care about visible nodes (reset it afterwards if another code path inspects hidden instance layers).

---

### `figma.on('documentchange')` requires `await figma.loadAllPagesAsync()` first

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L61`](../probes/dynamic-page-and-events.js#L61) (`documentChangeBeforeLoadAllPages`)

**What happens:** Under `documentAccess: "dynamic-page"`, calling `figma.on('documentchange', handler)` before loading all pages throws `in on: Cannot register documentchange handler in incremental mode without calling figma.loadAllPagesAsync first.`.

**Safe pattern:** Call `await figma.loadAllPagesAsync()` before registering `figma.on('documentchange', handler)`:

```js
await figma.loadAllPagesAsync();
figma.on('documentchange', handler);
```

---

### Unbound variable edits fired no `documentchange` event within 1 s (a node edit in the same listener did)

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L84`](../probes/dynamic-page-and-events.js#L84) (`documentChangeOnUnboundVariable`)

**What happens:** Creating a variable collection, creating a variable, and calling `setValueForMode()` on an unbound variable produced **0 `documentchange` events**, both 150 ms and 1 s after the edit. As a positive control, the same handler then saw renaming a node (`root.name = ...`) as 1 `PROPERTY_CHANGE` event with `origin: 'LOCAL'` within 150 ms. So the listener works and reports the plugin's own edits, but the variable edits produced nothing within a second. Figma has no dedicated variable-change event type. Edits made by hand in the Variables panel weren't probed.

**Safe pattern:** Never rely solely on `documentchange` to invalidate variable caches. Invalidate explicitly after your own variable writes, and provide a manual refresh path for edits the user makes by hand in Figma's Variables panel.

---

### Reading properties on a removed node throws (a common trap inside `documentchange`)

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L131`](../probes/dynamic-page-and-events.js#L131) (`detachedNodeRead`)

**What happens:** After a node is removed (`node.removed === true`), reading properties throws with the getter prefix: `node.name` throws `in get_name: The node with id "<id>" does not exist`, and `node.fills` throws `in get_fills: The node with id "<id>" does not exist`. In a `documentchange` batch where a node is edited and deleted before your handler inspects it, expect the same throw when reading `change.node[prop]`.

**Safe pattern:** Check `change.node && !change.node.removed` and wrap property reads inside `documentchange` handlers in `try/catch`.

---

### `documentchange` events can arrive with noticeable async delay

- **Field-observed:** 2026-12 · Figma Desktop · Design, `dynamic-page`

**What happens:** Manual edit `documentchange` notifications are not guaranteed to be instantaneous and can arrive with noticeable async delivery lag in Figma Desktop.

**Safe pattern:** If a plugin or companion tool needs guaranteed-fresh state immediately after an edit, trigger a live read on demand rather than assuming `documentchange` arrived synchronously.
