# Components, properties, slots & annotations

Runtime traps with suffixed component property keys, reading definitions on variants, `combineAsVariants` name parsing, Figma Slots (`SlotNode`: per-variant properties, renames, instance content and `resetSlot()`, edits that stop a slot following variants and the main component's slot, moves in slots, definitions and limits, property links, `GRID`, nesting, frames bound to a slot property, `JSON_REST_V1` exports, `getInstancesAsync()` copies outside the document), and annotations read/write asymmetry.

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

**Safe pattern:** Call `createSlot()` on a `COMPONENT`, not on the `COMPONENT_SET`. To give several variants one slot, see the next entry. Populate an instance's slot by finding its `SLOT` child node and calling `slotNode.appendChild(child)`; validate source nodes before clearing existing slot children; and reset `child.x = 0; child.y = 0` when `slotNode.layoutMode === 'NONE'`. Appending to an instance's slot is an edit, so that slot then stops following variant switches and the main component's slot (see [that entry](#editing-whats-inside-an-instances-slot-stops-it-following-variant-switches-and-the-main-components-slot)).

---

### `createSlot()` on each variant makes a separate slot property, and switching variants then empties the slot

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L499`](../probes/components-and-slots.js#L499) (`slotPerVariant`), [`probes/slot-limits.js#L1216`](../probes/slot-limits.js#L1216) (`slotsBeforeCombine`)
- **APIs:** `ComponentNode.createSlot`, `figma.combineAsVariants`, `InstanceNode.setProperties`, `SlotNode.componentPropertyReferences`, `ComponentSetNode.deleteComponentProperty`

**What happens:**
- The probe called `createSlot()` on both variants of a two-variant set and named both slots `Content`. The set then had two `SLOT` properties, both named `Content` but with different keys (`Content#…`). Each slot's `componentPropertyReferences` was `{ slotContentId: <its own key> }`.
- An instance of the first variant had a rectangle in its slot. Switching it to the second variant with `setProperties({ Size: 'Large' })` didn't throw. The instance's slot was still named `Content`, but it was empty, and the rectangle was removed.
- The probe renamed the second slot to `Main`, which renamed only its own property. Then it set that slot's `componentPropertyReferences` to `{ slotContentId: <first slot's key> }`. That worked, and the layer took the first property's name, `Content`. Its old property (`Main#…`) stayed on the set until `deleteComponentProperty()` removed it.
- After that, renaming the first slot renamed the one property and both slot layers. Switching variants kept the rectangle, but as a copy:
  - the rectangle the plugin had appended read `removed: true`, and the slot held a copy with the same name;
  - the reference to the instance's old slot also read `removed: true`.
- Slots made before combining depend on their names. A second probe called `createSlot()` on two standalone components, `Size=Small` and `Size=Large`, put a default rectangle in each slot, and then called `figma.combineAsVariants()`:
  - With both slots named `Body`, the set had one `SLOT` property, `Body`, and both slots had the same `slotContentId`. An instance of `Size=Small` with a rectangle appended to its slot kept `Small default` and that rectangle when switched to `Size=Large`.
  - With the slots named `Body` and `Content`, the set had two `SLOT` properties. The same switch dropped the rectangle: the instance showed the `Content` slot with only `Large default`. After the fix below (pointing the `Content` slot at `Body`'s key and deleting `Content`), the set had one property, and the switch kept `Small default` and the rectangle.
  - Either way, combining gave both slots new keys: neither slot's `slotContentId` matched the key read from its component before `combineAsVariants()`.
- `slotContentId` isn't in `@figma/plugin-typings`. They type `componentPropertyReferences` as `{ visible?, characters?, mainComponent? }` or `null`, so TypeScript needs a cast to read or write it.

**Safe pattern:** For a slot that every variant shares, the simplest route is to give each component's slot the same name before `combineAsVariants()`. The set then has one slot property and nothing needs rebinding. Read the slots' key again after combining, since combining changes it. For variants already in a set, create the slot on each variant, then point every slot at one property and delete the rest. Slots combined with different names need the same fix. Read the keys again after any rename (see the next entry). After `setProperties()` switches the variant, find the slot and its children again instead of reusing references to them.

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

**Safe pattern:** To undo what a plugin put in an instance's slot, call `slot.resetSlot()`, except in the case the next entry describes. `removeOverrides()` won't do it, and `instance.overrides` won't show it. An instance whose slot was edited, by adding or removing a child, doesn't receive children added to the main slot later. Other edits inside the slot, such as one child's fill, text or position, also stop it following variant switches and the main component's slot (see [that entry](#editing-whats-inside-an-instances-slot-stops-it-following-variant-switches-and-the-main-components-slot)).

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

The `reset-slot-removed-child` lint rule flags `x.resetSlot()`, where `x` is a name or a chain such as `this.slot`, followed by a read of the same `x`'s children as nodes: `x.children[…]`, an array method on `x.children` such as `map()`, `forEach()`, `filter()` or `toSorted()`, `for (… of x.children)`, `[...x.children]`, `Array.from(x.children)`, or `x.findAll()`, `findOne()`, `findChild()`, `findChildren()` or `findAllWithCriteria()`. `?.` and `!.` count as well as `.`. The read must come within 800 characters, with no `return`, `function`, reassignment of `x` or `.removed` in between, and the rule reports the `resetSlot()` line. It skips a read with `.removed` within 200 characters after it, as in a filter or a check at the top of a loop, and it doesn't flag `x.children.length`. The probe read `slot.children` and ran `instance.findAll()`; the rule flags the other reads because they go through the same list. It reads the code in order, not by scope, so a read in a later arrow function or method counts. It misses a slot reached without a name, such as `instance.findOne(…).resetSlot()`, a slot passed to a function that reads its children, children stored in a variable or destructured (`const [first] = slot.children`) before they're read, and a search from another node, such as `instance.findAll()`, which returns the removed node too.

---

### Editing what's inside an instance's slot stops it following variant switches and the main component's slot

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/slot-limits.js#L504`](../probes/slot-limits.js#L504) (`variantSwitch`), [`probes/slot-limits.js#L790`](../probes/slot-limits.js#L790) (`variantCarry`), [`probes/slot-limits.js#L951`](../probes/slot-limits.js#L951) (`editKinds`), [`probes/slot-limits.js#L855`](../probes/slot-limits.js#L855) (`moreMoves`), [`probes/slot-limits.js#L1044`](../probes/slot-limits.js#L1044) (`writeBackFollow`), [`probes/slot-limits.js#L1139`](../probes/slot-limits.js#L1139) (`nestedFollow`)
- **APIs:** `InstanceNode.setProperties`, `SlotNode.appendChild`, `BaseNodeMixin.remove`, `MinimalFillsMixin.fills`, `LayoutMixin.x`, `LayoutMixin.resize`, `TextNode.characters`, `SceneNodeMixin.visible`, `MinimalBlendMixin.opacity`

**What happens:** A set had the variants `State=rest` and `State=pressed`, sharing one slot property `Icon` (see [the per-variant entry](#createslot-on-each-variant-makes-a-separate-slot-property-and-switching-variants-then-empties-the-slot)). Each variant's slot held its own `Glyph`: grey in `rest`, blue in `pressed`.
- **Variant switches:** six instances of `rest` each got one edit in the slot. Each then switched to `pressed` and back with `setProperties({ State: … })`.

  | Edit in the instance's slot | The slot after switching to `pressed` | Source |
  | --- | --- | --- |
  | none | the blue `Glyph` from `pressed`; grey again after switching back | probe: slot-limits.js variantSwitch |
  | `Glyph` recoloured red | red `Glyph` | probe: slot-limits.js variantSwitch |
  | `Glyph` moved to `x = 7` | grey `Glyph` at `x = 7` | probe: slot-limits.js variantSwitch |
  | a child `Extra` added | grey `Glyph` and `Extra` | probe: slot-limits.js variantSwitch |
  | `Glyph` replaced by `Swapped` | `Swapped` | probe: slot-limits.js variantSwitch |
  | `Glyph` removed | empty | probe: slot-limits.js variantSwitch |

  After any edit, both switches kept the instance's own slot content. A `Glyph` whose fill wasn't edited stayed grey, from `rest`.
- **A kept slot, not a carried fill:** in a second set, `pressed`'s `Glyph` was 14 wide and had a sibling, `Pressed only`. After a recolour and a switch, the slot held a red `Glyph` 10 wide and no `Pressed only`: `rest`'s content, not a fill carried over to `pressed`'s `Glyph`.
- **Changes to the main slot:** six more instances of `rest` got the same edits. Then the main component's `Glyph` in `rest` was recoloured green, resized from 10 to 20 wide, and its slot got a new child, `Badge`. Only the untouched instance followed: a green `Glyph`, 20 wide, and `Badge`. In every edited instance, no `Badge` appeared, and where `Glyph` remained, it kept the fill it had and stayed 10 wide. That includes the instance whose only edit was a new fill, and the one whose only edit was a move.
- **More kinds of edit:** in a third set, the slot had vertical auto layout and held `Glyph`, a text layer `Label` and `Chip`, an instance of a component with a `TEXT` property. In `pressed`, `Glyph` was 14 wide, `Label` read `Pressed label`, and the slot also held `Pressed only`. Each edit went on two new instances of `rest`: one then switched to `pressed`, and the other waited for two changes to the main component. One change was outside the slot: `Backdrop`, a layer beside it, was recoloured green. The other was inside: `Badge` was added to the slot.

  | Edit in the instance's slot | After switching to `pressed` | `Badge` from the main slot | `Backdrop`'s new colour | Source |
  | --- | --- | --- | --- | --- |
  | none | `pressed`'s content | arrived | arrived | probe: slot-limits.js editKinds |
  | a child `Extra` added | `rest`'s content and `Extra` | missing | arrived | probe: slot-limits.js editKinds |
  | `Label`'s text changed | `rest`'s content, with the new text | missing | arrived | probe: slot-limits.js editKinds |
  | `Glyph` hidden (`visible = false`) | `rest`'s content, `Glyph` hidden | missing | arrived | probe: slot-limits.js editKinds |
  | `Glyph`'s opacity set to 0.5 | `rest`'s content, `Glyph` at 0.5 | missing | arrived | probe: slot-limits.js editKinds |
  | `Glyph` resized to 12 wide | `rest`'s content, `Glyph` 12 wide | missing | arrived | probe: slot-limits.js editKinds |
  | `Chip`'s `TEXT` property set | `rest`'s content, with the new chip text | missing | arrived | probe: slot-limits.js editKinds |
  | `x` written on `Glyph`, which didn't move | `rest`'s content | missing | arrived | probe: slot-limits.js editKinds |

  `rest`'s content here is `Glyph` 10 wide, `Label` reading `Rest label`, and `Chip`, with no `Pressed only`.
- **Writes that change nothing:** the `x` write in the last row set a new value that auto layout cancelled, and it counted, here and on an instance of a component with no variants. Writing the text a layer already showed didn't count: that instance still got a child added to the main slot later (see [the sublayer entry](#a-layer-inside-a-slot-cant-be-linked-to-a-component-property-and-a-linked-text-layer-moved-into-a-slot-loses-its-link-and-its-instances-text)).
- **The slot's own fill doesn't count:** in the second set, an instance whose slot itself was filled red still switched to `pressed`'s content (the 14-wide `Glyph` and `Pressed only`) and kept the red fill. Another instance with only that edit got a child added to the main slot later, as an untouched one did; one with a recoloured `Glyph` didn't.
- **A nested slot:** filling a slot of an instance that the outer slot holds counts as an edit of the outer slot (see [the nesting entry](#a-slot-put-inside-another-slot-or-whose-property-was-deleted-becomes-a-plain-frame-and-a-slot-refuses-main-components)).

[The edited-slot entry](#an-instances-slot-content-isnt-an-override-removeoverrides-keeps-it-and-an-edited-slot-stops-picking-up-the-main-slots-new-children) shows the same for children added to the main slot after an instance's slot was edited.

**Safe pattern:**
- Treat what's inside an instance's slot as one unit. Once a plugin changes any layer in it, or adds or removes one, the slot stops following variant switches and the main component's slot. Every kind of edit the probe tried counted:
  - a fill, text, visibility, opacity, size or position;
  - a property of an instance in the slot;
  - filling a slot nested in it;
  - an `x` write that auto layout cancelled.
- Two things didn't count: a fill on the slot itself, and writing the text a text layer already showed. Other writes of an unchanged value weren't tested.
- Layers outside the slot still follow the main component.
- Content that must change with the variant has to stay untouched in each instance. Other ways to vary it by variant weren't tested.
- Moving a slot child is an edit too (see [the next entry](#an-instance-cant-move-its-own-layers-but-it-can-move-layers-in-its-slots)).

**Not tested:** rotation, strokes, effects, constraints or variables on a layer in the slot; slot properties other than its fill, such as its name; a slot edited by hand in Figma; an edit undone back to the original value; what `resetSlot()` brings back after a variant switch.

---

### An instance can't move its own layers, but it can move layers in its slots

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/slot-limits.js#L582`](../probes/slot-limits.js#L582) (`instanceMoves`), [`probes/slot-limits.js#L855`](../probes/slot-limits.js#L855) (`moreMoves`)
- **APIs:** `LayoutMixin.x`, `AutoLayoutChildrenMixin.layoutPositioning`, `AutoLayoutMixin.layoutMode`

**What happens:**
- **Outside slots,** setting `x` on an instance's layer throws `in set_x: This property cannot be overridden in an instance: relative-transform`. The probe tried three layers:
  - a rectangle placed directly in the component;
  - a child of an auto-layout frame;
  - an absolutely placed child (`layoutPositioning: 'ABSOLUTE'`) of an auto-layout frame.
- **Inside the instance's slots,** setting `x` worked, and the layer moved, for:
  - the inherited child of a slot with no auto layout, with the slot's constraints left as created (`MIN`, `MIN`) or set to `{ horizontal: 'MIN', vertical: 'STRETCH' }`, which read back as set;
  - a child added to such a slot in the instance;
  - a rectangle in a plain frame inside such a slot;
  - an absolutely placed inherited child of a slot with vertical auto layout;
  - a child added to that slot in the instance and set to `ABSOLUTE` there.
- **A child in the flow of an auto-layout slot** accepted `x` without an error and didn't move. The typings say so: setting `x` on an auto-layout child does nothing. But the write still counts as an edit. An untouched slot then stopped following variant switches and the main component's slot (see [the previous entry](#editing-whats-inside-an-instances-slot-stops-it-following-variant-switches-and-the-main-components-slot)). The probe also tried it in a slot the instance had already edited.
- **A layer inside an instance that the main slot holds** threw the same `relative-transform` error.

**Safe pattern:**
- To let instances place content freely, put it in a slot with no auto layout, or make it an absolutely placed child of an auto-layout slot. Both constraint settings the probe tried worked.
- Don't set `x` on a child in the flow of an auto-layout slot: it doesn't move, and the slot stops following the main component's slot.
- A move is an edit, so after it the slot stops following variant switches and the main component's slot. Outside slots, and inside an instance in a slot, positions come from the main component.

**Not tested:** `y`, `rotation`, `resize()` and `relativeTransform`; other constraint settings; a slot with horizontal auto layout; a layer in an instance added to the slot in the instance; moving by hand in Figma.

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

### A slot put inside another slot, or whose property was deleted, becomes a plain frame, and a slot refuses main components

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L760`](../probes/components-and-slots.js#L760) (`slotNesting`), [`probes/components-and-slots.js#L834`](../probes/components-and-slots.js#L834) (`slotDefinition`), [`probes/slot-types-next-run.js#L279`](../probes/slot-types-next-run.js#L279) (`sameRunReads`, `nextRunReads`), [`probes/slot-limits.js#L340`](../probes/slot-limits.js#L340) (`nestedSlots`), [`probes/slot-limits.js#L1139`](../probes/slot-limits.js#L1139) (`nestedFollow`)
- **APIs:** `SlotNode.appendChild`, `SlotNode.componentPropertyReferences`, `SlotNode.type`, `ComponentPropertiesMixin.deleteComponentProperty`, `ComponentNode.findAllWithCriteria`

**What happens:**
- **A slot in a slot:** appending a second slot from `createSlot()` into another slot of the same component worked.
  - The inner slot's `componentPropertyReferences` went from `{ slotContentId }` to `{}`.
  - It became a plain `FRAME`. In that run, a `clone()` of the component and `exportAsync({ format: 'JSON_REST_V1' })` showed a `FRAME`, and so did instances. In a later run, the layer looked up by id read `type: 'FRAME'`.
  - The plugin's node object for it still read `type: 'SLOT'`, with a `resetSlot` function, for the rest of that run. A `.type === 'SLOT'` test found it there; `findAllWithCriteria({ types: ['SLOT'] })` returned only the outer slot. The next entry shows the same effect the other way round.
  - Its property stayed on the component, with nothing using it.
  - Moving it on into a plain frame didn't bring the link back.
- **An instance with a slot of its own, put in a slot:** the probe put an instance of a component with a slot (`Inner body`, holding `Dot`) in another component's slot. Unlike a slot moved in directly, its slot stayed a slot:
  - in the main component, in an instance of it (inherited), and when the instance was appended to an instance's slot instead;
  - in each case `type` read `SLOT`, `slotContentId` was set, and the REST export showed a `SLOT` holding `Dot`;
  - `findAllWithCriteria({ types: ['SLOT'] })` on the outer component or instance returned it along with the outer slot;
  - appending a child to it through the outer instance worked.
- **Filling the inner slot is an edit of the outer one:** in another such pair, the probe filled the inner slot through one outer instance. Then it added a child to the outer main slot, and another to the inner component's slot. That instance got neither child; an untouched one got both (see [the edits entry](#editing-whats-inside-an-instances-slot-stops-it-following-variant-switches-and-the-main-components-slot)). Filling the inner slot also makes `getInstancesAsync()` return copies outside the document (see [that entry](#getinstancesasync-returns-copies-outside-the-document-of-instances-in-an-edited-slot-and-remove-cant-delete-them)).
- **A slot moved into a plain frame:** a slot that was still linked, moved straight into a plain frame inside the component, kept its link. Instances showed it as a `SLOT` inside that frame.
- **A deleted property:** `deleteComponentProperty()` on the property a slot uses worked. The layer kept its children, its references became `{}`, and it became a plain `FRAME` in the same way: in a clone, in the REST export, in an existing instance (with the same children), and by id in a later run. The plugin's node object for it read `SLOT` for the rest of that run, and in that run `findAllWithCriteria({ types: ['SLOT'] })` didn't return it, while a `.type` test did.
- **What a slot refuses:**
  - Appending a main component into a slot throws `in appendChild: Cannot move node. Node is not allowed SLOT node`, whether the slot is in the main component or in an instance.
  - Appending an instance of the slot's own component into the main component's slot throws the same error. Into an instance's slot, it's accepted.
  - Instances of another component were accepted in both kinds of slot.

**Safe pattern:**
- Keep slots out of other slots; a plain frame is fine. To nest slots, put an instance of a component that has its own slot in the outer slot. Filling the inner slot through an outer instance stops the outer slot following the main component's slot.
- After moving a slot or deleting a property, check that `slot.componentPropertyReferences?.slotContentId` is still set. A slot without it is a plain frame to Figma, though your node object for it reads `SLOT` until the next run; in that run, use `findAllWithCriteria({ types: ['SLOT'] })` instead of a `.type` test.
- To put a component in a slot, append an instance of it. In the main component's slot, it can't be an instance of that same component.

---

### A frame bound to a `SLOT` property becomes a slot, but the plugin's node object for it reads `type: 'FRAME'` for the rest of the run

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/components-and-slots.js#L1010`](../probes/components-and-slots.js#L1010) (`frameAsSlot`), [`probes/slot-types-next-run.js#L279`](../probes/slot-types-next-run.js#L279) (`sameRunReads`, `nextRunReads`), [`probes/slot-limits.js#L230`](../probes/slot-limits.js#L230) (`bindRefusals`)
- **APIs:** `FrameNode.componentPropertyReferences`, `FrameNode.type`, `ComponentPropertiesMixin.addComponentProperty`, `ComponentNode.findAllWithCriteria`, `ComponentNode.findAll`, `figma.getNodeByIdAsync`, `SlotNode.resetSlot`, `SlotNode.limitViolations`

**What happens:** In a component, a plain frame `Area` held a rectangle `Inside`. The probe ran `addComponentProperty('Area', 'SLOT', '')` and then set `area.componentPropertyReferences = { slotContentId: key }`, which worked. `components-and-slots.js` and `slot-types-next-run.js` made the same reads in that run; the later-run reads, the instance made before binding and the unbinding come from `slot-types-next-run.js`, which takes two runs.
- **In the run that bound it, through the plugin's node objects:**
  - `area.type` read `'FRAME'`, and `resetSlot` and `limitViolations` were `undefined`. It was the same after an instance was made and after the plugin yielded for 250 ms.
  - `figma.getNodeByIdAsync(area.id)` and `comp.findAllWithCriteria({ types: ['SLOT'] })` both returned that same object (`=== area`), still reading `'FRAME'`, and `comp.findAll(n => n.type === 'SLOT')` found nothing.
  - An instance made before binding: its layer read `FRAME` before and after, also when found again (the same object).
- **Figma treated it as a slot at once:** in that same run, the layer was a `SLOT` with `resetSlot()` in a `clone()` of the component, and `exportAsync({ format: 'JSON_REST_V1' })` reported `type: 'SLOT'`, for the main component and for the instance made before binding.
- **In a later run,** with the layer looked up by id: `type` read `'SLOT'`, `resetSlot` was a function, `limitViolations` was `[]`, and both the criteria search and the `.type` test found it. The instance made before binding had a `SLOT` there too.
- **In instances:**
  - the layer was a `SLOT` with `resetSlot()`, holding `Inside` as inherited content;
  - appending a child, removing `Inside`, and `resetSlot()` worked as they do on slots made with `createSlot()`;
  - with `slotSettings: { maxChildren: 1 }`, two children read `limitViolations: ['ABOVE_MAX']`.
- **On variants:** the probe added a `SLOT` property on a set and bound a frame in each of its two variants to it.
  - In that run, both frames read `FRAME`. On the set, the criteria search found 2 and the `.type` test found 0.
  - An instance's layer was a `SLOT`, and switching variants kept the content it had been given. As in the per-variant entry above, the content was a copy: afterwards, the held slot layer and the held child both read `removed: true`.
- **Refused:**
  - Binding a rectangle, an instance placed in the component, or the component itself throws `in set_componentPropertyReferences: Slot property cannot be applied to a non-frame node`.
  - Binding a frame with `GRID` layout throws `in set_componentPropertyReferences: Slot property cannot be applied to frame nodes with "GRID" layoutMode`.
  - Binding one of these frames throws `in set_componentPropertyReferences: Slot property cannot be applied to this frame node`:
    - a frame inside a slot;
    - a frame that holds a slot (that slot kept its link);
    - a frame outside any component;
    - a frame inside an instance.
  - The typings name three refusals, `cannotApplySlotPropertyToNonFrameNode`, `cannotApplySlotPropertyToFrameWithGrid` and `cannotApplySlotPropertyToFrame`, but don't give the messages or say which goes with which.
- **Accepted:** a frame inside a plain frame in the component, and a frame with vertical auto layout. Each became a slot that `findAllWithCriteria({ types: ['SLOT'] })` returned.
- **Unbinding,** in a component of its own: an instance's slot held `Inside` and an added `Added`. Then `area.componentPropertyReferences = {}` worked, and the property stayed on the component.
  - That instance's layer, found again, was a `FRAME` holding only `Inside`: the content added in the instance was gone. The REST export agreed, and so did a later run.
  - The plugin's old object for that layer still read `SLOT`, with a `resetSlot` function, though its `children` already listed only `Inside`.
  - A new instance had a `FRAME` there.
- **Not tested:** two frames in one component bound to one property; whether anything refreshes the held object within the same run (creating an instance, a 250 ms yield, `getNodeByIdAsync()` and searches didn't); calling `resetSlot()` on an object that still reads `SLOT` after the layer became a frame; a frame bound by hand in Figma.

**Safe pattern:**
- After your plugin binds or unbinds a frame (or deletes a slot's property, or moves a slot into a slot, see above), don't trust `type` on the node objects for those layers for the rest of that run, in the main component or in instances. Lookups by id and searches return the same objects, and their slot members follow the old type.
- In that run, `findAllWithCriteria({ types: ['SLOT'] })` returned the right layers in each case it was tried (a bound frame, a deleted property, a slot in a slot), and `componentPropertyReferences?.slotContentId` read correctly (it isn't in the typings; see the per-variant entry). A later run reads the right `type`.
- Binding an existing frame keeps its children as the slot's default content.
- On variants, binding each variant's frame to one property on the set gives a shared slot without `deleteComponentProperty()`. Each frame still has to be bound, and switching variants still copies the content.
- Unbinding a slot drops content added in existing instances.

---

### A layer inside a slot can't be linked to a component property, and a linked text layer moved into a slot loses its link and its instances' text

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/slot-limits.js#L153`](../probes/slot-limits.js#L153) (`sublayerLink`), [`probes/slot-limits.js#L1044`](../probes/slot-limits.js#L1044) (`writeBackFollow`)
- **APIs:** `SceneNodeMixin.componentPropertyReferences`, `SlotNode.appendChild`, `InstanceNode.setProperties`, `InstanceNode.componentProperties`, `ComponentPropertiesMixin.deleteComponentProperty`, `TextNode.characters`

**What happens:**
- **Linking:** a component had a `TEXT` property, a `BOOLEAN` property and a slot. In the slot, setting a text layer's `componentPropertyReferences` throws `in set_componentPropertyReferences: Cannot set component property references on slot sublayer`. It throws for these:
  - `{ characters: <TEXT key> }` and `{ visible: <BOOLEAN key> }`;
  - a text layer in a plain frame inside the slot;
  - setting `{}` on a layer in the slot.
- **Moving a linked layer in:** a text layer outside the slot was linked to a `TEXT` property, `Moved text`. One instance had set it to `Per instance`. Then the plugin moved the layer into the slot with `slot.appendChild()`. That worked without an error, and then:
  - the layer's `componentPropertyReferences` read `{}`, and no layer in the component used the property. The property stayed defined.
  - That instance showed the default text, `Moved default`. Its `componentProperties` still reported `Per instance`.
  - An instance whose slot already had an added child didn't show the moved layer at all (see [the edited-slot entry](#an-instances-slot-content-isnt-an-override-removeoverrides-keeps-it-and-an-edited-slot-stops-picking-up-the-main-slots-new-children)).
  - On a new instance, `setProperties()` with that property didn't throw and changed nothing. The text stayed `Moved default`, while `componentProperties` reported the value just set.
- **Afterwards:**
  - linking the layer again threw the slot-sublayer error;
  - `deleteComponentProperty()` on the unused property worked, and the instance's text stayed `Moved default`;
  - setting `characters` on the text layer in an instance's slot worked.
- **Writing the text back:** in a second component, the probe ran the safe pattern below in its order. It read each instance's text, moved the linked layer `Caption` into the slot, set `characters` back, deleted the property, and then added `Main later` to the main slot.
  - The instance given back its own text, `Written value`, showed it, and didn't get `Main later`. Writing the text back is an edit inside the slot (see [the edits entry](#editing-whats-inside-an-instances-slot-stops-it-following-variant-switches-and-the-main-components-slot)).
  - These instances got `Main later`:
    - one given the default text it already showed;
    - one whose property had been set but wasn't written back, which kept showing the default text;
    - an untouched one.

**Safe pattern:**
- A component property can't drive anything inside a slot. Keep text and toggles that a property should drive outside the slot.
- To move a text layer that a property drives into a slot:
  - Read each instance's text first. After the move, every instance that shows the layer shows the default text, and `componentProperties` no longer matches what's shown.
  - After the move, load the layer's font and set `characters` back in each instance whose saved text differs from the default.
  - Those instances' slots then stop following the main component's slot and variant switches. Writing the default text back doesn't cause that, and isn't needed.
  - An instance whose slot was already edited doesn't get the layer, so there's nothing to write to. Deal with those by hand.
  - Then delete the property, which nothing uses any more.

**Not tested:** a layer moved into the slot by hand in Figma; `BOOLEAN` and `INSTANCE_SWAP` layers moved into a slot; linking an instance in a slot to an `INSTANCE_SWAP` property; properties exposed from nested instances; whether a property nothing uses stops the library from publishing.

---

### A slot can't use `GRID` layout, but it can be a grid cell and hold a grid

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/slot-limits.js#L286`](../probes/slot-limits.js#L286) (`slotsAndGrid`)
- **APIs:** `AutoLayoutMixin.layoutMode`, `ComponentNode.createSlot`, `GridChildrenMixin.setGridChildPosition`, `GridChildrenMixin.gridColumnAnchorIndex`, `GridLayoutMixin.gridColumnCount`, `LayoutMixin.layoutSizingHorizontal`, `SlotNode.appendChild`

**What happens:**
- **On the slot:** a new slot from `createSlot()` had `layoutMode: 'NONE'`. Setting `'GRID'` throws `in set_layoutMode: GRID layoutMode cannot be applied to Slot frames` and leaves it `'NONE'`. The typings name this refusal `cannotApplyGridToSlot`. `'VERTICAL'` worked.
- **A slot as a grid cell:** the probe made a component with `GRID` layout (1 row, 2 columns) holding a rectangle.
  - `createSlot()` on it put the slot in the next free cell, column 1.
  - After `gridColumnCount = 3`, `slot.setGridChildPosition(0, 2)` moved it to column 2, and `layoutSizingHorizontal = 'FILL'` worked.
  - An instance's slot was in column 2 too, and accepted a child.
- **A grid as slot content:** a frame with `GRID` layout could be appended to the main component's slot and to an instance's slot, and kept its `GRID` layout in both.

**Safe pattern:** For content laid out as a grid, put a `GRID` frame inside the slot, or make the slot a cell of a component with `GRID` layout. Don't set `GRID` on the slot itself. A frame with `GRID` layout can't be bound to a `SLOT` property either (see [the bound-frame entry](#a-frame-bound-to-a-slot-property-becomes-a-slot-but-the-plugins-node-object-for-it-reads-type-frame-for-the-rest-of-the-run)).

**Not tested:** a slot moved into a `GRID` frame inside a component.

---

### `JSON_REST_V1` exports include slot children, and `componentProperties` gives a `SLOT` property no value

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/slot-limits.js#L480`](../probes/slot-limits.js#L480) (`restExport`), [`probes/slot-limits.js#L762`](../probes/slot-limits.js#L762) (`slotPropertyValue`), [`probes/slot-limits.js#L340`](../probes/slot-limits.js#L340) (`nestedSlots`)
- **APIs:** `ExportMixin.exportAsync`, `InstanceNode.componentProperties`, `ComponentProperties`, `SlotNode`

**What happens:** A component's slot `Body` held a rectangle, `Default`. In `exportAsync({ format: 'JSON_REST_V1' })`, the slot was a node with `type: 'SLOT'`, `componentPropertyReferences: { slotContentId: <key> }` and its children:
- for the main component: `Default`;
- for an instance left as it was: `Default`;
- for an instance with a rectangle `Added` appended to its slot: `Default` and `Added`.
- Slots of instances nested in a slot were exported the same way (see [the nesting entry](#a-slot-put-inside-another-slot-or-whose-property-was-deleted-becomes-a-plain-frame-and-a-slot-refuses-main-components)).

The `SLOT` property has no value:
- On an untouched instance and on one with a child added to its slot, `instance.componentProperties[slotKey]` had only two keys: `type: 'SLOT'` and `preferredValues: []`. There's no `value`, though the typings declare `value: string | boolean`.
- In the export, the instance's `componentProperties` held the same: `{ type: 'SLOT', preferredValues: [] }`.

**Safe pattern:** To read what an instance's slot holds, walk the slot's `children` or a `JSON_REST_V1` export: both include the content. Don't look for it in `componentProperties`. After some `resetSlot()` calls, `children` can hold a removed node whose `name` throws (see [that entry](#resetslot-on-an-edited-slot-that-missed-the-main-slots-new-children-lists-the-old-inherited-child-as-a-removed-node-and-reading-its-name-throws)).

**Not tested:** what Figma's REST API and its MCP server return for a slot; only the Plugin API's export was checked.

---

### `getInstancesAsync()` returns copies, outside the document, of instances in an edited slot, and `remove()` can't delete them

- **Live-probed:** 2026-12-10 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/slot-limits.js#L647`](../probes/slot-limits.js#L647) (`instancesOffPage`), [`probes/slot-limits.js#L899`](../probes/slot-limits.js#L899) (`offPageMore`), [`probes/slot-limits.js#L1168`](../probes/slot-limits.js#L1168) (`offPageRemove`), [`probes/slot-limits.js#L340`](../probes/slot-limits.js#L340) (`nestedSlots`), [`probes/slot-hand-edits.js#L170`](../probes/slot-hand-edits.js#L170) (`handEdit`, `pluginEditControl`)
- **APIs:** `ComponentNode.getInstancesAsync`, `BaseNodeMixin.parent`, `BaseNodeMixin.remove`, `figma.getNodeByIdAsync`, `SlotNode.resetSlot`

**What happens:** The typings say `getInstancesAsync()` returns "all of the instances of this component in the document". The probe used two components:
- `Inner`, which had a slot of its own;
- `Outer`, whose slot `Tally body` held one instance of `Inner`, `Tally in main`.

It called `Inner.getInstancesAsync()` after each of these steps, and walked each result's `parent` chain:

| Step | Returned | In the document | Outside it | Source |
| --- | --- | --- | --- | --- |
| An `Inner` instance put in `Outer`'s slot | 1 | 1 | 0 | probe: slot-limits.js instancesOffPage |
| An instance `O1` of `Outer` made | 2 | 2 | 0 | probe: slot-limits.js instancesOffPage |
| A second instance `O2` made | 3 | 3 | 0 | probe: slot-limits.js instancesOffPage |
| An `Inner` instance `Placed A` appended to `O2`'s slot | 6 | 4 | 2 | probe: slot-limits.js instancesOffPage |
| `Placed B` appended to `O2`'s slot | 8 | 5 | 3 | probe: slot-limits.js instancesOffPage |
| A rectangle appended to the slot of the `Inner` instance in `O1` | 9 | 5 | 4 | probe: slot-limits.js instancesOffPage |
| `O2` removed | 6 | 2 | 4 | probe: slot-limits.js instancesOffPage |
| `O1` removed | 5 | 1 | 4 | probe: slot-limits.js instancesOffPage |

- **The results outside the document:**
  - each one's `parent` chain ended at a `FRAME` with no parent, named after the outer slot (`Tally body`), with `componentPropertyReferences: null`;
  - they were copies of the `Inner` instances that the edited outer slot held: `Tally in main` and `Placed A` after the first append to `O2`'s slot, then `Placed B` too. Editing the slot of `O1`'s `Tally in main` added a copy of it as well;
  - `getNodeByIdAsync()` returned those frames, and `removed` read `false`;
  - they were still returned after both `Outer` instances were removed.
- **Ids:** in the document, an instance appended to an instance's slot had a plain id, while the ones an instance inherited from the main slot had `I…` ids. The copies outside the document all had plain ids.
- **Another case:** `nestedSlots` gave 7 results for 4 instances in the document.
- **A component with no slot of its own:** `Plain` was in the slot of a second component, `Plain outer`, which had five instances. `Plain.getInstancesAsync()` gave:

  | Step | Returned | In the document | Outside it | Source |
  | --- | --- | --- | --- | --- |
  | Five instances of `Plain outer`, untouched | 6 | 6 | 0 | probe: slot-limits.js offPageMore |
  | A `Plain` instance added to the first one's slot | 9 | 7 | 2 | probe: slot-limits.js offPageMore |
  | The inherited `Plain` instance removed from the second one's slot | 8 | 6 | 2 | probe: slot-limits.js offPageMore |
  | The inherited `Plain` instance in the third one's slot recoloured | 9 | 6 | 3 | probe: slot-limits.js offPageMore |
  | The inherited `Plain` instance in the fourth one's slot moved | 10 | 6 | 4 | probe: slot-limits.js offPageMore |
  | `resetSlot()` on the first one's slot | 9 | 5 | 4 | probe: slot-limits.js offPageMore |
  | All five removed | 5 | 1 | 4 | probe: slot-limits.js offPageMore |
  | 250 ms later | 5 | 1 | 4 | probe: slot-limits.js offPageMore |

  Adding a child added copies of both children of that slot. Recolouring or moving the instance in a slot added a copy of it. Removing the slot's only instance added none, and `resetSlot()` removed none. These copies sat under a parentless `FRAME` named after the outer slot, `Plain body`.
- **Removing them:** after both tables' steps, there were five parentless frames: two named `Tally body`, three named `Plain body`. `remove()` on each threw `in remove: Removing this node is not allowed`. `getNodeByIdAsync()` still found them, and `Inner` and `Plain` each still had 4 results outside the document.
- **A hand edit:** a second probe made the same setup again: a component `Inner`, a component `Outer` whose slot `Body` held an `Inner` instance, `Inner in main`, and two `Outer` instances. While the plugin waited, a person dragged a rectangle on the canvas into one instance's slot. The other instance's slot and the main slot didn't change. `Inner.getInstancesAsync()` went from 3 results to 4: the 3 instances in the document, and a copy of `Inner in main` under a parentless `FRAME` named `Body`, as after an edit made with `appendChild()`. A later plugin run still got 4. In that run, `appendChild()` into the other instance's slot added a second copy, for 5. This was the same in two runs.

**Safe pattern:** To count or list instances in the document, keep only the results whose `parent` chain reaches it. Use the `isInDocument()` helper from [the deleted-component entry](dynamic-page-and-events.md#a-deleted-component-still-resolves-by-id-with-parent-null-and-removed-false), which also guards against a node replaced in the same turn:

```js
const inDocument = (await component.getInstancesAsync()).filter(isInDocument);
```

This keeps hidden instances, and instances inside main components on a page. A plugin can't delete the copies, so don't try to clean them up.

The `get-instances-outside-document` lint rule flags every `getInstancesAsync()` call in worker code, unless the project's worker code uses the name `isInDocument` outside comments and strings. It can't tell whether the component's instances can sit in a slot, or whether the code filters the results it gets: any use of the name skips every call in the project. It doesn't count a filter written another way, such as a `parent` walk that stops at `type === 'DOCUMENT'`. In the public plugin code it was checked against, every such comparison in a file that called `getInstancesAsync()` was a general tree walk, not a filter of the results. Name the filter `isInDocument`, or ignore the rule with `--ignore-rule`.

**Not tested:** whether the frames outside the document last past a save or a reload (a later plugin run still got them); whether other APIs, such as `figma.root.findAllWithCriteria()` or `documentchange`, see them; hand edits other than adding a layer to a slot; instances on other pages, or on pages not yet loaded under `dynamic-page`.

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
- **Probe:** [`probes/components-and-slots.js#L200`](../probes/components-and-slots.js#L200) (`variantClone`), [`probes/slot-limits.js#L415`](../probes/slot-limits.js#L415) (`cloneWithSlot`), [`probes/slot-limits.js#L703`](../probes/slot-limits.js#L703) (`cloneIntoSet`), [`probes/slot-limits.js#L1092`](../probes/slot-limits.js#L1092) (`cloneTypeRead`)
- **APIs:** `ComponentNode.clone`, `ComponentSetNode.clone`, `SceneNodeMixin.componentPropertyReferences`, `InstanceNode.setProperties`

**What happens:**
- The probe built a two-variant set whose children used a `TEXT` property (`characters`), a `BOOLEAN` property (`visible`) and an `INSTANCE_SWAP` property (`mainComponent`). `variant.clone()` returned a `COMPONENT` whose parent was the page, not the set. It kept the variant's name, and the set still had two variants.
- Every child of the copy had `componentPropertyReferences` set to `{}`.
- Moving the copy into the set with `appendChild()` and renaming it to `State=pressed` didn't bring the references back. The set's property definitions didn't change.
- On an instance of the copy, `setProperties()` with the label and badge properties didn't throw and changed nothing: the label kept its old text and the badge stayed visible. The same call on an instance of the original variant worked.
- Copying each child's `componentPropertyReferences` from the matching child of the original variant made the copy's instances follow `setProperties()` again.
- **Slots:** in another two-variant set, the variants shared one slot property, `Body`.
  - `clone()` of a variant gave a copy on the page whose slot was a plain `FRAME`, with `componentPropertyReferences` `{}`, and the copy had no `SLOT` property. Its REST export and its instances showed a `FRAME` too.
  - Moving such a copy into the set, renaming it `Size=Medium` and running the code below bound its `Body` to the set's `SLOT` property again. `findAllWithCriteria()`, the REST export and the copy's instances showed a `SLOT`, and the set still had one `SLOT` property. An instance switched from `Size=Small` to `Size=Medium` had a slot, and one with an added child kept it.
  - In the same run, the plugin's object for that slot still read `type: 'FRAME'`. The object read before the rebind, the one `getNodeByIdAsync()` returned and the one a new search found were the same object (see [the bound-frame entry](#a-frame-bound-to-a-slot-property-becomes-a-slot-but-the-plugins-node-object-for-it-reads-type-frame-for-the-rest-of-the-run)).
  - Setting `componentPropertyReferences` to `{}` on the layer inside that slot threw `in set_componentPropertyReferences: Cannot set component property references on slot sublayer`.
  - `clone()` of the whole set put a set on the page with one `SLOT` property, under the same key as the original's. Both variants' slots were `SLOT`s linked to it.

**Safe pattern:** After cloning a variant, move the copy into the set, give it a variant name no other variant has, then copy the references across. For a variant with a slot, that binds the slot again; cloning the whole set keeps it too. To check the slot in the same run, use `findAllWithCriteria({ types: ['SLOT'] })` or `componentPropertyReferences.slotContentId`, not `type`. The probes matched the copy's direct children by name. With nested layers or repeated names, match by path instead, and skip layers inside a slot, where setting the references throws.

```js
const copy = variant.clone();
variant.parent.appendChild(copy);
copy.name = 'State=pressed'; // a variant name no other variant in the set has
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
