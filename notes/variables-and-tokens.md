# Variables & tokens

Runtime traps when binding variables to paints, inspecting `boundVariables`, writing aliases, hitting plan mode ceilings, and checking `editorType`.

---

### Paint variable bindings cannot use `node.setBoundVariable('fills', variable)`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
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

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L53`](../probes/variables-and-tokens.js#L53) (`setBoundVariableForPaint`)

**What happens:** Reading `node.boundVariables.width` returns a **single** `{ type: "VARIABLE_ALIAS", id }` object, whereas `node.boundVariables.fills` returns an **array** `[{ type: "VARIABLE_ALIAS", id }]` (probed with a single bound paint). Treating `boundVariables` uniformly as either an object or an array breaks on half of Figma's bindable fields.

**Safe pattern:** Normalize each `boundVariables[field]` entry with `Array.isArray(v) ? v : [v]` when enumerating bindings, and use `variable.resolveForConsumer(node)` when you need the resolved value for the node's active mode (note that `COLOR` channel floats are stored as 32-bit floats, e.g. `0.1` reads back as `0.10000000149011612`).

---

### Writing variable aliases requires Figma's `VARIABLE_ALIAS` object

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L32`](../probes/variables-and-tokens.js#L32) (`variableAlias`)

**What happens:** `variable.setValueForMode(modeId, value)` creates an alias only when passed `{ type: 'VARIABLE_ALIAS', id: targetVariable.id }`. Passing a bare variable ID string (`"VariableID:..."`) throws `in setValueForMode: Mismatched variable resolved type for mode <modeId>` on a `COLOR` variable, and stores the literal string `"VariableID:..."` on a `STRING` variable.

**Safe pattern:** Pass the explicit `{ type: 'VARIABLE_ALIAS', id }` object for all variable types:

```js
aliasVar.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: targetVar.id });
```

---

### `collection.addMode()` limits are enforced only at runtime — roll back partial creates

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design (Pro Plan, hit 10-mode ceiling)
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

---

### `setBoundVariableForEffect()` returns the effect with `spread: 0`, whichever field you bind

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L100`](../probes/variables-and-tokens.js#L100) (`effectBindingSpread`)

**What happens:**
- A drop shadow with `spread: 4`, passed to `figma.variables.setBoundVariableForEffect()`, came back with `spread: 0` whether the bound field was `color`, `radius` or `spread`. An inner shadow with `color` bound did the same (the only field tried on it). Nothing threw, the binding was in place, and the object passed in still had `spread: 4`.
- Writing the returned effect to `node.effects` or to an effect style's `effects` saved `spread: 0`. Only with `spread` itself bound did the node and the style read back a spread: the variable's value.
- Binding the effect read back from `node.effects[0]`, which had `spread: 4`, also returned `spread: 0`.
- With `color` bound, the node and the style read back the variable's colour on the drop shadow. On the inner shadow they read back the colour passed in, with the binding present. What the canvas draws for that inner shadow wasn't checked.

**Safe pattern:** After binding, copy `spread` back onto the returned effect before you write it. For an inner shadow, also write the variable's resolved colour, so reads of `effect.color` match the binding. In the probe this kept the spread, the colour and the binding, on both kinds of shadow:

```js
let effect = figma.variables.setBoundVariableForEffect(shadow, 'color', colorVar);
if (shadow.spread !== undefined) effect = { ...effect, spread: shadow.spread };
if (effect.type === 'INNER_SHADOW') effect.color = colorVar.resolveForConsumer(node).value;
node.effects = [effect];
```

---

### Binding `cornerRadius` binds the four corners, and `setBoundVariable('cornerRadius', null)` doesn't unbind them

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L192`](../probes/variables-and-tokens.js#L192) (`cornerRadiusBinding`)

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

- Don't rely on a variable's `scopes` to stop a script from binding it to the wrong field. Check `variable.scopes` yourself if it matters.

---

### `setBoundVariable(field, null)` doesn't clear a text binding that covers only part of the text

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/variables-and-tokens.js#L270`](../probes/variables-and-tokens.js#L270) (`textRangeBindingClear`)

**What happens:**
- On the text `Hello world`, `setRangeBoundVariable(0, 5, 'fontSize', v)` bound the first word. `getRangeBoundVariable()` over the whole text then returned `figma.mixed`, and `fontSize` read `figma.mixed`.
- `setBoundVariable('fontSize', null)` then didn't throw and changed nothing. `setRangeBoundVariable(…, 'fontSize', null)` cleared it, over the bound range or over the whole text. `fontSize` still read `figma.mixed` afterwards, so the first word kept its size, now unbound.
- When the binding covered all of the text, whether it was made with `setRangeBoundVariable()` over the whole range or with `setBoundVariable()`, `setBoundVariable('fontSize', null)` cleared it.
- `getStyledTextSegments(['boundVariables'])` showed which range was bound: one segment `0–5` with `boundVariables.fontSize`, one `5–11` without.

**Safe pattern:** Check `getRangeBoundVariable(0, node.characters.length, field)` first. If it returns `figma.mixed`, part of the text is bound: clear it with `setRangeBoundVariable(0, node.characters.length, field, null)`, as the probe did. Otherwise `setBoundVariable(field, null)` clears it. Skip empty text, because a range with `start >= end` throws (see [text-ranges-and-geometry.md](text-ranges-and-geometry.md)). `getStyledTextSegments(['boundVariables'])` lists the bound ranges.

---

### A stroke bound under a frame's explicit mode shows that mode's value, whether the mode was set before or after the child was added

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/pixel-sampling/code.js#L299`](../probes/pixel-sampling/code.js#L299) (`boundStrokeExplicitModeFirst`)

**What happens:** The probe made a collection with modes A (red) and B (blue) and one `COLOR` variable. It set explicit mode B on a frame, then added a child rectangle and bound its stroke with `figma.variables.setBoundVariableForPaint(paint, 'color', variable)`, passing a green paint:
- `strokes[0].color` read back blue (mode B), not the green passed in. `variable.resolveForConsumer(rect)` returned blue, and the child's `resolvedVariableModes` gave mode B.
- The stroke was blue in a 1× PNG from `exportAsync()`, both straight away and 1 s later, and on the canvas, which was checked by eye.
- Clearing the frame's explicit mode and setting B again changed nothing. A control frame, where the child was bound first and mode B set after, matched.

Unlike the inner shadow in [the effect-binding entry](#setboundvariableforeffect-returns-the-effect-with-spread-0-whichever-field-you-bind), the bound stroke reads back the variable's value, not the colour passed in.

**Field-observed, not reproduced by the probe:** a field report said a bound stroke kept a stale colour on a frame whose explicit modes were set before its children were added.

**Safe pattern:** The order didn't matter here: set the mode, add the child, then bind, or add the child, bind, then set the mode. Binding before `appendChild()` wasn't tested. To check the mode's colour in the API, read `strokes[0].color` or `variable.resolveForConsumer(node)`. Both matched the drawn stroke in the probe. If a stale colour turns up anyway, note the steps that led to it, since this probe's steps didn't produce one.
