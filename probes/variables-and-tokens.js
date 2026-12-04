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
    // 1. Editor-type check before calling local variables API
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
    var stringVar = figma.variables.createVariable('label', col, 'STRING');
    var aliasVar = figma.variables.createVariable('primary', col, 'COLOR');

    // 2. setValueForMode with VARIABLE_ALIAS object vs bare variable ID string
    var aliasCheck = {};
    try {
      aliasVar.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: colorVar.id });
      aliasCheck.aliasObjectOk = true;
      aliasCheck.aliasObjectStored = aliasVar.valuesByMode[modeId];
    } catch (e) {
      aliasCheck.aliasObjectOk = false;
      aliasCheck.aliasObjectError = e && e.message ? e.message : String(e);
    }
    try {
      aliasVar.setValueForMode(modeId, colorVar.id);
      aliasCheck.bareStringOnColorThrew = false;
    } catch (e) {
      aliasCheck.bareStringOnColorThrew = true;
      aliasCheck.bareStringOnColorError = e && e.message ? e.message : String(e);
    }
    stringVar.setValueForMode(modeId, colorVar.id);
    aliasCheck.bareStringOnStringStored = stringVar.valuesByMode[modeId];
    results.checks.variableAlias = aliasCheck;

    // 3. node.setBoundVariable('fills', colorVar) vs setBoundVariableForPaint + boundVariables shapes
    root = figma.createFrame();
    root.name = '__field_notes_probe_vars__';
    var rect = figma.createRectangle();
    root.appendChild(rect);
    rect.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];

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

    // 4. Plan mode ceiling probe (try adding modes until error or safety cap of 12)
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
