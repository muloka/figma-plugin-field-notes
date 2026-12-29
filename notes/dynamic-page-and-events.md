# Dynamic page & document events

Runtime traps under `documentAccess: "dynamic-page"` (required for modern plugins) and Figma's `documentchange` event stream.

---

### Sync lookup, page, and style APIs throw under `documentAccess: "dynamic-page"`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L25`](../probes/dynamic-page-and-events.js#L25) (`syncGetNodeById`), [`probes/dynamic-page-and-events.js#L33`](../probes/dynamic-page-and-events.js#L33) (`syncMainComponent`), [`probes/dynamic-page-and-events.js#L41`](../probes/dynamic-page-and-events.js#L41) (`syncGetStyleById`), [`probes/dynamic-page-and-events.js#L49`](../probes/dynamic-page-and-events.js#L49) (`syncCurrentPageSetter`), [`probes/dynamic-page-and-events.js#L151`](../probes/dynamic-page-and-events.js#L151) (`syncStyleSetters`)
- **APIs:** `figma.getNodeById`, `InstanceNode.mainComponent`, `figma.getStyleById`, `figma.currentPage`, `MinimalFillsMixin.fillStyleId`, `MinimalStrokesMixin.strokeStyleId`, `BlendMixin.effectStyleId`, `TextNode.textStyleId`, `figma.getLocalPaintStyles`, `figma.getNodeByIdAsync`, `InstanceNode.getMainComponentAsync`, `figma.getStyleByIdAsync`, `figma.setCurrentPageAsync`, `MinimalFillsMixin.setFillStyleIdAsync`, `MinimalStrokesMixin.setStrokeStyleIdAsync`, `BlendMixin.setEffectStyleIdAsync`, `TextNode.setTextStyleIdAsync`, `figma.getLocalPaintStylesAsync`, `PageNode.loadAsync`

**What happens:** Calling legacy synchronous methods under `documentAccess: "dynamic-page"` throws immediately at runtime, even though older snippets and AI training data still generate them:
- `figma.getNodeById(id)` → `in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.`
- `instance.mainComponent` → `in get_mainComponent: Cannot call with documentAccess: dynamic-page. Use node.getMainComponentAsync instead.`
- `figma.getStyleById(id)` → `in getStyleById: Cannot call with documentAccess: dynamic-page. Use figma.getStyleByIdAsync instead.`
- `figma.currentPage = page` → `in set_currentPage: Cannot call with documentAccess: dynamic-page. Use figma.setCurrentPageAsync instead.`
- `node.fillStyleId = styleId` (plus `strokeStyleId`, `effectStyleId`, and `textStyleId`) → `in set_fillStyleId: Cannot call with documentAccess: dynamic-page. Use node.setFillStyleIdAsync instead.` The `getLocal*Styles()` getters throw their own message, e.g. `in getLocalPaintStyles: Cannot call with documentAccess: dynamic-page. Use figma.getLocalPaintStylesAsync instead.` (see [styles-and-paints.md](styles-and-paints.md) for the full style list)

**Safe pattern:** Use the `*Async` variants everywhere under `dynamic-page`, and call `await page.loadAsync()` before traversing pages other than `figma.currentPage`: reading `children` on a page the plugin hasn't loaded throws (see [the next entry](#reading-children-on-a-page-the-plugin-hasnt-loaded-throws-under-documentaccess-dynamic-page-and-a-walk-from-figmarootchildren-stops-partway)).

In a `dynamic-page` plugin, the `sync-style-id-assign` lint rule flags a style id write such as `node.fillStyleId = id`. It skips the write when the name before the dot was declared as an object literal on the same line or up to 200 lines above, with or without a TypeScript type, as in `const out = {}` or `const out: Record<string, string> = {}` before `out.textStyleId = node.textStyleId`. A write to a plain object never reaches Figma, so it can't throw. The rule reads the code in order, not by scope. So it misses a real node held in a name that was declared as an object literal within those 200 lines. It still flags a plain object that came in as a function parameter or from `Object.create()`, and one whose type annotation contains `=` (such as `() => void`) or runs over several lines.

---

### Reading `children` on a page the plugin hasn't loaded throws under `documentAccess: "dynamic-page"`, and a walk from `figma.root.children` stops partway

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page` and with no `documentAccess`
- **Probe:** [`probes/unloaded-page-children.js#L288`](../probes/unloaded-page-children.js#L288) (`currentPageControl`), [`probes/unloaded-page-children.js#L297`](../probes/unloaded-page-children.js#L297) (`unloadedRead`), [`probes/unloaded-page-children.js#L331`](../probes/unloaded-page-children.js#L331) (`pageNodeData`), [`probes/unloaded-page-children.js#L349`](../probes/unloaded-page-children.js#L349) (`writeById`, `readById`), [`probes/unloaded-page-children.js#L388`](../probes/unloaded-page-children.js#L388) (`loadEvidence`), [`probes/unloaded-page-children.js#L417`](../probes/unloaded-page-children.js#L417) (`afterLoadAll`), [`probes/unloaded-page-children.js#L501`](../probes/unloaded-page-children.js#L501) (`exampleWalk`, `writesAfterReopen`), [`probes/unloaded-page-children.js#L583`](../probes/unloaded-page-children.js#L583) (`noDocumentAccess`)
- **APIs:** `PageNode.children`, `PageNode.getSharedPluginDataKeys`, `PageNode.getSharedPluginData`, `PageNode.setSharedPluginData`, `figma.getNodeByIdAsync`, `figma.loadAllPagesAsync`, `PageNode.loadAsync`

**What happens:** Under `"documentAccess": "dynamic-page"`, reading `children` on a page the plugin hadn't loaded threw. It didn't return `[]` or some of the children. The probe built seven pages, reopened the file on the first one, and read two of the others before loading them. A page of 3 frames and a page of 30 frames (3,330 nodes) threw the same error:

```text
in get_children: Cannot access property `children` on a page that has not been explicitly loaded. Remember to call `await page.loadAsync()` or `await figma.loadAllPagesAsync()' first.
```

The current page read in full without loading. After `await page.loadAsync()`, each page read in full, every frame and every node under them, and so did every page after `await figma.loadAllPagesAsync()`. No API says whether a page is loaded. Here the first `loadAsync()` after the reopen took 94 ms on the small page and 149 ms and 154 ms on the two large ones, and a second call took 0–1 ms, so the pages really were unloaded.

Other calls worked on a page the plugin hadn't loaded:
- On the page node itself, `getSharedPluginDataKeys()`, `getSharedPluginData()` and `setSharedPluginData()` worked, and the write was still there after loading and after the file was reopened. They didn't load the page: its `children` still threw afterwards.
- `figma.getNodeByIdAsync()` with the id of a frame on the page returned the frame. Reading and writing the frame's shared plugin data worked, and the write was kept. Afterwards the page's `children` read in full with no `loadAsync()` call, so the lookup, or the plugin-data calls on the frame after it, loaded the page. The probe can't tell which.

This walk, with no load call before it, starts at `figma.root.children` and rewrites a shared plugin data value on every node that has it:

```js
let remapped = 0;
async function walkNodes(nodes) {
  for (const node of nodes) {
    for (const key of node.getSharedPluginDataKeys("tokens")) {
      if (node.getSharedPluginData("tokens", key) === "color.old") {
        node.setSharedPluginData("tokens", key, "color.new");
        remapped++;
      }
    }
    if ("children" in node) await walkNodes(node.children);
  }
}
await walkNodes(figma.root.children);
return { remapped };
```

The current page came first. The walk rewrote all 7 values on it, then the one on the next page's own node, and then threw the error above when it read that page's `children`. It had rewritten 8 of the 97 values, those writes stayed, and `return { remapped }` never ran.

With no `documentAccess` in the manifest, every page read in full from the start, every call above worked, and the same walk rewrote all 97 values.

**Not tested:** pages the user opened earlier in the session; `findAll()` and `findAllWithCriteria()` on a page the plugin hasn't loaded; instances; FigJam and Slides.

In a `dynamic-page` plugin, the `dynamic-page-unloaded-walk` lint rule flags `figma.root.children` passed to a function, as in `walkNodes(figma.root.children)`. It also flags a `for…of` over `figma.root.children`, or a callback given to its `forEach()`, `map()`, `flatMap()`, `filter()`, `some()`, `every()`, `find()` or `findIndex()`, that reads the page's `children` or calls one of its `find*()` methods without first awaiting its `loadAsync()`. Figma's typings say each of those `find*()` methods also needs the page loaded. The rule skips a project that calls `figma.loadAllPagesAsync()` anywhere.

It reads the code in order, not by scope. It looks for the read within 800 characters of the loop, and stops at an awaited `loadAsync()` on the page, a new `const`, `let` or `var` of the same name, or a function parameter of that name. So pages loaded before the loop don't count, even all of them with `Promise.all()`, and a `loadAsync()` in just one branch of the loop does. It can't see inside a function given the pages, so it flags any such call except built-ins such as `new Set()`, even one that only reads page names or loads each page itself. It misses a page passed to another function, as in `walkNodes([page])`, pages stored in a variable first, copies such as `[...figma.root.children]`, index loops, and method calls such as `this.walk(figma.root.children)`. A loop that calls `figma.setCurrentPageAsync(page)` before reading `page.children` is still flagged.

**Safe pattern:** Load a page before reading its `children`, unless it's the current page. Load every page once:

```js
await figma.loadAllPagesAsync();
await walkNodes(figma.root.children);
```

or load each page as the walk reaches it:

```js
for (const page of figma.root.children) {
  await page.loadAsync();
  await walkNodes([page]);
}
```

---

### Passing an id instead of the variable or collection throws under `documentAccess: "dynamic-page"`

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page` and with no `documentAccess`
- **Probe:** [`probes/string-id-forms.js#L240`](../probes/string-id-forms.js#L240) (`stringFormsDynamicPage`, `stringFormsNoDocumentAccess`)
- **APIs:** `figma.variables.createVariable`, `SceneNodeMixin.setBoundVariable`, `ExplicitVariableModesMixin.setExplicitVariableModeForCollection`, `ExplicitVariableModesMixin.clearExplicitVariableModeForCollection`, `TextStyle.setBoundVariable`, `figma.variables.getVariableCollectionByIdAsync`, `figma.variables.getVariableByIdAsync`

**What happens:** Four variable methods have an older form that takes an id instead of the object, which `@figma/plugin-typings` keeps as a deprecated overload. Under `"documentAccess": "dynamic-page"`, each one threw synchronously at the call and changed nothing:
- `figma.variables.createVariable(name, collection.id, type)` → `in createVariable: Cannot call createVariable with a collection id in incremental mode. Please pass the collection node instead.` No variable was created.
- `node.setBoundVariable(field, variable.id)` → `in setBoundVariable: Cannot call setBoundVariable with a variable id. Please pass a variable object instead.` This message doesn't mention the manifest, but without `documentAccess` the same call worked.
- `node.setExplicitVariableModeForCollection(collection.id, modeId)` → `in setExplicitVariableModeForCollection: Cannot call setExplicitVariableModeForCollection with a collection id in incremental mode. Please pass the collection node instead.`
- `node.clearExplicitVariableModeForCollection(collection.id)` → `in clearExplicitVariableModeForCollection: Cannot call clearExplicitVariableModeForCollection with a collection id in incremental mode. Please pass the collection node instead.`

"Incremental mode" is the errors' name for `dynamic-page`. An id that matched nothing threw the same message, so the check is on the argument being a string, before any lookup. An id stored in a local variable first threw the same as `collection.id` written in the call. The object forms worked, and so did `setBoundVariable(field, null)`, which removed the binding.

Without `documentAccess` in the manifest, each id form had the same effect as its object form: the variable was created in the collection, the field was bound, and the mode was set or cleared. Nothing was written to the plugin's own console. There, an id that matched nothing threw a lookup error instead:
- `in createVariable: variable collection not found`;
- `in setBoundVariable: could not find variable with given id`;
- `in setExplicitVariableModeForCollection: Could not find variable collection with variableCollectionId: 'VariableCollectionId:0:0'`, and the same wording for `clearExplicitVariableModeForCollection`.

`TextStyle.setBoundVariable(field, variable.id)`, which has no id overload in the typings, threw `in setBoundVariable: Expected node, got string` with and without `documentAccess`, and bound nothing.

**Not tested:** node types other than frames, and styles other than a text style; library variables and collections; FigJam and Slides; warnings Figma might print to the developer console outside the plugin's own `console`.

In a `dynamic-page` plugin, the `variable-method-string-id` lint rule flags these four calls when the id is written out (`'VariableID:…'`, `'VariableCollectionId:…'`) or is a property ending in `.id`, such as `collection.id` or `collections[0].id`. It misses an id stored in a plain variable, such as `collectionId`, which throws too, and a call whose earlier argument is itself a call, such as `createVariable(getName(), collection.id, 'FLOAT')`. Without `dynamic-page` it flags nothing, though `TextStyle.setBoundVariable()` with an id throws there as well.

**Safe pattern:** Pass the object. When you only have an id, look the object up first, and check for `null`:

```js
const collection = await figma.variables.getVariableCollectionByIdAsync(collectionId);
const variable = await figma.variables.getVariableByIdAsync(variableId);
if (collection && variable) {
  figma.variables.createVariable('spacing', collection, 'FLOAT');
  node.setBoundVariable('width', variable);
  node.setExplicitVariableModeForCollection(collection, modeId);
}
```

---

### `figma.getNodeByIdAsync()` returns `null` for missing, malformed and other-file ids and deleted frames, but not for deleted components

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/get-node-by-id-async-timing.js#L107`](../probes/get-node-by-id-async-timing.js#L107) (`lookupsFront`, `lookupsBackgroundTab`), [`probes/get-node-by-id-async-timing.js#L119`](../probes/get-node-by-id-async-timing.js#L119) (`lookupsAfterIdle`)
- **APIs:** `figma.getNodeByIdAsync`

**What happens:** `await figma.getNodeByIdAsync(id)` returned `null`, without throwing, for an id that was never in the file (`98765:4321`), a frame deleted earlier in the run (a deleted component still resolves; see below), a malformed id (`'not-an-id'`), and the id of a node in another open file, which no node had here. That isn't a check for which file an id came from: two new files give [the same ids to different nodes](variables-and-tokens.md#an-id-is-unique-only-within-its-file-so-an-id-saved-in-one-file-can-find-something-else-in-another), and then the lookup finds this file's own node. It returned `null` with the file in front and after the file sat untouched for 12 hours. In a background tab (where a 100 ms timer took 1,000 ms) the outcomes were the same, but most of those ids had already been looked up 16 s earlier in the same run; only the just-deleted node's id was new there (`null`, 108 ms). Each lookup took at most 660 ms; looking up a missing id again took 0–1 ms. A node on a page created in an earlier session (the file had been closed and reopened) resolved in about 100 ms without `page.loadAsync()` first; the probe didn't confirm that the page was unloaded.

**Field-observed, not reproduced by the probe:** in another plugin's session (`dynamic-page`, Figma Desktop), lookups of missing ids sometimes waited about 10 s and then threw `Unable to establish connection to Figma after 10 seconds. Please check your internet connection.`, although the connection was fine. The same lookups returned `null` quickly 30 minutes later.

**Safe pattern:** Handle both outcomes: check for `null`, and wrap the lookup in `try/catch`, since a missing id has been seen to throw instead. If you add a time limit, treat a timeout like that error: the lookup failed, which doesn't mean the node is gone. Don't read the error as a network problem.

---

### `figma.skipInvisibleInstanceChildren` defaults to `false`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L57`](../probes/dynamic-page-and-events.js#L57) (`skipInvisibleInstanceChildren`)
- **APIs:** `figma.skipInvisibleInstanceChildren`, `ChildrenMixin.findAll`, `ChildrenMixin.findOne`

**What happens:** `figma.skipInvisibleInstanceChildren` starts as `false`, so `findAll` / `findOne` walks every hidden layer inside component instances across the page — often the biggest source of plugin stalls on large design systems.

**Safe pattern:** Set `figma.skipInvisibleInstanceChildren = true;` before tree scans that only care about visible nodes (reset it afterwards if another code path inspects hidden instance layers).

---

### `figma.on('documentchange')` requires `await figma.loadAllPagesAsync()` first

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L63`](../probes/dynamic-page-and-events.js#L63) (`documentChangeBeforeLoadAllPages`)
- **APIs:** `figma.on`, `figma.loadAllPagesAsync`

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
- **APIs:** `figma.on`, `DocumentChangeEvent`, `figma.variables.createVariableCollection`, `figma.variables.createVariable`, `Variable.setValueForMode`

**What happens:** Creating a variable collection, creating a variable, and calling `setValueForMode()` on an unbound variable produced **0 `documentchange` events**, both 150 ms and 1 s after the edit. As a positive control, the same handler then saw renaming a node (`root.name = ...`) as 1 `PROPERTY_CHANGE` event with `origin: 'LOCAL'` within 150 ms. So the listener works and reports the plugin's own edits, but the variable edits produced nothing within a second. Figma has no dedicated variable-change event type. Edits made by hand in the Variables panel weren't probed.

**Safe pattern:** Never rely solely on `documentchange` to invalidate variable caches. Invalidate explicitly after your own variable writes, and provide a manual refresh path for edits the user makes by hand in Figma's Variables panel.

---

### Reading properties on a removed node throws (a common trap inside `documentchange`)

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L133`](../probes/dynamic-page-and-events.js#L133) (`detachedNodeRead`)
- **APIs:** `BaseNodeMixin.removed`, `DocumentChangeEvent`

**What happens:** After a node is removed (`node.removed === true`), reading properties throws with the getter prefix: `node.name` throws `in get_name: The node with id "<id>" does not exist`, and `node.fills` throws `in get_fills: The node with id "<id>" does not exist`. In a `documentchange` batch where a node is edited and deleted before your handler inspects it, expect the same throw when reading `change.node[prop]`.

**Safe pattern:** Check `change.node && !change.node.removed` and wrap property reads inside `documentchange` handlers in `try/catch`.

---

### `documentchange` reports annotation writes as `annotations` and both description fields as `description`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L172`](../probes/dynamic-page-and-events.js#L172) (`documentChangeMetadataProperties`)
- **APIs:** `figma.on`, `DocumentChangeEvent`, `PropertyChange`, `NodeChangeProperty`, `AnnotationsMixin.annotations`, `ComponentNode.description`, `ComponentNode.descriptionMarkdown`

**What happens:** Setting `node.annotations` fires one `PROPERTY_CHANGE` with `properties: ['annotations']`, whether the annotation uses `label` or `labelMarkdown`, and also when the list is cleared to `[]`. On a component, setting `description` and setting `descriptionMarkdown` each fire one `PROPERTY_CHANGE` with `properties: ['description']`; `descriptionMarkdown` wasn't reported. `@figma/plugin-typings` 1.143.0's `NodeChangeProperty` lists `'description'` but not `'annotations'`, so TypeScript rejects comparing a property with `'annotations'` even though Figma sends it. Only the plugin's own writes were probed, not annotations added by hand.

**Safe pattern:** Match `'annotations'` for annotation edits (widen the type to `string` if the typings reject it), and treat `'description'` as covering both fields: re-read `description` and `descriptionMarkdown` when it appears.

---

### `documentchange` merges same-turn renames, and fires even when the name ends unchanged

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/dynamic-page-and-events.js#L224`](../probes/dynamic-page-and-events.js#L224) (`documentChangeCoalescing`), [`probes/dynamic-page-and-events.js#L260`](../probes/dynamic-page-and-events.js#L260) (`documentChangeHandRename`)
- **APIs:** `figma.on`, `DocumentChangeEvent`, `PropertyChange`

**What happens:**
- Two renames of one node in the same synchronous turn arrive as **one** `PROPERTY_CHANGE` (`properties: ['name']`). Two renames 300 ms apart arrive as two.
- Renaming a node and renaming it back in the same turn still fires one `PROPERTY_CHANGE`, although the name ends where it started.
- A rename made by hand in the Layers panel arrived with `origin: 'LOCAL'` and `properties: ['name']`, 61 ms after the plugin could first read the new name (checking about every 10 ms). An earlier field observation said events for edits made by hand can lag noticeably; this single run on a small file didn't show that.

**Safe pattern:** Read an event as "these properties may have changed": re-read the current value and compare it with your cached copy before acting, and don't count events to count edits. When you need fresh state right after an edit, read it on demand instead of waiting for the event.

---

### A deleted component still resolves by id, with `parent: null` and `removed: false`

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/deleted-component-lookup.js#L312`](../probes/deleted-component-lookup.js#L312) (`sameRunLookups`, `nextRunLookups`), [`probes/deleted-component-use.js#L87`](../probes/deleted-component-use.js#L87) (`deletedComponentSet`), [`probes/deleted-component-use.js#L116`](../probes/deleted-component-use.js#L116) (`instanceOfDeletedComponent`), [`probes/deleted-component-use.js#L155`](../probes/deleted-component-use.js#L155) (`appendIntoDeletedComponent`), [`probes/deleted-component-use.js#L191`](../probes/deleted-component-use.js#L191) (`removeOrphanedChild`)
- **APIs:** `figma.getNodeByIdAsync`, `ComponentNode.remove`, `ComponentNode.removed`, `ComponentNode.parent`, `ComponentSetNode.remove`, `ComponentSetNode.removed`, `ComponentSetNode.parent`, `ComponentSetNode.children`, `ComponentNode.createInstance`, `ComponentNode.appendChild`, `InstanceNode.getMainComponentAsync`, `PageNode.appendChild`

**What happens:**
- **Plain frame (the control):** after `frame.remove()`, `frame.removed` was `true` and `figma.getNodeByIdAsync(frame.id)` returned `null`.
- **Component deleted with `remove()`** (with no instances, with an instance on the same page, and with one on another page):
  - `getNodeByIdAsync()` still returned the component, with its name readable and `parent: null`.
  - `removed` read `false`, both on the object `remove()` was called on and on the looked-up node.
  - The result was the same in a fresh run 11 to 41 s later (five runs, on 2026-12-07 and 2026-12-10).
- **Instances of that component:** `instance.getMainComponentAsync()` returned the same parentless component.
- **Component deleted by hand** in the canvas, with an instance beside it: the same. The component kept `removed: false` and got `parent: null`, and the instance's `getMainComponentAsync()` returned it. In the fresh run, the lookup still returned the component. In all four runs on 2026-12-10 the instance was still there, unchanged, and its `getMainComponentAsync()` returned the deleted component; in the 2026-12-07 run the probe didn't find the instance.
- **Component removed along with a frame or section that holds it:** different. It doesn't resolve by id, and its instances elsewhere become plain frames (see the next entry).
- **A second probe checked each case in the same run as its `remove()`.** Three runs gave the same results (two on 2026-12-07, one on 2026-12-10); the second also looked up the other variant, and gave the held-object case below a component of its own.
  - **A component set deleted with `remove()`** still resolved by id, with `parent: null`, and `removed` read `false`, also on the object `remove()` was called on. `set.children` still listed both variants. Both variants resolved by id too, with `removed: false`, and the deleted set as their `parent`.
  - **`createInstance()` didn't throw** on a deleted component looked up by id, or on one used only through the object `remove()` was called on, never looked up. It didn't throw on a variant of a deleted set either, looked up by id or found through `set.children`. Each instance was placed on the current page. Its `getMainComponentAsync()` returned the deleted component, which stayed outside the document.
  - **`appendChild()` into a deleted component didn't throw,** for a new rectangle or an instance. The child's parent became the deleted component, so the child left the document, and `figma.currentPage.findAll()` no longer found it.
  - **`remove()` on such a child threw** `in remove: Removing this node is not allowed`. After `figma.currentPage.appendChild(child)`, `remove()` worked. A child of a live component, the control, could be removed where it was.
- **Not tested:** how long a deleted component keeps resolving, and whether it still does after the file is closed and reopened; any of the second probe's cases in a later run, or on a component or set deleted by hand; `appendChild()` into a deleted component set or into a variant of one; `remove()` on a child that was already inside the component before it was deleted; how an instance of a deleted component looks on the canvas or in an export; Figma's own "Restore main component".

**Safe pattern:** To check that a component is still in the document, walk its parent chain up to the document. A non-null lookup, `removed === false` and a non-null `getMainComponentAsync()` don't show that it is. Check `removed` first, because reading properties of any other removed node throws (see above). Keep the walk inside `try`: an instance that Figma replaced in the current turn can still read `removed: false`, and reading its `parent` then throws (see the next entry). For a variant, the walk passes through its set, so a variant of a deleted set fails the check too. Check before `createInstance()` or `appendChild()`, since neither refuses a deleted component.

```js
function isInDocument(node) {
  try {
    if (!node || node.removed) return false;
    let p = node;
    while (p && p.type !== 'DOCUMENT') p = p.parent;
    return p !== null;
  } catch (e) {
    return false; // replaced in this turn, before `removed` caught up
  }
}

const component = await figma.getNodeByIdAsync(componentId);
if (isInDocument(component) && component.type === 'COMPONENT') {
  const instance = component.createInstance();
}
```

To remove a child that was appended into a deleted component, move it to a page first: `figma.currentPage.appendChild(child); child.remove();`.

---

### Removing a frame or section that holds a component turns its instances elsewhere into plain frames

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/deleted-component-lookup.js#L335`](../probes/deleted-component-lookup.js#L335) (`instanceAfterDeleteSameRun`, `instanceAfterDeleteNextRun`, `instanceAfterDeleteInLaterRun`)
- **APIs:** `SectionNode.remove`, `FrameNode.remove`, `ComponentNode.remove`, `InstanceNode.removed`, `InstanceNode.name`, `InstanceNode.parent`, `InstanceNode.getMainComponentAsync`, `figma.getNodeByIdAsync`, `SectionNode.findAllWithCriteria`, `FrameNode.findAllWithCriteria`

**What happens:** The probe put a component in a section, or in a plain frame, placed instances of it at a page's top level, and called `remove()` on the section or frame. The same-page section cases ran in four runs, the plain-frame case without a slot in three, and the other cases in two, all with the same results.
- **Each instance was swapped for a plain `FRAME` at once.** Before the plugin had awaited anything, the page listed a `FRAME` with a new id and the instance's name, position and size, and no longer listed the instance. The same happened:
  - with either holder;
  - to an instance on another page;
  - to both of two instances;
  - when the section had been made in an earlier run and was removed in a fresh one.

  For the holders removed in the first run, the next run found the frame, not the instance.
- **A slot became a `FRAME`** that still held the slot's rectangle, with either holder.
- **The `InstanceNode` object the plugin still held:**
  - Right after `remove()`, it read `type: 'INSTANCE'` and `removed: false`. Reading `name` then threw `in get_name: The node with id "<id>" does not exist`, and reading `parent` threw `in get_parent: The node with id "<id>" does not exist`. Read again straight after those throws, `removed` was `true`.
  - When the probe read nothing but `removed`, it read `false` until a single `await Promise.resolve()`, and `true` from then on.
  - With two instances, the second already read `removed: true` before any `await`, after the probe had read the first one and searched the page.
  - `figma.getNodeByIdAsync(instance.id)` returned `null`. After a 250 ms yield, `getMainComponentAsync()` threw `in getMainComponentAsync: The node with id "<id>" does not exist`.
- **The component didn't resolve by id either,** unlike a component deleted on its own (see the previous entry).
- **The controls:** `remove()` on the component itself, in the probe's frame (with or without a slot) or in a section that stayed, left the instance an `INSTANCE` with the same id, in the same run and in a fresh run. Its `getMainComponentAsync()` returned the deleted component.
- **Not tested:**
  - deleting the section or frame by hand;
  - a group or a page as the holder, or a holder that isn't at the page's top level;
  - a component set, or a component nested inside another component;
  - a component deeper inside the holder than its direct child;
  - an instance inside the same holder, or nested in another frame;
  - instances with overrides, or with content added to their slots;
  - whether moving the component out first keeps the instances;
  - whether Undo brings the instances back.

**Safe pattern:**
- Before calling `remove()` on a frame or section, check whether it holds components (`holder.findAllWithCriteria({ types: ['COMPONENT'] })`). Removing it turns their instances into frames, on any page. Warn or stop: no way to keep the instances was tested.
- After such a `remove()`, don't trust instance objects you were holding. Look the id up again: `getNodeByIdAsync()` returns `null` for a replaced instance. `isInDocument()` from the previous entry returns `false` for that `null`, and also for a held object whose `parent` throws, so it works on either:

```js
const node = await figma.getNodeByIdAsync(instanceId);
if (!isInDocument(node)) {
  // Gone: replaced by a frame with a new id, if its component went with a removed frame or section
}
```
