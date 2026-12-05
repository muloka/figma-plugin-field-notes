# Variables & tokens

Runtime traps when binding variables to paints, inspecting `boundVariables`, writing aliases, hitting plan mode ceilings, and checking `editorType`.

---

### Paint variable bindings cannot use `node.setBoundVariable('fills', variable)`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L53`](../probes/variables-and-tokens.js#L53) (`directSetBoundVariableFills`, `setBoundVariableForPaint`)

**What happens:** Calling `rect.setBoundVariable('fills', colorVar)` throws `in setBoundVariable: fills and strokes variable bindings must be set on paints directly`. Unlike scalar fields such as `width` (the one scalar binding probed), paint properties bind per-paint.

**Safe pattern:** Clone the `fills` (or `strokes`) array, bind the color onto the paint object with `figma.variables.setBoundVariableForPaint()`, and reassign the array:

```js
const fills = rect.fills.slice();
fills[0] = figma.variables.setBoundVariableForPaint(fills[0], 'color', colorVar);
rect.fills = fills;
```

---

### `node.boundVariables` returns different shapes for scalar vs. array properties

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L53`](../probes/variables-and-tokens.js#L53) (`setBoundVariableForPaint`)

**What happens:** Reading `node.boundVariables.width` returns a **single** `{ type: "VARIABLE_ALIAS", id }` object, whereas `node.boundVariables.fills` returns an **array** `[{ type: "VARIABLE_ALIAS", id }]` (probed with a single bound paint). Treating `boundVariables` uniformly as either an object or an array breaks on half of Figma's bindable fields.

**Safe pattern:** Normalize each `boundVariables[field]` entry with `Array.isArray(v) ? v : [v]` when enumerating bindings, and use `variable.resolveForConsumer(node)` when you need the resolved value for the node's active mode (note that `COLOR` channel floats are stored as 32-bit floats, e.g. `0.1` reads back as `0.10000000149011612`).

---

### Writing variable aliases requires Figma's `VARIABLE_ALIAS` object

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L32`](../probes/variables-and-tokens.js#L32) (`variableAlias`)

**What happens:** `variable.setValueForMode(modeId, value)` creates an alias only when passed `{ type: 'VARIABLE_ALIAS', id: targetVariable.id }`. Passing a bare variable ID string (`"VariableID:..."`) throws `in setValueForMode: Mismatched variable resolved type for mode <modeId>` on a `COLOR` variable, and stores the literal string `"VariableID:..."` on a `STRING` variable.

**Safe pattern:** Pass the explicit `{ type: 'VARIABLE_ALIAS', id }` object for all variable types:

```js
aliasVar.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: targetVar.id });
```

---

### `collection.addMode()` limits are enforced only at runtime — roll back partial creates

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design (Pro Plan, hit 10-mode ceiling)
- **Probe:** [`probes/variables-and-tokens.js#L82`](../probes/variables-and-tokens.js#L82) (`modeLimit`)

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

### FigJam has no `figma.variables` and Dev Mode is read-only, but Slides supports local variables

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, Dev Mode, FigJam and Slides (`manifest.json` `editorType: ["figma", "figjam", "slides", "dev"]`)
- **Probe:** [`probes/multi-editor/code.js#L22`](../probes/multi-editor/code.js#L22) (`editorSurface`), [`probes/multi-editor/code.js#L75`](../probes/multi-editor/code.js#L75) (`variablesApis`)

**What happens:** Variables support differs in three ways across editors:
1. **FigJam:** `figma.variables` itself is `undefined`, so `figma.variables.getLocalVariablesAsync()` throws `cannot read property 'getLocalVariablesAsync' of undefined`.
2. **Dev Mode:** `getLocalVariablesAsync()` resolves to an array, but `createVariableCollection()` throws `in createVariableCollection: Can't call "createVariableCollection" in read-only mode`.
3. **Slides:** behaves like Design. Both the read and `createVariableCollection()` work.

**Safe pattern:** Check `figma.variables` before reading, and check `figma.editorType !== 'dev'` before writing. Don't gate on `figma.editorType === 'figma'`, which needlessly locks out Slides. See [multi-editor-and-dev-mode.md](multi-editor-and-dev-mode.md) for the full editor matrix.
