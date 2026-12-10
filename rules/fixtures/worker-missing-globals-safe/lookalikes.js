// Look-alikes and checks, each away from the other files' typeof checks.
figma.notify('Look-alikes');
// A crypto property of another object, and a declaration named structuredClone.
const token = myLib.crypto.randomUUID();
function structuredClone(value) { return JSON.parse(JSON.stringify(value)); }
// Reading globalThis.crypto first is a check.
if (globalThis.crypto && globalThis.crypto.getRandomValues) globalThis.crypto.getRandomValues(buf);
// typeof globalThis.<name> is a check too.
const sp = typeof globalThis.URLSearchParams === 'function' ? new URLSearchParams(q) : null;
