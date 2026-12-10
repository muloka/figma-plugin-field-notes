// Not flagged: feature detection, look-alikes, and globals the worker has (ui.html has them all).
figma.showUI(__html__);
// A typeof check of the global itself, on the line or up to 10 lines above.
const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
function decode(b) {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(b);
  }
  return figma.base64Encode(b);
}
const clone = typeof structuredClone === 'function'
  ? structuredClone(state)
  : JSON.parse(JSON.stringify(state));
if (typeof crypto !== 'undefined') crypto.getRandomValues(buf);
const parsed = typeof URL === 'function' ? new URL(input) : null;
// A method, another class, a string, a comment, and fetch() and btoa(), which code.js has.
const v = store.structuredClone(state);
const other = new MyURL(input);
const s = 'new TextEncoder()';
// const t = new TextDecoder();
fetch(endpoint).then((r) => r.text());
const b64 = btoa('hi');
