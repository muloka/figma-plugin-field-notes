// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI, requires network)
// Figma Plugin Field Notes — manifest.json networkAccess & ui.html null-origin CORS Probe
// Makes no document edits, compares allowed vs blocked domains across code.js and ui.html, and logs JSON.

var TARGETS = {
  allowedCorsOpen: 'https://api.github.com/zen',
  allowedNoCors: 'https://example.com/',
  blockedDomain: 'https://jsonplaceholder.typicode.com/todos/1'
};

var results = {
  meta: {
    editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
    apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
    mode: typeof figma.mode === 'string' ? figma.mode : null,
    allowedDomains: ['https://example.com', 'https://api.github.com']
  },
  checks: {},
  scratchCleanupOk: true
};

var finished = false;
var workerDone = false;
var uiDone = false;
var handshakeStage = 'awaiting-ui-ready';

function finalizeAndShow() {
  if (finished) return;
  finished = true;
  clearTimeout(timeoutId);
  finishProbe(results);
  try {
    figma.ui.postMessage({ type: 'SHOW_FINAL_JSON', results: results });
  } catch (_) {}
}

function maybeFinish() {
  if (workerDone && uiDone) {
    finalizeAndShow();
  }
}

figma.on('close', function () {
  if (!finished) {
    results.meta.closedEarly = true;
    results.meta.handshakeStage = handshakeStage;
    finalizeAndShow();
  }
});

// 1. Open UI iframe and run worker-side fetch checks against allowed and blocked domains
figma.showUI(__html__, { width: 520, height: 420, themeColors: true });

var timeoutId = setTimeout(function () {
  if (finished) return;
  results.meta.timedOut = true;
  results.meta.handshakeStage = handshakeStage;
  finalizeAndShow();
}, 10000);

async function probeFetch(url) {
  try {
    var resp = await fetch(url);
    return {
      threw: false,
      ok: !!resp.ok,
      status: typeof resp.status === 'number' ? resp.status : null,
      type: typeof resp.type === 'string' ? resp.type : null
    };
  } catch (e) {
    return {
      threw: true,
      error: e && e.message ? e.message : String(e)
    };
  }
}

async function runWorkerChecks() {
  var workerFetch = {};
  try {
    workerFetch.allowedCorsOpen = await probeFetch(TARGETS.allowedCorsOpen);
    workerFetch.allowedNoCors = await probeFetch(TARGETS.allowedNoCors);
    workerFetch.blockedDomain = await probeFetch(TARGETS.blockedDomain);
    results.checks.workerFetch = workerFetch;
  } catch (e) {
    results.fatalError = e && e.message ? e.message : String(e);
  }
  workerDone = true;
  maybeFinish();
}

// 2. Receive ui.html fetch results (null-origin CORS vs manifest networkAccess enforcement)
figma.ui.onmessage = function (msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'CLOSE_PLUGIN') {
    try {
      figma.closePlugin();
    } catch (e) {
      results.fatalError = e && e.message ? e.message : String(e);
      finalizeAndShow();
    }
    return;
  }

  if (msg.type === 'UI_READY') {
    if (finished) return;
    handshakeStage = 'awaiting-ui-fetch';
    figma.ui.postMessage({ type: 'RUN_UI_FETCH', targets: TARGETS });
    return;
  }

  if (msg.type === 'UI_FETCH_RESULTS') {
    if (finished) return;
    results.checks.uiFetch = msg.uiFetch || {};
    results.meta.ui = msg.context || null;
    uiDone = true;
    maybeFinish();
  }
};

runWorkerChecks();

var PROBE = 'network-access';
var EXPECTED = {
  workerFetch: {
    allowedCorsOpen: { threw: false, ok: true, status: 200, type: 'cors' },
    allowedNoCors: { threw: true, error: 'Failed to fetch' },
    blockedDomain: { threw: true, error: 'Failed to fetch' }
  },
  uiFetch: {
    allowedCorsOpen: { threw: false, ok: true, status: 200, type: 'cors' },
    allowedNoCors: { threw: true, error: 'Failed to fetch' },
    blockedDomain: { threw: true, error: 'Failed to fetch' }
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
