// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI, requires network)
// Figma Plugin Field Notes — manifest.json Caching Probe
// Checks which edits on disk a development plugin picks up when it is run again, and which need
// Plugins → Development → Import plugin from manifest… first. Seven runs in one Design file, each staged by
// probes/manifest-caching/stage.py; keep serve.py (http://localhost:8787) running throughout. Close the
// plugin before each stage.py call, so that Plugins → Development → Hot reload plugin can't re-run it.
//   1. stage.py 1, then import the manifest and run.
//   2. Hot reload off. stage.py 2 changes main, ui, documentAccess, networkAccess and permissions; run again
//      WITHOUT importing.
//   3. stage.py 3 renames the plugin, adds a two-command menu, restores documentAccess and drops the
//      permission. Note the name and menu Plugins → Development shows, run it WITHOUT importing (pick
//      "Run probe" if there's a submenu), then import the manifest and note the name and menu again.
//   4. Hot reload off. stage.py 4; run and leave the window open. stage.py 4 --edit then edits the code and
//      UI on disk; click Report in the open window.
//   5. Hot reload on. stage.py 5, then as in step 4. stage.py 5 --edit also drops documentAccess, so a run
//      that hot reload starts shows whether it read the manifest again.
//   6. Window closed. stage.py 6 moves localhost from devAllowedDomains to allowedDomains; run.
//   7. Window closed. stage.py 7 removes localhost from the manifest altogether; run.
// Each run stores what it saw in shared plugin data on the document root (namespace fn_probe), so the record
// survives imports, and logs the JSON so far. Run 7 logs the full JSON and clears the record. If the record
// is lost partway, stage.py <n> --resume-from <earlier JSON> makes the next run start from that JSON's
// checks instead of the record in the file, and list them under meta.resumedChecks. stage.py 1 restores the
// committed files. The probe makes no other document edits.

var BUILD = { stage: 1, file: 'code.js', edited: false };
var RESUME = null;

var TARGETS = {
  github: 'https://api.github.com/zen',
  localhost: 'http://localhost:8787/ping'
};
var NS = 'fn_probe';
var KEY = 'manifest_caching';
var OPEN_SESSION = BUILD.stage === 4 || BUILD.stage === 5;
var FINAL_STAGE = 7;
var runStartedAt = Date.now();
var finished = false;

function errText(e) { return e && e.message ? e.message : String(e); }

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
    var resp = await fetch(url);
    return { threw: false, ok: !!resp.ok, status: typeof resp.status === 'number' ? resp.status : null };
  } catch (e) {
    return { threw: true, error: errText(e) };
  }
}

// 1. What code.js sees: which file ran, documentAccess (sync getNodeById), the currentuser permission,
//    and networkAccess for code.js fetch()
async function observeWorker() {
  var obs = { codeBuild: BUILD, command: figma.command };
  try {
    var node = figma.getNodeById(figma.currentPage.id);
    obs.syncGetNodeById = { threw: false, foundCurrentPage: !!node && node.id === figma.currentPage.id };
  } catch (e) {
    obs.syncGetNodeById = { threw: true, error: errText(e) };
  }
  try {
    var user = figma.currentUser;
    // Only types: never record the user's name or id.
    obs.currentUser = { threw: false, isNull: user === null, hasName: !!user && typeof user.name === 'string' };
  } catch (e) {
    obs.currentUser = { threw: true, error: errText(e) };
  }
  obs.workerFetch = {
    github: await probeFetch(TARGETS.github),
    localhost: await probeFetch(TARGETS.localhost)
  };
  return obs;
}

// Stores a normal stage's observations under its check.
function recordStage(obs) {
  if (BUILD.stage === 1) record.checks.manifestBaseline = obs;
  if (BUILD.stage === 2) record.checks.manifestRerunWithoutImport = obs;
  if (BUILD.stage === 3) record.checks.manifestSecondEditWithoutImport = obs;
  if (BUILD.stage === 6) record.checks.localhostInAllowedDomains = obs;
  if (BUILD.stage === 7) record.checks.localhostRemoved = obs;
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

function maybeFinishStage() {
  if (!workerObs || !uiObs) return;
  var obs = workerObs;
  obs.uiBuild = uiObs.uiBuild;
  obs.uiFetch = uiObs.uiFetch;
  obs.uiCspViolations = uiObs.cspViolations;
  obs.uiCspMeta = uiObs.cspMeta;
  if (OPEN_SESSION && BUILD.edited) {
    var entry = openSessionEntry() || {};
    obs.reportedBeforeThisRun = !!entry.report;
    entry.newRunAfterEdit = obs;
    setOpenSessionEntry(entry);
    writeRecord(record);
    emit(record, 'A new run started after the edit.');
    return;
  }
  recordStage(obs);
  writeRecord(record);
  emit(record, 'Stage ' + BUILD.stage + ' recorded.');
}

// 2. Stages 4 and 5: the plugin stays open while stage.py --edit changes the files on disk. Report records
//    which build the open window is still running. A run that starts after the edit (such as one hot reload
//    starts) records everything a normal stage does, under newRunAfterEdit.
function openSessionEntry() {
  return BUILD.stage === 4 ? record.checks.openSessionAfterFileEditHotReloadOff : record.checks.openSessionAfterFileEditHotReloadOn;
}

function setOpenSessionEntry(entry) {
  if (BUILD.stage === 4) record.checks.openSessionAfterFileEditHotReloadOff = entry;
  if (BUILD.stage === 5) record.checks.openSessionAfterFileEditHotReloadOn = entry;
}

function startOpenSession() {
  setOpenSessionEntry({ atStart: { codeBuild: BUILD }, report: null, newRunAfterEdit: null });
  writeRecord(record);
}

figma.ui.onmessage = function (msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'CLOSE_PLUGIN') {
    figma.closePlugin();
    return;
  }
  if (msg.type === 'UI_READY') {
    if (OPEN_SESSION && !BUILD.edited) {
      openSessionEntry().atStart.uiBuild = msg.uiBuild;
      writeRecord(record);
      figma.ui.postMessage({ type: 'WAIT_FOR_EDIT' });
      return;
    }
    if (OPEN_SESSION) figma.ui.postMessage({ type: 'NEW_RUN_AFTER_EDIT' });
    figma.ui.postMessage({ type: 'RUN_UI_FETCH', targets: TARGETS });
    return;
  }
  if (msg.type === 'UI_FETCH_RESULTS') {
    uiObs = msg;
    maybeFinishStage();
    return;
  }
  if (msg.type === 'REPORT') {
    var entry = openSessionEntry() || {};
    entry.report = {
      codeBuild: BUILD,
      uiBuild: msg.uiBuild,
      secondsOpen: Math.round((Date.now() - runStartedAt) / 1000) // since this run started, not since the edit
    };
    setOpenSessionEntry(entry);
    writeRecord(record);
    emit(record, 'Report recorded from the window that stayed open.');
  }
};

if (OPEN_SESSION && !BUILD.edited) {
  startOpenSession();
} else {
  observeWorker().then(function (obs) {
    workerObs = obs;
    maybeFinishStage();
  }, function (e) {
    workerObs = { fatalError: errText(e) };
    maybeFinishStage();
  });
}

var PROBE = 'manifest-caching';
var EXPECTED = {
  manifestBaseline: {
    codeBuild: {
      stage: 1,
      file: 'code.js',
      edited: false
    },
    syncGetNodeById: {
      threw: true,
      error: 'in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.'
    },
    currentUser: {
      threw: true,
      error: 'in get_currentUser: "currentuser" permission not specified in manifest.json. Add the following to your manifest.json: "permissions": ["currentuser"]. See https://www.figma.com/plugin-docs/manifest/#permissions for more details.'
    },
    workerFetch: {
      github: {
        threw: true,
        error: 'Failed to fetch'
      },
      localhost: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiBuild: {
      stage: 1,
      file: 'ui.html',
      edited: false
    },
    uiFetch: {
      github: {
        threw: true,
        error: 'Failed to fetch'
      },
      localhost: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiCspViolations: [
      {
        blockedURI: 'https://api.github.com/zen',
        directive: 'connect-src'
      },
      {
        blockedURI: 'http://localhost:8787/ping',
        directive: 'connect-src'
      }
    ],
    uiCspMeta: []
  },
  manifestRerunWithoutImport: {
    codeBuild: {
      stage: 2,
      file: 'code-b.js',
      edited: false
    },
    syncGetNodeById: {
      threw: false,
      foundCurrentPage: true
    },
    currentUser: {
      threw: false,
      isNull: false,
      hasName: true
    },
    workerFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: false,
        ok: true,
        status: 200
      }
    },
    uiBuild: {
      stage: 2,
      file: 'ui-b.html',
      edited: false
    },
    uiFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: false,
        ok: true,
        status: 200
      }
    },
    uiCspViolations: [],
    uiCspMeta: []
  },
  manifestSecondEditWithoutImport: {
    codeBuild: {
      stage: 3,
      file: 'code-b.js',
      edited: false
    },
    command: 'run',
    syncGetNodeById: {
      threw: true,
      error: 'in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.'
    },
    currentUser: {
      threw: true,
      error: 'in get_currentUser: "currentuser" permission not specified in manifest.json. Add the following to your manifest.json: "permissions": ["currentuser"]. See https://www.figma.com/plugin-docs/manifest/#permissions for more details.'
    },
    workerFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: false,
        ok: true,
        status: 200
      }
    },
    uiBuild: {
      stage: 3,
      file: 'ui-b.html',
      edited: false
    },
    uiFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: false,
        ok: true,
        status: 200
      }
    },
    uiCspViolations: [],
    uiCspMeta: []
  },
  openSessionAfterFileEditHotReloadOff: {
    atStart: {
      codeBuild: {
        stage: 4,
        file: 'code-b.js',
        edited: false
      },
      uiBuild: {
        stage: 4,
        file: 'ui-b.html',
        edited: false
      }
    },
    report: {
      codeBuild: {
        stage: 4,
        file: 'code-b.js',
        edited: false
      },
      uiBuild: {
        stage: 4,
        file: 'ui-b.html',
        edited: false
      }
    },
    newRunAfterEdit: null
  },
  openSessionAfterFileEditHotReloadOn: {
    atStart: {
      codeBuild: {
        stage: 5,
        file: 'code-b.js',
        edited: false
      },
      uiBuild: {
        stage: 5,
        file: 'ui-b.html',
        edited: false
      }
    },
    report: null,
    newRunAfterEdit: {
      codeBuild: {
        stage: 5,
        file: 'code-b.js',
        edited: true
      },
      command: 'run',
      syncGetNodeById: {
        threw: false,
        foundCurrentPage: true
      },
      currentUser: {
        threw: true,
        error: 'in get_currentUser: "currentuser" permission not specified in manifest.json. Add the following to your manifest.json: "permissions": ["currentuser"]. See https://www.figma.com/plugin-docs/manifest/#permissions for more details.'
      },
      workerFetch: {
        github: {
          threw: false,
          ok: true,
          status: 200
        },
        localhost: {
          threw: false,
          ok: true,
          status: 200
        }
      },
      uiBuild: {
        stage: 5,
        file: 'ui-b.html',
        edited: true
      },
      uiFetch: {
        github: {
          threw: false,
          ok: true,
          status: 200
        },
        localhost: {
          threw: false,
          ok: true,
          status: 200
        }
      },
      uiCspViolations: [],
      uiCspMeta: [],
      reportedBeforeThisRun: false
    }
  },
  localhostInAllowedDomains: {
    codeBuild: {
      stage: 6,
      file: 'code-b.js',
      edited: false
    },
    command: 'run',
    syncGetNodeById: {
      threw: true,
      error: 'in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.'
    },
    currentUser: {
      threw: true,
      error: 'in get_currentUser: "currentuser" permission not specified in manifest.json. Add the following to your manifest.json: "permissions": ["currentuser"]. See https://www.figma.com/plugin-docs/manifest/#permissions for more details.'
    },
    workerFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: false,
        ok: true,
        status: 200
      }
    },
    uiBuild: {
      stage: 6,
      file: 'ui-b.html',
      edited: false
    },
    uiFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: false,
        ok: true,
        status: 200
      }
    },
    uiCspViolations: [],
    uiCspMeta: []
  },
  localhostRemoved: {
    codeBuild: {
      stage: 7,
      file: 'code-b.js',
      edited: false
    },
    command: 'run',
    syncGetNodeById: {
      threw: true,
      error: 'in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.'
    },
    currentUser: {
      threw: true,
      error: 'in get_currentUser: "currentuser" permission not specified in manifest.json. Add the following to your manifest.json: "permissions": ["currentuser"]. See https://www.figma.com/plugin-docs/manifest/#permissions for more details.'
    },
    workerFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiBuild: {
      stage: 7,
      file: 'ui-b.html',
      edited: false
    },
    uiFetch: {
      github: {
        threw: false,
        ok: true,
        status: 200
      },
      localhost: {
        threw: true,
        error: 'Failed to fetch'
      }
    },
    uiCspViolations: [
      {
        blockedURI: 'http://localhost:8787/ping',
        directive: 'connect-src'
      }
    ],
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
