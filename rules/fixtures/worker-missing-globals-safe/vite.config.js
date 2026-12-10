// Build config: new URL() with import.meta.url only runs in Node or a bundler.
import { fileURLToPath } from 'node:url';
export default { root: fileURLToPath(new URL('./src', import.meta.url)) };
