// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI, requires network)
// Figma Plugin Field Notes — WebSocket Access Probe
// Checks which networkAccess entries let ui.html open a WebSocket to a local server and fetch() from it, in
// a development run. Five runs in one Design file, each staged by probes/websocket-access/stage.py; keep
// serve.py (ports 8790 and 8791) running throughout. Port 8790 is the one the stages list in some form;
// 8791 is never listed, so it shows what a blocked request looks like in each stage. Close the plugin
// before each stage.py call, so that Plugins → Development → Hot reload plugin can't re-run it.
//   1. stage.py 1, then import the manifest and run. allowedDomains lists http://localhost:8790 and
//      ws://localhost:8790 only, with no bare entries.
//   2. stage.py 2; run again (no import needed). Bare http://localhost and ws://localhost only.
//   3. stage.py 3; run. http://localhost:8790 only, no ws:// entry.
//   4. stage.py 4; run. ws://localhost:8790 only, no http:// entry.
//   5. stage.py 5; run. Bare and port entries in both allowedDomains and devAllowedDomains, the shape a
//      local MCP bridge plugin uses.
// Each run stores what it saw in shared plugin data on the document root (namespace fn_probe), with the
// networkAccess that stage.py staged, and logs the JSON so far. Run 5 logs the full JSON and clears the
// record. If Figma refuses to run a stage, note its message and go on to the next stage. If the record is
// lost partway, stage.py <n> --resume-from <earlier JSON> makes the next run start from that JSON's checks
// and list them under meta.resumedChecks. stage.py 1 restores the committed files. The probe makes no other
// document edits.

var BUILD = { stage: 1, file: 'code.js' };
var STAGED_NETWORK_ACCESS = {"allowedDomains": ["http://localhost:8790", "ws://localhost:8790"], "reasoning": "Live probe of which networkAccess entries let a plugin UI reach a local WebSocket and HTTP server."};
var RESUME = null;

var TARGETS = {
  ws8790: 'ws://localhost:8790/',
  ws8791: 'ws://localhost:8791/',
  http8790: 'http://localhost:8790/health',
  http8791: 'http://localhost:8791/health'
};
var NS = 'fn_probe';
var KEY = 'websocket_access';
var FINAL_STAGE = 5;
var UI_WAIT_MS = 20000;
var finished = false;

function errText(e) { return e && e.message ? e.message : String(e); }
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function readRecord() {
  try {
    var raw = figma.root.getSharedPluginData(NS, KEY);
    var parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && parsed.checks) return parsed;
  } catch (_) {}
  return { checks: {} };
}

function writeRecord(record) {
  figma.root.setSharedPluginData(NS, KEY, JSON.stringify(record));
}

async function probeFetch(url) {
  try {
    var resp = await Promise.race([fetch(url), wait(3000).then(function () { throw new Error('no answer after 3 s'); })]);
    return { threw: false, ok: !!resp.ok, status: typeof resp.status === 'number' ? resp.status : null };
  } catch (e) {
    return { threw: true, error: errText(e) };
  }
}

// 1. One stage: the networkAccess stage.py staged, code.js fetch() of /health on both ports (code.js has no
//    WebSocket), and what ui.html saw. Each stage's record goes under its own check.
async function observeWorker() {
  return {
    codeBuild: BUILD,
    networkAccess: STAGED_NETWORK_ACCESS,
    workerFetch: {
      port8790: await probeFetch(TARGETS.http8790),
      port8791: await probeFetch(TARGETS.http8791)
    }
  };
}

function recordStage(obs) {
  if (BUILD.stage === 1) record.checks.portEntriesOnly = obs;
  if (BUILD.stage === 2) record.checks.bareEntriesOnly = obs;
  if (BUILD.stage === 3) record.checks.httpPortEntryOnly = obs;
  if (BUILD.stage === 4) record.checks.wsPortEntryOnly = obs;
  if (BUILD.stage === 5) record.checks.bareAndPortEntriesInBothLists = obs;
}

function emit(record, note) {
  if (finished) return;
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
      mode: typeof figma.mode === 'string' ? figma.mode : null,
      stage: BUILD.stage,
      stagesRecorded: Object.keys(record.checks),
      note: note
    },
    checks: JSON.parse(JSON.stringify(record.checks)),
    scratchCleanupOk: true
  };
  if (resumedChecks) results.meta.resumedChecks = resumedChecks;
  if (BUILD.stage === FINAL_STAGE) {
    try {
      figma.root.setSharedPluginData(NS, KEY, '');
      results.meta.recordCleared = true;
    } catch (e) {
      results.scratchCleanupOk = false;
      results.meta.cleanupError = errText(e);
    }
    finished = true;
  }
  finishProbe(results);
  try {
    figma.ui.postMessage({ type: 'SHOW_JSON', results: results, note: note });
  } catch (_) {}
}

figma.showUI(__html__, { width: 560, height: 460, themeColors: true });

var record = BUILD.stage === 1 ? { checks: {} } : readRecord();
var resumedChecks = null;
if (RESUME) {
  record = { checks: RESUME.checks };
  resumedChecks = Object.keys(RESUME.checks);
}
var workerObs = null;
var uiObs = null;
var stageDone = false;

function maybeFinishStage() {
  if (stageDone || !workerObs || !uiObs) return;
  stageDone = true;
  var obs = workerObs;
  obs.uiBuild = uiObs.uiBuild || null;
  if (uiObs.fatalError) obs.uiFatalError = uiObs.fatalError;
  obs.webSocket = uiObs.webSocket || null;
  obs.uiFetch = uiObs.uiFetch || null;
  obs.uiCspViolations = uiObs.cspViolations || null;
  obs.uiCspPolicies = uiObs.cspPolicies || null;
  obs.uiCspMeta = uiObs.cspMeta || null;
  recordStage(obs);
  writeRecord(record);
  emit(record, uiObs.missing ? 'Stage ' + BUILD.stage + ' recorded without ui.html results.' : 'Stage ' + BUILD.stage + ' recorded.');
}

figma.ui.onmessage = function (msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'CLOSE_PLUGIN') {
    figma.closePlugin();
    return;
  }
  if (msg.type === 'UI_READY') {
    figma.ui.postMessage({ type: 'RUN_UI', targets: TARGETS });
    return;
  }
  if (msg.type === 'UI_RESULTS') {
    uiObs = msg;
    maybeFinishStage();
  }
};

// If ui.html never answers, record the stage anyway so the run still logs JSON.
setTimeout(function () {
  if (uiObs) return;
  uiObs = { missing: true, fatalError: 'no UI_RESULTS after ' + UI_WAIT_MS / 1000 + ' s' };
  maybeFinishStage();
}, UI_WAIT_MS);

observeWorker().then(function (obs) {
  workerObs = obs;
  maybeFinishStage();
}, function (e) {
  workerObs = { codeBuild: BUILD, networkAccess: STAGED_NETWORK_ACCESS, fatalError: errText(e) };
  maybeFinishStage();
});

var PROBE = 'websocket-access';
var EXPECTED = {
  portEntriesOnly: {
    codeBuild: {
      stage: 1,
      file: 'code.js'
    },
    networkAccess: {
      allowedDomains: ['http://localhost:8790', 'ws://localhost:8790'],
      reasoning: 'Live probe of which networkAccess entries let a plugin UI reach a local WebSocket and HTTP server.'
    },
    workerFetch: {
      port8790: {
        threw: false,
        ok: true,
        status: 200
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiBuild: {
      stage: 1,
      file: 'ui.html'
    },
    webSocket: {
      port8790: {
        threwSync: false,
        events: ['open', 'message', 'close'],
        opened: true,
        pong: true,
        close: {
          code: 1000,
          reason: '',
          wasClean: true
        },
        readyStateAtEnd: 3
      },
      port8791: {
        threwSync: false,
        events: ['error'],
        opened: false,
        pong: false,
        close: null,
        readyStateAtEnd: 3
      }
    },
    uiFetch: {
      port8790: {
        threw: false,
        ok: true,
        status: 200
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiCspViolations: [
      {
        blockedURI: 'ws://localhost:8791/',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'http://localhost:8791/health',
        directive: 'connect-src',
        disposition: 'enforce'
      }
    ],
    uiCspPolicies: ['default-src data: blob: http://localhost:8790 ws://localhost:8790; script-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost:8790 ws://localhost:8790; style-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost:8790 ws://localhost:8790; font-src https://static.figma.com/webfont/ data: blob: http://localhost:8790 ws://localhost:8790;'],
    uiCspMeta: []
  },
  bareEntriesOnly: {
    codeBuild: {
      stage: 2,
      file: 'code.js'
    },
    networkAccess: {
      allowedDomains: ['http://localhost', 'ws://localhost'],
      reasoning: 'Live probe of which networkAccess entries let a plugin UI reach a local WebSocket and HTTP server.'
    },
    workerFetch: {
      port8790: {
        threw: true,
        error: 'Failed to fetch'
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiBuild: {
      stage: 2,
      file: 'ui.html'
    },
    webSocket: {
      port8790: {
        threwSync: false,
        events: ['error'],
        opened: false,
        pong: false,
        close: null,
        readyStateAtEnd: 3
      },
      port8791: {
        threwSync: false,
        events: ['error'],
        opened: false,
        pong: false,
        close: null,
        readyStateAtEnd: 3
      }
    },
    uiFetch: {
      port8790: {
        threw: true,
        error: 'Failed to fetch'
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiCspViolations: [
      {
        blockedURI: 'ws://localhost:8790/',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'ws://localhost:8791/',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'http://localhost:8790/health',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'http://localhost:8791/health',
        directive: 'connect-src',
        disposition: 'enforce'
      }
    ],
    uiCspPolicies: ['default-src data: blob: http://localhost ws://localhost; script-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost ws://localhost; style-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost ws://localhost; font-src https://static.figma.com/webfont/ data: blob: http://localhost ws://localhost;'],
    uiCspMeta: []
  },
  httpPortEntryOnly: {
    codeBuild: {
      stage: 3,
      file: 'code.js'
    },
    networkAccess: {
      allowedDomains: ['http://localhost:8790'],
      reasoning: 'Live probe of which networkAccess entries let a plugin UI reach a local WebSocket and HTTP server.'
    },
    workerFetch: {
      port8790: {
        threw: false,
        ok: true,
        status: 200
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiBuild: {
      stage: 3,
      file: 'ui.html'
    },
    webSocket: {
      port8790: {
        threwSync: false,
        events: ['error'],
        opened: false,
        pong: false,
        close: null,
        readyStateAtEnd: 3
      },
      port8791: {
        threwSync: false,
        events: ['error'],
        opened: false,
        pong: false,
        close: null,
        readyStateAtEnd: 3
      }
    },
    uiFetch: {
      port8790: {
        threw: false,
        ok: true,
        status: 200
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiCspViolations: [
      {
        blockedURI: 'ws://localhost:8790/',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'ws://localhost:8791/',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'http://localhost:8791/health',
        directive: 'connect-src',
        disposition: 'enforce'
      }
    ],
    uiCspPolicies: ['default-src data: blob: http://localhost:8790; script-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost:8790; style-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost:8790; font-src https://static.figma.com/webfont/ data: blob: http://localhost:8790;'],
    uiCspMeta: []
  },
  wsPortEntryOnly: {
    codeBuild: {
      stage: 4,
      file: 'code.js'
    },
    networkAccess: {
      allowedDomains: ['ws://localhost:8790'],
      reasoning: 'Live probe of which networkAccess entries let a plugin UI reach a local WebSocket and HTTP server.'
    },
    workerFetch: {
      port8790: {
        threw: true,
        error: 'Failed to fetch'
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiBuild: {
      stage: 4,
      file: 'ui.html'
    },
    webSocket: {
      port8790: {
        threwSync: false,
        events: ['open', 'message', 'close'],
        opened: true,
        pong: true,
        close: {
          code: 1000,
          reason: '',
          wasClean: true
        },
        readyStateAtEnd: 3
      },
      port8791: {
        threwSync: false,
        events: ['error'],
        opened: false,
        pong: false,
        close: null,
        readyStateAtEnd: 3
      }
    },
    uiFetch: {
      port8790: {
        threw: true,
        error: 'Failed to fetch'
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiCspViolations: [
      {
        blockedURI: 'ws://localhost:8791/',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'http://localhost:8790/health',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'http://localhost:8791/health',
        directive: 'connect-src',
        disposition: 'enforce'
      }
    ],
    uiCspPolicies: ['default-src data: blob: ws://localhost:8790; script-src \'unsafe-inline\' \'unsafe-eval\' data: blob: ws://localhost:8790; style-src \'unsafe-inline\' \'unsafe-eval\' data: blob: ws://localhost:8790; font-src https://static.figma.com/webfont/ data: blob: ws://localhost:8790;'],
    uiCspMeta: []
  },
  bareAndPortEntriesInBothLists: {
    codeBuild: {
      stage: 5,
      file: 'code.js'
    },
    networkAccess: {
      allowedDomains: ['http://localhost', 'http://localhost:8790', 'ws://localhost', 'ws://localhost:8790'],
      reasoning: 'Live probe of which networkAccess entries let a plugin UI reach a local WebSocket and HTTP server.',
      devAllowedDomains: ['http://localhost', 'http://localhost:8790', 'ws://localhost', 'ws://localhost:8790']
    },
    workerFetch: {
      port8790: {
        threw: false,
        ok: true,
        status: 200
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiBuild: {
      stage: 5,
      file: 'ui.html'
    },
    webSocket: {
      port8790: {
        threwSync: false,
        events: ['open', 'message', 'close'],
        opened: true,
        pong: true,
        close: {
          code: 1000,
          reason: '',
          wasClean: true
        },
        readyStateAtEnd: 3
      },
      port8791: {
        threwSync: false,
        events: ['error'],
        opened: false,
        pong: false,
        close: null,
        readyStateAtEnd: 3
      }
    },
    uiFetch: {
      port8790: {
        threw: false,
        ok: true,
        status: 200
      },
      port8791: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiCspViolations: [
      {
        blockedURI: 'ws://localhost:8791/',
        directive: 'connect-src',
        disposition: 'enforce'
      },
      {
        blockedURI: 'http://localhost:8791/health',
        directive: 'connect-src',
        disposition: 'enforce'
      }
    ],
    uiCspPolicies: ['default-src data: blob: http://localhost http://localhost:8790 ws://localhost ws://localhost:8790; script-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost http://localhost:8790 ws://localhost ws://localhost:8790; style-src \'unsafe-inline\' \'unsafe-eval\' data: blob: http://localhost http://localhost:8790 ws://localhost ws://localhost:8790; font-src https://static.figma.com/webfont/ data: blob: http://localhost http://localhost:8790 ws://localhost ws://localhost:8790;'],
    uiCspMeta: []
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
