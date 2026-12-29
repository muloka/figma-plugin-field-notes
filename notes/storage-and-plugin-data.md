# Storage & plugin data

Decision matrix and runtime traps for `figma.clientStorage`, `setPluginData`, `setSharedPluginData`, `setRelaunchData`, and blocked browser storage inside `ui.html`.

## Storage Decision Matrix

| API | Scope & sync | Value types | Visibility | Limits | Source |
|---|---|---|---|---|---|
| `figma.clientStorage` (`getAsync`/`setAsync`) | Per plugin ID, local machine only (shared across all files, does not sync) | Tested: plain objects, `Uint8Array` and strings round-trip; `setAsync(key, undefined)` reads back `undefined` (stored or deleted, the probe can't tell); functions throw (`Cannot unwrap function`, Figma's own serializer) | Only this plugin ID | 5 MB (5 MiB) across all of a plugin's keys, counted by string length / array length, not UTF-8 bytes; no key-length or key-count limit found up to a 1 MiB key and 5,000 keys | probe: storage-and-plugin-data.js clientStorage, clientStorageLimits, keyLengthLimits; client-storage-across-files.js clientStorageAcrossFiles; docs |
| `node.setPluginData` / `figma.root.setPluginData` | Stored on the node / document; travels with file, copies on `node.clone()`, and instances read their main component's data | Strings only (`""` deletes key; `''` is a valid key) | Only this plugin ID | key + value ≤ 102,400 UTF-8 bytes per entry (same on nodes, pages, and `figma.root`); no per-node limit found up to 10,000 keys or ~5 MB | probe: storage-and-plugin-data.js stringOnlyAndEmptyDeletion, cloneInheritance, sizeCeiling, keyLengthLimits, perNodeTotals, documentAndPageCeiling, instancePluginData; docs |
| `node.setSharedPluginData` | Stored on the node / document under a shared namespace; copies on `node.clone()`, and instances read their main component's data | Strings (`""` deletes key; string-only per docs) | Any plugin knowing the namespace (3–1,000 chars; the error text allows alphanumerics, `_` and `.`) | namespace + key + value ≤ 102,400 UTF-8 bytes per entry; no per-node limit found up to 10,000 keys or ~5 MB | probe: storage-and-plugin-data.js stringOnlyAndEmptyDeletion, sharedNamespaceValidation, cloneInheritance, sizeCeiling, keyLengthLimits, perNodeTotals, instancePluginData; docs |
| `node.setRelaunchData` | Stored on the node / document; surfaces relaunch buttons in Figma's inspector and copies on `node.clone()` | `{ [command]: description }` strings (`{}` clears) | Visible to all users in Figma UI | Short UI descriptions (command keys not validated against manifest) | probe: lifecycle-and-commands/code.js relaunchData; docs |
| `ui.html` `localStorage` / `sessionStorage` / `indexedDB` | Unavailable (`data:` `null`-origin iframe) | N/A | N/A | Throws immediately on access / `open()` | probe: ui-iframe/ui.html browserStorage |

---

### `setPluginData` rejects non-strings, and writing `""` deletes the key in `setPluginData` and `setSharedPluginData`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L22`](../probes/storage-and-plugin-data.js#L22) (`stringOnlyAndEmptyDeletion`)
- **APIs:** `PluginDataMixin.setPluginData`, `PluginDataMixin.setSharedPluginData`

**What happens:** Passing a non-string value to `setPluginData` throws immediately (`in setPluginData: Property "value" failed validation: Expected string, received number` / `object` / `null`; `setSharedPluginData` is likewise typed as string-only). Writing an empty string `""` does **not** store an empty value — it removes the key from both `getPluginDataKeys()` and `getSharedPluginDataKeys()`.

**Safe pattern:** Serialize structured payloads with `JSON.stringify(value)` (and `JSON.parse` on read), and use `node.setPluginData(key, '')` intentionally when deleting a key.

The `plugin-data-non-string` lint rule flags `setPluginData(key, value)` when `value` is an object literal, or a number or `null` that is the whole argument: the three kinds the probe tried. It doesn't flag a variable holding one, an expression such as `100 + 'px'`, or `setSharedPluginData()`, which the probe didn't call with a non-string.

---

### `getPluginData(missingKey)` returns `""` (not `undefined` or `null`)

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L59`](../probes/storage-and-plugin-data.js#L59) (`missingKeyReads`)
- **APIs:** `PluginDataMixin.getPluginData`, `PluginDataMixin.getSharedPluginData`, `PluginDataMixin.getPluginDataKeys`

**What happens:** Both `node.getPluginData('nonexistent_key')` and `node.getSharedPluginData(ns, 'nonexistent_key')` return `""` (`typeof === 'string'`) rather than `undefined` or `null`. Passing that straight to `JSON.parse(...)` throws `SyntaxError`.

**Safe pattern:** Check `raw !== ''` (or check `node.getPluginDataKeys().includes(key)`) before calling `JSON.parse(raw)`:

```js
const raw = node.getPluginData('meta');
const meta = raw ? JSON.parse(raw) : null;
```

---

### `setSharedPluginData` namespaces must be 3–1,000 characters, and hyphens are rejected

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L71`](../probes/storage-and-plugin-data.js#L71) (`sharedNamespaceValidation`), [`probes/storage-and-plugin-data.js#L281`](../probes/storage-and-plugin-data.js#L281) (`keyLengthLimits`)
- **APIs:** `PluginDataMixin.setSharedPluginData`

**What happens:** `setSharedPluginData(namespace, key, value)` enforces strict namespace validation at runtime:
- Namespaces shorter than 3 characters (`""`, `"a"`, `"ab"`) throw `in setSharedPluginData: The namespace must be at least 3 characters`.
- Spaces, slashes, **and hyphens (`-`)** (e.g. `"bad space"`, `"bad/slash"`, `"fn_valid_ns.1-2"`) throw `in setSharedPluginData: The namespace can only consist of alphanumeric characters, _ or .`.
- Namespaces longer than 1,000 characters throw `in setSharedPluginData: The namespace can be at most 1000 characters`.
- Dots are accepted (`"fn.probe.ns"`), and so are underscores (`"fn_probe_ns"`). The error text also allows uppercase letters and digits, but no namespace with either was tried.

**Safe pattern:** Use snake_case or dotted namespaces of 3 or more characters (e.g. `fn_probe_ns`, `com.example_plugin`), and never kebab-case package names with hyphens. Keep namespaces short: their length also counts toward each entry's 102,400-byte limit (see below).

---

### `node.clone()` copies both `pluginData` and `sharedPluginData`

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L86`](../probes/storage-and-plugin-data.js#L86) (`cloneInheritance`)
- **APIs:** `RectangleNode.clone`, `PluginDataMixin.setPluginData`, `PluginDataMixin.setSharedPluginData`

**What happens:** Calling `node.clone()` copies all `pluginData` and `sharedPluginData` keys verbatim onto the clone. Plugins that store unique external IDs or sync keys in `pluginData` silently end up with duplicate IDs pointing at two different nodes.

**Safe pattern:** Never assume a `pluginData` external ID is unique across the document — reconcile duplicates (e.g., pair the stored ID with the node's own `node.id` or clear/regenerate IDs after cloning).

---

### Each `pluginData` entry is capped at 102,400 UTF-8 bytes, and the key (and namespace) count toward it

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L100`](../probes/storage-and-plugin-data.js#L100) (`sizeCeiling`), [`probes/storage-and-plugin-data.js#L281`](../probes/storage-and-plugin-data.js#L281) (`keyLengthLimits`), [`probes/storage-and-plugin-data.js#L380`](../probes/storage-and-plugin-data.js#L380) (`perNodeTotals`), [`probes/storage-and-plugin-data.js#L481`](../probes/storage-and-plugin-data.js#L481) (`documentAndPageCeiling`)
- **APIs:** `PluginDataMixin.setPluginData`, `PluginDataMixin.setSharedPluginData`

**What happens:** Every write is checked against one budget per entry, **102,400 UTF-8 bytes** (100 KiB), covering the key, the value, and for shared data the namespace. Going over throws `in setPluginData: This pluginData entry exceeds 100 kB per entry limit.` (or `in setSharedPluginData: ...`). The longest accepted values were:

- `setPluginData('k', …)`: 102,399 × `x` (1 + 102,399 = 102,400).
- `setPluginData('fn_key_10c', …)`: 102,390 × `x` (10 + 102,390 = 102,400).
- `setSharedPluginData('fn_probe_ns', 'k', …)`: 102,388 × `x` (11 + 1 + 102,388 = 102,400).
- `setSharedPluginData('fnp', 'k', …)`: 102,396 × `x` (3 + 1 + 102,396 = 102,400).
- `setSharedPluginData(<100 × 'n'>, 'k', …)`: 102,299 × `x` (100 + 1 + 102,299 = 102,400). With the key fixed, each extra namespace character costs one value byte.
- `setPluginData('k', …)` with `€` (3 UTF-8 bytes each): 34,133 × `€` (1 + 3 × 34,133 = 102,400).
- `figma.root.setPluginData('fn_probe_doc', …)` and the same on `figma.currentPage`: 102,388 × `x` (12 + 102,388 = 102,400).

There's no separate key limit: with a 1-byte value, a key can use the rest of the budget (102,399 ASCII characters, or 34,133 `€`, for `setPluginData`). The empty string `''` is a valid key in both `setPluginData` and `setSharedPluginData`, and it shows up in `getPluginDataKeys()` as `''`. The limit is **per entry**: one node accepted 10,000 keys, and separately 50 values of 100,000 bytes each (about 5 MB), with no error, in both `setPluginData` and `setSharedPluginData`. Those were the probe's caps, so a per-node limit, if there is one, is higher.

**Safe pattern:** Measure payloads in UTF-8 bytes, not `.length`, because non-ASCII text uses up to 3 bytes per character (4 for a surrogate pair). `code.js` has no `TextEncoder` (see [sandbox-and-loader.md](sandbox-and-loader.md)), so count by hand. Chunk anything near 100 KiB across numbered keys, and treat an empty computed key as a bug:

```js
// code.js has no TextEncoder, so count UTF-8 bytes by hand
function utf8Bytes(str) {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    const next = str.charCodeAt(i + 1);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) { bytes += 4; i++; } // surrogate pair
    else bytes += 3; // includes a lone surrogate, which UTF-8 encoders write as 3 bytes
  }
  return bytes;
}
// Keep utf8Bytes(key) + utf8Bytes(value) <= 102400 for setPluginData
```

---

### `figma.clientStorage` has a 5 MB quota (5,242,880, i.e. 5 MiB), counted in string length rather than UTF-8 bytes

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design (a plugin with no other `clientStorage` keys)
- **Probe:** [`probes/storage-and-plugin-data.js#L238`](../probes/storage-and-plugin-data.js#L238) (`clientStorage`), [`probes/storage-and-plugin-data.js#L281`](../probes/storage-and-plugin-data.js#L281) (`keyLengthLimits`), [`probes/storage-and-plugin-data.js#L429`](../probes/storage-and-plugin-data.js#L429) (`clientStorageLimits`)
- **APIs:** `figma.clientStorage`, `figma.clientStorage.setAsync`, `figma.clientStorage.getAsync`

**What happens:**
- **Quota:** Going over throws `Failed to set client storage key "<key>": Client storage quota (5 MB) exceeded for this plugin ID. Please use less client storage.`. The quota covers all of the plugin's keys together: four 1 MiB string values fit, and the fifth throws. That it's per plugin ID comes from the error text; only one plugin was tested.
- **Counted by length, not by UTF-8 byte:** Under the 16-character key `fn_probe_cs_size`, the largest single value was 5,242,862 for an ASCII string, for a string of `€` (3 UTF-8 bytes, but 1 UTF-16 code unit each), and for a `Uint8Array` (bytes). That's 18 short of 5 MiB (5,242,880), so the key and a little overhead seem to count too. This is unlike `pluginData`, which counts UTF-8 bytes. Only `€` was tried as a non-ASCII character, so characters outside the Basic Multilingual Plane (two code units each) weren't measured.
- **Keys:** The empty key `''` works, a 1 MiB key worked, and 5,000 one-character values under separate keys worked. Both were the probe's caps, so the real limits, if any, are higher.
- **Serialization:** Plain objects and `Uint8Array` round-trip intact (`got instanceof Uint8Array === true`), `setAsync(key, undefined)` succeeds and reads back `undefined` (the probe can't tell whether the key was stored or deleted), while functions throw `in setAsync: Cannot unwrap function`. Only these value kinds were tested.

**Safe pattern:** Budget `clientStorage` as one 5 MB pool shared by every key your plugin stores, catch quota errors on `setAsync`, and strip functions/proxies before passing values to `figma.clientStorage.setAsync()`.

---

### Instances read their main component's `pluginData` and `sharedPluginData`, and the link is live

- **Live-probed:** 2026-12-05 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design
- **Probe:** [`probes/storage-and-plugin-data.js#L495`](../probes/storage-and-plugin-data.js#L495) (`instancePluginData`)
- **APIs:** `InstanceNode.getPluginData`, `InstanceNode.getSharedPluginData`, `InstanceNode.getPluginDataKeys`, `InstanceNode.getSharedPluginDataKeys`, `ComponentNode.setPluginData`, `ComponentNode.setSharedPluginData`

**What happens:** After `main.setPluginData('fn_main', 'main-val')` and `mainChild.setPluginData('fn_child', 'child-val')` (plus the same with `setSharedPluginData`), an instance created with `main.createInstance()` returns `'main-val'` from `instance.getPluginData('fn_main')` and lists `fn_main` in `getPluginDataKeys()`. Its matching sublayer returns `'child-val'` the same way, and shared data behaves the same. A new `pluginData` key written to the main component *after* the instance exists shows up on the instance too (overwriting or deleting a key, and late `sharedPluginData` writes, weren't tested). Writing to an instance sublayer works (`instChild.setPluginData(...)` reads back on the instance) and doesn't reach the main component's child.

**Safe pattern:** Don't treat `getPluginData()` on a node as proof that your plugin tagged *that* node. If you tag a component, every instance reads as tagged too. Check `node.type === 'INSTANCE'` (and whether the node sits inside an instance) before trusting a tag, or store the tagged node's `id` in the value and compare it with `node.id`.

---

### `localStorage`, `sessionStorage`, and `indexedDB.open()` throw in `ui.html`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Chrome 152 / Electron 44) · `ui.html` (`data:` `null`-origin iframe)
- **Probe:** [`probes/ui-iframe/ui.html#L203`](../probes/ui-iframe/ui.html#L203) (`browserStorage`)
- **APIs:** `figma.clientStorage`, `figma.clientStorage.setAsync`, `figma.clientStorage.getAsync`, `PluginDataMixin.setPluginData`

**What happens:** Inside `ui.html`'s `data:` URL `null`-origin iframe:
- Reading the `window.localStorage` or `window.sessionStorage` property itself throws `Failed to read the 'localStorage' property from 'Window': Storage is disabled inside 'data:' URLs.` (same for `sessionStorage`).
- `'indexedDB' in window` is `true`, but `indexedDB.open(...)` synchronously throws `Failed to execute 'open' on 'IDBFactory': access to the Indexed Database API is denied in this context.`.

**Safe pattern:** Do not use browser storage in `ui.html` (and guard third-party UI libraries that read `window.localStorage` at import time). Send persistence messages to `code.js` and store them via `figma.clientStorage` or `setPluginData`.

---

### `figma.clientStorage` is shared across files for the same plugin

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, two files
- **Probe:** [`probes/client-storage-across-files.js#L17`](../probes/client-storage-across-files.js#L17) (`clientStorageAcrossFiles`)
- **APIs:** `figma.clientStorage`, `figma.clientStorage.setAsync`, `figma.clientStorage.getAsync`, `PluginDataMixin.setPluginData`

**What happens:** A value the plugin stored with `figma.clientStorage.setAsync` in one file was read back by the same plugin in a different file 28 s later. Per Figma's docs, `clientStorage` is keyed per plugin ID and stored on the user's machine, so it doesn't travel with the document or sync across machines. The probe tested neither that nor whether values survive a Figma restart.

**Safe pattern:** Use `clientStorage` (`getAsync`/`setAsync`) for per-user window/UI preferences (such as minimized state), and use `node.setPluginData` / `figma.root.setPluginData` for data that belongs to a specific file. Don't store something in `clientStorage` under a node's or variable's id alone: [ids repeat across files](variables-and-tokens.md#an-id-is-unique-only-within-its-file-so-an-id-saved-in-one-file-can-find-something-else-in-another).

---

### Keys cleared with `""` stop being listed straight away, on nodes written in an earlier run too

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, `dynamic-page`
- **Probe:** [`probes/plugin-data-keys-after-clear.js#L166`](../probes/plugin-data-keys-after-clear.js#L166) (`sameRunAfterClear`, `nextRunAfterClear`)
- **APIs:** `PluginDataMixin.getSharedPluginDataKeys`, `PluginDataMixin.getPluginDataKeys`, `PluginDataMixin.setSharedPluginData`, `PluginDataMixin.setPluginData`

**What happens:** In one run, the probe wrote two shared keys and one private key on 330 rectangles: 300 in a frame on the current page and 30 on another page. In a fresh run, it cleared them with `setSharedPluginData(ns, key, '')` and `setPluginData(key, '')`, leaving 20 rectangles untouched as a control.
- **Same run:** `getSharedPluginDataKeys()` and `getPluginDataKeys()` listed nothing on the cleared nodes straight away. They also listed nothing after a 0 ms and a 1 s timer, and after a fresh `getNodeByIdAsync()` lookup. A second `findAll()` walk of the frame found no cleared node still listing shared keys. On the other page, after `loadAsync()`, the keys also stopped being listed straight away; the timers, lookup and second walk weren't repeated there.
- **Next run:** a fresh run listed no keys on any cleared node.
- **Control:** the 20 untouched rectangles listed their keys throughout.

**Field-observed, not reproduced by the probe:** a field report said `getSharedPluginDataKeys()` still listed keys cleared earlier in the same run, on a few hundred layers under another plugin's namespace, in a script run through an MCP bridge. A fresh run listed none. The report didn't record which call cleared the keys.

**Safe pattern:** Clearing with `""` is enough, and the key lists reflect it at once. If a key still shows up, check that the call used the exact namespace and key that `getSharedPluginDataKeys()` returned before you look for a caching problem.
