// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI)
// Figma Plugin Field Notes — UI Iframe & postMessage Bridge Probe
// Creates one temporary frame, cleans up on completion / timeout / close, and logs JSON results.

var results = {
  meta: {
    editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
    apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
    mode: typeof figma.mode === 'string' ? figma.mode : null
  },
  checks: {},
  scratchCleanupOk: true
};

var tempFrame = null;
var finished = false;
var unwrappedReceived = false;
var handshakeStage = 'awaiting-ui-ready';

function cleanupTempFrame() {
  if (tempFrame && !tempFrame.removed) {
    try {
      tempFrame.remove();
    } catch (e) {
      results.scratchCleanupOk = false;
    }
  }
}

figma.on('close', function () {
  if (!finished) { results.meta.closedEarly = true; results.meta.handshakeStage = handshakeStage; finalizeAndShow(); } else { cleanupTempFrame(); }
});

// 1. Open UI iframe and wait for UI_READY handshake
figma.showUI(__html__, { width: 520, height: 420, themeColors: true }); try { figma.ui.postMessage({ type: 'IMMEDIATE_BEFORE_READY' }); } catch (_) {}

var timeoutId = setTimeout(function () {
  if (finished) return;
  results.meta.timedOut = true;
  results.meta.handshakeStage = handshakeStage;
  finalizeAndShow();
}, 5000);

function finalizeAndShow() {
  if (finished) return;
  finished = true;
  clearTimeout(timeoutId);
  cleanupTempFrame();
  finishProbe(results);
  try {
    figma.ui.postMessage({ type: 'SHOW_FINAL_JSON', results: results });
  } catch (_) {}
}

figma.ui.onmessage = function (msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'CLOSE_PLUGIN') {
    try {
      cleanupTempFrame();
      figma.closePlugin();
    } catch (e) {
      results.fatalError = e && e.message ? e.message : String(e);
      finalizeAndShow();
    }
    return;
  }

  // 2. Post each payload in its own message (SceneNode proxy, Uint8Array, plain object)
  if (msg.type === 'UI_READY') { if (finished) return;
    try {
      handshakeStage = 'awaiting-ui-results';
      tempFrame = figma.createFrame();
      tempFrame.name = '__field_notes_probe_ui__';

      var postReport = {};
      var payloads = [
        ['node', tempFrame],
        ['bytes', new Uint8Array([1, 2, 3])],
        ['plain', { ok: true }]
      ];
      for (var i = 0; i < payloads.length; i++) {
        var kind = payloads[i][0];
        var val = payloads[i][1];
        try {
          figma.ui.postMessage({ type: 'PAYLOAD', kind: kind, value: val });
          postReport[kind] = { threw: false, error: null };
        } catch (e) {
          postReport[kind] = { threw: true, error: e && e.message ? e.message : String(e) };
        }
      }
      results.checks.postFromCodeJs = postReport;
      figma.ui.postMessage({ type: 'PAYLOADS_DONE' });
    } catch (e) {
      results.fatalError = e && e.message ? e.message : String(e);
      finalizeAndShow();
    }
    return;
  }

  // 3. Reply envelope: does an unwrapped parent.postMessage reach figma.ui.onmessage?
  if (msg.type === 'UNWRAPPED_TEST') { if (finished) return;
    unwrappedReceived = true;
    return;
  }

  if (msg.type === 'UI_RESULTS') { if (finished) return;
    try {
      var uiChecks = msg.checks || {};
      for (var k in uiChecks) {
        if (Object.prototype.hasOwnProperty.call(uiChecks, k)) {
          results.checks[k] = uiChecks[k];
        }
      }
      results.checks.unwrappedEnvelope = { received: unwrappedReceived };
      results.meta.ui = msg.context || null;
      finalizeAndShow();
    } catch (e) {
      results.fatalError = e && e.message ? e.message : String(e);
      finalizeAndShow();
    }
  }
};

var PROBE = 'ui-iframe';
var EXPECTED = {
  postFromCodeJs: {
    node: { threw: false, error: null },
    bytes: { threw: false, error: null },
    plain: { threw: false, error: null }
  },
  uiOrigin: {
    origin: 'null',
    protocol: 'data:',
    isSecureContext: false
  },
  cryptoApi: {
    typeofCrypto: 'object',
    typeofGetRandomValues: 'function',
    typeofSubtle: 'undefined',
    typeofRandomUUID: 'undefined',
    getRandomValuesOk: true
  },
  browserStorage: {
    storageInNavigator: false,
    indexedDBInWindow: true,
    localStorage: {
      threw: true,
      error: "Failed to read the 'localStorage' property from 'Window': Storage is disabled inside 'data:' URLs."
    },
    sessionStorage: {
      threw: true,
      error: "Failed to read the 'sessionStorage' property from 'Window': Storage is disabled inside 'data:' URLs."
    },
    indexedDBOpen: {
      settled: true,
      syncThrew: true,
      outcome: 'sync-throw',
      error: "Failed to execute 'open' on 'IDBFactory': access to the Indexed Database API is denied in this context."
    }
  },
  browserApis: {
    WebSocket: 'function',
    URL: 'function',
    TextEncoder: 'function',
    Worker: 'function',
    fetch: 'function',
    Audio: 'function',
    HTMLCanvasElement: 'function'
  },
  receivedPayloads: {
    node: { keys: ['id'], idType: 'string', nameType: 'undefined' },
    bytes: { isUint8Array: true, byteLength: 3, values: [1, 2, 3] },
    plain: { ok: true },
    missingPayloads: []
  },
  unwrappedEnvelope: { received: false },
  immediatePostBeforeReady: { received: true },
  themeColorsTiming: { syncHasClass: false, after100msHasClass: true, mutatedBefore100ms: true }
};

// Self-check block: copy verbatim into every probe, after runProbe() is defined.
// Needs PROBE (this probe's name) and EXPECTED defined just above it.
// finishProbe() stamps meta.probe, runs selfCheck() without ever losing the raw
// output, and logs. selfCheck() wraps each results.checks entry as
// { expected, actual, drift }, where drift is 'behavior', 'message', or null.
// A mismatch on a key named "error" or ending in "Error" is message drift only
// when both actual and expected are non-empty strings; any other mismatch (or
// an expected check that never ran) is behavior drift. Figma IDs (digits:digits)
// compare as <id>.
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
  if (want !== null && typeof want === 'object' && !Array.isArray(want)) {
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
