# Variables & tokens

Runtime traps when binding variables to paints, inspecting `boundVariables`, writing aliases, hitting plan mode ceilings, and checking `editorType`.

---

### Paint variable bindings cannot use `node.setBoundVariable('fills', variable)`

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L53`](../probes/variables-and-tokens.js#L53) (`directSetBoundVariableFills`, `setBoundVariableForPaint`)
- **APIs:** `SceneNodeMixin.setBoundVariable`, `figma.variables.setBoundVariableForPaint`

**What happens:** Calling `rect.setBoundVariable('fills', colorVar)` throws `in setBoundVariable: fills and strokes variable bindings must be set on paints directly`. Unlike scalar fields such as `width` (the scalar field this check bound), paint properties bind per-paint.

**Safe pattern:** Clone the `fills` (or `strokes`) array, bind the color onto the paint object with `figma.variables.setBoundVariableForPaint()`, and reassign the array:

```js
const fills = rect.fills.slice();
fills[0] = figma.variables.setBoundVariableForPaint(fills[0], 'color', colorVar);
rect.fills = fills;
```

---

### `node.boundVariables` returns a single alias for some fields and an array for others

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L53`](../probes/variables-and-tokens.js#L53) (`setBoundVariableForPaint`), [`probes/variables-and-tokens.js#L192`](../probes/variables-and-tokens.js#L192) (`cornerRadiusBinding`), [`probes/variables-and-tokens.js#L270`](../probes/variables-and-tokens.js#L270) (`textRangeBindingClear`)
- **APIs:** `SceneNodeMixin.boundVariables`, `VariableAlias`, `Variable.resolveForConsumer`

**What happens:** The shape depends on the field, not on whether the field holds one value:
- `node.boundVariables.width`, and each of the four corner-radius fields, returned a **single** `{ type: "VARIABLE_ALIAS", id }` object.
- `node.boundVariables.fills` returned an **array**, `[{ type: "VARIABLE_ALIAS", id }]`, with one bound paint.
- On a text node, `boundVariables.fontSize` returned an **array** too, even when the whole node was bound with `setBoundVariable('fontSize', v)`.

Code that treats every entry as an object, or every entry as an array, breaks on the other kind. Only these fields were probed.

**Safe pattern:** Normalize each `boundVariables[field]` entry with `Array.isArray(v) ? v : v ? [v] : []` when enumerating bindings, and use `variable.resolveForConsumer(node)` when you need the resolved value for the node's active mode (note that `COLOR` channel floats are stored as 32-bit floats, e.g. `0.1` reads back as `0.10000000149011612`).

---

### Writing variable aliases requires Figma's `VARIABLE_ALIAS` object

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L32`](../probes/variables-and-tokens.js#L32) (`variableAlias`)
- **APIs:** `Variable.setValueForMode`, `VariableAlias`

**What happens:** `variable.setValueForMode(modeId, value)` creates an alias only when passed `{ type: 'VARIABLE_ALIAS', id: targetVariable.id }`. Passing a bare variable ID string (`"VariableID:..."`) throws `in setValueForMode: Mismatched variable resolved type for mode <modeId>` on a `COLOR` variable, and stores the literal string `"VariableID:..."` on a `STRING` variable.

**Safe pattern:** Pass the explicit `{ type: 'VARIABLE_ALIAS', id }` object for all variable types:

```js
aliasVar.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: targetVar.id });
```

A well-formed alias can still go wrong, and not always with an error. One to a [variable of another type](#an-alias-to-a-variable-of-another-type-throws-and-the-old-value-stays) throws, one that would [close a loop](#an-alias-that-would-close-a-loop-is-ignored-without-an-error) is ignored, and one to a [removed variable](#a-removed-variable-can-still-be-aliased-and-getvariablebyidasync-still-finds-it) is stored.

---

### An alias to a variable of another type throws, and the old value stays

- **Live-probed:** 2026-12-28 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design · Pro Plan
- **Probe:** [`probes/variable-names-and-alias-types.js#L250`](../probes/variable-names-and-alias-types.js#L250) (`aliasPairs`), [`probes/variable-names-and-alias-types.js#L265`](../probes/variable-names-and-alias-types.js#L265) (`refusedOnNewVariable`), [`probes/variable-names-and-alias-types.js#L287`](../probes/variable-names-and-alias-types.js#L287) (`composedParts`), [`probes/ids-across-files.js#L306`](../probes/ids-across-files.js#L306) (`aliasToLibrary`)
- **APIs:** `Variable.setValueForMode`, `VariableAlias`, `VariableComposedColor`, `Variable.resolvedType`, `Variable.valuesByMode`, `Variable.remove`

**What happens:** A well-formed `{ type: 'VARIABLE_ALIAS', id }` works only when the target has the same `resolvedType`. Between `COLOR`, `FLOAT`, `STRING` and `BOOLEAN`, all 12 mismatched pairs threw `in setValueForMode: Mismatched variable resolved type for mode <modeId>`. Figma doesn't convert, not even to `STRING`. It's the same message a [bare id string](#writing-variable-aliases-requires-figmas-variable_alias-object) gives on a `COLOR` variable, so it doesn't say whether the alias was malformed or its target was the wrong type. [`EASING`, `TIMING` and `FLOAT`](#plugins-can-create-and-set-easing-and-timing-variables-a-time-is-in-seconds-and-a-preset-ignores-the-curve-you-pass) can't alias each other either.

**Library variables follow the same rule.** From a local `FLOAT` to a library `COLOR`, and from a local `COLOR` or `STRING` to a library `FLOAT`, it threw the same message. Aliases to a library variable of the same type were stored with its id, and resolved to its value.

**The refused write changes nothing,** so the mode keeps what it held. On a variable that has just been created, that's Figma's default: white, `0`, `'String value'` or `false`. A script that creates a variable, fails to set its alias and carries on leaves a white colour behind. In a collection with two modes, the first mode kept the colour it had been given, and the second, refused, stayed white.

**Inside a composed colour,** `{ color, opacity }`, each part has its own type and its own message:
- `opacity` takes a number or an alias to a `FLOAT`. An alias to a `COLOR`, `STRING` or `BOOLEAN` throws `in setValueForMode: COMPOSE_COLOR's second argument must be an opacity value or float variable, got: …`.
- `color` takes a colour or an alias to a `COLOR`. An alias to any of the other three throws `in setValueForMode: COMPOSE_COLOR's first argument must be a color or color variable, got: …`.
- Both parts can be aliases: an opaque colour at an opacity of 40 resolved to that colour at alpha 0.4.
- With no alias in either part it throws a long validation message, as the typings suggest. Write a plain colour with an `a` instead.

**Not tested:** `createVariableAliasByIdAsync()`; a library `STRING` or `BOOLEAN` as the target; a `TIMING` variable as the opacity; extended collections; Slides.

**Safe pattern:** Compare the two types first, so the error names both variables, and remove a variable you've just created if its value can't be set. [The next entry](#an-alias-that-would-close-a-loop-is-ignored-without-an-error) has a `setAlias()` that does the comparing:

```js
const variable = figma.variables.createVariable(name, collection, 'COLOR');
try {
  for (const { modeId } of collection.modes) setAlias(variable, modeId, targetByMode[modeId]);
} catch (e) {
  variable.remove(); // or it stays in the file at Figma's default, white
  throw e;
}
```

---

### An alias that would close a loop is ignored without an error

- **Live-probed:** 2026-12-28 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design · Pro Plan
- **Probe:** [`probes/variable-names-and-alias-types.js#L368`](../probes/variable-names-and-alias-types.js#L368) (`aliasLoops`), [`probes/variable-names-and-alias-types.js#L456`](../probes/variable-names-and-alias-types.js#L456) (`aSecondLater`)
- **APIs:** `Variable.setValueForMode`, `VariableAlias`, `VariableComposedColor`, `Variable.valuesByMode`, `Variable.resolvedType`

**What happens:** `setValueForMode()` with an alias that leads back to the variable itself doesn't throw, and stores nothing. The variable keeps its old value, and read the same a second later, looked up again by id. This was so for:
- a variable aliased to itself, whether `COLOR`, `FLOAT`, `STRING` or `BOOLEAN`. A `FLOAT` nobody had set stayed at `0`;
- the last alias of a loop of two or three `FLOAT` variables in one collection, or of two in two collections. The earlier aliases stayed;
- a composed colour whose `color` part is an alias to the variable itself.

Each of those variables then took an alias that makes no loop, in the same mode.

**Aliases in different modes count too.** `a` was an alias to `b` in the first mode only, and `b` was then aliased to `a` in the second mode only. Neither mode had a loop, but the second alias was ignored all the same. In that second mode, an alias from another variable to `a` was stored, and so was one from `b` to another variable. So `a` can't point to `b` in Light while `b` points to `a` in Dark. Point both at other variables instead.

**Turning an alias round depends on the order of the writes.** While `a` was an alias to `b`, an alias from `b` to `a` was ignored. Once `a` held a plain value, the same alias was stored.

**Not tested:** `EASING` and `TIMING` variables; a loop of several variables through a composed colour; a loop through a library variable; extended collections; whether Figma shows a message when it ignores one; making a loop by hand in the Variables panel; Slides.

**Safe pattern:** Read the value back after setting an alias, since the call itself gives no sign that it was ignored:

```js
function setAlias(variable, modeId, target) {
  if (target.resolvedType !== variable.resolvedType) {
    throw new Error(`${variable.name} is ${variable.resolvedType}, but ${target.name} is ${target.resolvedType}`);
  }
  variable.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: target.id });
  const stored = variable.valuesByMode[modeId];
  if (!stored || stored.type !== 'VARIABLE_ALIAS' || stored.id !== target.id) {
    throw new Error(`Figma ignored the alias from ${variable.name} to ${target.name}: it would probably make a loop`);
  }
}
```

- **Several changes at once:** write the plain values first, then the aliases. Try the ignored ones again until a pass stores none, since an alias written later may have been what made the loop go away.
- **Composed colours:** compare the ids in `stored.color` and `stored.opacity` instead.
- **Extended collections:** this `setAlias()` isn't for them. By the typings, a mode id of an extended collection sets an override on the extension, and `valuesByMode` holds only the variable's own collection's modes, so it would throw even when the alias was stored.

---

### A removed variable can still be aliased, and `getVariableByIdAsync()` still finds it

- **Live-probed:** 2026-12-28 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design · Pro Plan
- **Probe:** [`probes/variable-names-and-alias-types.js#L307`](../probes/variable-names-and-alias-types.js#L307) (`aliasToMissing`), [`probes/variable-names-and-alias-types.js#L456`](../probes/variable-names-and-alias-types.js#L456) (`aSecondLater`)
- **APIs:** `Variable.remove`, `VariableCollection.remove`, `Variable.setValueForMode`, `VariableAlias`, `Variable.resolveForConsumer`, `figma.variables.getVariableByIdAsync`, `figma.variables.getVariableCollectionByIdAsync`, `figma.variables.getLocalVariablesAsync`, `VariableCollection.variableIds`, `Variable.remote`

**What happens:** After `variable.remove()`, straight away and a second later in the same run:
- **An alias to its id is accepted.** It's stored, and `resolveForConsumer()` gives the value the removed variable had. An alias made before the removal stays, and resolves the same way.
- **`getVariableByIdAsync(id)` still finds it,** with `remote: false`, even when nothing had ever pointed at it (looked up a second later only).
- **The lists don't have it any more:** neither `getLocalVariablesAsync()` nor its collection's `variableIds` (also read a second later).

Removing the whole collection with `collection.remove()` leaves its variable just as easy to find and alias. A second later, `getVariableCollectionByIdAsync()` still found the collection too. So an id that resolves doesn't mean the variable is still in the file. [A deleted component behaves much the same](dynamic-page-and-events.md#a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false).

An id that was never a variable's does throw: `in setValueForMode: aliased variable with ID <id> does not exist`, for a made-up id and for a collection's id. The old value stays.

**Not tested:** a later run, or the file closed and opened again; what the Variables panel shows for such an alias; a removed variable bound to a layer, or used inside a composed colour; undo; extended collections; Slides.

**Safe pattern:** Before aliasing a variable by an id you kept, check that it's still listed. `getLocalVariablesAsync()` doesn't list library variables, so let those through. (For a library variable, [keep the key](#a-library-variables-id-changes-when-the-library-changes-the-variable-and-the-old-id-stops-working): its id changes.)

```js
const localIds = new Set((await figma.variables.getLocalVariablesAsync()).map((v) => v.id));
const target = await figma.variables.getVariableByIdAsync(savedId);
if (!target || (!target.remote && !localIds.has(target.id))) throw new Error(`Variable ${savedId} is gone`);
```

Before removing a variable, look for aliases to it in the other variables' `valuesByMode`, including the `color` and `opacity` parts of composed colours, and in the `variableOverrides` of any extended collection. Removing it leaves them pointing at a variable that no list has any more.

---

### `collection.addMode()` limits are enforced only at runtime — roll back partial creates

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design (Pro Plan, hit 10-mode ceiling)
- **Probe:** [`probes/variables-and-tokens.js#L82`](../probes/variables-and-tokens.js#L82) (`modeLimit`)
- **APIs:** `VariableCollection.addMode`, `figma.variables.createVariableCollection`, `VariableCollection.remove`

**What happens:** Mode ceilings vary by Figma plan and are not exposed as a readable property before calling `addMode()`. Exceeding the file's ceiling throws at runtime (for example, `in addMode: Limited to 10 modes only` on Pro Plan) **after** the collection and earlier modes were already created, leaving a half-configured orphan collection behind if you don't clean up.

**Safe pattern:** Track newly created collections/variables before adding modes or setting values, and remove them inside `catch` on failure so retries don't create duplicates:

```js
let col = null;
try {
  col = figma.variables.createVariableCollection(name);
  for (const m of extraModes) col.addMode(m);
} catch (err) {
  if (col) try { col.remove(); } catch (_) {}
  throw err;
}
```

---

### A new variable has a value in every mode before you set one, and a new mode copies the last mode's values

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design and Slides (Slides through `probes/variables-by-editor/`, a dev plugin)
- **Probe:** [`probes/variables-and-tokens.js#L327`](../probes/variables-and-tokens.js#L327) (`unsetModeValues`), [`probes/variables-by-editor/code.js#L44`](../probes/variables-by-editor/code.js#L44) (`unsetModeValues`)
- **APIs:** `figma.variables.createVariable`, `Variable.valuesByMode`, `Variable.setValueForMode`, `Variable.resolveForConsumer`, `VariableCollection.addMode`

**What happens:**
- `createVariable()` gives the variable a value in every mode of its collection before any `setValueForMode()`. `valuesByMode` lists every mode, and `resolveForConsumer()` on a frame set to that mode (a slide, in Slides) returns the same value. A mode nobody set reads:
  - `FLOAT`: `0`;
  - `COLOR`: `{ r: 1, g: 1, b: 1, a: 1 }` (white);
  - `STRING`: `"String value"`;
  - `BOOLEAN`: `false`;
  - `EASING` and `TIMING`: see [their entry](#plugins-can-create-and-set-easing-and-timing-variables-a-time-is-in-seconds-and-a-preset-ignores-the-curve-you-pass).
- Setting one mode leaves the others at these values. Neither `valuesByMode` nor `resolveForConsumer()` tells a mode nobody set from one set to the same value.
- `addMode()` on a collection that already has variables gives each of them the value of the collection's **last** mode, not the default mode's. In a collection whose five FLOAT modes held 7, 9, 3, 11 and 5, in order, the new mode read 5, so it wasn't the default, the first other mode, the lowest or the highest either. With Light and Dark set, the new mode took Dark's value on FLOAT, COLOR, STRING and BOOLEAN (for BOOLEAN, `true` after `false`). A variable whose last mode was unset got that mode's value, such as `0` or `"String value"`. In these runs the last mode in `collection.modes` was also the newest.

**Not tested:** modes that hold an alias; what the Variables panel shows for an unset mode (one look, on new variables: `0` for FLOAT, `0ms` for TIMING, and another curve than a plugin reads for EASING); variables made in the Figma UI; extended collections. FigJam has no variables. Slides gave the same results as Design.

**Safe pattern:** Set every mode yourself when you create a variable, and set the new mode on each variable after `addMode()`. To report which modes were left unset, keep track of what you set; reading `valuesByMode` back can't show it:

```js
const v = figma.variables.createVariable(name, collection, 'FLOAT');
const unset = [];
for (const mode of collection.modes) {
  const value = valuesByModeName[mode.name];
  if (value === undefined) unset.push(mode.name); // valuesByMode reads 0 for it anyway
  else v.setValueForMode(mode.modeId, value);
}
```

---

### `setValueForMode()` throws for a mode outside the variable's collection, and changes nothing

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design and Slides (Slides through `probes/variables-by-editor/`, a dev plugin) · Pro Plan
- **Probe:** [`probes/variables-and-tokens.js#L420`](../probes/variables-and-tokens.js#L420) (`foreignModeId`), [`probes/variables-and-tokens.js#L460`](../probes/variables-and-tokens.js#L460) (`extendedCollectionModeId`), [`probes/variables-by-editor/code.js#L118`](../probes/variables-by-editor/code.js#L118) (`foreignModeId`)
- **APIs:** `Variable.setValueForMode`, `Variable.valuesByMode`, `VariableCollection.removeMode`, `VariableCollection.modes`, `figma.variables.getVariableCollectionByIdAsync`

**What happens:** On a FLOAT variable in a collection with three modes:
- one of its own modes was set;
- a mode of another collection threw `in setValueForMode: mode with id <modeId> not defined for variable`;
- an id that exists nowhere (`'999:9'`) threw the same;
- a mode removed with `removeMode()` threw the same. `removeMode()` had already dropped that mode from `valuesByMode`;
- a string that isn't an id (`'not-a-mode'`) threw `in setValueForMode: Invalid mode id not-a-mode`.

COLOR, STRING and BOOLEAN variables also threw `in setValueForMode: mode with id <modeId> not defined for variable` for another collection's mode. Each time, `valuesByMode` was left as it was. The value wasn't stored under the other id or moved to one of the variable's own modes. Slides gave the same results.

**Not tested:** extended collections, with either the parent collection's mode id or the extension's. On the Pro plan, `extend()` threw `in extend: Cannot create extended collections outside of enterprise plan.` The probe tries both when `extend()` works.

**Safe pattern:** Check each mode id against the variable's own collection, and set each mode in its own `try`, so one bad id doesn't stop the rest. A library collection's mode can [have the same id as one of the variable's own](#an-id-is-unique-only-within-its-file-so-an-id-saved-in-one-file-can-find-something-else-in-another), which this can't tell apart. A variable created just before is still there when a mode fails. This check is for collections that aren't extended: the typings say a mode id of an extended collection sets an override on the extension, and the check below would refuse it.

```js
const collection = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
const own = new Set(collection.modes.map((m) => m.modeId));
const errors = [];
for (const [modeId, value] of Object.entries(valuesByModeId)) {
  if (!own.has(modeId)) { errors.push({ modeId, error: 'not a mode of ' + collection.name }); continue; }
  try { v.setValueForMode(modeId, value); } catch (e) { errors.push({ modeId, error: e.message }); }
}
```

---

### Two collections or two modes can share a name, but two variables in one collection can't

- **Live-probed:** 2026-12-28 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design · Pro Plan
- **Probe:** [`probes/variable-names-and-alias-types.js#L133`](../probes/variable-names-and-alias-types.js#L133) (`sameNameCollections`), [`probes/variable-names-and-alias-types.js#L156`](../probes/variable-names-and-alias-types.js#L156) (`renameCollection`), [`probes/variable-names-and-alias-types.js#L168`](../probes/variable-names-and-alias-types.js#L168) (`sameNameVariables`), [`probes/variable-names-and-alias-types.js#L230`](../probes/variable-names-and-alias-types.js#L230) (`sameNameModes`)
- **APIs:** `figma.variables.createVariableCollection`, `VariableCollection.name`, `VariableCollection.key`, `VariableCollection.modes`, `VariableCollection.addMode`, `VariableCollection.renameMode`, `figma.variables.getLocalVariableCollectionsAsync`, `figma.variables.createVariable`, `Variable.name`, `figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync`

**What happens:** Figma refuses a taken name only for a variable in the same collection, whatever the two variables' types:
- **A collection or a mode** can be created with a taken name, or renamed to one (`collection.name`, `renameMode()`). There's no error, and both keep the name.
- **A variable** can't. `createVariable()` throws `in createVariable: duplicate variable name` and adds nothing. Setting `variable.name` throws `in set_name: duplicate variable name` and leaves the old name. A name taken in another collection is fine, and so is one whose variable has been removed.

**Two collections with one name** have their own `id` and `key`, and an alias to a variable in either one works, even when those variables share a name too. `getLocalVariableCollectionsAsync()` listed the one made first before the other, so `collections.find((c) => c.name === 'Brand')` quietly picks one of the two. A setup script that runs twice makes a second collection rather than failing.

**Near-duplicate variable names are accepted.** `X`, `x` with a space before or after it, and `x/y` were all created beside `x`, and `a / x` beside `a/x`. Each was kept as written. Renaming a variable to `X` beside `x` worked too.

**Field-observed,** 2026-12-18, while testing figma-console-mcp (Figma Desktop, version not recorded): after a file with two collections named `LC2 Brand` was published as a library, `getAvailableLibraryVariableCollectionsAsync()` listed both in another file, with the same name and different keys.

**Not tested:** whether the Variables panel lets a person give a collection, a mode or a variable a taken name; how the REST API reports two collections with one name; names that differ only in how their Unicode characters are composed; extended collections; Slides.

**Safe pattern:** Look for the name before creating a collection or a mode, and stop if more than one has it:

```js
async function collectionNamed(name) {
  const named = (await figma.variables.getLocalVariableCollectionsAsync()).filter((c) => c.name === name);
  if (named.length > 1) throw new Error(`${named.length} collections are named "${name}": pick one by id`);
  return named[0] || figma.variables.createVariableCollection(name);
}
function modeIdNamed(collection, name) {
  const named = collection.modes.filter((m) => m.name === name);
  if (named.length > 1) throw new Error(`${named.length} modes of "${collection.name}" are named "${name}": pick one by id`);
  return named[0] ? named[0].modeId : collection.addMode(name);
}
```

From then on keep the collection's `id` (or its `key`, for a library collection) and the `modeId`, rather than their names. Outside this file, [an id isn't enough](#an-id-is-unique-only-within-its-file-so-an-id-saved-in-one-file-can-find-something-else-in-another). If token names come from a file where `Primary` and `primary`, or `a / b` and `a/b`, mean the same token, make them alike before comparing: Figma won't refuse the near-duplicate.

---

### An id is unique only within its file, so an id saved in one file can find something else in another

- **Live-probed:** 2026-12-28 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design · Pro Plan
- **Probe:** [`probes/ids-across-files.js#L177`](../probes/ids-across-files.js#L177) (`idsFromOneScript`), [`probes/ids-across-files.js#L191`](../probes/ids-across-files.js#L191) (`keysFromOneScript`), [`probes/ids-across-files.js#L194`](../probes/ids-across-files.js#L194) (`idFromAnotherFile`), [`probes/ids-across-files.js#L220`](../probes/ids-across-files.js#L220) (`partBeforeTheColon`), [`probes/ids-across-files.js#L247`](../probes/ids-across-files.js#L247) (`duplicatedFile`), [`probes/ids-across-files.js#L276`](../probes/ids-across-files.js#L276) (`afterReopening`), [`probes/ids-across-files.js#L287`](../probes/ids-across-files.js#L287) (`libraryVariable`)
- **APIs:** `Variable.id`, `Variable.key`, `VariableCollection.id`, `VariableCollection.key`, `VariableCollection.modes`, `BaseStyleMixin.id`, `PublishableMixin.key`, `figma.variables.getVariableByIdAsync`, `figma.variables.getLocalVariablesAsync`, `figma.getNodeByIdAsync`, `Variable.setValueForMode`, `figma.variables.importVariableByKeyAsync`, `Variable.remote`

**What happens:** One script ran in two new Design files. It made two collections, four variables, a second mode, a rectangle, a component and a paint style.
- **The ids were the same in both files,** for the collections, modes, variables, rectangle and component: the first variable was `VariableID:1:3` in each. Collections, variables and nodes share one count, each one up from the last. Modes have a count of their own. Only the style's id differed.
- **Every key was different:** the collections', variables', component's and style's.

**An id from the first file finds the second file's variable.** There, `getVariableByIdAsync()` returned the second file's own variable for the first file's id, and `getNodeByIdAsync()` its own rectangle. An alias to that id was stored without an error, and gave the second file's colour. The first file's key didn't: `importVariableByKeyAsync()` rejected with `could not find variable with key "<key>"`, as the first file wasn't published yet.

**A duplicated file keeps its ids but gets new keys.** In a copy of the first file, everything had the id it had in the original (except the style), and every key had changed. So data saved from the original still matches the copy by id, but not by key.

**Within one file, both last,** for the file's own things. After it was closed and opened again, all their ids and keys were the same.

**The part before the colon** was `1:` for as long as the new file stayed open: for the first run, for a second one, and for a collection, a mode and a variable made by hand in the Variables panel. After the file was closed and opened again, a new variable got `2:`. In the copy, a new one got `1001:`. Each was seen once.

**A library variable's id has another form.** Once the first file was published, its variable was imported into the second:
- its id there was `VariableID:<key>/1:10`, though it's `VariableID:1:3` in the library. So the end of the id isn't the variable's number in the library, and [it changes when the library changes the variable](#a-library-variables-id-changes-when-the-library-changes-the-variable-and-the-old-id-stops-working). (In its collection's id, `VariableCollectionId:<key>/1:2`, it was the collection's number.)
- its `key` was the same as in the library, and `remote` was `true`;
- **its modes had the same ids as in the library,** which here were also the ids of the second file's own Light and Dark. So a mode id can stand for two modes in one file, in two collections;
- `getLocalVariablesAsync()` didn't list it.

**Not tested:** branches, which need an Organization plan; what else changes the part before the colon, such as reloading the tab or restarting Figma (`3:` has been seen too); two people working in a file at once; a copy of a published file; whether a library has to be turned on in a file before its variables can be imported there (not recorded); variables copied and pasted between files; extended collections; FigJam and Slides.

**Safe pattern:** Save a variable's `key` with its `id`, and check that they still belong together:

```js
// saved: { id, key }, both from the same variable
async function savedVariable(saved) {
  const variable = await figma.variables.getVariableByIdAsync(saved.id);
  if (variable && variable.key === saved.key) return variable;
  if (variable) throw new Error(`${saved.id} is another variable here: this is another file, or a copy`);
  if (!saved.id.includes('/')) return null; // a file's own variable: deleted, or saved in another file
  return figma.variables.importVariableByKeyAsync(saved.key); // a library variable, whose id can change
}
```

- **In a copy of the file,** the id finds the copy's own variable, and only the key shows that it isn't the one you saved, so this throws. To go on with the copy's own variables, take the ones the ids find and save their new keys. To use the original's, import them by key, which works only if they're published.
- **A removed variable** [is still found by its id](#a-removed-variable-can-still-be-aliased-and-getvariablebyidasync-still-finds-it) in the run that removed it, so this may return it.
- **Maps keyed by mode:** within one file, use the collection's id and the mode's id together. Across files, use the collection's key instead of its id.
- **Nodes that can't be published,** such as frames, have no `key`. Save which file their ids came from. By the typings, `figma.fileKey` is only there for private plugins.

---

### A library variable's id changes when the library changes the variable, and the old id stops working

- **Live-probed:** 2026-12-28 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design · Pro Plan
- **Probe:** [`probes/library-variable-update.js#L81`](../probes/library-variable-update.js#L81) (`before`), [`probes/library-variable-update.js#L126`](../probes/library-variable-update.js#L126) (`after`), [`probes/library-variable-update.js#L142`](../probes/library-variable-update.js#L142) (`oldIds`), [`probes/library-variable-update.js#L174`](../probes/library-variable-update.js#L174) (`byKey`), [`probes/library-variable-id-key.js#L86`](../probes/library-variable-id-key.js#L86) (`idForms`), [`probes/library-variable-id-key.js#L98`](../probes/library-variable-id-key.js#L98) (`keyFromTheId`)
- **APIs:** `Variable.id`, `Variable.key`, `Variable.variableCollectionId`, `Variable.valuesByMode`, `figma.variables.getVariableByIdAsync`, `Variable.setValueForMode`, `VariableAlias`, `figma.variables.importVariableByKeyAsync`

**What happens:** A file had aliases to two variables of a published library. The library gave one of them, a colour, another value and was published again. In the file, the update was accepted, and the file was closed and opened again. Then:

- **The changed variable had a new id,** `VariableID:<key>/2:1` instead of `VariableID:<key>/1:10`. The key in it was the same. In the library, read just before it was published again, its id was still `VariableID:1:3`. The file's alias to it held the new id, and gave the new colour.
- **The old id was dead.** `getVariableByIdAsync()` found nothing for it, and an alias to it threw `in setValueForMode: aliased variable with ID VariableID:<key>/1:10 does not exist`.
- **The variable that hadn't changed kept its id,** and a new alias to that id was stored.
- **Both variables' keys stayed the same,** and `importVariableByKeyAsync(key)` gave each variable with the id its alias now held. The collection's id and the mode ids stayed too.

So an id saved for a library variable can stop working when the library changes that variable, while ids for others from the same library go on working. This was seen with one variable, one new value and one update.

**Not tested:** the old id, or what an import by key gives, before the update is accepted, and whether that import brings the update in; the old id between accepting the update and reopening the file (reopening it was a step done by hand, which the probe didn't check); layers bound to the changed variable, since only variables' aliases were read; whether two files that use the library get the same id; the variable's id in the library after it was published again; a variable taken out of the library; changes other than a value, such as a new name or scopes; whether a changed collection gets a new id; extended collections; styles and components; FigJam and Slides.

**Safe pattern:** Save a library variable's `key`, and get its id again each time with `importVariableByKeyAsync()`. If all you have is an id, the key is in it. Taken out as below, it was the variable's own key, and gave the variable with its present id:

```js
async function libraryVariable(savedId) {
  const match = /^VariableID:([0-9a-f]{40})\//.exec(savedId); // e.g. VariableID:<key>/1:10
  if (!match) throw new Error(`${savedId} isn't a library variable's id`);
  return figma.variables.importVariableByKeyAsync(match[1]);
}
variable.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: (await libraryVariable(savedId)).id });
```

---

### FigJam has no `figma.variables` and Dev Mode is read-only, but Slides supports local variables

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, Dev Mode, FigJam and Slides (`manifest.json` `editorType: ["figma", "figjam", "slides", "dev"]`)
- **Probe:** [`probes/multi-editor/code.js#L22`](../probes/multi-editor/code.js#L22) (`editorSurface`), [`probes/multi-editor/code.js#L75`](../probes/multi-editor/code.js#L75) (`variablesApis`)
- **APIs:** `figma.variables`, `figma.variables.getLocalVariablesAsync`, `figma.variables.createVariableCollection`, `figma.editorType`

**What happens:** Variables support differs in three ways across editors:
1. **FigJam:** `figma.variables` itself is `undefined`, so `figma.variables.getLocalVariablesAsync()` throws `cannot read property 'getLocalVariablesAsync' of undefined`.
2. **Dev Mode:** `getLocalVariablesAsync()` resolves to an array, but `createVariableCollection()` throws `in createVariableCollection: Can't call "createVariableCollection" in read-only mode`.
3. **Slides:** behaves like Design. Both the read and `createVariableCollection()` work.

**Safe pattern:** Check `figma.variables` before reading, and check `figma.editorType !== 'dev'` before writing. Don't gate on `figma.editorType === 'figma'`, which needlessly locks out Slides. See [multi-editor-and-dev-mode.md](multi-editor-and-dev-mode.md) for the full editor matrix.

---

### `setBoundVariableForEffect()` returns the effect with `spread: 0`, whichever field you bind

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/variables-and-tokens.js#L100`](../probes/variables-and-tokens.js#L100) (`effectBindingSpread`), [`probes/pixel-sampling/code.js#L1917`](../probes/pixel-sampling/code.js#L1917) (`boundShadowColor`), [`probes/pixel-sampling/code.js#L2146`](../probes/pixel-sampling/code.js#L2146) (`styleSpreadPutBack`), [`probes/pixel-sampling/code.js#L2208`](../probes/pixel-sampling/code.js#L2208) (`shadowRoundTrip`)
- **APIs:** `figma.variables.setBoundVariableForEffect`, `DropShadowEffect`, `InnerShadowEffect`, `BlendMixin.effects`, `EffectStyle.effects`, `BlendMixin.setEffectStyleIdAsync`, `Variable.resolveForConsumer`

**What happens:**
- A drop shadow with `spread: 4`, passed to `figma.variables.setBoundVariableForEffect()`, came back with `spread: 0` whether the bound field was `color`, `radius` or `spread`. An inner shadow with `color` bound did the same (the only field tried on it). Binding `offsetX` or `offsetY` wasn't tried. Nothing threw, the binding was in place, and the object passed in still had `spread: 4`.
- Writing the returned effect to `node.effects` or to an effect style's `effects` saved `spread: 0`. Only with `spread` itself bound did the node and the style read back a spread: the variable's value.
- Binding the effect read back from `node.effects[0]`, which had `spread: 4`, also returned `spread: 0`.
- **Colour, bound once:** with `color` bound, a drop or inner shadow read back the variable's colour on the node and on the style. In the pixel probe, each shadow went on a fresh rectangle (or a fresh style) with red passed in, and the returned effect was written as it came back. The shadow read back in the variable's colour straight after the write, 1 s later and after a 1× PNG export, and the export drew it in that colour.
- **The inner shadow that read back the colour passed in:** that was the second shadow the first probe bound to the same variable on the same rectangle and style, straight after a drop shadow. A repeat of its exact steps on 2026-12-13 gave the same reads. Binding again is the cause, not the inner shadow: see [the next entry](#binding-a-shadows-colour-again-to-the-same-variable-keeps-the-colour-passed-in).
- **Modes:** with a two-mode variable (A green, B blue) and the rectangle's frame in mode B, the rectangle read back and drew blue. An effect style read back green, the default mode's value (here also the first mode, A), while a rectangle using the style in mode B read back and drew blue. A colour written into the effect didn't override the binding. A node given `resolveForConsumer(node)`'s colour (blue), and a style given mode A's value (green), both drew green once the frame was switched to mode A, and the node read green.
- **Spread on an effect style:** a copy of the returned effect with `spread` set back to 8, written to a style, kept `spread: 8` on the style and on the rectangle using it, and the rectangle drew the spread in the variable's colour. This held for drop and inner shadows, at offset 0 and radius 0. The returned effect written unchanged read `spread: 0`, and no spread was drawn. An unbound shadow with spread 8 in a style drew its spread.
- **Round trip:** a drop and an inner shadow were written with colour `{ r: 0.2, g: 0.4, b: 0.6, a: 0.8 }`, offset (3, −5), radius 7, spread 4 and `blendMode: 'MULTIPLY'` (plus `showShadowBehindNode: true` on the drop shadow). Each went to a node and to a style, and the style was also read through a rectangle using it:
  - **unbound,** every field read back as written, to within 1e-6, with `boundVariables: {}` added;
  - **with `color` bound** to a variable of `{ r: 0.1, g: 0.7, b: 0.3, a: 1 }`, the returned effect was written unchanged. It read back with the variable's colour, alpha included (1, not 0.8), and every other field as written, `spread: 0` included. `setBoundVariableForEffect()`'s return differed from its input only in `spread` (0) and the added `boundVariables.color`.

**Safe pattern:** After binding a field other than `spread`, copy the returned effect, then set `spread` back on the copy before you write it. That works on a node and on an effect style. The colour needs nothing more on a first binding: the node and the style read the variable's value, and the node draws it. Writing the variable's resolved colour, which this entry used to advise for inner shadows, isn't needed, and a written colour doesn't hold anyway once the mode changes. When the target may already hold a shadow bound to the same variable, as when a script runs again, clear its `effects` first ([next entry](#binding-a-shadows-colour-again-to-the-same-variable-keeps-the-colour-passed-in)):

```js
target.effects = []; // target is the node or the EffectStyle
const effect = { ...figma.variables.setBoundVariableForEffect(shadow, 'color', colorVar) };
if (shadow.spread !== undefined) effect.spread = shadow.spread;
target.effects = [effect];
```

When putting the spread back, the probes always set it on a copy, never on the returned object. Putting the spread back and clearing first were each tried on their own, not together. Clearing drops every effect on the target, so write the whole list back.

An effect style reads its default mode's colour (in the probe, the default was also the first mode), so a style's `effects` doesn't tell you what a node in another mode draws. Read that node's `effects`, or `variable.resolveForConsumer(node)`.

**Not tested:** binding `offsetX` or `offsetY`; putting the spread back with a field other than `color` bound; fields other than `color` in the pixel, effect-style spread and round-trip checks; a default mode other than the first; nodes other than rectangles; blurs; aliases as the variable's value; FigJam and Slides; the canvas, since only exports were compared.

The `effect-binding-spread` lint rule flags `setBoundVariableForEffect(effect, 'color', variable)` when `spread` doesn't appear in the 400 characters after the call. It doesn't flag `null` as the variable, which wasn't tested, or other fields: `radius` also applies to blurs, which have no spread.

---

### Binding a shadow's colour again to the same variable keeps the colour passed in

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L1917`](../probes/pixel-sampling/code.js#L1917) (`boundShadowColor`)
- **APIs:** `figma.variables.setBoundVariableForEffect`, `BlendMixin.effects`, `EffectStyle.effects`, `BlendMixin.setEffectStyleIdAsync`, `DropShadowEffect`, `InnerShadowEffect`, `Variable.resolveForConsumer`

**What happens:** In each case, the probe made a fresh black rectangle in its own clipped frame. It bound a shadow's `color` to a one-mode COLOR variable (green) with `setBoundVariableForEffect()`, passing red, and wrote the returned effect. Then it bound a second shadow's `color` to the same variable, again passing red, and wrote that over the first:
- **On the rectangle's own `effects`:** after the first write, `effects[0].color` read back green. After the second, it read back red, with `boundVariables.color` still set, and the shadow was drawn red in a 1× PNG export. The reads stayed red 1 s later and after the export. This was the same for a drop shadow then an inner shadow, an inner shadow then a drop shadow, and a drop shadow then an identical one.
- **On an effect style:** after the second write, the style's `effects[0].color` read back red, but the rectangle using the style read back green and drew green. The same happened when the style was written twice before it was applied, and when it was applied first.
- **Controls:** on a rectangle's own `effects`, binding the second shadow to a different variable, also green, read back and drew green. With `effects = []` between the two writes, on the rectangle or on the style, everything read back and drew green.

A repeat of the [effect-binding entry](#setboundvariableforeffect-returns-the-effect-with-spread-0-whichever-field-you-bind)'s first probe showed when it happens. Its inner shadow, bound straight after a drop shadow bound to the same variable, read back the colour passed in. A drop shadow bound to that variable later, after two writes that bound other fields and left the colour unbound, read back the variable's colour. So it happened when the shadow being replaced was bound to the same variable. Paints do the same: see [binding a stroke or fill again](#binding-a-stroke-or-fill-again-to-the-same-variable-keeps-the-colour-passed-in).

**Safe pattern:** When a script may bind a shadow's colour where it bound one before, such as when it runs again, clear the target's `effects` first, then write the whole list, as in the [effect-binding entry](#setboundvariableforeffect-returns-the-effect-with-spread-0-whichever-field-you-bind)'s snippet. Do this on effect styles too. A stale style draws correctly on the nodes that use it, but anything that reads the style's own `effects`, such as a tool that compares styles with tokens, gets the colour passed in.

To spot a stale shadow on a node, compare the `r`, `g`, `b` and `a` of `effects[i].color` with those of `variable.resolveForConsumer(node).value`, allowing for float rounding. A shadow's colour has an alpha, and a stale one keeps the alpha passed in. `boundVariables.color` looks fine on a stale shadow. A node's check can't see a stale style, since nodes using it read the variable's colour.

**Not tested:** binding again in a later plugin run (every second binding was in the same run as the first); repairing a shadow that has already gone stale (clearing first was tried only before the second write); whether reopening the file or changing the variable's value repairs one, as a value change does for paints; two-mode variables; more than one shadow in `effects`; fields other than `color`; nodes other than rectangles; FigJam and Slides; the canvas, since only exports were compared.

---

### Binding `cornerRadius` binds the four corners, and `setBoundVariable('cornerRadius', null)` doesn't unbind them

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L192`](../probes/variables-and-tokens.js#L192) (`cornerRadiusBinding`)
- **APIs:** `SceneNodeMixin.setBoundVariable`, `SceneNodeMixin.boundVariables`, `CornerMixin.cornerRadius`, `RectangleCornerMixin.topLeftRadius`, `RectangleCornerMixin.topRightRadius`, `RectangleCornerMixin.bottomLeftRadius`, `RectangleCornerMixin.bottomRightRadius`, `Variable.scopes`

**What happens:**
- On a frame and a rectangle, `setBoundVariable('cornerRadius', v)` set all four corners. `boundVariables` then listed `topLeftRadius`, `topRightRadius`, `bottomLeftRadius` and `bottomRightRadius`, and had no `cornerRadius` key. Binding the four corners one at a time gave the same result. The plugin typings (1.143.0) describe this. On a polygon, which has no separate corners, the binding was listed under `cornerRadius`.
- `setBoundVariable('cornerRadius', null)` didn't throw and changed nothing. All four corners stayed bound, whether they had been bound through `cornerRadius` or one at a time. Passing `null` for each corner field unbound them, and the radius stayed as a plain value.
- Binding a single corner made `cornerRadius` read `figma.mixed`.
- A variable with `scopes: []` bound to `cornerRadius` and to `topLeftRadius`, and one with `scopes: ['GAP']` bound to `cornerRadius`, without an error. Scopes didn't restrict `setBoundVariable()`.

**Safe pattern:**
- To find a radius binding on a node with separate corners, read the four corner fields, not `boundVariables.cornerRadius`.
- To unbind on those nodes, pass `null` for each corner. On a polygon the binding is under `cornerRadius`; unbinding it there wasn't tested.

```js
for (const f of ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius']) {
  node.setBoundVariable(f, null);
}
```

- Don't rely on a variable's `scopes` to stop a script from binding it to the wrong field. Check `variable.scopes` yourself if it matters. Which scopes a variable can have depends on its type: see [the next entry](#assigning-scopes-that-dont-fit-the-variables-type-throws-and-keeps-the-old-scopes).

The `bound-field-null-unbind` lint rule flags `setBoundVariable('cornerRadius', null)`. It can't tell the node type, so it also flags a polygon's, where unbinding `cornerRadius` wasn't tested.

---

### Assigning `scopes` that don't fit the variable's type throws, and keeps the old scopes

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design and Slides (Slides through `probes/variables-by-editor/`, a dev plugin)
- **Probe:** [`probes/variables-and-tokens.js#L489`](../probes/variables-and-tokens.js#L489) (`scopeAssignment`), [`probes/variables-by-editor/code.js#L157`](../probes/variables-by-editor/code.js#L157) (`scopeAssignment`)
- **APIs:** `Variable.scopes`, `VariableScope`, `Variable.resolvedType`

**What happens:** A new variable of each type starts with `scopes: ['ALL_SCOPES']`. A scope that doesn't fit the variable's type throws `in set_scopes: Invalid scope for this variable type`. The probe tried each `VariableScope` alone on each type, on a new variable each time. Each type accepted these:
- `COLOR`: `ALL_SCOPES`, `ALL_FILLS`, `FRAME_FILL`, `SHAPE_FILL`, `TEXT_FILL`, `STROKE_COLOR`, `EFFECT_COLOR`;
- `FLOAT`: `ALL_SCOPES`, `TEXT_CONTENT`, `CORNER_RADIUS`, `WIDTH_HEIGHT`, `GAP`, `STROKE_FLOAT`, `EFFECT_FLOAT`, `OPACITY`, `COLOR_OPACITY`, `FONT_WEIGHT`, `FONT_SIZE`, `LINE_HEIGHT`, `LETTER_SPACING`, `PARAGRAPH_SPACING`, `PARAGRAPH_INDENT`, and `TRANSFORM` (below);
- `STRING`: `ALL_SCOPES`, `TEXT_CONTENT`, `FONT_FAMILY`, `FONT_STYLE`;
- `BOOLEAN`: `ALL_SCOPES` only. `[]` throws the same error.

`EASING` and `TIMING` variables refuse every assignment (see [their entry](#plugins-can-create-and-set-easing-and-timing-variables-a-time-is-in-seconds-and-a-preset-ignores-the-curve-you-pass)).

- **An array is accepted or refused whole.** With one scope that doesn't fit, first or last, the assignment threw and `scopes` kept its previous value. That isn't always `['ALL_SCOPES']`: a variable set to `['STROKE_COLOR']` kept it.
- **Other refusals,** each leaving `scopes` as it was:
  - `ALL_SCOPES` with another scope: `in set_scopes: If ALL_SCOPES is set, other scopes cannot be set`;
  - `ALL_FILLS` with `FRAME_FILL`: `in set_scopes: If ALL_FILLS is set, other fill scopes cannot be set`;
  - the same scope twice: `in set_scopes: Duplicate scopes`;
  - an unknown name: `in set_scopes: Property "scopes" failed validation: Invalid option: expected one of "ALL_SCOPES"|…|"FONT_WEIGHT" at index 0`, listing every scope;
  - a string instead of an array: `in set_scopes: Property "scopes" failed validation: Expected array, received string`.
- **Accepted:** `[]` on COLOR, FLOAT and STRING, read back as `[]`, and several scopes that fit. `['STROKE_COLOR', 'FRAME_FILL']` read back as `['FRAME_FILL', 'STROKE_COLOR']`, as the other order did. `FRAME_FILL`, `SHAPE_FILL` and `TEXT_FILL` together stayed three scopes, not `ALL_FILLS`.
- **`TRANSFORM`:** the validation message lists it, but `@figma/plugin-typings` 1.143.0 doesn't have it. FLOAT accepted it, and the other types refused it. What it shows in the Figma UI wasn't checked.

Scopes only choose the pickers a variable shows up in. They don't stop `setBoundVariable()` (see the [`cornerRadius` entry](#binding-cornerradius-binds-the-four-corners-and-setboundvariablecornerradius-null-doesnt-unbind-them)).

**Not tested:** arrays of several scopes, and the malformed values, on types other than COLOR (each was tried on a COLOR variable); `ALL_FILLS` with a scope that isn't a fill, such as `STROKE_COLOR`; what the Variables panel shows. Slides gave the same results as Design.

**Safe pattern:** Check scopes against the variable's type before assigning them. If the assignment throws, the old scopes stay, so don't treat a caught error as "scopes cleared":

```js
const SCOPES_BY_TYPE = {
  COLOR: ['ALL_SCOPES', 'ALL_FILLS', 'FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL', 'STROKE_COLOR', 'EFFECT_COLOR'],
  FLOAT: ['ALL_SCOPES', 'TEXT_CONTENT', 'CORNER_RADIUS', 'WIDTH_HEIGHT', 'GAP', 'STROKE_FLOAT', 'EFFECT_FLOAT', 'OPACITY',
    'COLOR_OPACITY', 'FONT_WEIGHT', 'FONT_SIZE', 'LINE_HEIGHT', 'LETTER_SPACING', 'PARAGRAPH_SPACING', 'PARAGRAPH_INDENT'],
  // FLOAT also accepts 'TRANSFORM', which the typings don't list; add it if you read scopes from existing variables
  STRING: ['ALL_SCOPES', 'TEXT_CONTENT', 'FONT_FAMILY', 'FONT_STYLE'],
  BOOLEAN: ['ALL_SCOPES'],
  EASING: [], TIMING: [], // any assignment throws, ['ALL_SCOPES'] and [] included
};
if (!SCOPES_BY_TYPE[v.resolvedType].length) throw new Error("scopes can't be set on " + v.resolvedType + ' variables');
const wrong = scopes.filter((s) => !SCOPES_BY_TYPE[v.resolvedType].includes(s));
if (wrong.length) throw new Error(wrong.join(', ') + " can't be used on a " + v.resolvedType + ' variable');
v.scopes = scopes; // still throws for ALL_SCOPES with others, ALL_FILLS with other fill scopes, duplicates, and [] on BOOLEAN
```

---

### Plugins can create and set `EASING` and `TIMING` variables: a time is in seconds, and a preset ignores the curve you pass

- **Live-probed:** 2026-12-28 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/easing-and-timing-variables.js#L107`](../probes/easing-and-timing-variables.js#L107) (`createdByType`), [`probes/easing-and-timing-variables.js#L135`](../probes/easing-and-timing-variables.js#L135) (`handMadeReads`), [`probes/easing-and-timing-variables.js#L153`](../probes/easing-and-timing-variables.js#L153) (`existingWrites`), [`probes/easing-and-timing-variables.js#L164`](../probes/easing-and-timing-variables.js#L164) (`easingTypes`), [`probes/easing-and-timing-variables.js#L173`](../probes/easing-and-timing-variables.js#L173) (`easingShapes`), [`probes/easing-and-timing-variables.js#L195`](../probes/easing-and-timing-variables.js#L195) (`timingValues`), [`probes/easing-and-timing-variables.js#L210`](../probes/easing-and-timing-variables.js#L210) (`motionAliases`), [`probes/easing-and-timing-variables.js#L239`](../probes/easing-and-timing-variables.js#L239) (`otherWrites`), [`probes/easing-and-timing-variables.js#L263`](../probes/easing-and-timing-variables.js#L263) (`motionModes`)
- **APIs:** `figma.variables.createVariable`, `Variable.setValueForMode`, `Variable.valuesByMode`, `Variable.scopes`, `Variable.resolveForConsumer`, `VariableCollection.addMode`, `VariableResolvedDataType`, `MotionEasing`

**What happens:** `createVariable(name, collection, 'EASING')` and `'TIMING'` work, and so does `setValueForMode()`, on variables the plugin made and on ones made by hand in the Variables panel. On a variable the plugin made, renaming, `description`, `setVariableCodeSyntax()` and `remove()` work too.

**`TIMING`** is a plain number, in seconds. A variable set to 300 ms in the panel reads `0.30000001192092896`, and so does `0.3` written by a plugin: times are 32-bit floats. **`300` doesn't throw: it's stored as 300 seconds,** which the panel shows as `300000ms`. `0`, `-1` and `1000000` were stored as they were too. `NaN`, `Infinity`, strings such as `'300ms'` and `{ value: 300, unit: 'ms' }` throw.

**`EASING`** is a `MotionEasing` object, `{ type, easingFunctionCubicBezier }` or `{ type, easingFunctionSpring }`:
- **All 14 types are accepted on their own,** as `{ type: 'EASE_OUT' }`, and Figma fills in the rest:
  - the curve presets and `LINEAR` read back with their curve;
  - the springs read back with a `bounce`: `SLOW` 0, `GENTLE` 0.25, `QUICK` about 0.423, `BOUNCY` about 0.694;
  - `HOLD` reads back as `{ type: 'HOLD' }`, with no curve;
  - `CUSTOM_CUBIC_BEZIER` with no curve gets Ease out's, and `CUSTOM_SPRING` with no spring gets a `bounce` of 0.25.
- **A preset's name beats the curve or spring beside it.** `{ type: 'EASE_OUT', easingFunctionCubicBezier: … }` with another curve doesn't throw, and stores Ease out's own. `BOUNCY` with another `bounce` does the same.
- **A custom spring keeps its `bounce`,** which has to be from 0 to 1.
- **A custom curve's points aren't held to 0–1.** `x1: 1.5`, and `x1: -0.5` with `x2: 1.5`, were stored, though CSS allows x only from 0 to 1. The points are 32-bit floats: `0.1` reads back as `0.10000000149011612`.
- **Refused, with the old value kept:** a curve with a point missing, even beside a preset's name, a `bounce` below 0 or above 1, a prototype spring (`{ mass, stiffness, damping, initialVelocity }`), a bare `'EASE_OUT'` and a `[0, 0, 0.58, 1]` array.

**Both types:**
- **Scopes can't be set.** They read `['ALL_SCOPES']`, and any assignment throws `in set_scopes: Cannot set scopes on this variable type`, `['ALL_SCOPES']` included.
- **An alias must be to a variable of the same type.** Those work, and `resolveForConsumer()` follows them. Between `EASING`, `TIMING` and `FLOAT`, in either direction, they throw `in setValueForMode: Mismatched variable resolved type for mode <modeId>`.
- **`UNIT_NUMBER`:** the message for an unknown type lists it, but `@figma/plugin-typings` 1.143.0 doesn't have it. Creating one throws `in createVariable: UNIT_NUMBER variable creation is not currently available`.

**Modes nobody set** read `0` on a `TIMING` variable, and a custom curve, `0.5, 0, 0.5, 1`, on an `EASING` one. A mode added later copies the last mode's value, as [it does for the other types](#a-new-variable-has-a-value-in-every-mode-before-you-set-one-and-a-new-mode-copies-the-last-modes-values).

**Field-observed** in the Variables panel, 2026-12-28, on the variables the probe made: the preset springs and `HOLD` show under their own names, a custom spring as `spring(0.25)`, and the picker has a **Spring** tab beside **Curve**. For the new `EASING` variable that nobody had set, the row and the picker said "Ease in", `0.42, 0, 1, 1`, which isn't the curve a plugin reads. The small curve drawn in its row was an S-curve, closer to the one a plugin reads.

**Not tested:** Slides; what an animation uses for an `EASING` variable nobody has set; binding either type to an animation, and what one does with a negative time or an x outside 0–1; aliases to `COLOR`, `STRING` and `BOOLEAN`; renaming, code syntax, scopes and `remove()` on variables made by hand; library variables.

**Safe pattern:** Set every mode as soon as you create the variable. Write a preset by name alone, and any other curve or spring as its `CUSTOM_*` type with its values, or an edited curve is lost without an error. Convert milliseconds to seconds, leave `scopes` alone, and compare numbers as 32-bit floats:

```js
// easing: a preset's name, { x1, y1, x2, y2 }, or { bounce } from 0 to 1
const toMotionEasing = (easing) => {
  if (typeof easing === 'string') return { type: easing };
  if ('bounce' in easing) return { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: easing.bounce } };
  const { x1, y1, x2, y2 } = easing;
  return { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1, y1, x2, y2 } };
};
const ease = figma.variables.createVariable('motion/enter', collection, 'EASING');
const time = figma.variables.createVariable('motion/fast', collection, 'TIMING');
for (const { modeId } of collection.modes) {
  ease.setValueForMode(modeId, toMotionEasing(easing));
  time.setValueForMode(modeId, ms / 1000);
}
const same = (a, b) => Math.fround(a) === Math.fround(b); // 0.3 reads back as 0.30000001192092896
```

---

### Binding `strokeWeight` binds the four sides, and `setBoundVariable('strokeWeight', null)` doesn't unbind them

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L1500`](../probes/pixel-sampling/code.js#L1500) (`strokeWeightBinding`)
- **APIs:** `SceneNodeMixin.setBoundVariable`, `SceneNodeMixin.boundVariables`, `MinimalStrokesMixin.strokeWeight`, `IndividualStrokesMixin.strokeTopWeight`, `IndividualStrokesMixin.strokeRightWeight`, `IndividualStrokesMixin.strokeBottomWeight`, `IndividualStrokesMixin.strokeLeftWeight`, `MinimalStrokesMixin.strokes`

**What happens:** The probe gave each node `strokeWeight = 4`, bound its stroke weights to a FLOAT variable set to 3, then set the variable to 6. Three runs gave the same results.
- On a rectangle and a frame with a stroke, `setBoundVariable('strokeWeight', v)` set the four sides and `strokeWeight` to 3. `boundVariables` then listed `strokeTopWeight`, `strokeRightWeight`, `strokeBottomWeight` and `strokeLeftWeight`, and had no `strokeWeight` key. At 6, the four sides and `strokeWeight` all read 6.
- `setBoundVariable('strokeWeight', null)` didn't throw and changed nothing: the four sides stayed bound. Passing `null` for each side unbound them, and the weights stayed at 6 as plain numbers.
- On an ellipse, which has no side weights, the binding was listed under `strokeWeight`, and `setBoundVariable('strokeWeight', null)` removed it.
- A side can be bound without a stroke. On a rectangle after `strokes = []`, and on one that never had a stroke, `setBoundVariable('strokeTopWeight', v)` didn't throw. The top side read 3, then 6, the other sides kept their weight of 4, and `strokeWeight` read `figma.mixed`. After a stroke was added, the binding was still listed, and a 1× export drew a 6 px top stroke. A rectangle that kept its stroke gave the same weights.

`cornerRadius` works the same way ([`cornerRadius` entry](#binding-cornerradius-binds-the-four-corners-and-setboundvariablecornerradius-null-doesnt-unbind-them)). Since the binding is on the sides, `strokes = []` drops it like any side binding ([`strokes = []` entry](#strokes---drops-the-variable-bindings-on-the-stroke-weights)).

**Field-observed, not reproduced by the probe:** a field report said the other sides read 0 after binding the top side on a rectangle with no strokes. In the probe they kept their weight of 4, whether the strokes had been cleared or never set. A new rectangle, frame or ellipse started at `strokeWeight` 1, but the probe always set 4 before binding.

**Not tested:** binding a side on a node whose weight was never set; `strokes = []` on an ellipse's binding; components, instances and other node types with side weights; polygons, stars, lines and vectors; undo; variable scopes.

**Safe pattern:**
- To find a stroke-weight binding on a rectangle or frame, read the four side fields, not `boundVariables.strokeWeight`. On an ellipse, read `strokeWeight`.
- To unbind on a rectangle or frame, pass `null` for each side:

```js
for (const f of ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']) {
  node.setBoundVariable(f, null);
}
```

- Binding a side doesn't need a stroke, so a script can restore weight bindings before or after it assigns the strokes.

The `bound-field-null-unbind` lint rule flags `setBoundVariable('strokeWeight', null)`. It can't tell the node type, so it also flags the call on an ellipse, where it works.

---

### `setBoundVariable(field, null)` doesn't clear a text binding that covers only part of the text

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L270`](../probes/variables-and-tokens.js#L270) (`textRangeBindingClear`)
- **APIs:** `TextNode.setBoundVariable`, `TextNode.setRangeBoundVariable`, `TextNode.getRangeBoundVariable`, `TextNode.getStyledTextSegments`

**What happens:**
- On the text `Hello world`, `setRangeBoundVariable(0, 5, 'fontSize', v)` bound the first word. `getRangeBoundVariable()` over the whole text then returned `figma.mixed`, and `fontSize` read `figma.mixed`.
- `setBoundVariable('fontSize', null)` then didn't throw and changed nothing. `setRangeBoundVariable(…, 'fontSize', null)` cleared it, over the bound range or over the whole text. `fontSize` still read `figma.mixed` afterwards, so the first word kept its size, now unbound.
- When the binding covered all of the text, whether it was made with `setRangeBoundVariable()` over the whole range or with `setBoundVariable()`, `setBoundVariable('fontSize', null)` cleared it.
- `getStyledTextSegments(['boundVariables'])` showed which range was bound: one segment `0–5` with `boundVariables.fontSize`, one `5–11` without.

**Safe pattern:** Check `getRangeBoundVariable(0, node.characters.length, field)` first. If it returns `figma.mixed`, part of the text is bound: clear it with `setRangeBoundVariable(0, node.characters.length, field, null)`, as the probe did. Otherwise `setBoundVariable(field, null)` clears it. On empty text, don't call the range methods, because a range with `start >= end` throws (see [text-ranges-and-geometry.md](text-ranges-and-geometry.md)); clearing a binding on empty text wasn't tested. `getStyledTextSegments(['boundVariables'])` lists the bound ranges.

---

### A stroke bound under a frame's explicit mode shows that mode's value, whether the mode was set before or after the child was added

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L299`](../probes/pixel-sampling/code.js#L299) (`boundStrokeExplicitModeFirst`)
- **APIs:** `figma.variables.setBoundVariableForPaint`, `MinimalStrokesMixin.strokes`, `FrameNode.setExplicitVariableModeForCollection`, `Variable.resolveForConsumer`

**What happens:** The probe made a collection with modes A (red) and B (blue) and one `COLOR` variable. It set explicit mode B on a frame, then added a child rectangle and bound its stroke with `figma.variables.setBoundVariableForPaint(paint, 'color', variable)`, passing a green paint:
- `strokes[0].color` read back blue (mode B), not the green passed in. `variable.resolveForConsumer(rect)` returned blue, and the child's `resolvedVariableModes` gave mode B.
- The stroke was blue in a 1× PNG from `exportAsync()`, both straight away and 1 s later, and on the canvas, which was checked by eye.
- Clearing the frame's explicit mode and setting B again changed nothing. A control frame, where the child was bound first and mode B set after, matched.

Like a shadow's colour bound once ([effect-binding entry](#setboundvariableforeffect-returns-the-effect-with-spread-0-whichever-field-you-bind)), the bound stroke reads back the variable's value, not the colour passed in.

A field report said a bound stroke kept a stale colour on a frame whose explicit modes were set before its children were added. A later probe of that setup reproduced a stale colour only when it bound the stroke a second time to the same variable. The first binding was right. See [the next entry](#binding-a-stroke-or-fill-again-to-the-same-variable-keeps-the-colour-passed-in).

**Safe pattern:** For the first binding, the order didn't matter here: set the mode, add the child, then bind, or add the child, bind, then set the mode. Binding before `appendChild()` wasn't tested. To check the mode's colour in the API, use `variable.resolveForConsumer(node)`. On this first binding, `strokes[0].color` matched it and the drawn stroke, but after a second binding it can disagree. If a script can bind the same nodes again, clear the strokes first, as the next entry shows.

---

### Binding a stroke or fill again to the same variable keeps the colour passed in

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L396`](../probes/pixel-sampling/code.js#L396) (`boundStrokeTwoCollectionAlias`), [`probes/pixel-sampling/code.js#L796`](../probes/pixel-sampling/code.js#L796) (`boundPaintRebind`), [`probes/pixel-sampling/code.js#L1314`](../probes/pixel-sampling/code.js#L1314) (`boundPaintOpacity`)
- **APIs:** `figma.variables.setBoundVariableForPaint`, `MinimalStrokesMixin.strokes`, `MinimalFillsMixin.fills`, `Variable.resolveForConsumer`, `ExplicitVariableModesMixin.clearExplicitVariableModeForCollection`, `ExplicitVariableModesMixin.setExplicitVariableModeForCollection`, `Variable.setValueForMode`

**What happens:** The probe followed a field setup step by step. Two collections held the colours:
- Brand, with modes One and Two;
- Theme, with modes Light and Dark. Its `border` variable aliases a different Brand variable in each mode.

So the four mode combinations resolve `border` to red, blue, green and yellow. Each of 12 frames (three layouts × the four combinations) got explicit modes for both collections. Then the probe added a child frame (in one layout, with a ring frame nested inside it), bound a paint with `figma.variables.setBoundVariableForPaint(paint, 'color', border)` and assigned it to that frame's `strokes`. The paint passed in was red, the value under the default modes. Each run of the probe has three passes. The second pass repeats the first one's steps on the same nodes, like a second run of the script.
- **First pass:** every stroke showed its frame's modes, in `strokes[0].color` and in a 1× PNG from `exportAsync()`, as in [the entry above](#a-stroke-bound-under-a-frames-explicit-mode-shows-that-modes-value-whether-the-mode-was-set-before-or-after-the-child-was-added).
- **Second pass**, the same steps on the same nodes: it set the same modes, bound a new red paint to `border` and assigned it. The 9 strokes whose modes don't resolve to red turned red, the colour passed in:
  - `strokes[0].color` read red;
  - the export was red, straight away and 1 s later;
  - the canvas was red, checked by eye after the plugin closed. This was a separate run, stopped after this pass.

  `strokes[0].boundVariables.color` was still set, and `border.resolveForConsumer(node)` returned the modes' colour. Two runs of the probe gave the same results in the API and the export.
- **What set it off,** on four more Two/Dark frames, whose colour is yellow:
  - binding again without setting the modes again: red;
  - setting the modes again without binding again: yellow;
  - `strokes = []`, then binding again: yellow;
  - binding again with the node's resolved colour, from `border.resolveForConsumer(node).value`, as the paint's colour: yellow.
- **Not specific to the field setup:** in one run of the probe, three more cases were bound again in the second pass with magenta passed in, which no mode resolves to. All three read and drew magenta:
  - a frame with no explicit modes;
  - a fill (`fills` instead of `strokes`);
  - a stroke bound straight to a Brand variable, with no alias.
- **Not about modes or aliases at all:** a later section of the probe used one collection with one mode, no aliases and no explicit modes. A stroke and a fill, each bound to a blue variable and then bound to it again with red passed in, read and drew red, straight away and 1 s later. `resolveForConsumer()` returned blue. Two runs gave the same results. In the same setup:
  - binding a stroke again to a **different** variable drew that variable's colour;
  - binding over a plain stroke with **no binding** drew the variable's colour, whether the paint passed in was a new one or the node's own paint, taken from a copy of `strokes`;
  - `fills = []` before binding the fill again drew the variable's colour;
  - on a stroke that had already gone stale, `strokes = []` and then binding again repaired it.
- **Reopening the file doesn't fix it:** after a run that kept its frames, the file was closed and reopened. A run that only read those frames found the stale stroke and fill still red, in `strokes[0].color` / `fills[0].color` and in the export, while `resolveForConsumer()` returned blue. Both were red on the canvas too, checked by eye.
- **Changing the variable's value does:** in a later probe, a fill and a stroke on rectangles, bound to a blue variable and bound again with red passed in, read and drew red. Setting the variable's value to green made both read and draw green. Three runs gave the same results.
- **The fix used in the field,** tried in the third pass: on each frame, `clearExplicitVariableModeForCollection()` then `setExplicitVariableModeForCollection()` for both collections. In the API and the export, this restored the modes' colours, including on the fill and on the stroke with no alias. The frame with no explicit modes had none to clear, so the probe left it alone, and it stayed magenta.
- **A separate mistake:** assigning the paint you passed in, instead of the one `setBoundVariableForPaint()` returns. That paint wasn't bound at all and stayed red throughout.

As with [a shadow's colour bound again](#binding-a-shadows-colour-again-to-the-same-variable-keeps-the-colour-passed-in), a paint's colour can disagree with its binding. Binding again keeps the opacity passed in as well ([bound-paint opacity entry](#a-bound-paint-takes-its-variables-alpha-and-an-opacity-assigned-afterwards-lasts-only-until-the-colour-changes)).

**Not tested:** clearing a fill that had already gone stale (a value change repaired one); setting the variable to the value it already has; node types other than frames and rectangles; more than one paint in `fills` or `strokes`; FigJam and Slides.

**Safe pattern:** When a script may bind strokes on nodes it bound before, a second run included, clear them first, then bind. Clearing the strokes drops any variable bindings on the stroke weights ([next entry](#strokes---drops-the-variable-bindings-on-the-stroke-weights)), so read those first and bind them again after:

```js
const sides = ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];
const bound = node.boundVariables || {};
const weightVars = [];
for (const f of sides) {
  const alias = Array.isArray(bound[f]) ? bound[f][0] : bound[f];
  weightVars.push(alias ? await figma.variables.getVariableByIdAsync(alias.id) : null);
}
node.strokes = [];
const paint = figma.variables.setBoundVariableForPaint(
  { type: 'SOLID', color: { r: 0, g: 0, b: 0 } }, 'color', variable);
node.strokes = [paint];
sides.forEach((f, i) => { if (weightVars[i]) node.setBoundVariable(f, weightVars[i]); });
```

For a fill, `node.fills = []` and then the bound paint is enough. Clearing the strokes kept their align, weights, dash pattern, cap and join; only the weight bindings were lost. The snippet restores the four per-side weights. On rectangles and frames that also covers a binding made through `strokeWeight`, which lands on the sides ([`strokeWeight` entry](#binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them)); the next entry says how it was tested.

Passing the node's resolved colour, `{ r, g, b }` from `variable.resolveForConsumer(node).value`, also drew the right colour. But that's only because the colour passed in already matched the modes; whether it follows a later mode change wasn't tested.

To find paints that have already gone stale, compare the `r`, `g` and `b` of `strokes[0].color` (or `fills[0].color`) with those of `variable.resolveForConsumer(node).value`, allowing for float rounding. Don't compare the two objects whole, because the resolved value also has an `a`. The paint's `boundVariables.color` looks fine on a stale paint, so it won't show the problem. Stale paints stay stale when the file is reopened, so they stay until something repairs them. A change to the variable's value repaired them in the probe, but setting the value it already has wasn't tested, so clear and bind again instead.

Clearing and setting explicit modes only applies to frames that have explicit modes; the probe didn't try it on the frame without them. Clearing and binding again, as above, repaired a stroke that had already gone stale on a frame with no explicit modes; the probe didn't try that repair under explicit modes.

---

### `strokes = []` drops the variable bindings on the stroke weights

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L796`](../probes/pixel-sampling/code.js#L796) (`boundPaintRebind`), [`probes/pixel-sampling/code.js#L1500`](../probes/pixel-sampling/code.js#L1500) (`strokeWeightBinding`)
- **APIs:** `MinimalStrokesMixin.strokes`, `IndividualStrokesMixin.strokeTopWeight`, `IndividualStrokesMixin.strokeRightWeight`, `IndividualStrokesMixin.strokeBottomWeight`, `IndividualStrokesMixin.strokeLeftWeight`, `MinimalStrokesMixin.strokeWeight`, `SceneNodeMixin.boundVariables`, `SceneNodeMixin.setBoundVariable`

**What happens:** The probe gave a frame a stroke bound to a COLOR variable. Then it set `strokeAlign = 'OUTSIDE'`, bound each side's weight (`strokeTopWeight` and the other three) to a FLOAT variable set to 6, and set `dashPattern = [6, 4]`, `strokeCap = 'ROUND'` and `strokeJoin = 'ROUND'`. After `node.strokes = []`:
- the align, the four weights (6), the dash pattern, the cap and the join were all kept;
- `node.boundVariables` no longer had the four weight bindings. The weights read 6 as plain numbers, so nothing looks different until the variable's value changes.

Assigning a new bound paint afterwards didn't bring the bindings back. Two runs gave the same results. In the second run, a frame set up the same way and given a new paint without clearing first kept all four bindings.

A later probe found the same on a rectangle with each side bound, and on a frame bound through `setBoundVariable('strokeWeight', v)`, which binds the four sides ([`strokeWeight` entry](#binding-strokeweight-binds-the-four-sides-and-setboundvariablestrokeweight-null-doesnt-unbind-them)). After `strokes = []`, neither listed a binding, and their weights stayed at 3 when the variable changed to 6. Three runs gave the same results.

**Not tested:** node types other than frames and rectangles, including an ellipse, whose binding is under `strokeWeight` and which the snippet doesn't read; whether undo brings the bindings back.

**Safe pattern:** If a node's stroke weights may be bound to variables, read their bindings before `strokes = []` and bind them again after:

```js
const sides = ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];
const bound = node.boundVariables || {};
const weightVars = [];
for (const f of sides) {
  const alias = Array.isArray(bound[f]) ? bound[f][0] : bound[f];
  weightVars.push(alias ? await figma.variables.getVariableByIdAsync(alias.id) : null);
}
node.strokes = [];
// ...assign the new strokes...
sides.forEach((f, i) => { if (weightVars[i]) node.setBoundVariable(f, weightVars[i]); });
```

The later probe ran this snippet end to end on frames, in three runs: with each side bound, with `strokeWeight` bound, and with no new strokes. Each time the snippet found the variable on all four sides and bound them again, and the weights followed the variable from 3 to 6, in the API and in a 1× export. Binding a side doesn't need a stroke, so the snippet also works when the new list is empty: the bindings stay, and the weight shows once a stroke is added.

Replacing the strokes without clearing them first keeps the bindings. But don't do that to bind a paint again to the variable it's already bound to: it keeps the colour passed in ([previous entry](#binding-a-stroke-or-fill-again-to-the-same-variable-keeps-the-colour-passed-in)).

---

### A composed colour's opacity applies only when its colour is fully opaque

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L1007`](../probes/pixel-sampling/code.js#L1007) (`composedColor`)
- **APIs:** `VariableComposedColor`, `Variable.setValueForMode`, `figma.variables.setBoundVariableForPaint`, `SolidPaint.opacity`, `Variable.resolveForConsumer`, `Variable.valuesByMode`

**What happens:** A COLOR variable's value can be a composed colour, `{ color, opacity }` (`VariableComposedColor`): a colour at an opacity percentage, which the Variables panel shows as a colour "at N%". At least one of the two parts has to be an alias, and [an alias to the wrong type throws](#an-alias-to-a-variable-of-another-type-throws-and-the-old-value-stays). `setValueForMode()` accepted every shape the probe tried, under `"documentAccess": "dynamic-page"`. The probe bound each variable to a rectangle's fill and read `resolveForConsumer()`, the fill, and the pixel in an export over white. Two runs gave the same results, apart from the paint-opacity cases, which ran in the second run only:
- **An opaque colour takes the opacity:** blue at 50, 0 and 100 came out at alpha 0.5, 0 and 1, and a literal blue at an opacity alias of 40 at 0.4.
- **A translucent colour keeps its own alpha, and the opacity is ignored:**
  - blue at alpha 0.5 came out at 0.5 at 30, 80 and 100. The two aren't multiplied (that would give 0.4 at 80), and the smaller doesn't win (0.3 at 30);
  - blue at alpha 0.99, at 50, stayed at 0.99;
  - a literal blue at alpha 0.5, at an opacity alias of 40, stayed at 0.5.
- **The colour part follows the consumer's modes, like any alias:** a colour aliasing a variable in another collection came out red at 0.5 in a frame whose explicit mode for that collection picks red.
- **The fill carries the alpha in its `opacity`:** after binding, `fills[0].opacity` read the resolved alpha, and `fills[0].color` had none.
- **A paint's own `opacity` is replaced:** in the second run, a paint passed to `setBoundVariableForPaint()` with `opacity: 0.3` read back and rendered at the variable's alpha, 0.5 or 1. It wasn't kept, and it wasn't multiplied.
- **`valuesByMode` reads the value back as written,** with alias parts as `VARIABLE_ALIAS` objects, except that a literal colour written without `a` comes back with `a: 1`.

`resolveForConsumer()`, the fill and the exported pixel agreed in every case.

**Not tested:** a translucent colour alias beside an opacity alias, or two aliases bound to a fill (two aliases were tried only with an opaque colour, through `resolveForConsumer()`, in [the alias-type entry](#an-alias-to-a-variable-of-another-type-throws-and-the-old-value-stays)); a colour part that aliases another composed colour; an opacity outside 0 to 100; a colour part whose alpha, or an opacity alias whose value, differs between modes; effects and text; the canvas by eye, rather than an export; FigJam and Slides. [The next entry](#a-bound-paint-takes-its-variables-alpha-and-an-opacity-assigned-afterwards-lasts-only-until-the-colour-changes) covers a paint's own `opacity` set after binding, and a stroke bound to blue at 50; a translucent colour part on a stroke wasn't tested.

**Safe pattern:** To make a token translucent with a composed colour, alias an opaque colour. When the colour part may itself be translucent, the opacity does nothing, so work out the alpha the way Figma does rather than multiplying:

```js
// The alpha Figma renders for a composed colour { color, opacity }, with opacity in percent (0 to 100 tested)
function composedAlpha(colorAlpha, opacityPercent) {
  return colorAlpha < 1 ? colorAlpha : opacityPercent / 100;
}
```

To read the alpha a node actually shows, read the bound paint's `opacity`. `variable.resolveForConsumer(node).value.a` gives the same, unless the paint was assigned again with another opacity ([next entry](#a-bound-paint-takes-its-variables-alpha-and-an-opacity-assigned-afterwards-lasts-only-until-the-colour-changes)). Don't rely on a paint's own `opacity` to fade a fill bound to a composed colour: the `opacity` passed to `setBoundVariableForPaint()` was replaced by the variable's alpha, and one assigned afterwards overrode it. On plain colour variables such an opacity lasted only until the colour changed; that wasn't tried on a composed one. Make the variable translucent instead.

---

### A bound paint takes its variable's alpha, and an opacity assigned afterwards lasts only until the colour changes

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L1314`](../probes/pixel-sampling/code.js#L1314) (`boundPaintOpacity`)
- **APIs:** `figma.variables.setBoundVariableForPaint`, `SolidPaint.opacity`, `MinimalFillsMixin.fills`, `MinimalStrokesMixin.strokes`, `ExplicitVariableModesMixin.setExplicitVariableModeForCollection`, `Variable.setValueForMode`, `Variable.resolveForConsumer`, `VariableComposedColor`

**What happens:** The probe bound a rectangle's fill, and another rectangle's stroke, with `figma.variables.setBoundVariableForPaint(paint, 'color', variable)`. It read the paint's `opacity` and colour, `variable.resolveForConsumer(rect)`, and the pixel in a 1× export over white. Fills and strokes gave the same results, in all three runs:
- **A new binding takes the variable's alpha.** A black paint with `opacity: 0.5`, bound to an opaque blue variable, came back from `setBoundVariableForPaint()` with `opacity: 0.5`. Once assigned, it read and drew blue at 1. Assigning a copy of the bound paint with `opacity: 0.5`, in the same assignment, also gave 1.
- **Assigning the paint again keeps the opacity passed in.** Once the node had the binding, assigning its own paint again as a copy with `opacity: 0.5` read and drew 0.5, still bound, straight away and 1 s later. Binding a blue paint with `opacity: 0.5` to the same variable again also read and drew 0.5, still bound, as binding again does with the colour ([binding-again entry](#binding-a-stroke-or-fill-again-to-the-same-variable-keeps-the-colour-passed-in)).
- **That overrides a translucent variable too.** A composed colour, blue at 50 ([previous entry](#a-composed-colours-opacity-applies-only-when-its-colour-is-fully-opaque)), bound with a paint at 0.9 read and drew 0.5. Assigned again as a copy at 0.9, it read and drew 0.9, while `resolveForConsumer()` still gave 0.5.
- **The opacity lasts until the colour the node shows changes.** The variable was blue in Light and red in Dark, in a frame with explicit mode Light, and the paint was kept at 0.5:
  - switching the frame to Dark gave red at 1, and switching back to Light gave blue at 1;
  - setting the Light value to green gave green at 1;
  - setting the Dark value, which the frame doesn't use, left blue at 0.5.
- **A variable with its own alpha works.** A plain COLOR variable of blue at alpha 0.5, not composed, read `opacity` 0.5 and drew at 0.5.

In every case the paint's `opacity` matched the export. `resolveForConsumer()` returned the variable's alpha, so it doesn't show an opacity that was kept.

**Not tested:** mode switches and value changes on a translucent or composed variable; changing only the variable's alpha, or setting the value it already has; node types other than rectangles; reopening the file; undo; more than one paint in `fills` or `strokes`; gradient and image paints; effects and text; FigJam and Slides.

**Safe pattern:** To make a bound colour translucent, give the variable the alpha: a colour with an alpha, or a composed colour over an opaque colour. Don't fade it with the paint's `opacity`. On a new binding the opacity is replaced, and when the paint is assigned again it holds only until the next mode switch or value change, which resets it to the variable's alpha: opaque, for an opaque variable.

To find paints whose opacity differs from their variable's, compare the paint's `opacity` with `variable.resolveForConsumer(node).value.a`, allowing for float rounding.

---

### A FLOAT variable bound to `opacity` is read as a percentage

- **Live-probed:** 2026-12-13 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L1149`](../probes/pixel-sampling/code.js#L1149) (`opacityVariable`), [`probes/string-id-forms.js#L240`](../probes/string-id-forms.js#L240) (`stringFormsDynamicPage`, `stringFormsNoDocumentAccess`)
- **APIs:** `SceneNodeMixin.setBoundVariable`, `MinimalBlendMixin.opacity`, `Variable.setValueForMode`, `Variable.resolveForConsumer`

**What happens:** `node.opacity` runs from 0 to 1, but `node.setBoundVariable('opacity', v)` reads the FLOAT variable's value as a percentage. The probe bound each value to an opaque blue rectangle's opacity and read `node.opacity` and the pixel in an export over white:
- 50 gave `node.opacity` 0.5, the same as setting `opacity = 0.5` directly, and 100 gave 1.
- 0.5 gave 0.005, and 1 gave 0.01. Both layers were all but invisible: at 0.5, the pixel's RGB was `[254, 254, 255]`.
- `setValueForMode()` accepted 150 and −10 without an error, and the node clamped them: 150 gave 1, and −10 gave 0.
- `variable.resolveForConsumer(node).value` returned the variable's own value (50, 0.5…), not the opacity it gave.
- `setBoundVariable('opacity', null)` removed the binding and kept the last value: a layer bound to 50 stayed at 0.5.
- The exported pixel matched `node.opacity` in every case.

The string-id probe showed the same on frames, with and without `"documentAccess": "dynamic-page"`: 0.5 gave 0.005. The opacity part of a [composed colour](#a-composed-colours-opacity-applies-only-when-its-colour-is-fully-opaque) is a percentage too.

**Not tested:** node types other than rectangles and frames; whether a variable's `scopes` change the scale; the canvas by eye, rather than an export; FigJam and Slides.

**Safe pattern:** Store opacity variables as percentages, and convert a 0-to-1 value (from code or a token file) before writing it:

```js
const disabled = figma.variables.createVariable('opacity/disabled', collection, 'FLOAT');
disabled.setValueForMode(modeId, 0.4 * 100); // 40, not 0.4
node.setBoundVariable('opacity', disabled);
```

To read the opacity a node shows, read `node.opacity` (0 to 1), not the variable's resolved value. Keep values within 0 to 100: the node clamps anything outside, while the variable keeps it.
