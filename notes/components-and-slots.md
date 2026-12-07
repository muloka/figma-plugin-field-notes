# Components, properties, slots & annotations

Runtime traps with suffixed component property keys, reading definitions on variants, `combineAsVariants` name parsing, Figma Slots (`SlotNode`), and annotations read/write asymmetry.

---

### `instance.setProperties()` requires suffixed keys for `TEXT`/`BOOLEAN`/`INSTANCE_SWAP`, unsuffixed keys for `VARIANT`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L17`](../probes/components-and-slots.js#L17) (`propertyKeys`), [`probes/components-and-slots.js#L116`](../probes/components-and-slots.js#L116) (`slots`), [`probes/components-and-slots.js#L200`](../probes/components-and-slots.js#L200) (`variantClone`)
- **APIs:** `InstanceNode.setProperties`, `ComponentPropertiesMixin.addComponentProperty`, `ComponentPropertiesMixin.componentPropertyDefinitions`, `InstanceNode.componentProperties`, `ComponentNode.createSlot`

**What happens:** `addComponentProperty('Label', 'TEXT', 'Click')` returns a suffixed key such as `"Label#42:0"`, whereas `VARIANT` properties have **unsuffixed** keys (e.g., `"Size"`). `addComponentProperty()` returned suffixed keys for `TEXT`, `BOOLEAN` and `INSTANCE_SWAP`, and a slot made with `createSlot()` got one too. Passing the bare display name `{ Label: 'Updated' }` to `instance.setProperties()` throws `in setProperties: Could not find a component property with name: 'Label'`. `setProperties()` accepted suffixed `TEXT` and `BOOLEAN` keys and an unsuffixed `VARIANT` key; an `INSTANCE_SWAP` key wasn't passed to it.

**Safe pattern:** Always read the exact keys from `componentPropertyDefinitions` (or `instance.componentProperties`) — or store the key returned by `addComponentProperty()` — before calling `instance.setProperties()`.

---

### `componentPropertyDefinitions` throws on variant `COMPONENT` nodes inside a `COMPONENT_SET`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L59`](../probes/components-and-slots.js#L59) (`variantPropertyDefs`)
- **APIs:** `ComponentNode.componentPropertyDefinitions`, `ComponentSetNode.componentPropertyDefinitions`

**What happens:** Accessing `variant.componentPropertyDefinitions` on a `COMPONENT` whose parent is a `COMPONENT_SET` throws `in get_componentPropertyDefinitions: Can only get component property definitions of a component set or non-variant component`.

**Safe pattern:** Check `node.parent && node.parent.type === 'COMPONENT_SET'` and read `node.parent.componentPropertyDefinitions` instead:

```js
const owner = node.parent && node.parent.type === 'COMPONENT_SET' ? node.parent : node;
const defs = owner.componentPropertyDefinitions;
```

---

### `addComponentProperty()` rejects an empty string default for `VARIANT` (but allows it for `TEXT`)

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L67`](../probes/components-and-slots.js#L67) (`emptyDefaults`)
- **APIs:** `ComponentSetNode.addComponentProperty`

**What happens:** Calling `set.addComponentProperty('Tone', 'VARIANT', '')` throws `in addComponentProperty: Component property default value cannot be empty`, whereas `set.addComponentProperty('EmptyText', 'TEXT', '')` succeeds.

**Safe pattern:** Validate that `defaultValue` is a non-empty string before calling `addComponentProperty()` for `VARIANT` properties.

---

### `combineAsVariants()` parses `=` and `,` out of component names (and stray commas break the set)

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L85`](../probes/components-and-slots.js#L85) (`combineAsVariantsParsing`)
- **APIs:** `figma.combineAsVariants`, `ComponentSetNode.componentPropertyDefinitions`

**What happens:** Figma derives variant axes directly from each child component's `name` using `Prop=Value, Prop2=Value2` syntax. Passing components named `"Primary"` and `"Secondary"` renames them to `"Property 1=Primary"` and `"Property 1=Secondary"` under a `"Property 1"` axis. A stray comma inside a value (such as `"Size=a,b"` alongside `"Size=c"`) renames the child to `"Property 1=Size=a,b"` and leaves the `COMPONENT_SET` broken so reading `componentPropertyDefinitions` throws `in get_componentPropertyDefinitions: Component set has existing errors`.

**Safe pattern:** Validate that axis names and values contain neither `=` nor `,`, format component names as `Axis=Value` before calling `figma.combineAsVariants()`, and snapshot original names so you can restore them. `combineAsVariants()` doesn't throw on a stray comma, so read `componentPropertyDefinitions` on the new set afterwards to check that it isn't broken.

---

### Figma Slots (`SlotNode`): `createSlot()` lives on `COMPONENT`, `setProperties()` cannot edit slot content, and appended nodes keep their old coordinates

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L116`](../probes/components-and-slots.js#L116) (`slots`)
- **APIs:** `ComponentNode.createSlot`, `InstanceNode.setProperties`, `SlotNode.appendChild`, `SlotNode`

**What happens:** Three traps around `SlotNode`:
1. `createSlot()` exists on variant `COMPONENT` nodes (and is typed on standalone `COMPONENT` nodes), **not** on `COMPONENT_SET` (`typeof set.createSlot === 'undefined'`).
2. Trying to populate a slot via `instance.setProperties({ 'Content#...': ... })` throws `in setProperties: Slot component property values cannot be edited`.
3. Appending a node at `x=99, y=77` (a clone, in the probe) to a `NONE`-layout slot with `instSlot.appendChild(cloned)` leaves it at `(99, 77)`, which can put it outside the slot's bounds. This is ordinary reparenting behavior: any `appendChild` keeps local `x`/`y` (see [nodes-layout-and-text.md](nodes-layout-and-text.md)).

**Safe pattern:** Call `createSlot()` on a `COMPONENT`, not on the `COMPONENT_SET` (the probe called it on one variant of a set; calling it on several variants of one set wasn't tried); populate an instance's slot by finding its `SLOT` child node and calling `slotNode.appendChild(child)`; validate source nodes before clearing existing slot children; and reset `child.x = 0; child.y = 0` when `slotNode.layoutMode === 'NONE'`.

---

### Annotations return both `label` and `labelMarkdown` on read, but reject writing both

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L157`](../probes/components-and-slots.js#L157) (`annotations`)
- **APIs:** `AnnotationsMixin.annotations`, `Annotation`

**What happens:** Writing `node.annotations = [{ labelMarkdown: '**Bold note**' }]` causes Figma to return **both** `label` and `labelMarkdown` keys (`Object.keys(readBack[0]) === ['label', 'labelMarkdown']`) when you read `node.annotations` back. Writing that exact read-back array back to `node.annotations` throws `in set_annotations: Property "annotations" failed validation: Only one of label or labelMarkdown should be given. at index 0`.

**Safe pattern:** Before writing annotations back, strip `label` whenever `labelMarkdown` is present and copy optional fields (`categoryId`, `properties`) only when defined:

```js
const clean = existing.map(function(a) {
  const out = {};
  if (a.labelMarkdown !== undefined) out.labelMarkdown = a.labelMarkdown;
  else if (a.label !== undefined) out.label = a.label;
  if (a.categoryId !== undefined) out.categoryId = a.categoryId;
  if (a.properties !== undefined) out.properties = a.properties;
  return out;
});
```

---

### `clone()` on a variant puts the copy on the page and empties its children's `componentPropertyReferences`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L200`](../probes/components-and-slots.js#L200) (`variantClone`)
- **APIs:** `ComponentNode.clone`, `SceneNodeMixin.componentPropertyReferences`, `InstanceNode.setProperties`

**What happens:**
- The probe built a two-variant set whose children used a `TEXT` property (`characters`), a `BOOLEAN` property (`visible`) and an `INSTANCE_SWAP` property (`mainComponent`). `variant.clone()` returned a `COMPONENT` whose parent was the page, not the set. It kept the variant's name, and the set still had two variants.
- Every child of the copy had `componentPropertyReferences` set to `{}`.
- Moving the copy into the set with `appendChild()` and renaming it to `State=pressed` didn't bring the references back. The set's property definitions didn't change.
- On an instance of the copy, `setProperties()` with the label and badge properties didn't throw and changed nothing: the label kept its old text and the badge stayed visible. The same call on an instance of the original variant worked.
- Copying each child's `componentPropertyReferences` from the matching child of the original variant made the copy's instances follow `setProperties()` again.

**Safe pattern:** After cloning a variant, move the copy into the set, then copy the references across. The probe matched children by name; with nested layers or repeated names, match by path instead.

```js
const copy = variant.clone();
variant.parent.appendChild(copy);
for (const child of copy.children) {
  const source = variant.findChild((n) => n.name === child.name);
  if (source && source.componentPropertyReferences) {
    child.componentPropertyReferences = source.componentPropertyReferences;
  }
}
```

---

### `documentationLinks` takes at most one link, and `descriptionMarkdown` escapes a spaced `*` and flattens 2-space nesting

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L299`](../probes/components-and-slots.js#L299) (`componentDocs`)
- **APIs:** `ComponentNode.documentationLinks`, `ComponentSetNode.documentationLinks`, `ComponentNode.descriptionMarkdown`, `ComponentNode.description`

**What happens:**
- **Links:** a one-link list works on a plain component, a variant and a component set. On the plain component, `documentationLinks = []` also works, and a two-link list throws `in set_documentationLinks: Documentation links API takes a list of size 0 or 1` and leaves the old link in place.
- **Markdown kept as written:** bold, `- ` bullets, inline code, links, lists nested by 4 spaces, and asterisks that parse as emphasis (`file*name and other*thing`, `a *b* c`) read back from `descriptionMarkdown` unchanged.
- **Markdown that changes:** a `*` with a space on both sides is stored escaped, so `a * b` reads back as `a \* b`. A list nested by 2 spaces is flattened: `- parent\n  - child` reads back as `- parent\n- child`.
- **`description`** is the plain text. Markup is dropped, a link keeps its text and loses its URL (`See [Docs](https://example.com/docs)` reads `See Docs`), and asterisks that parse as emphasis disappear (`file*name and other*thing` reads `filename and otherthing`). Writing `description` directly stores the text as given, and `descriptionMarkdown` then reads it back with each `*` escaped.
- **Clearing:** for both properties, `null` throws `… failed validation: Expected string, received null` and `undefined` throws `… failed validation: Required value missing`. The `descriptionMarkdown` setter's message names `"description"`. `''` clears both.
- **Variants:** after a variant's description is cleared with `''`, the variant and an instance's main component both read `''`. The API doesn't fall back to the set's description, which stays on the set.

**Field-observed, not checked by the probe:** a field report said an instance of a variant whose description was cleared shows a blank gap in the UI, not the set's description. The probe can't see the UI.

**Safe pattern:** Write `descriptionMarkdown`, keep to one documentation link, and nest lists by 4 spaces. If the text contains asterisks, read `description` back to check none were taken as emphasis. Clear with `''`, never `null`. Don't count on a variant with a cleared description showing the set's.

---

### `defaultVariant` is the top-left variant by position, not the first or last layer

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L391`](../probes/components-and-slots.js#L391) (`defaultVariant`)
- **APIs:** `ComponentSetNode.defaultVariant`, `figma.combineAsVariants`

**What happens:** The probe moved three 40×40 variants around a set without auto layout and read `defaultVariant` after each move:
- The top-left variant was the default when it was the middle child, so neither `children[0]` nor the last child (the top row of the layers panel).
- With 40×40 variants, one 50 px higher (no vertical overlap) beat one further left, while one only 10 px lower (overlapping vertically) won by being further left. Whether the cutoff is vertical overlap or a fixed y tolerance wasn't measured.
- In a single row, the leftmost variant was the default. Reordering the layers so another variant became `children[0]` didn't change it.
- Straight after `combineAsVariants()`, all three variants sat at 0,0, and the default was the variant created and passed first. With all three moved back to 0,0 after the layers were reordered, the default was still that variant, not the new `children[0]`.

**Safe pattern:** To choose the default variant, move it above and to the left of every other variant in the set. Reordering layers doesn't change it, and `children[0]` isn't necessarily the default, so read `defaultVariant`. The probe didn't try sets with auto layout.
