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

    // 5. Browser-only globals absent from the code.js worker (storage, workers, media, DOM)
    results.checks.browserOnlyGlobals = {
      localStorage: typeof localStorage,
      sessionStorage: typeof sessionStorage,
      indexedDB: typeof indexedDB,
      Worker: typeof Worker,
      Audio: typeof Audio,
      XMLHttpRequest: typeof XMLHttpRequest,
      document: typeof document,
      window: typeof window,
      navigator: typeof navigator
    };

    // 6. Strict mode: what `this` is in a plain function call, and whether assigning to an undeclared name throws
    var strictMode = {};
    strictMode.thisInPlainCall = (function () { return this === undefined ? 'undefined' : typeof this; })();
    try {
      fnProbeUndeclaredName = 1;
      strictMode.undeclaredAssignmentThrew = false;
    } catch (e) {
      strictMode.undeclaredAssignmentThrew = true;
      strictMode.undeclaredAssignmentError = e && e.message ? e.message : String(e);
    }
    results.checks.strictMode = strictMode;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'sandbox-and-loader';
var EXPECTED = {
  globals: {
    fetch: 'function',
    WebSocket: 'undefined',
    URL: 'undefined',
    URLSearchParams: 'undefined',
    TextEncoder: 'undefined',
    TextDecoder: 'undefined',
    atob: 'function',
    btoa: 'function',
    setTimeout: 'function',
    crypto: 'undefined',
    structuredClone: 'undefined',
    figmaBase64Encode: 'function',
    figmaBase64Decode: 'function'
  },
  optionalChaining: { supported: true, hitValue: 42, missValue: 'fallback' },
  figmaBase64: { ok: true, encoded: 'SGkh', decodedType: 'Uint8Array' },
  sceneNodeSerialization: { jsonStringify: '{"id":"<id>"}', ownKeys: ['id'] },
  browserOnlyGlobals: {
    localStorage: 'undefined',
    sessionStorage: 'undefined',
    indexedDB: 'undefined',
    Worker: 'undefined',
    Audio: 'undefined',
    XMLHttpRequest: 'undefined',
    document: 'undefined',
    window: 'undefined',
    navigator: 'undefined'
  },
  strictMode: {
    thisInPlainCall: 'undefined',
    undeclaredAssignmentThrew: true,
    undeclaredAssignmentError: '\'fnProbeUndeclaredName\' is not defined'
  }
};

// Self-check block: copy verbatim into every probe, after runProbe() is defined.
// Needs PROBE (this probe's name) and EXPECTED defined just above it.
// finishProbe() stamps meta.probe, runs selfCheck() without ever losing the raw
// output, and logs. selfCheck() wraps each results.checks entry as
// { expected, actual, drift }, where drift is 'behavior', 'message', or null.
// A mismatch on a key named "error" or ending in "Error" is message drift only
// when both actual and expected are non-empty strings; any other mismatch (or
// an expected check that never ran) is behavior drift. Figma IDs (digits:digits)
// compare as <id>. An expected object is compared key by key (extra keys in the
// actual value are ignored), except an empty one, which must match exactly.
function finishProbe(results) {
  results.meta.probe = PROBE;
  try {
    selfCheck(results, EXPECTED);
  } catch (e) {
    results.selfCheckError = e && e.message ? e.message : String(e);
  }
  console.log(JSON.stringify(results, null, 2));
  return results;
}

function selfCheck(results, expectedByCheck) {
  var summary = { total: 0, matched: 0, behaviorDrift: [], messageDrift: [], noExpectation: [] };
  for (var name in results.checks) {
    var actual = results.checks[name];
    var hasExpectation = Object.prototype.hasOwnProperty.call(expectedByCheck, name);
    var entry = { expected: hasExpectation ? expectedByCheck[name] : null, actual: actual, drift: null };
    summary.total++;
    if (!hasExpectation) {
      summary.noExpectation.push(name);
    } else {
      var found = { behavior: [], message: [] };
      diffShape(name, actual, expectedByCheck[name], found);
      if (found.behavior.length) {
        entry.drift = 'behavior';
        entry.mismatches = found.behavior;
        summary.behaviorDrift.push(name);
      } else if (found.message.length) {
        entry.drift = 'message';
        entry.mismatches = found.message;
        summary.messageDrift.push(name);
      } else {
        summary.matched++;
      }
    }
    results.checks[name] = entry;
  }
  for (var expName in expectedByCheck) {
    if (Object.prototype.hasOwnProperty.call(expectedByCheck, expName) && !Object.prototype.hasOwnProperty.call(results.checks, expName)) {
      summary.total++;
      summary.behaviorDrift.push(expName);
      results.checks[expName] = {
        expected: expectedByCheck[expName],
        actual: null,
        drift: 'behavior',
        mismatches: [{ path: expName, expected: 'present', actual: 'missing' }]
      };
    }
  }
  results.summary = summary;
}

function diffShape(path, actual, want, found) {
  if (want !== null && typeof want === 'object' && !Array.isArray(want) && Object.keys(want).length > 0) {
    for (var key in want) {
      diffShape(path + '.' + key, actual !== null && actual !== undefined ? actual[key] : undefined, want[key], found);
    }
    return;
  }
  if (normalizeIds(JSON.stringify(actual)) === normalizeIds(JSON.stringify(want))) return;
  var leaf = path.slice(path.lastIndexOf('.') + 1);
  var bothNonEmptyStrings = typeof actual === 'string' && actual.length > 0 && typeof want === 'string' && want.length > 0;
  var bucket = bothNonEmptyStrings && (leaf === 'error' || /Error$/.test(leaf)) ? found.message : found.behavior;
  bucket.push({ path: path, expected: want, actual: actual });
}

function normalizeIds(json) {
  return typeof json === 'string' ? json.replace(/\d+:\d+/g, '<id>') : json;
}
// End self-check block

runProbe().catch(function (e) { console.error('[field-notes probe] ' + PROBE + ' failed outside its checks: ' + (e && e.message ? e.message : String(e))); });
