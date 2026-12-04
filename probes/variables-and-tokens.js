// Figma Plugin Field Notes — Variables & Tokens Probe
// Run in a scratch dev plugin, Scripter, or via figma_execute.
// Creates one temporary frame and variable collection, cleans up in finally.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  var col = null;
  try {
    if (figma.editorType !== 'figma' || !figma.variables) {
      results.checks.variablesApiAvailable = false;
      console.log(JSON.stringify(results, null, 2));
      return results;
    }
    results.checks.variablesApiAvailable = true;

    col = figma.variables.createVariableCollection('__field_notes_vars_probe__');
    var modeId = col.defaultModeId;
    var colorVar = figma.variables.createVariable('brand', col, 'COLOR');
    colorVar.setValueForMode(modeId, { r: 0.1, g: 0.4, b: 0.9, a: 1 });
    var floatVar = figma.variables.createVariable('spacing', col, 'FLOAT');
    floatVar.setValueForMode(modeId, 16);
    var aliasVar = figma.variables.createVariable('primary', col, 'COLOR');

    // 1. setValueForMode with VARIABLE_ALIAS object
    try {
      aliasVar.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: colorVar.id });
      results.checks.variableAliasObject = {
        ok: true,
        stored: aliasVar.valuesByMode[modeId]
      };
    } catch (e) {
      results.checks.variableAliasObject = { ok: false, error: e && e.message ? e.message : String(e) };
    }

    // 2. node.setBoundVariable('fills', colorVar) vs setBoundVariableForPaint
    root = figma.createFrame();
    root.name = '__field_notes_probe_vars__';
    var rect = figma.createRectangle();
    rect.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];
    root.appendChild(rect);

    try {
      rect.setBoundVariable('fills', colorVar);
      results.checks.directSetBoundVariableFills = { threw: false };
    } catch (e) {
      results.checks.directSetBoundVariableFills = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var fillsCopy = rect.fills.slice();
      fillsCopy[0] = figma.variables.setBoundVariableForPaint(fillsCopy[0], 'color', colorVar);
      rect.fills = fillsCopy;
      rect.setBoundVariable('width', floatVar);
      results.checks.setBoundVariableForPaint = {
        ok: true,
        boundWidthShape: rect.boundVariables.width,
        boundFillsShape: rect.boundVariables.fills,
        resolvedAlias: aliasVar.resolveForConsumer(rect)
      };
    } catch (e) {
      results.checks.setBoundVariableForPaint = { ok: false, error: e && e.message ? e.message : String(e) };
    }

    // 3. Plan mode ceiling probe (try adding modes until error or safety cap of 12)
    var addedModes = 1;
    var modeLimitError = null;
    for (var i = 2; i <= 12; i++) {
      try {
        col.addMode('Mode ' + i);
        addedModes = i;
      } catch (e) {
        modeLimitError = e && e.message ? e.message : String(e);
        break;
      }
    }
    results.checks.modeLimit = {
      modesReached: addedModes,
      hitLimit: modeLimitError !== null,
      error: modeLimitError
    };
  } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (col) {
      try { col.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  console.log(JSON.stringify(results, null, 2));
  return results;
}

runProbe();
