// Figma Plugin Field Notes — Sandbox & Loader Probe
// Run in a scratch dev plugin, Scripter, or via an MCP bridge (figma_execute).
// Creates one temporary frame, cleans up in finally, and logs JSON results.

async function runProbe() {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
      mode: typeof figma.mode === 'string' ? figma.mode : null
    },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  try {
    // 1. Global Web API availability in the QuickJS plugin worker
    results.checks.globals = {
      fetch: typeof fetch,
      WebSocket: typeof WebSocket,
      URL: typeof URL,
      URLSearchParams: typeof URLSearchParams,
      TextEncoder: typeof TextEncoder,
      TextDecoder: typeof TextDecoder,
      atob: typeof atob,
      btoa: typeof btoa,
      setTimeout: typeof setTimeout,
      crypto: typeof crypto,
      structuredClone: typeof structuredClone,
      figmaBase64Encode: typeof figma.base64Encode,
      figmaBase64Decode: typeof figma.base64Decode
    };

    // 2. Optional chaining (?.) and nullish coalescing (??) syntax support
    try {
      var optFn = new Function('o', 'return o?.a?.b ?? "fallback";');
      results.checks.optionalChaining = {
        supported: true,
        hitValue: optFn({ a: { b: 42 } }),
        missValue: optFn({})
      };
    } catch (e) {
      results.checks.optionalChaining = {
        supported: false,
        error: e && e.message ? e.message : String(e)
      };
    }

    // 3. figma.base64Encode / figma.base64Decode round-trip
    try {
      var sample = new Uint8Array([72, 105, 33]);
      var encoded = figma.base64Encode(sample);
      var decoded = figma.base64Decode(encoded);
      results.checks.figmaBase64 = {
        ok: encoded === 'SGkh' && decoded.length === 3 && decoded[0] === 72,
        encoded: encoded,
        decodedType: decoded && decoded.constructor ? decoded.constructor.name : typeof decoded
      };
    } catch (e) {
      results.checks.figmaBase64 = { ok: false, error: String(e) };
    }

    // 4. SceneNode proxy serialization (JSON.stringify / Object.keys)
    root = figma.createFrame();
    root.name = '__field_notes_probe_sandbox__';
    try {
      results.checks.sceneNodeSerialization = {
        jsonStringify: JSON.stringify(root),
        ownKeys: Object.keys(root)
      };
    } catch (e) {
      results.checks.sceneNodeSerialization = { error: String(e) };
    }

    // 5. Posting a SceneNode or Uint8Array via figma.ui.postMessage (requires an open UI)
    try {
      figma.ui.postMessage({ type: '__FIELD_NOTES_NOOP__', node: root });
      results.checks.postMessageSceneNode = { threw: false };
    } catch (e) {
      var msg = e && e.message ? e.message : String(e);
      if (msg.indexOf('No UI') !== -1 || msg.indexOf('showUI') !== -1) {
        results.checks.postMessageSceneNode = { skipped: 'no UI open' };
      } else {
        results.checks.postMessageSceneNode = { threw: true, error: msg };
      }
    }

    try {
      figma.ui.postMessage({ type: '__FIELD_NOTES_NOOP__', bytes: new Uint8Array([1, 2, 3]) });
      results.checks.postMessageUint8Array = { threw: false };
    } catch (e) {
      var msg2 = e && e.message ? e.message : String(e);
      if (msg2.indexOf('No UI') !== -1 || msg2.indexOf('showUI') !== -1) {
        results.checks.postMessageUint8Array = { skipped: 'no UI open' };
      } else {
        results.checks.postMessageUint8Array = { threw: true, error: msg2 };
      }
    }
  } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  console.log(JSON.stringify(results, null, 2));
  return results;
}

runProbe();
