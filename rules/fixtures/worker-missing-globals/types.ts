// A type-only import emits nothing at run time, so new WebSocket() in code.js is still flagged.
import type { WebSocket } from 'ws';
export type Socket = WebSocket;
