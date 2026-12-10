// Node code in the same project imports WebSocket from a package, so new WebSocket() isn't flagged anywhere in it.
const WebSocket = require('ws');
const socket = new WebSocket(`ws://localhost:${port}`);
