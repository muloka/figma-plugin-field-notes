figma.notify('more');
if (typeof TextEncoder!=='undefined') new TextEncoder();
if (typeof TextDecoder=== 'function') new TextDecoder();
const ok = (typeof URL) === 'function' && new URL(s);
if (typeof(URLSearchParams) !== 'undefined') new URLSearchParams(q);
function uuid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return typeof globalThis.crypto?.randomUUID === 'function' ? crypto.randomUUID() : String(Math.random());
}
