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
      finishProbe(results);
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
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (col) {
      try { col.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'variables-and-tokens';
var EXPECTED = {
  variablesApiAvailable: true,
  variableAlias: {
    aliasObjectOk: true,
    aliasObjectStored: { type: 'VARIABLE_ALIAS', id: 'VariableID:<id>' },
    bareStringOnColorThrew: true,
    bareStringOnColorError: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
    bareStringOnStringStored: 'VariableID:<id>'
  },
  directSetBoundVariableFills: {
    threw: true,
    error: 'in setBoundVariable: fills and strokes variable bindings must be set on paints directly'
  },
  setBoundVariableForPaint: {
    ok: true,
    boundWidthShape: { type: 'VARIABLE_ALIAS', id: 'VariableID:<id>' },
    boundFillsShape: [{ type: 'VARIABLE_ALIAS', id: 'VariableID:<id>' }]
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
