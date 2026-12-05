# Storage & plugin data

Decision matrix and runtime traps for `figma.clientStorage`, `setPluginData`, `setSharedPluginData`, `setRelaunchData`, and blocked browser storage inside `ui.html`.

## Storage Decision Matrix

| API | Scope & sync | Value types | Visibility | Limits | Source |
|---|---|---|---|---|---|
| `figma.clientStorage` (`getAsync`/`setAsync`) | Per plugin ID, local machine only (shared across all files, does not sync) | Tested: plain objects, `Uint8Array`, primitives and `undefined` round-trip; functions throw (`Cannot unwrap function`, Figma's own serializer) | Only this plugin ID | ~5 MB per plugin | field-observed 2026-12; probe: storage-and-plugin-data.js clientStorage; docs |
| `node.setPluginData` / `figma.root.setPluginData` | Stored on the node / document; travels with file and copies on `node.clone()` | Strings only (`""` deletes key) | Only this plugin ID | ≈100 KiB per entry (with a 1-char key, 102,399 ASCII chars accepted, 102,400 rejected) | probe: storage-and-plugin-data.js stringOnlyAndEmptyDeletion, cloneInheritance, sizeCeiling; docs |
| `node.setSharedPluginData` | Stored on the node / document under a shared namespace; copies on `node.clone()` | Strings (`""` deletes key; string-only per docs) | Any plugin knowing the namespace (`[A-Za-z0-9_.]`, ≥ 3 chars) | ≈100 KiB per entry (with an 11-char namespace and 1-char key, 102,388 ASCII chars accepted) | probe: storage-and-plugin-data.js stringOnlyAndEmptyDeletion, sharedNamespaceValidation, cloneInheritance, sizeCeiling; docs |
| `node.setRelaunchData` | Stored on the node / document; surfaces relaunch buttons in Figma's inspector and copies on `node.clone()` | `{ [command]: description }` strings (`{}` clears) | Visible to all users in Figma UI | Short UI descriptions (command keys not validated against manifest) | probe: lifecycle-and-commands/code.js relaunchData; docs |
| `ui.html` `localStorage` / `sessionStorage` / `indexedDB` | Unavailable (`data:` `null`-origin iframe) | N/A | N/A | Throws immediately on access / `open()` | probe: ui-iframe/ui.html browserStorage |

---

### `setPluginData` rejects non-strings, and writing `""` deletes the key in `setPluginData` and `setSharedPluginData`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L21`](../probes/storage-and-plugin-data.js#L21) (`stringOnlyAndEmptyDeletion`)

**What happens:** Passing a non-string value to `setPluginData` throws immediately (`in setPluginData: Property "value" failed validation: Expected string, received number` / `object` / `null`; `setSharedPluginData` is likewise typed as string-only). Writing an empty string `""` does **not** store an empty value — it removes the key from both `getPluginDataKeys()` and `getSharedPluginDataKeys()`.

**Safe pattern:** Serialize structured payloads with `JSON.stringify(value)` (and `JSON.parse` on read), and use `node.setPluginData(key, '')` intentionally when deleting a key.

---

### `getPluginData(missingKey)` returns `""` (not `undefined` or `null`)

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L58`](../probes/storage-and-plugin-data.js#L58) (`missingKeyReads`)

**What happens:** Both `node.getPluginData('nonexistent_key')` and `node.getSharedPluginData(ns, 'nonexistent_key')` return `""` (`typeof === 'string'`) rather than `undefined` or `null`. Passing that straight to `JSON.parse(...)` throws `SyntaxError`.

**Safe pattern:** Check `raw !== ''` (or check `node.getPluginDataKeys().includes(key)`) before calling `JSON.parse(raw)`:

```js
const raw = node.getPluginData('meta');
const meta = raw ? JSON.parse(raw) : null;
```

---

### `setSharedPluginData` namespace rules reject hyphens and short names (< 3 chars)

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L70`](../probes/storage-and-plugin-data.js#L70) (`sharedNamespaceValidation`)

**What happens:** `setSharedPluginData(namespace, key, value)` enforces strict namespace validation at runtime:
- Namespaces shorter than 3 characters (`""`, `"a"`, `"ab"`) throw `in setSharedPluginData: The namespace must be at least 3 characters`.
- Spaces, slashes, **and hyphens (`-`)** (e.g. `"bad space"`, `"bad/slash"`, `"fn_valid_ns.1-2"`) throw `in setSharedPluginData: The namespace can only consist of alphanumeric characters, _ or .`.

**Safe pattern:** Use snake_case namespaces of at least 3 characters, like `fn_probe_ns` (accepted in this probe), and never kebab-case package names with hyphens. The error text says `.` is allowed too, but no namespace containing `.` has been probed yet.

---

### `node.clone()` copies both `pluginData` and `sharedPluginData`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L85`](../probes/storage-and-plugin-data.js#L85) (`cloneInheritance`)

**What happens:** Calling `node.clone()` copies all `pluginData` and `sharedPluginData` keys verbatim onto the clone. Plugins that store unique external IDs or sync keys in `pluginData` silently end up with duplicate IDs pointing at two different nodes.

**Safe pattern:** Never assume a `pluginData` external ID is unique across the document — reconcile duplicates (e.g., pair the stored ID with the node's own `node.id` or clear/regenerate IDs after cloning).

---

### ≈100 KiB per-entry ceiling and `clientStorage` value serialization

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L99`](../probes/storage-and-plugin-data.js#L99) (`sizeCeiling`), [`probes/storage-and-plugin-data.js#L207`](../probes/storage-and-plugin-data.js#L207) (`clientStorage`)

**What happens:**
- **About 100 KiB per entry:** With key `'k'`, `setPluginData` accepts a value of up to `102,399` characters and rejects `102,400` with `in setPluginData: This pluginData entry exceeds 100 kB per entry limit.`. For `setSharedPluginData('fn_probe_ns', 'k', ...)`, the maximum accepted value is `102,388` characters and `102,389` throws `in setSharedPluginData: This pluginData entry exceeds 100 kB per entry limit.`. That fits a `102,400`-byte limit that counts the namespace and key, but the probe used only a 1-character key and ASCII values, so it can't separate the key's share from an off-by-one, or bytes from characters. The limit is **per entry**, not per node — two 60%-size values (`61,440` characters each) succeed on the same node.
- **`figma.clientStorage` serialization:** Plain objects and `Uint8Array` round-trip intact (`got instanceof Uint8Array === true`), `setAsync(key, undefined)` succeeds and reads back `undefined` (the probe can't tell whether the key was stored or deleted), while functions throw `in setAsync: Cannot unwrap function`. Only these value kinds were tested.

**Safe pattern:** Chunk payloads larger than ~95 KiB across numbered keys, measuring non-ASCII text in UTF-8 bytes to stay safe (leave headroom for namespace + key length), and strip functions/proxies before passing values to `figma.clientStorage.setAsync()`.

---

### `localStorage`, `sessionStorage`, and `indexedDB.open()` throw in `ui.html`

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Chrome 152 / Electron 44) · `ui.html` (`data:` `null`-origin iframe)
- **Probe:** [`probes/ui-iframe/ui.html#L180`](../probes/ui-iframe/ui.html#L180) (`browserStorage`)

**What happens:** Inside `ui.html`'s `data:` URL `null`-origin iframe:
- Reading the `window.localStorage` or `window.sessionStorage` property itself throws `Failed to read the 'localStorage' property from 'Window': Storage is disabled inside 'data:' URLs.` (same for `sessionStorage`).
- `'indexedDB' in window` is `true`, but `indexedDB.open(...)` synchronously throws `Failed to execute 'open' on 'IDBFactory': access to the Indexed Database API is denied in this context.`.

**Safe pattern:** Do not use browser storage in `ui.html` (and guard third-party UI libraries that read `window.localStorage` at import time). Send persistence messages to `code.js` and store them via `figma.clientStorage` or `setPluginData`.

---

### `figma.clientStorage` is local-only and shared across all files for that plugin

- **Field-observed:** 2026-12 · Figma Desktop (Plugin API 1.0.0) · `code.js`

**What happens:** `figma.clientStorage` is keyed per plugin ID and stored locally on the user's machine — it is shared across every Figma file the user opens on that machine, survives Figma restarts, and does not travel with the document or sync across machines.

**Safe pattern:** Use `clientStorage` (`getAsync`/`setAsync`) for per-user window/UI preferences (such as minimized state), and use `node.setPluginData` / `figma.root.setPluginData` for data that belongs to a specific file.
