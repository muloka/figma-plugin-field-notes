// Browser globals that code.js (the QuickJS worker) doesn't have: each constructor or call is flagged.
figma.showUI(__html__);
const bytes = new TextEncoder().encode('hi');
const text = new TextDecoder('utf-8').decode(bytes);
// Inside try too: there it always lands in the catch.
try {
  const u = new URL(input);
} catch (e) {}
const query = new URLSearchParams(search);
const copy = structuredClone(state);
const id = crypto.randomUUID();
globalThis.crypto.getRandomValues(buf);
const ws = new WebSocket(endpoint);
const xhr = new XMLHttpRequest();
const digest = crypto.subtle.digest('SHA-256', bytes);
const copy2 = globalThis.structuredClone(state);
// typeof on a member reads the global first, so it throws as well and isn't a check.
if (typeof crypto.randomUUID === 'function') uid = crypto.randomUUID();
// A check of one global doesn't cover another.
const enc = typeof TextDecoder !== 'undefined' ? new TextEncoder() : null;
