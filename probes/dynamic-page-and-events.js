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
  var tempCollection = null;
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

    // 6. documentchange: does editing an unbound variable fire documentchange?
    await figma.loadAllPagesAsync();
    var capturedTypes = [];
    var handler = function(ev) {
      for (var i = 0; i < ev.documentChanges.length; i++) {
        capturedTypes.push(ev.documentChanges[i].type);
      }
    };
    figma.on('documentchange', handler);
    try {
      if (figma.editorType === 'figma' && figma.variables) {
        tempCollection = figma.variables.createVariableCollection('__fn_dc_probe__');
        var v = figma.variables.createVariable('probeColor', tempCollection, 'STRING');
        v.setValueForMode(tempCollection.defaultModeId, 'hello');
        await new Promise(function(r) { setTimeout(r, 150); });
        results.checks.documentChangeOnUnboundVariable = {
          capturedCount: capturedTypes.length,
          capturedTypes: capturedTypes.slice(0, 10)
        };
      } else {
        results.checks.documentChangeOnUnboundVariable = { skipped: 'non-design editorType' };
      }
    } finally {
      figma.off('documentchange', handler);
    }

    // 7. Detached/removed node property read check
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
  } finally {
    if (tempCollection) {
      try { tempCollection.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  console.log(JSON.stringify(results, null, 2));
  return results;
}

runProbe();
