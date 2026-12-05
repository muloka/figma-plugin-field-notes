// Figma Plugin Field Notes — Dynamic Page & Events Probe
// Run in a scratch dev plugin (documentAccess: "dynamic-page"), Scripter, or via figma_execute.
// Creates temporary scratch objects, cleans up in finally, and logs JSON results.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  var tempCollection = null, tempPaintStyle = null;
  try {
    root = figma.createFrame();
    root.name = '__field_notes_probe_dynamic__';
    var comp = figma.createComponent();
    comp.name = '__fn_comp__';
    root.appendChild(comp);
    var inst = comp.createInstance();
    root.appendChild(inst);

    // 1. Sync figma.getNodeById under dynamic-page
    try {
      figma.getNodeById(root.id);
      results.checks.syncGetNodeById = { threw: false };
    } catch (e) {
      results.checks.syncGetNodeById = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 2. Sync instance.mainComponent under dynamic-page
    try {
      var mc = inst.mainComponent;
      results.checks.syncMainComponent = { threw: false, gotId: mc ? mc.id : null };
    } catch (e) {
      results.checks.syncMainComponent = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 3. Sync figma.getStyleById under dynamic-page
    try {
      figma.getStyleById('S:nonexistent');
      results.checks.syncGetStyleById = { threw: false };
    } catch (e) {
      results.checks.syncGetStyleById = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 4. Sync figma.currentPage = ... setter under dynamic-page
    try {
      figma.currentPage = figma.currentPage;
      results.checks.syncCurrentPageSetter = { threw: false };
    } catch (e) {
      results.checks.syncCurrentPageSetter = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 5. figma.skipInvisibleInstanceChildren default value
    results.checks.skipInvisibleInstanceChildren = {
      type: typeof figma.skipInvisibleInstanceChildren,
      defaultValue: figma.skipInvisibleInstanceChildren
    };

    // 6. figma.on('documentchange') before loadAllPagesAsync()
    var preLoadNoop = function () {};
    var preLoadRegistered = false;
    try {
      figma.on('documentchange', preLoadNoop);
      preLoadRegistered = true;
      results.checks.documentChangeBeforeLoadAllPages = {
        threw: false,
        error: null,
        validOnlyInFreshDevPluginRun: true
      };
    } catch (e) {
      results.checks.documentChangeBeforeLoadAllPages = {
        threw: true,
        error: e && e.message ? e.message : String(e),
        validOnlyInFreshDevPluginRun: true
      };
    } finally {
      if (preLoadRegistered) {
        try { figma.off('documentchange', preLoadNoop); } catch (_) {}
      }
    }

    // 7. documentchange: does editing an unbound variable fire documentchange?
    await figma.loadAllPagesAsync();
    var capturedTypes = [];
    var capturedOrigins = [];
    var handler = function(ev) {
      for (var i = 0; i < ev.documentChanges.length; i++) {
        capturedTypes.push(ev.documentChanges[i].type);
        capturedOrigins.push(ev.documentChanges[i].origin);
      }
    };
    var wait = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
    figma.on('documentchange', handler);
    try {
      if (figma.editorType === 'figma' && figma.variables) {
        tempCollection = figma.variables.createVariableCollection('__fn_dc_probe__');
        var v = figma.variables.createVariable('probeColor', tempCollection, 'STRING');
        v.setValueForMode(tempCollection.defaultModeId, 'hello');
        await wait(150);
        var dcVar = {
          capturedCount: capturedTypes.length,
          capturedTypes: capturedTypes.slice(0, 10)
        };
        // Keep listening to 1000 ms in case the variable events are just slow
        await wait(850);
        dcVar.capturedCountAt1000ms = capturedTypes.length;
        dcVar.capturedTypesAt1000ms = capturedTypes.slice(0, 10);
        // Positive control: a node edit through the same handler, with fresh capture arrays
        capturedTypes.length = 0;
        capturedOrigins.length = 0;
        root.name = '__field_notes_probe_dynamic_renamed__';
        await wait(150);
        var controlCountAt150ms = capturedTypes.length;
        await wait(850);
        dcVar.positiveControlNodeRename = {
          capturedCountAt150ms: controlCountAt150ms,
          capturedCountAt1000ms: capturedTypes.length,
          capturedTypes: capturedTypes.slice(0, 10),
          capturedOrigins: capturedOrigins.slice(0, 10)
        };
        results.checks.documentChangeOnUnboundVariable = dcVar;
      } else {
        results.checks.documentChangeOnUnboundVariable = { skipped: 'non-design editorType' };
      }
    } finally {
      figma.off('documentchange', handler);
    }

    // 8. Detached/removed node property read check
    var tempRect = figma.createRectangle();
    root.appendChild(tempRect);
    tempRect.remove();
    var detachedResults = {};
    try {
      detachedResults.removedFlag = tempRect.removed;
      detachedResults.name = tempRect.name;
    } catch (e) {
      detachedResults.nameError = e && e.message ? e.message : String(e);
    }
    try {
      detachedResults.fills = tempRect.fills;
    } catch (e) {
      detachedResults.fillsError = e && e.message ? e.message : String(e);
    }
    results.checks.detachedNodeRead = detachedResults;

    // 9. Sync style setters vs async setters under dynamic-page
    var styleSetterResults = {};
    tempPaintStyle = figma.createPaintStyle();
    tempPaintStyle.name = '__fn_probe_dyn_style__';
    tempPaintStyle.paints = [{ type: 'SOLID', color: { r: 0.1, g: 0.2, b: 0.3 } }];
    var styleRect = figma.createRectangle();
    root.appendChild(styleRect);
    try {
      styleRect.fillStyleId = tempPaintStyle.id;
      styleSetterResults.syncFillStyleId = { threw: false };
    } catch (e) {
      styleSetterResults.syncFillStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      await styleRect.setFillStyleIdAsync(tempPaintStyle.id);
      styleSetterResults.asyncFillStyleId = { threw: false, matched: styleRect.fillStyleId === tempPaintStyle.id };
    } catch (e) {
      styleSetterResults.asyncFillStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.syncStyleSetters = styleSetterResults;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (tempPaintStyle) {
      try { tempPaintStyle.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (tempCollection) {
      try { tempCollection.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  results.meta.detectedDocumentAccess =
    results.checks.syncGetNodeById &&
    results.checks.syncGetNodeById.threw &&
    String(results.checks.syncGetNodeById.error || '').indexOf('dynamic-page') !== -1
      ? 'dynamic-page'
      : 'legacy-or-full-document';
  finishProbe(results);
  return results;
}

var PROBE = 'dynamic-page-and-events';
var EXPECTED = {
  syncGetNodeById: { threw: true, error: 'in getNodeById: Cannot call with documentAccess: dynamic-page. Use figma.getNodeByIdAsync instead.' },
  syncMainComponent: { threw: true, error: 'in get_mainComponent: Cannot call with documentAccess: dynamic-page. Use node.getMainComponentAsync instead.' },
  syncGetStyleById: { threw: true, error: 'in getStyleById: Cannot call with documentAccess: dynamic-page. Use figma.getStyleByIdAsync instead.' },
  syncCurrentPageSetter: { threw: true, error: 'in set_currentPage: Cannot call with documentAccess: dynamic-page. Use figma.setCurrentPageAsync instead.' },
  skipInvisibleInstanceChildren: { type: 'boolean', defaultValue: false },
  documentChangeBeforeLoadAllPages: {
    threw: true,
    error: 'in on: Cannot register documentchange handler in incremental mode without calling figma.loadAllPagesAsync first.',
    validOnlyInFreshDevPluginRun: true
  },
  documentChangeOnUnboundVariable: {
    capturedCount: 0,
    capturedTypes: [],
    capturedCountAt1000ms: 0,
    capturedTypesAt1000ms: [],
    positiveControlNodeRename: {
      capturedCountAt150ms: 1,
      capturedCountAt1000ms: 1,
      capturedTypes: ['PROPERTY_CHANGE'],
      capturedOrigins: ['LOCAL']
    }
  },
  detachedNodeRead: {
    removedFlag: true,
    nameError: 'in get_name: The node with id "<id>" does not exist',
    fillsError: 'in get_fills: The node with id "<id>" does not exist'
  },
  syncStyleSetters: {
    syncFillStyleId: { threw: true, error: 'in set_fillStyleId: Cannot call with documentAccess: dynamic-page. Use node.setFillStyleIdAsync instead.' },
    asyncFillStyleId: { threw: false, matched: true }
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

runProbe().catch(function (e) { console.error('[field-notes probe] ' + PROBE + ' failed outside its checks: ' + (e && e.message ? e.message : String(e))); });
