// A test that mocks figma and takes crypto from Node: a file that declares its own crypto.
const crypto = require('crypto');
globalThis.figma = { notify() {} };
figma.notify(crypto.randomUUID());
