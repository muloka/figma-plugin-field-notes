# Components, properties, slots & annotations

Runtime traps with suffixed component property keys, reading definitions on variants, `combineAsVariants` name parsing, Figma Slots (`SlotNode`), and annotations read/write asymmetry.

---

### `instance.setProperties()` requires suffixed keys for `TEXT`/`BOOLEAN`/`INSTANCE_SWAP`, unsuffixed keys for `VARIANT`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L15`](../probes/components-and-slots.js#L15)

**What happens:** `addComponentProperty('Label', 'TEXT', 'Click')` returns a suffixed key such as `"Label#2030:0"` (same for `BOOLEAN`, `INSTANCE_SWAP`, and `SLOT`), whereas `VARIANT` properties have **unsuffixed** keys (e.g., `"Size"`). Passing the bare display name `{ Label: 'Updated' }` to `instance.setProperties()` throws `in setProperties: Could not find a component property with name: 'Label'`.

**Safe pattern:** Always read the exact keys from `componentPropertyDefinitions` (or `instance.componentProperties`) — or store the key returned by `addComponentProperty()` — before calling `instance.setProperties()`.

---

### `componentPropertyDefinitions` throws on variant `COMPONENT` nodes inside a `COMPONENT_SET`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L57`](../probes/components-and-slots.js#L57)

**What happens:** Accessing `variant.componentPropertyDefinitions` on a `COMPONENT` whose parent is a `COMPONENT_SET` throws `in get_componentPropertyDefinitions: Can only get component property definitions of a component set or non-variant component`.

**Safe pattern:** Check `node.parent && node.parent.type === 'COMPONENT_SET'` and read `node.parent.componentPropertyDefinitions` instead:

```js
const owner = node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : node;
const defs = owner.componentPropertyDefinitions;
```

---

### `addComponentProperty()` rejects an empty string default for `VARIANT`

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L65`](../probes/components-and-slots.js#L65)

**What happens:** Calling `set.addComponentProperty('Tone', 'VARIANT', '')` throws `in addComponentProperty: Component property default value cannot be empty`.

**Safe pattern:** Validate that `defaultValue` is a non-empty string before calling `addComponentProperty()` for `VARIANT` (and `TEXT`/`INSTANCE_SWAP`) properties.

---

### `combineAsVariants()` derives axes by parsing `=` and `,` out of component names

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L73`](../probes/components-and-slots.js#L73)

**What happens:** Figma derives variant axes directly from each child component's `name` using `Prop=Value, Prop2=Value2` syntax. Passing components named `"Primary"` and `"Secondary"` renames them to `"Property 1=Primary"` and `"Property 1=Secondary"` and creates a `"Property 1"` axis. Stray `=` or `,` characters inside axis names or values silently create bogus axes.

**Safe pattern:** Validate that axis names and values contain neither `=` nor `,`, format component names as `Axis=Value` before calling `figma.combineAsVariants()`, and snapshot original names so you can restore them if combining fails.

---

### Figma Slots (`SlotNode`): `createSlot()` lives on `COMPONENT`, `setProperties()` cannot edit slot content, and clones keep their old coordinates

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L87`](../probes/components-and-slots.js#L87)

**What happens:** Three traps around `SlotNode`:
1. `createSlot()` exists on `COMPONENT` nodes (both standalone and variants inside a `COMPONENT_SET`), **not** on `COMPONENT_SET` (`typeof set.createSlot === 'undefined'`).
2. Trying to populate a slot via `instance.setProperties({ 'Content#...': ... })` throws `in setProperties: Slot component property values cannot be edited`.
3. Cloning a node (say at `x=99, y=77`) and calling `instSlot.appendChild(cloned)` inside a `NONE`-layout slot leaves `cloned` at `(99, 77)` — often outside the slot's bounds and clipped invisible.

**Safe pattern:** Call `variant.createSlot()` on each `COMPONENT`; populate an instance's slot by finding its `SLOT` child node and calling `slotNode.appendChild(child)`; validate source nodes before clearing existing slot children; and reset `child.x = 0; child.y = 0` when `slotNode.layoutMode === 'NONE'`.

---

### Annotations return both `label` and `labelMarkdown` on read, but reject writing both

- **Verified:** 2026-12-03 · Figma Desktop (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L125`](../probes/components-and-slots.js#L125)

**What happens:** Writing `node.annotations = [{ labelMarkdown: '**Bold note**' }]` causes Figma to populate **both** `{ label: 'Bold note', labelMarkdown: '**Bold note**' }` when you read `node.annotations` back. Writing that exact read-back array back to `node.annotations` throws `Property "annotations" failed validation: Only one of label or labelMarkdown should be given. at index 0`.

**Safe pattern:** Before writing annotations back (such as in a read-modify-write update), strip `label` whenever `labelMarkdown` is present:

```js
const clean = existing.map(function(a) {
  return a.labelMarkdown ? { labelMarkdown: a.labelMarkdown, categoryId: a.categoryId, properties: a.properties } : a;
});
```
