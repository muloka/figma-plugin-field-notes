# Components, properties, slots & annotations

Runtime traps with suffixed component property keys, reading definitions on variants, `combineAsVariants` name parsing, Figma Slots (`SlotNode`: per-variant properties, renames, instance content and `resetSlot()`, definitions and limits, nesting), and annotations read/write asymmetry.

---

### `instance.setProperties()` requires suffixed keys for `TEXT`/`BOOLEAN`/`INSTANCE_SWAP`, unsuffixed keys for `VARIANT`

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L17`](../probes/components-and-slots.js#L17) (`propertyKeys`), [`probes/components-and-slots.js#L116`](../probes/components-and-slots.js#L116) (`slots`), [`probes/components-and-slots.js#L200`](../probes/components-and-slots.js#L200) (`variantClone`)
- **APIs:** `InstanceNode.setProperties`, `ComponentPropertiesMixin.addComponentProperty`, `ComponentPropertiesMixin.componentPropertyDefinitions`, `InstanceNode.componentProperties`, `ComponentNode.createSlot`

**What happens:** `addComponentProperty('Label', 'TEXT', 'Click')` returns a suffixed key such as `"Label#42:0"`, whereas `VARIANT` properties have **unsuffixed** keys (e.g., `"Size"`). `addComponentProperty()` returned suffixed keys for `TEXT`, `BOOLEAN` and `INSTANCE_SWAP`, and a slot made with `createSlot()` got one too. Passing the bare display name `{ Label: 'Updated' }` to `instance.setProperties()` throws `in setProperties: Could not find a component property with name: 'Label'`. `setProperties()` accepted suffixed `TEXT` and `BOOLEAN` keys and an unsuffixed `VARIANT` key; an `INSTANCE_SWAP` key wasn't passed to it.

**Safe pattern:** Always read the exact keys from `componentPropertyDefinitions` (or `instance.componentProperties`) — or store the key returned by `addComponentProperty()` — before calling `instance.setProperties()`.

---

### `componentPropertyDefinitions` throws on variant `COMPONENT` nodes inside a `COMPONENT_SET`

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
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

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L67`](../probes/components-and-slots.js#L67) (`emptyDefaults`)
- **APIs:** `ComponentSetNode.addComponentProperty`

**What happens:** Calling `set.addComponentProperty('Tone', 'VARIANT', '')` throws `in addComponentProperty: Component property default value cannot be empty`, whereas `set.addComponentProperty('EmptyText', 'TEXT', '')` succeeds.

**Safe pattern:** Validate that `defaultValue` is a non-empty string before calling `addComponentProperty()` for `VARIANT` properties.

---

### `combineAsVariants()` parses `=` and `,` out of component names (and stray commas break the set)

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L85`](../probes/components-and-slots.js#L85) (`combineAsVariantsParsing`)
- **APIs:** `figma.combineAsVariants`, `ComponentSetNode.componentPropertyDefinitions`

**What happens:** Figma derives variant axes directly from each child component's `name` using `Prop=Value, Prop2=Value2` syntax. Passing components named `"Primary"` and `"Secondary"` renames them to `"Property 1=Primary"` and `"Property 1=Secondary"` under a `"Property 1"` axis. A stray comma inside a value (such as `"Size=a,b"` alongside `"Size=c"`) renames the child to `"Property 1=Size=a,b"` and leaves the `COMPONENT_SET` broken so reading `componentPropertyDefinitions` throws `in get_componentPropertyDefinitions: Component set has existing errors`.

**Safe pattern:** Validate that axis names and values contain neither `=` nor `,`, format component names as `Axis=Value` before calling `figma.combineAsVariants()`, and snapshot original names so you can restore them. `combineAsVariants()` doesn't throw on a stray comma, so read `componentPropertyDefinitions` on the new set afterwards to check that it isn't broken.

---

### Figma Slots (`SlotNode`): `createSlot()` lives on `COMPONENT`, `setProperties()` cannot edit slot content, and appended nodes keep their old coordinates

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L116`](../probes/components-and-slots.js#L116) (`slots`), [`probes/components-and-slots.js#L578`](../probes/components-and-slots.js#L578) (`slotRename`)
- **APIs:** `ComponentNode.createSlot`, `InstanceNode.setProperties`, `SlotNode.appendChild`, `SlotNode`

**What happens:** Three traps around `SlotNode`:
1. `createSlot()` works on variant `COMPONENT` nodes and on standalone ones, **not** on `COMPONENT_SET` (`typeof set.createSlot === 'undefined'`).
2. Trying to populate a slot via `instance.setProperties({ 'Content#...': ... })` throws `in setProperties: Slot component property values cannot be edited`. The typings document this refusal (as `cannotSetSlotProperty`) but not the message.
3. Appending a node at `x=99, y=77` (a clone, in the probe) to a `NONE`-layout slot with `instSlot.appendChild(cloned)` leaves it at `(99, 77)`, which can put it outside the slot's bounds. This is ordinary reparenting behavior: any `appendChild` keeps local `x`/`y` (see [nodes-layout-and-text.md](nodes-layout-and-text.md)).

**Safe pattern:** Call `createSlot()` on a `COMPONENT`, not on the `COMPONENT_SET`. To give several variants one slot, see the next entry. Populate an instance's slot by finding its `SLOT` child node and calling `slotNode.appendChild(child)`; validate source nodes before clearing existing slot children; and reset `child.x = 0; child.y = 0` when `slotNode.layoutMode === 'NONE'`.

---

### `createSlot()` on each variant makes a separate slot property, and switching variants then empties the slot

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L499`](../probes/components-and-slots.js#L499) (`slotPerVariant`)
- **APIs:** `ComponentNode.createSlot`, `InstanceNode.setProperties`, `SlotNode.componentPropertyReferences`, `ComponentSetNode.deleteComponentProperty`

**What happens:**
- The probe called `createSlot()` on both variants of a two-variant set and named both slots `Content`. The set then had two `SLOT` properties, both named `Content` but with different keys (`Content#…`). Each slot's `componentPropertyReferences` was `{ slotContentId: <its own key> }`.
- An instance of the first variant had a rectangle in its slot. Switching it to the second variant with `setProperties({ Size: 'Large' })` didn't throw. The instance's slot was still named `Content`, but it was empty, and the rectangle was removed.
- The probe renamed the second slot to `Main`, which renamed only its own property. Then it set that slot's `componentPropertyReferences` to `{ slotContentId: <first slot's key> }`. That worked, and the layer took the first property's name, `Content`. Its old property (`Main#…`) stayed on the set until `deleteComponentProperty()` removed it.
- After that, renaming the first slot renamed the one property and both slot layers. Switching variants kept the rectangle, but as a copy:
  - the rectangle the plugin had appended read `removed: true`, and the slot held a copy with the same name;
  - the reference to the instance's old slot also read `removed: true`.
- `slotContentId` isn't in `@figma/plugin-typings`. They type `componentPropertyReferences` as `{ visible?, characters?, mainComponent? }` or `null`, so TypeScript needs a cast to read or write it.

**Safe pattern:** For a slot that every variant shares, create it on each variant. Then point every slot at one property and delete the rest. Read the keys again after any rename (see the next entry). After `setProperties()` switches the variant, find the slot and its children again instead of reusing references to them.

```js
const set = variants[0].parent;
const [first, ...rest] = variants.map((v) => v.createSlot());
const sharedKey = first.componentPropertyReferences.slotContentId;
for (const slot of rest) {
  const orphan = slot.componentPropertyReferences.slotContentId;
  slot.componentPropertyReferences = { slotContentId: sharedKey };
  set.deleteComponentProperty(orphan);
}
```

---

### Renaming a slot layer renames its property and changes the property's key

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L578`](../probes/components-and-slots.js#L578) (`slotRename`), [`probes/components-and-slots.js#L499`](../probes/components-and-slots.js#L499) (`slotPerVariant`)
- **APIs:** `SlotNode.name`, `SlotNode.componentPropertyReferences`, `ComponentPropertiesMixin.editComponentProperty`, `ComponentPropertiesMixin.componentPropertyDefinitions`, `ComponentPropertiesMixin.deleteComponentProperty`

**What happens:**
- `createSlot()` on a standalone component made a layer named `Slot` and a property keyed like `Slot#12:34`.
- Setting `slot.name = 'Body'` renamed the property. Its key became `Body#12:34`: the id after `#` stayed the same, and the old key was gone from `componentPropertyDefinitions`.
- In the per-variant check, the probe passed `deleteComponentProperty()` a key it had read before the second slot was renamed from `Content` to `Main`. It threw `in deleteComponentProperty: Could not find a component property with name: 'Content#…'`.
- It works the other way too: `editComponentProperty(key, { name: 'Footer' })` returned `Footer#12:34` and renamed the slot layer to `Footer`.
- Renaming an instance's slot layer worked, and it didn't change the main component's layer or property.

**Safe pattern:** Don't keep a slot's property key across a rename. Read it again from `slot.componentPropertyReferences.slotContentId`, or keep the key that `editComponentProperty()` returns.

---

### An instance's slot content isn't an override: `removeOverrides()` keeps it, and an edited slot stops picking up the main slot's new children

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L617`](../probes/components-and-slots.js#L617) (`slotReset`), [`probes/components-and-slots.js#L932`](../probes/components-and-slots.js#L932) (`slotInstanceReads`)
- **APIs:** `SlotNode.resetSlot`, `InstanceNode.removeOverrides`, `InstanceNode.overrides`, `BaseNodeMixin.remove`, `SlotNode.appendChild`

**What happens:** The main component's slot held a rectangle named `Default`. An instance showed it as an instance sublayer, with an `I…` id.
- **Removing:** in the instance's slot, `.remove()` on the inherited `Default` worked. Outside a slot, `.remove()` on an inherited layer throws `in remove: Removing this node is not allowed`.
- **`resetSlot()`:**
  - On an instance's slot whose `Default` had been removed and that had an added ellipse, it brought `Default` back and removed the ellipse. The slot kept its id.
  - In another check it also removed an added instance of another component.
  - On the main component's own slot, it changed nothing and didn't throw.
- **Overrides:** with a rectangle added to its slot, the instance's `overrides` list was empty, and `removeOverrides()` left the slot's children as they were.
- **Later edits to the main slot:** the main slot then gained a child, `Later`.
  - An untouched instance showed `Default, Later`.
  - An instance whose slot had an added child `Own` showed `Default, Own`.
  - An instance whose slot's `Default` had been removed showed nothing.
  - Neither edited instance got `Later`, in the same turn or after the plugin yielded for 250 ms.
- **Resetting them:** on the instance with `Default` removed, `resetSlot()` gave `Default, Later`. On the instance with the added child, see the next entry.

**Safe pattern:** To undo what a plugin put in an instance's slot, call `slot.resetSlot()`, except in the case the next entry describes. `removeOverrides()` won't do it, and `instance.overrides` won't show it. An instance whose slot was edited, by adding or removing a child, doesn't receive children added to the main slot later.

---

### `resetSlot()` on an edited slot that missed the main slot's new children lists the old inherited child as a removed node, and reading its `name` throws

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L617`](../probes/components-and-slots.js#L617) (`slotReset`), [`probes/components-and-slots.js#L932`](../probes/components-and-slots.js#L932) (`slotInstanceReads`)
- **APIs:** `SlotNode.resetSlot`, `SlotNode.children`, `BaseNodeMixin.removed`, `BaseNodeMixin.name`, `InstanceNode.findAll`

**What happens:** This is the setup from the previous entry. The main slot held `Default`. An instance's slot kept its inherited `Default` and got an added rectangle, `Own`. Then the main slot gained `Later`, which the instance didn't show. `resetSlot()` on the instance's slot didn't throw. Afterwards:
- `Own` read `removed: true` and was gone from `slot.children`, as expected.
- `slot.children` had two entries:
  - The instance's old `Default`, the same id read before the reset, now `removed: true`. Its `id`, `type` and `removed` read normally. Reading its `name` threw `in get_name: The node (instance sublayer or table cell) with id "…" does not exist`.
  - `Later`, which read normally.
- No live `Default` was in the list.
- `instance.findAll()` returned the removed node too.

The result was the same whether `resetSlot()` ran in the same turn as the main slot's edit or after the plugin had yielded for 250 ms. Each list was unchanged 250 ms after its reset.

It didn't happen in three related cases:
- On an untouched instance, the slot read `Default, Later` normally.
- On an instance whose only edit was removing `Default`, `resetSlot()` gave `Default, Later` normally.
- In another check, a slot that kept its inherited child and had one added, with no change to the main slot, read normally after `resetSlot()`. That slot held instances rather than rectangles.

The probe didn't look at the canvas. It didn't check whether a later plugin run sees the list correctly, or whether a node from `getNodeByIdAsync()` would help.

**Safe pattern:** After `resetSlot()`, check `child.removed` before reading anything else on a slot's children, and skip removed ones. Do the same inside a `findAll()` callback: Figma calls it for the removed node too, and the callback throws if it reads `name` first. Don't trust the slot's `children` list after this kind of reset. It held no live copy of the inherited child.

---

### A `SLOT` property has no `defaultValue`, and its `slotSettings` limits are reported on instances but not enforced

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L834`](../probes/components-and-slots.js#L834) (`slotDefinition`), [`probes/components-and-slots.js#L499`](../probes/components-and-slots.js#L499) (`slotPerVariant`)
- **APIs:** `ComponentPropertiesMixin.componentPropertyDefinitions`, `ComponentPropertyDefinitions`, `ComponentPropertiesMixin.editComponentProperty`, `SlotSettings`, `SlotNode.limitViolations`, `SlotNode.appendChild`, `ComponentPropertiesMixin.addComponentProperty`, `ComponentNode.createSlot`

**What happens:**
- **Fields:** a new slot's definition has only `type`, `description` and `preferredValues` (`[]`).
  - `description` is `null`, though the typings declare `description?: string`.
  - There's no `defaultValue`, though the typings declare `defaultValue: string | boolean` on every definition.
  - There's no `slotSettings` until you set some.
  - `editComponentProperty(key, { description: 'Main content' })` works.
- **Settings:** `editComponentProperty(key, { slotSettings: { minChildren: 1, maxChildren: 2 } })` stored all five settings. The three not passed (`stretchChildOnInsert`, `displayEmptyByDefault`, `allowPreferredValuesOnly`) read `false`.
- **Limits:**
  - The main component's empty slot read `limitViolations: []` with `minChildren: 1`. The typings describe `BELOW_MIN` as "the slot has fewer children than its configured `minChildren`".
  - An instance's slot read `['BELOW_MIN']` when empty and `['ABOVE_MAX']` with three children.
  - `appendChild()` still accepted a fourth child.
- **Preferred values:** the probe then set `preferredValues: [{ type: 'COMPONENT', key: preferred.key }]` and `slotSettings: { minChildren: null, maxChildren: null, allowPreferredValuesOnly: true }`, which cleared `minChildren` and `maxChildren`.
  - An instance's slot holding an instance of that component read `[]`.
  - Appending an instance of another component worked and read `['HAS_NON_PREFERRED']`.
  - A plain rectangle on its own, in another instance's slot, also worked and read `['HAS_NON_PREFERRED']`.
- **Adding a `SLOT` property directly:** `addComponentProperty('Content', 'SLOT', '')` on a component that already had a `Content` slot returned a new, different key and made no slot layer. The same happened on a component set. Nothing uses such a property until a slot points at it.

**Safe pattern:**
- Don't read `defaultValue` from a `SLOT` definition, and allow for a `null` `description` and a missing `slotSettings`.
- The API doesn't enforce limits or preferred values. Read `limitViolations` on the instance's slot after you fill it; the main component's slot read `[]` here.
- Use `createSlot()` to get a property and a slot layer together.

---

### A slot put inside another slot, or whose property was deleted, shows in instances as a plain frame, and a slot refuses main components

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L760`](../probes/components-and-slots.js#L760) (`slotNesting`), [`probes/components-and-slots.js#L834`](../probes/components-and-slots.js#L834) (`slotDefinition`)
- **APIs:** `SlotNode.appendChild`, `SlotNode.componentPropertyReferences`, `ComponentPropertiesMixin.deleteComponentProperty`

**What happens:**
- **A slot in a slot:** appending a second slot from `createSlot()` into another slot of the same component worked.
  - The inner slot's `componentPropertyReferences` went from `{ slotContentId }` to `{}`, though it stayed `type: 'SLOT'`.
  - Its property stayed on the component, with nothing using it.
  - Instances showed it as a `FRAME`.
  - Moving it on into a plain frame didn't bring the link back.
- **A slot moved into a plain frame:** a slot that was still linked, moved straight into a plain frame inside the component, kept its link. Instances showed it as a `SLOT` inside that frame.
- **A deleted property:** `deleteComponentProperty()` on the property a slot uses worked. The layer stayed a `SLOT` with its children and `componentPropertyReferences: {}`, and an existing instance showed it as a `FRAME` with the same children.
- **What a slot refuses:**
  - Appending a main component into a slot throws `in appendChild: Cannot move node. Node is not allowed SLOT node`, whether the slot is in the main component or in an instance.
  - Appending an instance of the slot's own component into the main component's slot throws the same error. Into an instance's slot, it's accepted.
  - Instances of another component were accepted in both kinds of slot.

**Safe pattern:**
- Keep slots out of other slots; a plain frame is fine.
- After moving a slot or deleting a property, check that `slot.componentPropertyReferences?.slotContentId` is still set. Instances show a `SLOT` layer whose references are `{}` as a plain frame.
- To put a component in a slot, append an instance of it. In the main component's slot, it can't be an instance of that same component.

---

### Annotations return both `label` and `labelMarkdown` on read, but reject writing both

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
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

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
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

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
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

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L391`](../probes/components-and-slots.js#L391) (`defaultVariant`)
- **APIs:** `ComponentSetNode.defaultVariant`, `figma.combineAsVariants`

**What happens:** The probe moved three 40×40 variants around a set without auto layout and read `defaultVariant` after each move:
- The top-left variant was the default when it was the middle child, so neither `children[0]` nor the last child (the top row of the layers panel).
- With 40×40 variants, one 50 px higher (no vertical overlap) beat one further left, while one only 10 px lower (overlapping vertically) won by being further left. Whether the cutoff is vertical overlap or a fixed y tolerance wasn't measured.
- In a single row, the leftmost variant was the default. Reordering the layers so another variant became `children[0]` didn't change it.
- Straight after `combineAsVariants()`, all three variants sat at 0,0, and the default was the variant created and passed first. With all three moved back to 0,0 after the layers were reordered, the default was still that variant, not the new `children[0]`.

**Safe pattern:** To choose the default variant, move it above and to the left of every other variant in the set. Reordering layers doesn't change it, and `children[0]` isn't necessarily the default, so read `defaultVariant`. The probe didn't try sets with auto layout.
