// Figma Plugin Field Notes — Dynamic Page & Events Probe
// Run in a scratch dev plugin (documentAccess: "dynamic-page"), Scripter, or via figma_execute.
// Creates temporary scratch objects, cleans up in finally, and logs JSON results.
// Section 12 is interactive: it selects a frame named "Rename me (field notes probe)" and waits up to
// 30 s for you to rename it by hand in the Layers panel. Without a rename it records renamedByHand: false.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  var tempCollection = null, tempPaintStyle = null, handFrame = null;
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

    // 10. documentchange PROPERTY_CHANGE names for annotations, description and descriptionMarkdown
    var metaEvents = [];
    var metaHandler = function(ev) {
      for (var i = 0; i < ev.documentChanges.length; i++) {
        var ch = ev.documentChanges[i];
        metaEvents.push({ id: ch.id, type: ch.type, origin: ch.origin, properties: ch.properties ? ch.properties.slice() : null });
      }
    };
    var summarizeEvents = function(nodeId) {
      var mine = metaEvents.filter(function(e) { return e.id === nodeId; });
      var types = [], props = [];
      mine.forEach(function(e) {
        if (types.indexOf(e.type) === -1) types.push(e.type);
        (e.properties || []).forEach(function(p) { if (props.indexOf(p) === -1) props.push(p); });
      });
      return { eventCount: mine.length, types: types.sort(), properties: props.sort() };
    };
    var metaChecks = {};
    var annFrame = figma.createFrame();
    root.appendChild(annFrame);
    await wait(500); // let the create events for annFrame arrive before listening
    figma.on('documentchange', metaHandler);
    try {
      var metaWrites = [
        ['annotationsLabel', annFrame, function() { annFrame.annotations = [{ label: 'fn probe note' }]; }],
        ['annotationsLabelMarkdown', annFrame, function() { annFrame.annotations = [{ labelMarkdown: '**fn** probe note' }]; }],
        ['annotationsCleared', annFrame, function() { annFrame.annotations = []; }],
        ['componentDescription', comp, function() { comp.description = 'fn probe description'; }],
        ['componentDescriptionMarkdown', comp, function() { comp.descriptionMarkdown = '**fn** probe description'; }]
      ];
      for (var mw = 0; mw < metaWrites.length; mw++) {
        metaEvents.length = 0;
        var rec = {};
        try {
          metaWrites[mw][2]();
          rec.threw = false;
        } catch (e) {
          rec.threw = true;
          rec.error = e && e.message ? e.message : String(e);
        }
        await wait(1000);
        var sumEv = summarizeEvents(metaWrites[mw][1].id);
        rec.eventCount = sumEv.eventCount;
        rec.types = sumEv.types;
        rec.properties = sumEv.properties;
        metaChecks[metaWrites[mw][0]] = rec;
      }
    } finally {
      figma.off('documentchange', metaHandler);
    }
    results.checks.documentChangeMetadataProperties = metaChecks;

    // 11. documentchange coalescing: two renames in one turn, two renames 300 ms apart, and a same-turn rename back
    var renameEvents = [];
    var renameTarget = figma.createFrame();
    root.appendChild(renameTarget);
    renameTarget.name = 'fn-rename-0';
    await wait(500);
    var renameHandler = function(ev) {
      for (var i = 0; i < ev.documentChanges.length; i++) {
        var ch = ev.documentChanges[i];
        if (ch.id === renameTarget.id && ch.type === 'PROPERTY_CHANGE') renameEvents.push(ch.properties ? ch.properties.slice().sort() : null);
      }
    };
    figma.on('documentchange', renameHandler);
    try {
      var coalescing = {};
      renameEvents.length = 0;
      renameTarget.name = 'fn-rename-a';
      renameTarget.name = 'fn-rename-b';
      await wait(1000);
      coalescing.twoRenamesSameTurn = { eventCount: renameEvents.length, properties: renameEvents.slice(0, 5) };
      renameEvents.length = 0;
      renameTarget.name = 'fn-rename-c';
      await wait(300);
      renameTarget.name = 'fn-rename-d';
      await wait(1000);
      coalescing.twoRenames300msApart = { eventCount: renameEvents.length, properties: renameEvents.slice(0, 5) };
      renameEvents.length = 0;
      renameTarget.name = 'fn-rename-e';
      renameTarget.name = 'fn-rename-d';
      await wait(1000);
      coalescing.renameAndBackSameTurn = { eventCount: renameEvents.length, properties: renameEvents.slice(0, 5) };
      results.checks.documentChangeCoalescing = coalescing;
    } finally {
      figma.off('documentchange', renameHandler);
    }

    // 12. documentchange delay for a rename made by hand (interactive: waits up to 30 s)
    handFrame = figma.createFrame();
    handFrame.name = 'Rename me (field notes probe)';
    handFrame.resize(240, 80);
    figma.currentPage.appendChild(handFrame);
    figma.currentPage.selection = [handFrame];
    figma.viewport.scrollAndZoomIntoView([handFrame]);
    var originalHandName = handFrame.name;
    var nameSeenAt = null, handEventAt = null, handEvent = null;
    var handHandler = function(ev) {
      for (var i = 0; i < ev.documentChanges.length; i++) {
        var ch = ev.documentChanges[i];
        if (handEventAt === null && ch.id === handFrame.id && ch.type === 'PROPERTY_CHANGE' &&
            ch.properties && ch.properties.indexOf('name') !== -1) {
          handEventAt = Date.now();
          handEvent = { origin: ch.origin, properties: ch.properties.slice().sort() };
        }
      }
    };
    figma.on('documentchange', handHandler);
    var notice = figma.notify('Field Notes probe: rename the selected frame in the Layers panel now (waiting up to 30 s)', { timeout: 30000 });
    var handStart = Date.now();
    try {
      while (Date.now() - handStart < 30000) {
        if (nameSeenAt === null && handFrame.name !== originalHandName) nameSeenAt = Date.now();
        if (nameSeenAt !== null && handEventAt !== null) break;
        if (nameSeenAt !== null && Date.now() - nameSeenAt > 10000) break;
        await wait(10);
      }
    } finally {
      figma.off('documentchange', handHandler);
      try { notice.cancel(); } catch (_) {}
    }
    results.checks.documentChangeHandRename = {
      renamedByHand: nameSeenAt !== null,
      eventArrived: handEventAt !== null,
      origin: handEvent ? handEvent.origin : null,
      properties: handEvent ? handEvent.properties : null,
      // Not in EXPECTED: event time minus the first poll (every 10 ms) that saw the new name
      delayAfterNameChangedMs: nameSeenAt !== null && handEventAt !== null ? handEventAt - nameSeenAt : null
    };
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (handFrame && !handFrame.removed) {
      try { handFrame.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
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
  },
  documentChangeMetadataProperties: {
    annotationsLabel: { threw: false, eventCount: 1, types: ['PROPERTY_CHANGE'], properties: ['annotations'] },
    annotationsLabelMarkdown: { threw: false, eventCount: 1, types: ['PROPERTY_CHANGE'], properties: ['annotations'] },
    annotationsCleared: { threw: false, eventCount: 1, types: ['PROPERTY_CHANGE'], properties: ['annotations'] },
    componentDescription: { threw: false, eventCount: 1, types: ['PROPERTY_CHANGE'], properties: ['description'] },
    componentDescriptionMarkdown: { threw: false, eventCount: 1, types: ['PROPERTY_CHANGE'], properties: ['description'] }
  },
  documentChangeCoalescing: {
    twoRenamesSameTurn: { eventCount: 1, properties: [['name']] },
    twoRenames300msApart: { eventCount: 2, properties: [['name'], ['name']] },
    renameAndBackSameTurn: { eventCount: 1, properties: [['name']] }
  },
  // delayAfterNameChangedMs is left out: it is a timing
  documentChangeHandRename: { renamedByHand: true, eventArrived: true, origin: 'LOCAL', properties: ['name'] }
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
