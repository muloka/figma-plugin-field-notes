# Figma Plugin Field Notes

Empirical, live-verified notes on how Figma Desktop's plugin runtime actually behaves — written for **Figma plugin developers** and the **coding AI agents** they work with.

Official `@figma/plugin-typings` covers happy-path signatures; these notes combine **compact mental models** (capability splits and decision matrices) with the **live-verified runtime traps**, silent failures, and read/write asymmetries that actually break plugins.

## Inclusion bar

An entry belongs here if it:
- maps a cross-cutting runtime boundary or decision matrix that official docs scatter across pages (placed at the top of its domain file with a `Source` column),
- contradicts `@figma/plugin-typings` or reasonable expectation,
- is undocumented or buried in scattered forum threads, or
- fails silently or surprisingly at runtime.

No happy-path API mirrors, no UI framework/bundler tutorials, and no unverified folklore.

### Two-tier provenance standard

Every `### ` entry in `notes/*.md` carries an explicit provenance bullet (enforced by `scripts/check.py`):
- **`Live-probed: YYYY-MM-DD · Figma Desktop <version> ...`** — empirically executed against live Figma Desktop and paired with a `- **Probe:**` link to a numbered check (`#L<num>`) naming its check key(s) in backticks (e.g. ``(`checkKey`)``) and matching committed evidence in [`probes/results/`](probes/results/).
- **`Field-observed: YYYY-MM · <environment>`** — observed in real Figma Desktop usage for behaviors a probe script cannot assert on its own (such as fractional-DPI scrollbars or bundle-extracted loader regexes).
- **`Pending live probe:`** — permitted only locally via `python3 scripts/check.py --allow-pending` while drafting; **fails strict CI on `main`**.

### The APIs bullet

Every `### ` entry also names the Plugin APIs it is about, on one bullet under its heading, after the provenance and `- **Probe:**` bullets (enforced by `scripts/check.py`):

```md
- **APIs:** `ComponentNode.createInstance`, `ComponentNode.appendChild`, `figma.getNodeByIdAsync`
```

- **What to list:** the APIs whose behaviour the entry reports, then the APIs its safe pattern says to use instead. Leave out APIs used only to set up or observe the probe, and names the entry mentions only in passing.
- **Name forms,** as `@figma/plugin-typings` declares them, without parentheses:
  - a `figma.` chain for anything reached from `figma` (`figma.variables.createVariable`, `figma.ui.postMessage`);
  - `Type.member` for a member of a node or another object, naming the type the entry is about (`ComponentNode.createInstance`; an inherited member is fine);
  - a type name for a value shape (`VariableComposedColor`).
- **Layout:** each name in its own backticks, separated by `, `, and listed once. Write `- **APIs:** none` for an entry about no API, such as one about the manifest alone. Globals such as `fetch` and `__html__` aren't listed.
- `scripts/check.py` checks that the bullet is there, where it sits and its form, but not that each name exists. [toko-atlas](https://github.com/muloka/toko-atlas) uses these lists to link entries to APIs and checks the names against `@figma/plugin-typings`. To check a name yourself, `npx -y toko-atlas lookup <name>` must find one member or type for it. `lookup` ignores case but toko-atlas's build doesn't, so spell each name with the same case as the typings, as `lookup` prints it.

---

## Topics

| Topic | What's inside |
|---|---|
| [Dual architecture, sandbox & loader](notes/sandbox-and-loader.md) | Dual-Sandbox Capability Map (`code.js` vs `ui.html`), raw-text `import` loader regex (including comments + CI guard), actual QuickJS globals, asymmetric `postMessage` envelope & `data:` `null` origin, `SceneNode` stripping vs intact `Uint8Array`, `Map`/`Set`/`Date` sent as `{}` (functions and `figma.mixed` throw), `postMessage` right after `showUI()` & the `UI_READY` handshake, hidden-iframe `closePlugin()` teardown (within a few ms) & late timers, dev plugins re-reading `manifest.json` each run & hot reload, strict mode in `code.js` |
| [Storage & plugin data](notes/storage-and-plugin-data.md) | Storage Decision Matrix, string-only `setPluginData` & `""` key deletion (`setPluginData`/`setSharedPluginData`), missing-key `""` reads, namespace validation (3–1,000 chars, no hyphens), `node.clone()` and instance inheritance, 102,400-byte per-entry limit counting the key, `clientStorage` 5 MB per-plugin quota, serialization & local cross-file scope, blocked `ui.html` storage, cleared keys dropping out of the key lists at once |
| [UI iframe & OS quirks](notes/ui-iframe-and-os.md) | Non-secure-context feature-detection traps (`crypto.subtle`/`randomUUID`/`indexedDB`), live `themeColors` mirroring, fractional-DPI 1 px resize scrollbars, textarea clipboard copy moving focus off the button |
| [Dynamic page & events](notes/dynamic-page-and-events.md) | Sync lookup/page/style API throws under `dynamic-page`, reading `children` on a page the plugin hasn't loaded (it throws, so a walk from `figma.root.children` stops partway), variable methods given an id instead of the object (they throw under `dynamic-page` and work without it), `skipInvisibleInstanceChildren`, `loadAllPagesAsync()` before `documentchange`, variable-edit blind spot, removed-node throws, `annotations`/`description` change names, same-turn merging, `getNodeByIdAsync` returning `null` (and a reported 10 s throw), deleted components and component sets that still resolve with `parent: null`, deleted components that still accept `createInstance()` and `appendChild()`, and removing a frame or section that holds a component, which turns its instances elsewhere into plain frames |
| [Nodes, layout & text](notes/nodes-layout-and-text.md) | Auto Layout `FILL`/`HUG` ordering and `resize()` resets, frozen `fills`/`strokes`/`effects` arrays + `figma.mixed` fills, `figma.mixed` & empty `TextNode` `getRangeAllFontNames(0, 0)` crashes, space-sensitive font styles, reparenting coordinates, `absoluteRenderBounds` |
| [Variables & tokens](notes/variables-and-tokens.md) | `setBoundVariableForPaint` vs. `setBoundVariable('fills', ...)`, `boundVariables` shape asymmetries, `VARIABLE_ALIAS` format, aliases that throw (another type), are ignored without an error (a loop) or are kept (a removed variable), names that collections and modes can share but variables in a collection can't, ids that repeat across files while keys don't (and library variables' ids, which can change when the library changes the variable), `addMode` runtime ceilings & rollback, a new variable's values in modes nobody set (and which mode `addMode` copies), `setValueForMode` with a mode outside the variable's collection, which `scopes` each variable type accepts, creating and setting `EASING` and `TIMING` variables (`TIMING` in seconds, presets that ignore a passed curve, `scopes` that can't be set), `editorType` gating, `setBoundVariableForEffect` dropping `spread` (and bound shadows on effect styles), binding a shadow's colour again to the same variable (keeps the colour passed in), `cornerRadius` bindings on four corners (and unbinding them), `strokeWeight` bindings on four sides (and unbinding them), clearing per-range text bindings, bound strokes under a frame's explicit mode, binding a stroke or fill again to the same variable (keeps the colour passed in), `strokes = []` dropping the stroke-weight bindings, composed colours (the opacity applies only to an opaque colour), a bound paint's opacity (the variable's alpha; one assigned later lasts until the colour changes), opacity variables read as a percentage |
| [Components, properties, slots & annotations](notes/components-and-slots.md) | Suffixed property keys vs. unsuffixed `VARIANT` keys, `componentPropertyDefinitions` on variants, empty `VARIANT` defaults, `combineAsVariants` parsing, Slots (`SlotNode`), one slot property per `createSlot()` call (and switching variants emptying the slot), renaming a slot changing its key, slot content that `removeOverrides()` keeps, `resetSlot()` leaving a removed node in `children`, edits inside an instance's slot stopping it following variant switches and the main component's slot, moving layers in an instance's slots, `SLOT` definitions without `defaultValue` and `slotSettings` limits that aren't enforced, layers in a slot that can't be linked to component properties, slots and `GRID` layout, slots inside slots or without their property becoming plain frames, frames bound to a `SLOT` property and the frames refused, slot children in `JSON_REST_V1` exports, `getInstancesAsync()` returning copies outside the document that can't be removed, and node objects that keep their old `SLOT` or `FRAME` type until the next run, annotations read/write asymmetry, `clone()` on a variant losing its property references and its slot, `documentationLinks` and `descriptionMarkdown` limits, `defaultVariant` by position |
| [Network access & CORS](notes/network-access-and-cors.md) | Network Access & CORS Matrix, `code.js` `fetch()` CORS enforcement, identical generic `"Failed to fetch"` for manifest blocks & CORS errors, `networkAccess` edits applying on the next run, `localhost` in `devAllowedDomains` or `allowedDomains`, `ws://` entries needing a port and their own scheme |
| [Styles, effects & paints](notes/styles-and-paints.md) | Paints/Effects/Styles Shape Quirks, `dynamic-page` sync style getter/setter throws, 2×3 `gradientTransform` & RGBA stop colors, `Effect` required fields (`visible`/`blendMode`/RGBA), where a shadow's `spread` is drawn (and reads that report one that isn't), `IMAGE` paint SHA-1 & `scaleMode`, `moveLocalEffectStyleAfter` within one folder only, shadows stacking last-on-top (and `getCSSAsync()` listing them in reverse) |
| [Images & `exportAsync`](notes/images-and-export.md) | `exportAsync` Return Shapes (`Uint8Array` vs `SVG_STRING` vs `JSON_REST_V1`), `createImage` 4096 px dimension cap & invalid-byte errors, silent hidden/empty/`scale <= 0` exports |
| [Plugin lifecycle, commands, parameters & errors](notes/lifecycle-and-commands.md) | Lifecycle & Command Surface, `figma.on('run')` late-listener trap & omitted `event.parameters`, `setRelaunchData()` undeclared commands & `clone()`, `figma.notify()` validation, `closePlugin()` non-halting execution, missing QuickJS global rejection hooks |
| [Vectors, booleans & transforms](notes/vectors-and-transforms.md) | Geometry & Container Mutation Map, `vectorPaths` SVG command restrictions (`m`/`l`/`z`/`H`/`V`/`A` throw), counter-clockwise top-left `rotation` pivot & frozen `relativeTransform`, `group` auto-removal & `flatten()` node destruction, `rescale(0)` no-op & `rescale(-1)` 180° flip |
| [Rich text ranges & `TextNode` geometry](notes/text-ranges-and-geometry.md) | `TextNode` Range & Sizing Quirks, `textAutoResize` reset on height-changing `resize()`, UTF-16 surrogate-pair `setRange*` indexing, `getStyledTextSegments()` (one font per segment), `getRangeHyperlink()` returning truthy `1` instead of `null` & silent invalid-`NODE` drop, range setters detaching a text style from the range |
| [Multi-editor: Design, FigJam, Slides & Dev Mode](notes/multi-editor-and-dev-mode.md) | Editor Capability Matrix, Dev Mode create APIs that are `typeof 'function'` but throw `Can't call "<fn>" in read-only mode` (while `setPluginData`/`setRelaunchData` on the page still went through), FigJam's `undefined` `figma.variables`, Slides' missing `createComponent`, FigJam connector `{ family: "", style: "" }` label font that's really Inter Medium (restyle it after writing text), `figma.codegen` getter throws without the `"codegen"` capability |

---

## Using with coding agents

This repository ships a lean, fixed-size [SKILL.md](SKILL.md) at the repo root (`name: figma-plugin-field-notes`, ≤ 100 lines) with the highest-cost red flags and a routing table into `notes/*.md`, so agents load only the topic file they need without burning context on `probes/`.

- **Install as a skill:** clone or copy this repo directly into your agent's skills directory (for example `~/.claude/skills/figma-plugin-field-notes` or your project's `.gemini/skills/figma-plugin-field-notes`). The lowercase repository name matches `SKILL.md`'s `name` field.
- **Reference directly:** point your coding agent at `SKILL.md` or link individual `notes/*.md` files in your plugin project's `AGENTS.md` / `CLAUDE.md`.
- **Pairing with MCP execution bridges:** installing this skill alongside tools like [`@muloka/figma-console-mcp`](https://github.com/muloka/figma-console-mcp) helps coding agents write working `figma_execute` scripts on the first try (every `figma_execute` call runs in Figma's QuickJS `dynamic-page` sandbox). Keep two bridge-specific caveats in mind: never call `figma.showUI()` or `figma.closePlugin()` from `figma_execute` (it would hijack or close the bridge), and remember `figma_execute` uses `eval()` — so code tested there still needs the load-time `import`-regex check before shipping in a standalone `code.js`.
- **Lint plugin code statically:** run the zero-dependency linter against any Figma plugin directory or file to catch high-cost runtime traps before testing in Figma Desktop:
  ```bash
  python3 scripts/lint_plugin.py /path/to/your-plugin
  ```
  The rules live in [`rules/lint-rules.json`](rules/lint-rules.json), with shared test fixtures, so other linters can read the same list. [`rules/README.md`](rules/README.md) documents the format.
- **Check scripts with [toko-atlas](https://github.com/muloka/toko-atlas) (optional, Node 22+):** `npx -y toko-atlas check` runs the same rules on a plugin folder or a script on stdin, and adds what these notes leave out by design: API lookups from `@figma/plugin-typings`, and calls the typings don't have or mark deprecated. It also runs as an MCP server, so an agent can check a script before sending it to `figma_execute`: `claude mcp add toko-atlas -s user -- npx -y toko-atlas mcp`. It bundles a pinned release of these notes, so where the two differ, these notes win.

---

## Running the probes

Standalone verification scripts live in [`probes/`](probes/) and clean up all temporary nodes, variable collections, and `clientStorage` keys in `finally`. Two leave what they made, since later runs need it: `ids-across-files.js` and `library-variable-update.js`. Run those in new files, then unpublish the library and delete the files.

Because Figma runs `code.js` inside a QuickJS WASM sandbox rather than V8 DevTools, **there is no standalone `figma.*` console REPL in Figma Desktop** where you can paste `code.js` snippets directly.

### Top-level UI-less probes (`probes/*.js`)

Top-level `probes/*.js` never call `figma.showUI()` or `figma.closePlugin()`, so they work in a scratch dev plugin, Scripter, or an MCP execution bridge (`figma_execute`):

1. **Fresh dev-plugin runner (required for `validOnlyInFreshDevPluginRun` checks and all of `probes/dynamic-page-and-events.js`):** create a scratch folder **outside this repo** (e.g. `~/figma-probe-runner/`), copy [`probes/manifest.example.json`](probes/manifest.example.json) there as `manifest.json`, and import it once via **Plugins → Development → Import plugin from manifest…**. Copy any `probes/*.js` file over `probe.js`, run the plugin in a scratch file, inspect the JSON in **Plugins → Development → Open Console**, and **stop the plugin** before copying the next probe (probes omit `figma.closePlugin()` for Scripter/MCP compatibility).
2. **Script runners / MCP bridges:** stateless probes (`sandbox-and-loader.js`, `variables-and-tokens.js`, `components-and-slots.js`, `styles-and-paints.js`, `images-and-export.js`, `vectors-and-transforms.js`, `text-ranges-and-geometry.js`, `deleted-component-use.js`, `slot-limits.js`, `shadow-spread.js`, `variable-names-and-alias-types.js`, `easing-and-timing-variables.js` after the setup by hand its header describes) can also run in Scripter or via `figma_execute` (`@muloka/figma-console-mcp`) when running under `dynamic-page`. Do **not** rely on a long-lived session for checks flagged `validOnlyInFreshDevPluginRun` (pages or fonts may already be loaded) or for QuickJS global inventories (bridge bundles may add polyfills). Record `storage-and-plugin-data.js` from the fresh dev-plugin runner: its `clientStorageLimits` check fills the plugin's 5 MB `clientStorage` quota (then deletes its keys) and assumes the plugin stores nothing else there. Record `client-storage-across-files.js` from the same runner, twice: in one file, then in a second file with a different name. `get-node-by-id-async-timing.js` also runs from that runner, in four steps across two files over at least 30 minutes; its header lists them. So do `deleted-component-lookup.js` (two runs; in the first you delete a selected component by hand), `plugin-data-keys-after-clear.js` (three runs in one file), `slot-types-next-run.js` (two runs in one file), and `slot-hand-edits.js` (two runs in one file; in the first you have 90 s to drag a rectangle into a slot). `ids-across-files.js` takes five runs over three new Design files, one of them published as a library; its header lists them. `library-variable-update.js` then takes three runs in two of those files, with the library published again in between, and `library-variable-id-key.js` one more in the second file. `string-id-forms.js` takes two runs in one Design file, in either order: one in this runner, and one in a copy of it whose `manifest.json` has no `documentAccess` and its own `name` and `id`. `unloaded-page-children.js` takes four runs in one fresh, dedicated Design file: three in this runner, then one in that copy, closing and reopening the file between runs; its header lists the steps. Stop the runner between runs: with **Hot reload plugin** on, a running probe restarts as soon as `probe.js` changes. `dynamic-page-and-events.js` waits for you: it gives you 30 s to rename a selected frame in the Layers panel.

### Dev-plugin-only probes (`probes/ui-iframe/`, `probes/network-access/`, `probes/lifecycle-and-commands/`, `probes/multi-editor/`, `probes/manifest-caching/`, `probes/websocket-access/`, `probes/pixel-sampling/`, `probes/hidden-iframe/`, `probes/variables-by-editor/`, `probes/loader-regex/`)

> **Dev-plugin-only — do NOT run in Scripter or MCP bridges.** `probes/ui-iframe/code.js` and `probes/network-access/code.js` call `figma.showUI()`, `probes/lifecycle-and-commands/code.js` relies on its manifest's `menu`/`parameters`/`relaunchButtons` and calls `figma.closePlugin()`, `probes/multi-editor/code.js` relies on its manifest's four `editorType`s plus `"capabilities": ["inspect"]` and calls `figma.closePlugin()`, `probes/manifest-caching/code.js` and `probes/websocket-access/code.js` call `figma.showUI()` and need their folder's `stage.py` and `serve.py`, `probes/pixel-sampling/code.js` calls `figma.showUI()` so `ui.html` can read pixels from `exportAsync()` PNGs, `probes/hidden-iframe/code.js` opens a hidden iframe, calls `figma.closePlugin()` and needs its `serve.py`, `probes/variables-by-editor/code.js` relies on its manifest's `editorType` (Slides) and calls `figma.closePlugin()`, and `probes/loader-regex/code.js` is a deliberate load-time negative fixture.

Import each folder's `manifest.json` via **Plugins → Development → Import plugin from manifest…**, run it in a scratch file (for `lifecycle-and-commands`, run **Run Lifecycle Probe** from the menu without entering parameters; for `multi-editor`, run it once each in a Design file, a FigJam board, a Slides deck, and Dev Mode — launched from the Plugins tab of Dev Mode's right-hand panel; confirm the output reports `"editorType": "dev"` before ingesting — and each run stamps its own `meta.probe` = `multi-editor-<editorType>` so `scripts/ingest.py` writes `probes/results/multi-editor-<editorType>.json`), copy the JSON (from the UI's **Copy JSON** button or **Open Console**), and close/stop the plugin. The `ui-iframe` plugin waits for you: it gives you 30 s for each of two mouse clicks on its **Test copy** button. `manifest-caching` is different: you import it at step 1, and step 3 imports it again after its run to compare the menu; otherwise you only run it, seven times in one Design file. Set each run up with `python3 probes/manifest-caching/stage.py <n>` (steps 4 and 5 also take `--edit` while the window is open), close the plugin before each `stage.py` call other than `--edit`, and keep `python3 probes/manifest-caching/serve.py` running. Its `code.js` header lists the steps. Only step 7's JSON needs ingesting, and `stage.py 1` restores the committed files afterwards. `websocket-access` works the same way with five stages (`stage.py <1-5>`, with `serve.py` answering on ports 8790 and 8791). Close its window before each `stage.py` call, ingest stage 5's JSON, and run `stage.py 1` afterwards to restore the committed files. `pixel-sampling` runs once in a Design file; to compare its scenes with the canvas by eye, set `KEEP = true` at the top of its `code.js` (and `TWO_COLLECTION_LAST_PASS = 2` to see section 3 before its last pass), then delete the frames, the sections and the `__fn_pixel_probe__` collections afterwards. To check whether section 4's stale paints survive reopening the file, run it with `KEEP = true`, close and reopen the file, set `REBIND_READ_EXISTING = true` and run it again: that run only reads the kept frames, and its JSON isn't ingested. `hidden-iframe` needs `python3 probes/hidden-iframe/serve.py` running (port 8792). Run its menu commands 1 to 4 in one Design file, waiting about 5 s after each, then **5. Report**, and ingest the Report's JSON; its `code.js` header lists the steps. `variables-by-editor` runs once in each editor its `manifest.json` lists (now only a Slides deck) and saves `probes/results/variables-by-editor-<editorType>.json`; it repeats checks from `probes/variables-and-tokens.js` there. (`probes/loader-regex/` intentionally fails at load time with `SyntaxError: possible import expression rejected around line 1`.)

### Reading self-check output & committed results

Every probe wraps each check as `{ expected, actual, drift }` and appends a `summary` plus safety fields:
- `summary.behaviorDrift`: a non-error field diverged from `EXPECTED`, an error appeared/disappeared, or an expected check never ran (possible Figma behavior change).
- `summary.messageDrift`: only an `error` / `*Error` string was reworded (both expected and actual are non-empty strings).
- `summary.noExpectation`: new or plan-tier checks intentionally left out of `EXPECTED`.
- `meta.probe`: names the probe that actually ran (catches a run of the wrong plugin or a stale file).
- `fatalError`: an unguarded call threw outside its check's `try` — earlier checks and cleanup still run and log.
- `selfCheckError`: `selfCheck()` itself threw — raw check results are still logged.

The latest checkpoint output for every probe is committed under [`probes/results/`](probes/results/) (overwritten at each checkpoint; compare two Figma Desktop releases with `git diff <old> <new> -- probes/results/`). Read the exact Figma Desktop version from Figma's **About** dialog (probes cannot read it; `figma.apiVersion` is the manifest API version) and wrap the verbatim probe JSON as:

```json
{
  "figmaDesktopVersion": "126.12.8",
  "runDate": "YYYY-MM-DD",
  "host": "fresh dev plugin (probes/manifest.example.json)",
  "figmaPlan": "Pro Plan",
  "output": { "...": "verbatim probe output" }
}
```

### Re-verifying on a new Figma Desktop release

Use the zero-dependency ingest and restamp workflow instead of editing 30+ stamps by hand:

```bash
# 1. Ingest each probe's raw console JSON (validates, wraps, and replays EXPECTED).
#    --version must be digits and dots, exactly as Figma's About dialog shows it.
#    --fail-on-drift refuses to write the file if the replay drifts, errors, or can't run.
pbpaste | python3 scripts/ingest.py --version 126.13.0 \
  --host "fresh dev plugin (probes/manifest.example.json)"

# 2. Preview which Live-probed stamps can be updated cleanly (drifted checks are held back)
python3 scripts/restamp.py
python3 scripts/restamp.py --write

# 3. Verify everything passes strict CI
python3 -m unittest discover -s tests -v
python3 scripts/check.py
```

`scripts/check.py` requires zero third-party packages (Python 3 stdlib + `node` for `vm.Script` parsing and replaying each probe's `EXPECTED` + `selfCheck` against `probes/results/*.json`). It enforces zero behavior/message drift and treats a replay that can't run (no `output.checks`, or a probe without `EXPECTED`) as a failure. It requires every results file to belong to a probe, and for a per-editor probe (`probes/multi-editor/`, `probes/variables-by-editor/`) one results file per editor listed in its `manifest.json`, each with a matching `meta.editorType`. It verifies every `- **Probe:**` anchor assigns the check key(s) it claims (probe links are only allowed on that single bullet line), validates table `Source` cells (none may be empty), requires one well-formed `- **APIs:**` bullet in every entry, and checks that every `Live-probed` version/date, each of which must sit inside a `### ` entry, matches `probes/results/`. Useful flags: `--probes-only`, `--allow-pending`, and `--skip-node` (CI always runs strict mode with Node enabled).

Each results file's `{ expected, drift }` wrappers and `summary` record the probe's `EXPECTED` at the time it ran, so they go stale when `EXPECTED` is corrected later. `python3 scripts/ingest.py --rewrap` replays every committed `actual` against the current `EXPECTED` and rewrites only those derived fields (it refuses to change any recorded `actual`).

---

## Contributing

Pull requests and re-verification updates are welcome:

1. **Verify live first** against Figma Desktop and stamp entries with `- **Live-probed:** YYYY-MM-DD · Figma Desktop <version> ...` + a `- **Probe:**` `#L<num>` link naming its check key(s) in backticks (e.g. ``(`checkKey`)``), or `- **Field-observed:** YYYY-MM ...` for UI/OS behaviors a probe cannot assert, then a `- **APIs:**` bullet (see [The APIs bullet](#the-apis-bullet)). Opening mental-model tables sit under `## ` and carry a `Source` column, and so do tables inside an entry.
2. **Keep `notes/*.md` tight:** state *what happens* (with exact error text when it throws) and the *safe pattern*. Put runnable repro code in `probes/`, not inline inside `notes/*.md`.
3. **Follow probe hygiene:** clean up every scratch node, variable collection, and `clientStorage` key in `finally` (a probe whose later runs need them says in its header what it leaves); name every error-text result field `error` or `*Error`; add `EXPECTED` entries only from live output (Figma IDs as `<id>`, never plan-tier or theme-dependent values); commit updated checkpoint runs to `probes/results/`; pass `python3 scripts/check.py`.
4. **Keep `SKILL.md` compact** — add entries to `notes/*.md` without growing `SKILL.md` beyond its 100-line router budget.
5. **Lint rules restate a note's safe pattern:** add the rule to `rules/lint-rules.json` with its note entry anchor, plus a fixture where it fires and one near-miss where it doesn't (see [`rules/README.md`](rules/README.md)).

## Planned & welcome topics

Areas not yet covered that are good candidates for future `notes/*.md` + `probes/` additions:
- Selection, viewport, undo/history & team-library `import*ByKeyAsync` quirks

## License

MIT — see [LICENSE](LICENSE).
