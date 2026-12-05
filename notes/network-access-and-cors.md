# Network access & CORS

How `manifest.json` `networkAccess.allowedDomains` and Chromium CORS actually behave across both `code.js` and `ui.html`.

## Network Access & CORS Matrix

| Request target | `code.js` (`fetch`) | `ui.html` (`data:` `null`-origin `fetch`) | Source |
|---|---|---|---|
| Domain in `allowedDomains` + server sends `Access-Control-Allow-Origin` | Succeeds (`ok: true`, `status: 200`, `type: "cors"`) | Succeeds (`ok: true`, `status: 200`, `type: "cors"`) | probe: network-access/code.js workerFetch; network-access/ui.html uiFetch |
| Domain in `allowedDomains` without CORS allow header | Throws `"Failed to fetch"` | Throws `"Failed to fetch"` | probe: network-access/code.js workerFetch; network-access/ui.html uiFetch |
| Domain omitted from `allowedDomains` | Throws `"Failed to fetch"` | Throws `"Failed to fetch"` | probe: network-access/code.js workerFetch; network-access/ui.html uiFetch |
| Localhost / dev server (`http://localhost:*`) | Requires `devAllowedDomains` (not `allowedDomains`) | Requires `devAllowedDomains` + CORS headers | docs |

---

### `code.js` `fetch()` enforces CORS too — and blocked `networkAccess` domains throw the same `"Failed to fetch"` error

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` & `ui.html`
- **Probe:** [`probes/network-access/code.js#L51`](../probes/network-access/code.js#L51) (`workerFetch`), [`probes/network-access/ui.html#L72`](../probes/network-access/ui.html#L72) (`uiFetch`)

**What happens:** Moving a `fetch()` call from `ui.html` to `code.js` does **not** bypass CORS. In Figma Desktop `126.12.8`, `code.js` `fetch()` returns `type: "cors"` on CORS-enabled allowlisted hosts (`https://api.github.com/zen` → `status: 200`), and throws `"Failed to fetch"` on allowlisted hosts that lack CORS headers (`https://example.com/`) — identical to `ui.html`'s `null`-origin iframe. Requests to a non-allowlisted domain (`https://jsonplaceholder.typicode.com/todos/1`) throw the exact same generic `"Failed to fetch"` message in both contexts (the probe did not separately run that host while allowlisted, so in JavaScript `catch` blocks manifest blocks, CORS rejections, and network failures all collapse to `"Failed to fetch"`).

**Safe pattern:** Configure your backend or proxy to return `Access-Control-Allow-Origin: *` (or `null` if you explicitly allow `null`-origin iframe requests; note `Access-Control-Allow-Credentials: true` cannot pair with `*`), list every runtime origin in `manifest.json` `networkAccess.allowedDomains`, and inspect Figma's DevTools Console/Network panel when debugging `"Failed to fetch"` to distinguish CSP/manifest blocks from CORS failures.

---

### `manifest.json` `networkAccess` changes require re-importing the dev plugin (and `devAllowedDomains` for localhost)

- **Field-observed:** 2026-12 · Figma Desktop · Development plugins (`manifest.json`)

**What happens:** Figma caches `manifest.json` (including `networkAccess.allowedDomains` and `devAllowedDomains`) when a local dev plugin is imported — editing `allowedDomains` on disk and re-running the plugin continues blocking the newly added domain until you re-import the manifest. Additionally, `http://localhost` development endpoints belong in `networkAccess.devAllowedDomains` rather than `allowedDomains`.

**Safe pattern:** Keep production hosts in `networkAccess.allowedDomains` with a clear `reasoning` string, put local dev servers in `networkAccess.devAllowedDomains`, and re-import `manifest.json` (**Plugins → Development → Import plugin from manifest…**) after every `networkAccess` edit.
