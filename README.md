# Figma Plugin Field Notes

Empirical, live-verified notes on how Figma Desktop's plugin runtime actually behaves — written for **Figma plugin developers** and the **coding AI agents** they work with.

Official `@figma/plugin-typings` covers happy-path signatures; these notes document the undocumented runtime traps, silent failures, and read/write asymmetries that actually break plugins.

## Inclusion bar

An entry belongs here only if it:
- contradicts `@figma/plugin-typings` or reasonable expectation,
- is undocumented or buried in scattered forum threads, or
- fails silently or surprisingly at runtime.

No happy-path API mirrors, no generic browser/MDN trivia, and no unverified folklore. Every runtime claim is verified against live Figma Desktop and stamped with its verification date and context.

---

## Topics

| Topic | What's inside |
|---|---|
| [Sandbox & loader](notes/sandbox-and-loader.md) | Figma's raw-text `import` regex (including comments + CI guard), actual QuickJS globals vs. myths, `SceneNode` silent `postMessage` stripping, `showUI` startup race, `closePlugin()`, dev-plugin caching |
| [UI iframe & OS quirks](notes/ui-iframe-and-os.md) | Live `themeColors` mirroring, fractional-DPI 1 px resize scrollbars, `null`-origin clipboard fallback without focus-ring flash, `clientStorage` scope |
| [Dynamic page & events](notes/dynamic-page-and-events.md) | Sync API throws under `dynamic-page`, `skipInvisibleInstanceChildren`, `loadAllPagesAsync()` before `documentchange`, variable-edit blind spot, removed-node throws, background lag |
| [Nodes, layout & text](notes/nodes-layout-and-text.md) | Auto Layout `FILL`/`HUG` ordering and `resize()` resets, frozen `fills`/`strokes` arrays, `figma.mixed` crashing `loadFontAsync`, space-sensitive font styles, reparenting coordinates, `absoluteRenderBounds` |
| [Variables & tokens](notes/variables-and-tokens.md) | `setBoundVariableForPaint` vs. `setBoundVariable('fills', ...)`, `boundVariables` shape asymmetries, `VARIABLE_ALIAS` format, `addMode` runtime ceilings & rollback, `editorType` gating |
| [Components, properties, slots & annotations](notes/components-and-slots.md) | Suffixed property keys vs. unsuffixed `VARIANT` keys, `componentPropertyDefinitions` on variants, empty `VARIANT` defaults, `combineAsVariants` parsing, Slots (`SlotNode`), annotations read/write asymmetry |

---

## Using with coding agents

This repository ships a lean, fixed-size [SKILL.md](SKILL.md) at the repo root (`name: figma-plugin-field-notes`) with the highest-cost red flags and a routing table into `notes/*.md`, so agents load only the topic file they need without burning context on probe code.

- **Install as a skill:** clone or copy this repo directly into your agent's skills directory (for example `~/.claude/skills/figma-plugin-field-notes` or your project's `.gemini/skills/figma-plugin-field-notes`). The lowercase repository name matches `SKILL.md`'s `name` field.
- **Reference directly:** point your coding agent at `SKILL.md` or link individual `notes/*.md` files in your plugin project's `AGENTS.md` / `CLAUDE.md`.

---

## Running the probes

Standalone verification scripts live in [`probes/`](probes/) and clean up all temporary nodes and variable collections in `finally`.

Because Figma runs `code.js` inside a QuickJS WASM sandbox rather than V8 DevTools, **there is no standalone `figma.*` console REPL in Figma Desktop** where you can paste `code.js` snippets directly. Run `probes/*.js` using any of these:

1. **Minimal 2-file scratch dev plugin:** create a folder with a `manifest.json` (`"main": "probe.js"`, `"documentAccess": "dynamic-page"`, `"editorType": ["figma"]`) and copy any `probes/*.js` file as `probe.js`. Import once via **Plugins → Development → Import plugin from manifest…**, run it in a scratch file, and inspect the JSON output in **Plugins → Development → Open Console**.
2. **A Figma script runner** such as Scripter (paste the probe body and run in a scratch file).
3. **An MCP execution bridge (optional):** tools like [`@muloka/figma-console-mcp`](https://github.com/muloka/figma-console-mcp) (`figma_execute`) can execute probes against an open scratch file without copy-pasting.

For `ui.html` iframe behaviors, inspect the plugin window directly with **Plugins → Development → Open Console** (targeting the plugin iframe context).

---

## Contributing

Pull requests and re-verification updates are welcome:

1. **Verify live first** against Figma Desktop and record the date, Plugin API / Desktop context, OS (when UI-related), and `editorType` / `manifest.json` flags.
2. **Keep `notes/*.md` tight:** state *what happens* (with exact error text when it throws) and the *safe pattern*. Put runnable repro code in `probes/`, not inline inside `notes/*.md`.
3. **Ensure probes clean up** every scratch node or variable collection in `finally`, parse as classic JS (`new vm.Script(code)`), and do not match Figma's loader regex `/^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m`.
4. **Keep `SKILL.md` compact** — add entries to `notes/*.md` without growing `SKILL.md` beyond its ~100-line router budget.

## License

MIT — see [LICENSE](LICENSE).
