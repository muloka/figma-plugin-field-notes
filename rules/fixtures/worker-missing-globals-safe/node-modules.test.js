import crypto from 'node:crypto';
import { webcrypto } from 'node:crypto';
const { TextEncoder, TextDecoder } = require('util');
import { URL, fileURLToPath } from 'node:url';
import { format, URLSearchParams } from 'url';

// More than 10 lines of setup, so the imports are outside the typeof window
globalThis.figma = {
  notify() {},
  root: { children: [] },
  currentPage: { selection: [] },
  closePlugin() {},
};
const encoded = new TextEncoder().encode('x');
const decoded = new TextDecoder().decode(encoded);
const where = new URL('./a', 'file:///b/');
const query = new URLSearchParams('a=1');
figma.notify(crypto.randomUUID() + decoded + where + query);
import structuredClone from '@ungap/structured-clone';
function later() {
  return structuredClone(query);
}
