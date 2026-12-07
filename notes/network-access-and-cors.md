# Network access & CORS

How `manifest.json` `networkAccess.allowedDomains` and Chromium CORS actually behave across both `code.js` and `ui.html`.

## Network Access & CORS Matrix

| Request target | `code.js` (`fetch`) | `ui.html` (`data:` `null`-origin `fetch`) | Source |
|---|---|---|---|
| Domain in `allowedDomains` + server sends `Access-Control-Allow-Origin` | Succeeds (`ok: true`, `status: 200`, `type: "cors"`) | Succeeds (`ok: true`, `status: 200`, `type: "cors"`) | probe: network-access/code.js workerFetch; network-access/ui.html uiFetch |
| Domain in `allowedDomains` without CORS allow header | Throws `"Failed to fetch"` | Throws `"Failed to fetch"` | probe: network-access/code.js workerFetch; network-access/ui.html uiFetch |
| Domain omitted from `allowedDomains` | Throws `"Failed to fetch"` | Throws `"Failed to fetch"` | probe: network-access/code.js workerFetch; network-access/ui.html uiFetch |
| Local dev server (probed as `http://localhost:8787`), server sends `Access-Control-Allow-Origin: *` | Succeeds in a development run when listed in `devAllowedDomains`, or in `allowedDomains` with `reasoning` | Succeeds in a development run when listed in `devAllowedDomains`, or in `allowedDomains` with `reasoning` | probe: manifest-caching/code.js manifestRerunWithoutImport, localhostInAllowedDomains, localhostRemoved; docs |
| Local WebSocket server (probed as `ws://localhost:8790`) | No `WebSocket` in `code.js` | `new WebSocket()` opens when `ws://localhost:8790` is listed. `http://localhost:8790` or a bare `ws://localhost` doesn't cover it | probe: sandbox-and-loader.js globals; websocket-access/code.js portEntriesOnly, bareEntriesOnly, httpPortEntryOnly, wsPortEntryOnly |

---

### `code.js` `fetch()` enforces CORS too — and blocked `networkAccess` domains throw the same `"Failed to fetch"` error

- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · `code.js` & `ui.html`
- **Probe:** [`probes/network-access/code.js#L51`](../probes/network-access/code.js#L51) (`workerFetch`), [`probes/network-access/ui.html#L72`](../probes/network-access/ui.html#L72) (`uiFetch`)
- **APIs:** none

**What happens:** Moving a `fetch()` call from `ui.html` to `code.js` does **not** bypass CORS. In Figma Desktop `126.12.8`, `code.js` `fetch()` returns `type: "cors"` on CORS-enabled allowlisted hosts (`https://api.github.com/zen` → `status: 200`), and throws `"Failed to fetch"` on allowlisted hosts that lack CORS headers (`https://example.com/`) — identical to `ui.html`'s `null`-origin iframe. Requests to a non-allowlisted domain (`https://jsonplaceholder.typicode.com/todos/1`) throw the exact same generic `"Failed to fetch"` message in both contexts (the probe didn't also run that host while allowlisted; the [manifest entry below](#networkaccess-edits-apply-on-the-next-run-and-localhost-worked-from-devalloweddomains-or-alloweddomains) did, with the same hosts blocked and then allowed). So a `catch` block sees the same `"Failed to fetch"` for a manifest block, a CORS rejection and a network failure.

**Safe pattern:** Configure your backend or proxy to return `Access-Control-Allow-Origin: *` (or `null`, since requests from both `code.js` and `ui.html` carried `Origin: null` in the entry below; note `Access-Control-Allow-Credentials: true` cannot pair with `*`), list every runtime origin in `manifest.json` `networkAccess.allowedDomains`, and inspect Figma's DevTools Console/Network panel when debugging `"Failed to fetch"` to distinguish CSP/manifest blocks from CORS failures.

---

### `networkAccess` edits apply on the next run, and `localhost` worked from `devAllowedDomains` or `allowedDomains`

- **Live-probed:** 2026-12-06 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/manifest-caching/code.js#L63`](../probes/manifest-caching/code.js#L63) (`manifestBaseline`, `manifestRerunWithoutImport`, `localhostInAllowedDomains`, `localhostRemoved`)
- **APIs:** none

**What happens:**
- With `"allowedDomains": ["none"]`, `fetch()` to `https://api.github.com/zen` and to a local server at `http://localhost:8787/ping` threw `"Failed to fetch"` in both `code.js` and `ui.html`, and the local server received nothing. In `ui.html`, each blocked request also fired a `securitypolicyviolation` event with a `connect-src` directive and the request's URL as `blockedURI`. The probe collected the events 300 ms after the requests failed.
- Editing `manifest.json` to allow `https://api.github.com` and list `http://localhost:8787` in `devAllowedDomains`, then closing the plugin and running it again without importing it, made all four requests succeed (`status: 200`). See [sandbox-and-loader.md](sandbox-and-loader.md) for the other manifest fields.
- With `http://localhost:8787` moved into `allowedDomains` (with a `reasoning` string, and no `devAllowedDomains`), both requests to it still succeeded in a development run. Removing it from the manifest altogether then blocked both requests again on the next run (with the same CSP violation in `ui.html`, and nothing reaching the server), while `https://api.github.com` still loaded. So removing a domain applies on a re-run too, and the success from `allowedDomains` wasn't a leftover `devAllowedDomains` entry. Figma's manifest docs list `http://localhost` among the `allowedDomains` examples, require `reasoning` when it's there, and recommend `devAllowedDomains` for servers you only need during development. Publishing wasn't tested.
- The local server answered with `Access-Control-Allow-Origin: *`. Its log showed `Origin: null` on the requests from both `code.js` and `ui.html`. These were simple `GET`s, and no preflight arrived, not even a Private Network Access one.

**Safe pattern:**
- After a `networkAccess` edit, close the plugin and run it again; importing again isn't needed.
- Put servers you only use during development in `devAllowedDomains`, as Figma's docs recommend, and production hosts in `allowedDomains`. A local server in `allowedDomains` needs a `reasoning` string.
- Requests reach a local server with `Origin: null`, so it needs CORS headers like any other host (a local server without them wasn't tested). Answer `OPTIONS` preflights if you send non-simple requests.
- To tell a manifest block from other `"Failed to fetch"` causes in `ui.html`, listen for `securitypolicyviolation`. Don't count on the event having arrived by the time your `catch` runs (CORS rejections weren't tested). `code.js` has no such event; use the DevTools console there.

---

### Each `networkAccess` entry covers one scheme and one port: a bare `ws://localhost` doesn't cover `ws://localhost:8790`

- **Live-probed:** 2026-12-07 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design, development plugin (`code.js` & `ui.html`)
- **Probe:** [`probes/websocket-access/code.js#L63`](../probes/websocket-access/code.js#L63) (`portEntriesOnly`, `bareEntriesOnly`, `httpPortEntryOnly`, `wsPortEntryOnly`, `bareAndPortEntriesInBothLists`)
- **APIs:** none

**What happens:** A local server answered `fetch()` and WebSockets on ports 8790 and 8791. Each run used a different `allowedDomains` list (with `reasoning`) and then tried a WebSocket from `ui.html` to each port and a `fetch()` from both `code.js` and `ui.html`. Port 8791 was never listed, and it was blocked in every run.

- `http://localhost:8790` and `ws://localhost:8790`: the WebSocket opened and `fetch()` succeeded.
- `http://localhost` and `ws://localhost`, with no port: both were blocked.
- `http://localhost:8790` only: `fetch()` succeeded and the WebSocket was blocked.
- `ws://localhost:8790` only: the WebSocket opened and `fetch()` was blocked.
- Both kinds of entry, in both `allowedDomains` and `devAllowedDomains`: the WebSocket opened and `fetch()` succeeded.

- **Bare entries:** an entry without a port didn't cover port 8790. Under CSP rules, a source without a port matches only the scheme's default port.
- **The CSP Figma builds:** the `ui.html` CSP (from the `securitypolicyviolation` event's `originalPolicy`) listed the allowed domains in `default-src`, `script-src`, `style-src` and `font-src`, next to `data:` and `blob:`. It had no `connect-src`, so requests fall back to `default-src`. An allowed domain is therefore also a place the UI may load scripts and styles from.
- **`code.js`:** it followed the same rules for `fetch()`.
- **What a blocked WebSocket looks like:** `new WebSocket(url)` didn't throw. The socket fired `error` and reached `readyState` 3, but no `close` event arrived within the probe's 3 s limit. `ui.html` also got a `securitypolicyviolation` event with `connect-src` as the directive and the socket's URL as `blockedURI`.
- **`Origin: null`:** the server's log showed it on every request that reached it, the WebSocket upgrade included.

**Safe pattern:**
- List every scheme and port you connect to, for example both `http://localhost:9223` and `ws://localhost:9223`. A bare `localhost` entry won't cover them, and an `http://` entry doesn't allow `ws://` (or the other way round).
- Handle `error` as well as `close` when you reconnect: a blocked socket fired only `error`.
- A local WebSocket server sees `Origin: null`. If it checks origins, allow `null` explicitly.
- List only hosts you trust: anything in `allowedDomains` can also serve scripts to your UI.
