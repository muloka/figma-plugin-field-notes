# Vectors, booleans & transforms

Runtime traps with `vectorPaths` SVG syntax limits, `rotation` pivot/direction and frozen `relativeTransform`, `group`/`union`/`flatten` node consumption, and `resize` vs `resizeWithoutConstraints` vs `rescale`.

## Geometry & Container Mutation Map

| Operation | What actually happens | Source |
|---|---|---|
| `vec.vectorPaths = [...]` | Accepts uppercase `M`/`L`/`Q`/`C`/`Z` (with or without spaces after commands) + required `windingRule`; rejects `m`, `l`, `z`, `H`, `V`, `A` | probe: vectors-and-transforms.js vectorPathSyntax |
| `node.rotation = 90` | Rotates **counter-clockwise** around top-left `(x, y)` while `x`/`y` stay unchanged; `relativeTransform` is frozen | probe: vectors-and-transforms.js rotationAndTransform |
| `figma.group()` | Rejects `[]`; children keep parent-frame coordinates (not `0, 0`), and emptying a group auto-removes it | probe: vectors-and-transforms.js groupBooleanFlatten |
| `figma.union()` vs `figma.flatten()` | `union` keeps inputs alive as children; `flatten` destroys/removes input nodes (`removed === true`) | probe: vectors-and-transforms.js groupBooleanFlatten |
| `resize()` vs `resizeWithoutConstraints()` vs `rescale()` | `resize()` applies child constraints; `resizeWithoutConstraints()` ignores them; `rescale(2)` scales strokes & radii, `rescale(0)` is a no-op, and `rescale(-1)` flips the node 180° | probe: vectors-and-transforms.js resizeVsRescale |

---

### `vectorPaths` rejects lowercase relative commands, `H`/`V`, and SVG arcs (`A`), and requires `windingRule`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/vectors-and-transforms.js#L24`](../probes/vectors-and-transforms.js#L24) (`vectorPathSyntax`)
- **APIs:** `VectorNode.vectorPaths`, `VectorPath`, `figma.createNodeFromSvg`

**What happens:** Figma's `vectorPaths` parser accepts uppercase `M`, `L`, `Q`, `C`, and `Z` (including compact spacing like `M0 0 L10 0 L10 10 Z`), and rejects lowercase commands (`m`, `l`, `z`), `H`/`V` shorthands, and elliptical arcs (`A`) individually with `in set_vectorPaths: Failed to convert path. Invalid command at <cmd>`. Omitting `windingRule` throws a validation error requiring `"NONZERO"`, `"EVENODD"`, or `"NONE"`.

**Safe pattern:** Normalize arbitrary SVG paths to absolute uppercase `M`/`L`/`Q`/`C`/`Z` commands (or use `figma.createNodeFromSvg(svgString)` when importing full SVGs), and always set an explicit `windingRule`.

The `missing-required-field` lint rule flags `vector.vectorPaths = [{ … }]` when that first path has no `windingRule`. It skips one with a spread (`...`) anywhere in it, and doesn't check the path commands.

---

### `node.rotation` pivots counter-clockwise around top-left `(x, y)` and `relativeTransform` is frozen

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/vectors-and-transforms.js#L60`](../probes/vectors-and-transforms.js#L60) (`rotationAndTransform`)
- **APIs:** `LayoutMixin.rotation`, `DimensionAndPositionMixin.relativeTransform`

**What happens:** Setting `rect.rotation = 90` on a `100×40` rectangle at `(100, 100)` keeps `rect.x === 100, rect.y === 100` while rotating **counter-clockwise** around its top-left corner — shifting `absoluteBoundingBox` relative to its parent from `{ x: 100, y: 100, width: 100, height: 40 }` to `{ x: 100, y: 0, width: 40, height: 100 }`. Attempting to mutate `rect.relativeTransform[0][0] = 0` in place throws `'0' is read-only`.

**Safe pattern:** Remember positive `rotation` is counter-clockwise around top-left (compute an explicit translation via `relativeTransform = [[cos, sin, tx], [-sin, cos, ty]]` for center-pivoted rotation), and always assign a fresh 2×3 matrix to `node.relativeTransform`.

---

### `figma.group()` keeps parent coordinates and auto-deletes when emptied; `figma.flatten()` destroys input nodes

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/vectors-and-transforms.js#L100`](../probes/vectors-and-transforms.js#L100) (`groupBooleanFlatten`)
- **APIs:** `figma.group`, `figma.union`, `figma.flatten`, `GroupNode`

**What happens:** Three container/boolean lifecycle traps:
1. `figma.group([], parent)` throws `in group: First argument to group() must be an array of at least one node`. Unlike a `FrameNode`, children inside a `GroupNode` keep coordinates relative to the group's parent (`groupX: 50, child1X: 50`, not `0`), and removing all children automatically removes the group itself (`group.removed === true`).
2. `figma.union([u1, u2], parent)` reparents `u1` and `u2` inside the new `BooleanOperationNode` (`u1.removed === false`, `unionChildCount === 2`).
3. `figma.flatten([f1, f2], parent)` **consumes and removes** the original nodes (`f1.removed === true`, `f2.removed === true`), returning a new `VECTOR` node (`flatRemoved === false`).

**Safe pattern:** Guard non-empty node arrays before `figma.group()`, never hold stale references to a `GroupNode` after removing its last child, and stop accessing input node references (or clone them first) before calling `figma.flatten()`.

---

### `rescale(0)` is a silent no-op and `rescale(-1)` flips the node 180°

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/vectors-and-transforms.js#L163`](../probes/vectors-and-transforms.js#L163) (`resizeVsRescale`)
- **APIs:** `LayoutMixin.resize`, `LayoutMixin.resizeWithoutConstraints`, `LayoutMixin.rescale`

**What happens:** Resizing a `100×100` frame to `200×200` via `frame.resize(200, 200)` stretches a `STRETCH`-constrained `80×80` child to `180`, whereas `frame.resizeWithoutConstraints(100, 100)` leaves the child at `180`. Calling `rect.rescale(2)` scales `width` (`50 → 100`), `height` (`25 → 50`), `strokeWeight` (`2 → 4`), and `cornerRadius` (`4 → 8`). Non-positive scale factors do **not** throw: `rescale(0)` is a silent no-op (leaving dimensions and `relativeTransform` unchanged at `[[1, 0, 10], [0, 1, 20]]`), while `rescale(-1)` flips the node 180° (`relativeTransform` becomes `[[-1, 0, 10], [0, -1, 20]]`) while keeping `width`/`height`/`strokeWeight`/`cornerRadius` positive.

**Safe pattern:** Use `resizeWithoutConstraints()` when adjusting a container frame without distorting constrained children, and validate `factor > 0` before calling `rescale(factor)` so `0` or negative factors don't silently no-op or flip the node upside down.
