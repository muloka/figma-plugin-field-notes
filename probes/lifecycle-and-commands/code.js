// DEV-PLUGIN-ONLY probe — import probes/lifecycle-and-commands/manifest.json in Figma Desktop
// Figma Plugin Field Notes — Plugin Lifecycle, Commands, Parameters & Error Surfacing Probe
// Cancels test notifications inline, cleans up scratch nodes in `finally`, calls figma.closePlugin(), and logs JSON from the close handler.

var topLevelCommand = typeof figma.command === 'string' ? figma.command : null;
var topLevelCommandType = typeof figma.command;
var earlyRunFired = false;
var earlyRunEvent = null;

// 1. figma.command and figma.on('run') timing, payload, and late-registration behavior
figma.on('run', function (event) {
  earlyRunFired = true;
  earlyRunEvent = {
    keys: event && typeof event === 'object' ? Object.keys(event).sort() : null,
    command: event && typeof event.command === 'string' ? event.command : null,
    typeofParameters: event ? typeof event.parameters : null,
    parametersIsUndefined: event ? event.parameters === undefined : null
  };
});

function waitMs(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

var microtaskRunFired = false;
Promise.resolve().then(function () {
  var h = function () { microtaskRunFired = true; };
  figma.on('run', h);
});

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
    await waitMs(50);

    var lateRunFired = false;
    var lateHandler = function () { lateRunFired = true; };
    figma.on('run', lateHandler);
    await waitMs(50);
    figma.off('run', lateHandler);

    results.checks.runEventAndCommand = {
      topLevelCommand: topLevelCommand,
      topLevelCommandType: topLevelCommandType,
      earlyRunFired: earlyRunFired,
      earlyRunEvent: earlyRunEvent,
      microtaskListenerFired: microtaskRunFired,
      lateListenerFired: lateRunFired
    };

    // 2. figma.notify() handle, cancel(), empty/non-string input, and timeout validation
    var notifyCheck = {};
    try {
      var h1 = figma.notify('Field notes lifecycle probe', { timeout: 500 });
      var cancelOk = false;
      try {
        h1.cancel();
        cancelOk = true;
      } catch (e) {
        notifyCheck.cancelError = e && e.message ? e.message : String(e);
      }
      notifyCheck.validNotify = {
        threw: false,
        typeofHandle: typeof h1,
        hasCancelFn: !!(h1 && typeof h1.cancel === 'function'),
        cancelOk: cancelOk
      };
    } catch (e) {
      notifyCheck.validNotify = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var hEmpty = figma.notify('');
      if (hEmpty && typeof hEmpty.cancel === 'function') hEmpty.cancel();
      notifyCheck.emptyMessage = { threw: false };
    } catch (e) {
      notifyCheck.emptyMessage = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var hNum = figma.notify(123);
      if (hNum && typeof hNum.cancel === 'function') hNum.cancel();
      notifyCheck.nonStringMessage = { threw: false };
    } catch (e) {
      notifyCheck.nonStringMessage = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var hInf = figma.notify('inf test', { timeout: Infinity });
      if (hInf && typeof hInf.cancel === 'function') hInf.cancel();
      notifyCheck.timeoutInfinity = { threw: false };
    } catch (e) {
      notifyCheck.timeoutInfinity = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var hNeg = figma.notify('neg test', { timeout: -1 });
      if (hNeg && typeof hNeg.cancel === 'function') hNeg.cancel();
      notifyCheck.timeoutNegative = { threw: false };
    } catch (e) {
      notifyCheck.timeoutNegative = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.notifyApi = notifyCheck;

    // 3. setRelaunchData() validation, undeclared commands, clearing with {}, and clone() inheritance
    root = figma.createFrame();
    root.name = '__field_notes_probe_lifecycle__';
    figma.currentPage.appendChild(root);

    var rect = figma.createRectangle();
    root.appendChild(rect);
    var relaunchCheck = {};

    relaunchCheck.initialKeys = Object.keys(rect.getRelaunchData());

    try {
      rect.setRelaunchData({ 'relaunch-test': 'Declared description' });
      relaunchCheck.declaredCommand = {
        threw: false,
        readBack: rect.getRelaunchData()
      };
    } catch (e) {
      relaunchCheck.declaredCommand = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      rect.setRelaunchData({ 'undeclared-cmd': 'Not in manifest' });
      relaunchCheck.undeclaredCommand = {
        threw: false,
        readBack: rect.getRelaunchData()
      };
    } catch (e) {
      relaunchCheck.undeclaredCommand = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      rect.setRelaunchData({ '': 'Empty key' });
      relaunchCheck.emptyCommandKey = { threw: false, readBack: rect.getRelaunchData() };
    } catch (e) {
      relaunchCheck.emptyCommandKey = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      rect.setRelaunchData({ 'relaunch-test': '' });
      relaunchCheck.emptyDescription = { threw: false, readBack: rect.getRelaunchData() };
    } catch (e) {
      relaunchCheck.emptyDescription = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      rect.setRelaunchData({ 'relaunch-test': 123 });
      relaunchCheck.nonStringDescription = { threw: false };
    } catch (e) {
      relaunchCheck.nonStringDescription = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      rect.setRelaunchData({ 'relaunch-test': 'Clone test' });
      var cloned = rect.clone();
      root.appendChild(cloned);
      relaunchCheck.cloneInheritance = {
        clonedReadBack: cloned.getRelaunchData()
      };
    } catch (e) {
      relaunchCheck.cloneInheritance = { error: e && e.message ? e.message : String(e) };
    }

    try {
      rect.setRelaunchData({});
      relaunchCheck.clearWithEmptyObject = {
        threw: false,
        keysAfterClear: Object.keys(rect.getRelaunchData())
      };
    } catch (e) {
      relaunchCheck.clearWithEmptyObject = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.relaunchData = relaunchCheck;

    // 4. figma.parameters API shape and QuickJS error/rejection surfacing globals
    var apiErrShape = {};
    try {
      figma.getNodeById('0:0');
      apiErrShape.threw = false;
    } catch (e) {
      apiErrShape.threw = true;
      apiErrShape.isErrorInstance = e instanceof Error;
      apiErrShape.name = e && typeof e.name === 'string' ? e.name : null;
      apiErrShape.hasStack = !!(e && typeof e.stack === 'string' && e.stack.length > 0);
    }

    results.checks.parametersAndErrors = {
      typeofParameters: typeof figma.parameters,
      typeofParametersOn: figma.parameters ? typeof figma.parameters.on : 'undefined',
      typeofParametersOnce: figma.parameters ? typeof figma.parameters.once : 'undefined',
      typeofParametersOff: figma.parameters ? typeof figma.parameters.off : 'undefined',
      typeofClosePlugin: typeof figma.closePlugin,
      typeofGlobalOnUnhandledRejection: typeof globalThis.onunhandledrejection,
      typeofGlobalAddEventListener: typeof globalThis.addEventListener,
      apiErrorShape: apiErrShape
    };
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  // 5. figma.closePlugin(): does the rest of the turn still run, and when does figma.on('close') fire?
  // The results are printed from inside the close handler, so they include the close event itself.
  var closeOrder = [];
  var apiReadAfterClose = null;
  figma.on('close', function () {
    closeOrder.push('close-event');
    results.checks.closePluginContinuation = {
      order: closeOrder.slice(),
      syncLineAfterCloseRan: closeOrder.indexOf('after-close-sync') !== -1,
      closeEventAfterSyncLine: closeOrder.indexOf('after-close-sync') !== -1 &&
        closeOrder.indexOf('after-close-sync') < closeOrder.indexOf('close-event'),
      microtaskBeforeCloseEvent: closeOrder.indexOf('after-close-microtask') !== -1,
      timeoutBeforeCloseEvent: closeOrder.indexOf('after-close-timeout0') !== -1,
      apiReadAfterClose: apiReadAfterClose
    };
    finishProbe(results);
  });
  closeOrder.push('before-close');
  figma.closePlugin();
  closeOrder.push('after-close-sync');
  try {
    apiReadAfterClose = { threw: false, typeofPageName: typeof figma.currentPage.name };
  } catch (e) {
    apiReadAfterClose = { threw: true, error: e && e.message ? e.message : String(e) };
  }
  Promise.resolve().then(function () { closeOrder.push('after-close-microtask'); });
  setTimeout(function () { closeOrder.push('after-close-timeout0'); }, 0);
  return results;
}

var PROBE = 'lifecycle-and-commands';
var EXPECTED = {
  runEventAndCommand: {
    topLevelCommand: 'run-probe',
    topLevelCommandType: 'string',
    earlyRunFired: true,
    earlyRunEvent: {
      keys: ['command'],
      command: 'run-probe',
      typeofParameters: 'undefined',
      parametersIsUndefined: true
    },
    microtaskListenerFired: true,
    lateListenerFired: false
  },
  notifyApi: {
    validNotify: {
      threw: false,
      typeofHandle: 'object',
      hasCancelFn: true,
      cancelOk: true
    },
    emptyMessage: { threw: false },
    nonStringMessage: {
      threw: true,
      error: 'in notify: Property "notify message" failed validation: Expected string, received number'
    },
    timeoutInfinity: { threw: false },
    timeoutNegative: {
      threw: true,
      error: 'in notify: Property "notify options" failed validation: Too small: expected number to be >=0 at .timeout'
    }
  },
  relaunchData: {
    initialKeys: [],
    declaredCommand: {
      threw: false,
      readBack: { 'relaunch-test': 'Declared description' }
    },
    undeclaredCommand: {
      threw: false,
      readBack: { 'undeclared-cmd': 'Not in manifest' }
    },
    emptyCommandKey: {
      threw: false,
      readBack: { '': 'Empty key' }
    },
    emptyDescription: {
      threw: false,
      readBack: { 'relaunch-test': '' }
    },
    nonStringDescription: {
      threw: true,
      error: 'in setRelaunchData: Property "relaunchData" failed validation: Expected string, received number at .relaunch-test'
    },
    cloneInheritance: {
      clonedReadBack: { 'relaunch-test': 'Clone test' }
    },
    clearWithEmptyObject: {
      threw: false,
      keysAfterClear: []
    }
  },
  parametersAndErrors: {
    typeofParameters: 'object',
    typeofParametersOn: 'function',
    typeofParametersOnce: 'function',
    typeofParametersOff: 'function',
    typeofClosePlugin: 'function',
    typeofGlobalOnUnhandledRejection: 'undefined',
    typeofGlobalAddEventListener: 'undefined',
    apiErrorShape: {
      threw: true,
      isErrorInstance: true,
      name: 'Error',
      hasStack: true
    }
  },
  closePluginContinuation: {
    order: ['before-close', 'after-close-sync', 'after-close-microtask', 'close-event'],
    syncLineAfterCloseRan: true,
    closeEventAfterSyncLine: true,
    microtaskBeforeCloseEvent: true,
    timeoutBeforeCloseEvent: false,
    apiReadAfterClose: { threw: false, typeofPageName: 'string' }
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
