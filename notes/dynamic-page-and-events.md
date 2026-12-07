# Dynamic page & document events

Runtime traps under `documentAccess: "dynamic-page"` (required for modern plugins) and Figma's `documentchange` event stream.

---

### Sync lookup, page, and style APIs throw under `documentAccess: "dynamic-page"`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L25`](../probes/dynamic-page-and-events.js#L25) (`syncGetNodeById`), [`probes/dynamic-page-and-events.js#L33`](../probes/dynamic-page-and-events.js#L33) (`syncMainComponent`), [`probes/dynamic-page-and-events.js#L41`](../probes/dynamic-page-and-events.js#L41) (`syncGetStyleById`), [`probes/dynamic-page-and-events.js#L49`](../probes/dynamic-page-and-events.js#L49) (`syncCurrentPageSetter`), [`probes/dynamic-page-and-events.js#L151`](../probes/dynamic-page-and-events.js#L151) (`syncStyleSetters`)

**What happens:** Calling legacy synchronous methods under `documentAccess: "dynamic-page"` throws immediately at runtime, even though older snippets and AI training data still generate them:
- `figma.getNodeById(id)` → `in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.`
- `instance.mainComponent` → `in get_mainComponent: Cannot call with documentAccess: dynamic-page. Use node.getMainComponentAsync instead.`
- `figma.getStyleById(id)` → `in getStyleById: Cannot call with documentAccess: dynamic-page. Use figma.getStyleByIdAsync instead.`
- `figma.currentPage = page` → `in set_currentPage: Cannot call with documentAccess: dynamic-page. Use figma.setCurrentPageAsync instead.`
- `node.fillStyleId = styleId` (plus `strokeStyleId`, `effectStyleId`, and `textStyleId`) → `in set_fillStyleId: Cannot call with documentAccess: dynamic-page. Use node.setFillStyleIdAsync instead.` The `getLocal*Styles()` getters throw their own message, e.g. `in getLocalPaintStyles: Cannot call with documentAccess: dynamic-page. Use figma.getLocalPaintStylesAsync instead.` (see [styles-and-paints.md](styles-and-paints.md) for the full style list)

**Safe pattern:** Use the `*Async` variants everywhere under `dynamic-page`, and call `await page.loadAsync()` before traversing pages other than `figma.currentPage`.

---

### `figma.getNodeByIdAsync()` returns `null` for missing, malformed and other-file ids and deleted frames, but not for deleted components

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/get-node-by-id-async-timing.js#L107`](../probes/get-node-by-id-async-timing.js#L107) (`lookupsFront`, `lookupsBackgroundTab`), [`probes/get-node-by-id-async-timing.js#L119`](../probes/get-node-by-id-async-timing.js#L119) (`lookupsAfterIdle`)

**What happens:** `await figma.getNodeByIdAsync(id)` returned `null`, without throwing, for an id that was never in the file (`98765:4321`), a frame deleted earlier in the run (a deleted component still resolves; see below), a malformed id (`'not-an-id'`), and the id of a node in another open file. It did so with the file in front and after the file sat untouched for 12 hours. In a background tab (where a 100 ms timer took 1,000 ms) the outcomes were the same, but most of those ids had already been looked up 16 s earlier in the same run; only the just-deleted node's id was new there (`null`, 108 ms). Each lookup took at most 660 ms; looking up a missing id again took 0–1 ms. A node on a page created in an earlier session (the file had been closed and reopened) resolved in about 100 ms without `page.loadAsync()` first; the probe didn't confirm that the page was unloaded.

**Field-observed, not reproduced by the probe:** in another plugin's session (`dynamic-page`, Figma Desktop), lookups of missing ids sometimes waited about 10 s and then threw `Unable to establish connection to Figma after 10 seconds. Please check your internet connection.`, although the connection was fine. The same lookups returned `null` quickly 30 minutes later.

**Safe pattern:** Handle both outcomes: check for `null`, and wrap the lookup in `try/catch`, since a missing id has been seen to throw instead. If you add a time limit, treat a timeout like that error: the lookup failed, which doesn't mean the node is gone. Don't read the error as a network problem.

---

### `figma.skipInvisibleInstanceChildren` defaults to `false`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L57`](../probes/dynamic-page-and-events.js#L57) (`skipInvisibleInstanceChildren`)

**What happens:** `figma.skipInvisibleInstanceChildren` starts as `false`, so `findAll` / `findOne` walks every hidden layer inside component instances across the page — often the biggest source of plugin stalls on large design systems.

**Safe pattern:** Set `figma.skipInvisibleInstanceChildren = true;` before tree scans that only care about visible nodes (reset it afterwards if another code path inspects hidden instance layers).

---

### `figma.on('documentchange')` requires `await figma.loadAllPagesAsync()` first

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L63`](../probes/dynamic-page-and-events.js#L63) (`documentChangeBeforeLoadAllPages`)

**What happens:** Under `documentAccess: "dynamic-page"`, calling `figma.on('documentchange', handler)` before loading all pages throws `in on: Cannot register documentchange handler in incremental mode without calling figma.loadAllPagesAsync first.`.

**Safe pattern:** Call `await figma.loadAllPagesAsync()` before registering `figma.on('documentchange', handler)`:

```js
await figma.loadAllPagesAsync();
figma.on('documentchange', handler);
```

---

### Unbound variable edits fired no `documentchange` event within 1 s (a node edit in the same listener did)

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L86`](../probes/dynamic-page-and-events.js#L86) (`documentChangeOnUnboundVariable`)

**What happens:** Creating a variable collection, creating a variable, and calling `setValueForMode()` on an unbound variable produced **0 `documentchange` events**, both 150 ms and 1 s after the edit. As a positive control, the same handler then saw renaming a node (`root.name = ...`) as 1 `PROPERTY_CHANGE` event with `origin: 'LOCAL'` within 150 ms. So the listener works and reports the plugin's own edits, but the variable edits produced nothing within a second. Figma has no dedicated variable-change event type. Edits made by hand in the Variables panel weren't probed.

**Safe pattern:** Never rely solely on `documentchange` to invalidate variable caches. Invalidate explicitly after your own variable writes, and provide a manual refresh path for edits the user makes by hand in Figma's Variables panel.

---

### Reading properties on a removed node throws (a common trap inside `documentchange`)

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L133`](../probes/dynamic-page-and-events.js#L133) (`detachedNodeRead`)

**What happens:** After a node is removed (`node.removed === true`), reading properties throws with the getter prefix: `node.name` throws `in get_name: The node with id "<id>" does not exist`, and `node.fills` throws `in get_fills: The node with id "<id>" does not exist`. In a `documentchange` batch where a node is edited and deleted before your handler inspects it, expect the same throw when reading `change.node[prop]`.

**Safe pattern:** Check `change.node && !change.node.removed` and wrap property reads inside `documentchange` handlers in `try/catch`.

---

### `documentchange` reports annotation writes as `annotations` and both description fields as `description`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L172`](../probes/dynamic-page-and-events.js#L172) (`documentChangeMetadataProperties`)

**What happens:** Setting `node.annotations` fires one `PROPERTY_CHANGE` with `properties: ['annotations']`, whether the annotation uses `label` or `labelMarkdown`, and also when the list is cleared to `[]`. On a component, setting `description` and setting `descriptionMarkdown` each fire one `PROPERTY_CHANGE` with `properties: ['description']`; `descriptionMarkdown` wasn't reported. `@figma/plugin-typings` 1.143.0's `NodeChangeProperty` lists `'description'` but not `'annotations'`, so TypeScript rejects comparing a property with `'annotations'` even though Figma sends it. Only the plugin's own writes were probed, not annotations added by hand.

**Safe pattern:** Match `'annotations'` for annotation edits (widen the type to `string` if the typings reject it), and treat `'description'` as covering both fields: re-read `description` and `descriptionMarkdown` when it appears.

---

### `documentchange` merges same-turn renames, and fires even when the name ends unchanged

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L224`](../probes/dynamic-page-and-events.js#L224) (`documentChangeCoalescing`), [`probes/dynamic-page-and-events.js#L260`](../probes/dynamic-page-and-events.js#L260) (`documentChangeHandRename`)

**What happens:**
- Two renames of one node in the same synchronous turn arrive as **one** `PROPERTY_CHANGE` (`properties: ['name']`). Two renames 300 ms apart arrive as two.
- Renaming a node and renaming it back in the same turn still fires one `PROPERTY_CHANGE`, although the name ends where it started.
- A rename made by hand in the Layers panel arrived with `origin: 'LOCAL'` and `properties: ['name']`, 61 ms after the plugin could first read the new name (checking about every 10 ms). An earlier field observation said events for edits made by hand can lag noticeably; this single run on a small file didn't show that.

**Safe pattern:** Read an event as "these properties may have changed": re-read the current value and compare it with your cached copy before acting, and don't count events to count edits. When you need fresh state right after an edit, read it on demand instead of waiting for the event.

---

### A deleted component still resolves by id, with `parent: null` and `removed: false`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/deleted-component-lookup.js#L154`](../probes/deleted-component-lookup.js#L154) (`sameRunLookups`, `nextRunLookups`)

**What happens:**
- **Plain frame (the control):** after `frame.remove()`, `frame.removed` was `true` and `figma.getNodeByIdAsync(frame.id)` returned `null`.
- **Component deleted with `remove()`** (with no instances, with an instance on the same page, and with one on another page):
  - `getNodeByIdAsync()` still returned the component, with its name readable and `parent: null`.
  - `removed` read `false`, both on the object `remove()` was called on and on the looked-up node.
  - The result was the same in a fresh run 41 s later.
- **Instances of that component:** `instance.getMainComponentAsync()` returned the same parentless component.
- **Component deleted by hand** in the canvas, with an instance beside it: the same. The component kept `removed: false` and got `parent: null`, and the instance's `getMainComponentAsync()` returned it. In the fresh run, the lookup still returned the component, but the probe didn't find the instance, so `getMainComponentAsync()` was only checked in the first run.
- **Not tested:** how long a deleted component keeps resolving, and whether it still does after the file is closed and reopened.

**Safe pattern:** To check that a component is still in the document, walk its parent chain up to the document. A non-null lookup, `removed === false` and a non-null `getMainComponentAsync()` don't show that it is. Check `removed` first, because reading properties of any other removed node throws (see above).

```js
function isInDocument(node) {
  if (!node || node.removed) return false;
  let p = node;
  while (p && p.type !== 'DOCUMENT') p = p.parent;
  return p !== null;
}
```
