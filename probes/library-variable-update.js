// Figma Plugin Field Notes — Library Variable Update Probe
// Does a library variable's id change in the file that uses it, when the library changes the variable and is
// published again? And does the old id still work there afterwards?
//
// It uses two of the files ids-across-files.js leaves: the first file, published as a library, and the second, which
// has aliases to its variables. Three runs, in the same runner (probes/manifest.example.json):
//   1. In the second file: notes the ids its aliases point at.
//   2. In the first file: gives first/color another value. first/size stays as it is, as the control. Then publish
//      the library again.
//   3. In the second file: accept the library update, close the file, open it again, and run it. This run logs the
//      JSON. If first/color still has its old value there, it says so and waits for the update.
// Between runs its notes (ids, keys and a colour) are in figma.clientStorage. The JSON has no keys. Delete the files
// afterwards; unpublish the first one before that. RESET = true deletes the notes.

var RESET = false;
var STATE_KEY = 'fn_probe_library_variable_update';
var UNCHANGED = '(unchanged)';
var IMPORT_LIMIT_MS = 20000;
var TARGETS = { color: 'first/color', size: 'first/size' };
var NAMES = ['color', 'size'];
var START = { COLOR: { r: 0, g: 1, b: 0, a: 1 }, FLOAT: 7 };

function errMsg(e) { return e && e.message ? e.message : String(e); }

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 20000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

// The two numbers at the end of an id, as [before the colon, after it]
function numbers(id) {
  var m = /(\d+):(\d+)$/.exec(id);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function sameValue(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
  return a.r === b.r && a.g === b.g && a.b === b.b;
}

// This file's variables with an alias to a library variable named in TARGETS: { color: { variable, modeId, id }, … }
async function aliasesToTheLibrary() {
  var found = {};
  var locals = await figma.variables.getLocalVariablesAsync();
  for (var i = 0; i < locals.length; i++) {
    for (var modeId in locals[i].valuesByMode) {
      var value = locals[i].valuesByMode[modeId];
      if (!value || value.type !== 'VARIABLE_ALIAS') continue;
      var target = await figma.variables.getVariableByIdAsync(value.id);
      if (!target || !target.remote) continue;
      NAMES.forEach(function (n) {
        if (target.name === TARGETS[n] && !found[n]) found[n] = { variable: locals[i], modeId: modeId, id: value.id, target: target };
      });
    }
  }
  return found.color && found.size ? found : null;
}

async function importByKey(key) {
  var timer = null;
  try {
    var limit = new Promise(function (done, fail) {
      timer = setTimeout(function () { fail(new Error('no answer in ' + IMPORT_LIMIT_MS / 1000 + ' s')); }, IMPORT_LIMIT_MS);
    });
    return { variable: await Promise.race([figma.variables.importVariableByKeyAsync(key), limit]) };
  } catch (e) {
    return { error: errMsg(e) };
  } finally {
    clearTimeout(timer);
  }
}

function withoutKeys(text) { return text.replace(/[0-9a-f]{40}/g, '<key>'); }

async function stepOne(state, results, frame) {
  var aliases = await aliasesToTheLibrary();
  if (!aliases) {
    return 'step 1 runs in the second file from ids-across-files.js, after its fifth run: it needs aliases to the library\'s ' +
      TARGETS.color + ' and ' + TARGETS.size + '. Nothing was changed.';
  }
  // 1. Before: what the two aliases point at and give
  results.checks.before = {};
  NAMES.forEach(function (n) {
    var target = aliases[n].target;
    state.old[n] = {
      id: aliases[n].id,
      key: target.key,
      collectionId: target.variableCollectionId,
      modeIds: Object.keys(target.valuesByMode).sort().join(),
      value: aliases[n].variable.resolveForConsumer(frame).value
    };
    state.seen[n + 'Before'] = numbers(aliases[n].id);
    results.checks.before[n] = { aliasIdIsTheVariables: target.id === aliases[n].id, idHoldsTheKey: aliases[n].id.indexOf(target.key) !== -1 };
  });
  state.seen.collectionBefore = numbers(state.old.color.collectionId);
  return null;
}

async function stepTwo(state) {
  var locals = await figma.variables.getLocalVariablesAsync();
  var color = locals.filter(function (v) { return v.key === state.old.color.key; })[0];
  if (!color) return 'step 2 runs in the first file, the published library (not in its copy). Nothing was changed.';
  var next = sameValue(state.old.color.value, { r: 1, g: 0.5, b: 0 }) ? { r: 0, g: 0.5, b: 1, a: 1 } : { r: 1, g: 0.5, b: 0, a: 1 };
  Object.keys(color.valuesByMode).forEach(function (modeId) { color.setValueForMode(modeId, next); });
  state.newColor = next;
  state.seen.colorInTheLibrary = numbers(color.id);
  var size = locals.filter(function (v) { return v.key === state.old.size.key; })[0];
  state.seen.sizeInTheLibrary = size ? numbers(size.id) : null;
  return null;
}

async function stepThree(state, results, frame) {
  var aliases = await aliasesToTheLibrary();
  if (!aliases) return 'step 3 runs in the second file. If it does, its aliases to the library are gone. Nothing was changed.';
  var valueNow = aliases.color.variable.resolveForConsumer(frame).value;
  if (!sameValue(valueNow, state.newColor)) {
    return TARGETS.color + ' still has its old value here. Publish the first file again, accept the update in this file (Assets panel, ' +
      'Libraries, Updates), close and reopen it, then run step 3 again. Nothing was changed.';
  }
  var idIs = function (n, id) { return id === state.old[n].id ? 'the old id' : 'a new id'; };
  var valueIs = function (n, value) {
    if (n === 'size') return sameValue(value, state.old.size.value) ? 'the value' : 'another value';
    return sameValue(value, state.newColor) ? 'the new value' : sameValue(value, state.old.color.value) ? 'the old value' : 'another value';
  };

  // 2. After the update: what the same two aliases point at now. first/size, which didn't change, is the control.
  results.checks.after = {};
  NAMES.forEach(function (n) {
    var target = aliases[n].target;
    results.checks.after[n] = {
      aliasHolds: idIs(n, aliases[n].id),
      variableIdIs: idIs(n, target.id),
      gives: valueIs(n, aliases[n].variable.resolveForConsumer(frame).value),
      keySame: target.key === state.old[n].key,
      collectionIdSame: target.variableCollectionId === state.old[n].collectionId,
      modeIdsSame: Object.keys(target.valuesByMode).sort().join() === state.old[n].modeIds
    };
    state.seen[n + 'After'] = numbers(aliases[n].id);
  });
  state.seen.collectionAfter = numbers(aliases.color.target.variableCollectionId);

  // 3. The old ids: whether they still find the variables, and whether a new alias can be set with one
  var tests = await figma.variables.getVariableCollectionByIdAsync(aliases.color.variable.variableCollectionId);
  results.checks.oldIds = {};
  for (var i = 0; i < NAMES.length; i++) {
    var n = NAMES[i];
    var rec = results.checks.oldIds[n] = {};
    try {
      var found = await figma.variables.getVariableByIdAsync(state.old[n].id);
      rec.finds = !found ? 'nothing' : found.key === state.old[n].key ? 'the variable' : 'another variable';
      if (found) rec.foundVariableHas = idIs(n, found.id);
      var type = n === 'color' ? 'COLOR' : 'FLOAT';
      var v = figma.variables.createVariable('tests/old id ' + n + ' ' + Date.now(), tests, type);
      v.setValueForMode(tests.defaultModeId, START[type]);
      rec.newAlias = { threw: false };
      try {
        v.setValueForMode(tests.defaultModeId, { type: 'VARIABLE_ALIAS', id: state.old[n].id });
      } catch (e) {
        rec.newAlias.threw = true;
        rec.newAlias.error = withoutKeys(errMsg(e));
      }
      var stored = v.valuesByMode[tests.defaultModeId];
      if (stored && stored.type === 'VARIABLE_ALIAS') {
        rec.newAlias.stored = idIs(n, stored.id);
        rec.newAlias.gives = valueIs(n, v.resolveForConsumer(frame).value);
      } else {
        rec.newAlias.stored = sameValue(stored, START[type]) ? UNCHANGED : 'another value';
      }
    } catch (e) {
      rec.caseError = withoutKeys(errMsg(e));
    }
  }

  // 4. The key, which is the way round an id that changed. Last, since an import could itself bring something in.
  results.checks.byKey = {};
  for (var k = 0; k < NAMES.length; k++) {
    var name = NAMES[k];
    var got = await importByKey(state.old[name].key);
    results.checks.byKey[name] = got.error ? { error: withoutKeys(got.error) } : {
      id: idIs(name, got.variable.id),
      sameIdAsTheAlias: got.variable.id === aliases[name].id
    };
    if (got.variable) state.seen[name + 'Imported'] = numbers(got.variable.id);
  }
  return null;
}

var STEPS = [stepOne, stepTwo, stepThree];
var NEXT = [
  'Now run it in the first file (the library).',
  'Now publish this library again. Then, in the second file, accept the update, close the file, open it again and run it there.'
];

async function runProbe() {
  if (RESET) {
    await figma.clientStorage.deleteAsync(STATE_KEY);
    say('notes deleted. Set RESET back to false and start in the second file.');
    return null;
  }
  var state = (await figma.clientStorage.getAsync(STATE_KEY)) || {
    step: 1,
    old: {},
    seen: {},
    results: {
      meta: {
        editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
        apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null
      },
      checks: {},
      scratchCleanupOk: true
    }
  };
  var results = state.results;
  var step = state.step;
  var frame = null;
  var refusal = null;
  try {
    frame = figma.createFrame();
    refusal = await STEPS[step - 1](state, results, frame);
  } catch (e) {
    refusal = 'step ' + step + ' failed: ' + withoutKeys(errMsg(e)) + '. Its results weren\'t kept. Run it again.';
  } finally {
    if (frame) frame.remove();
  }
  if (refusal) {
    say(refusal);
    return null;
  }
  if (step < STEPS.length) {
    state.step = step + 1;
    await figma.clientStorage.setAsync(STATE_KEY, state);
    say('step ' + step + ' of 3 done. ' + NEXT[step - 1]);
    return null;
  }

  results.meta.seen = state.seen;
  try {
    await figma.clientStorage.deleteAsync(STATE_KEY);
  } catch (e) {
    results.scratchCleanupOk = false;
  }
  finishProbe(results);
  figma.notify('Field Notes probe: step 3 of 3 done. Copy the JSON from the console.', { timeout: 15000 });
  return results;
}

var PROBE = 'library-variable-update';
var EXPECTED = {
  before: {
    color: { aliasIdIsTheVariables: true, idHoldsTheKey: true },
    size: { aliasIdIsTheVariables: true, idHoldsTheKey: true }
  },
  after: {
    color: {
      aliasHolds: 'a new id',
      variableIdIs: 'a new id',
      gives: 'the new value',
      keySame: true,
      collectionIdSame: true,
      modeIdsSame: true
    },
    size: {
      aliasHolds: 'the old id',
      variableIdIs: 'the old id',
      gives: 'the value',
      keySame: true,
      collectionIdSame: true,
      modeIdsSame: true
    }
  },
  oldIds: {
    color: {
      finds: 'nothing',
      newAlias: {
        threw: true,
        error: 'in setValueForMode: aliased variable with ID VariableID:<key>/<id> does not exist',
        stored: '(unchanged)'
      }
    },
    size: {
      finds: 'the variable',
      foundVariableHas: 'the old id',
      newAlias: { threw: false, stored: 'the old id', gives: 'the value' }
    }
  },
  byKey: { color: { id: 'a new id', sameIdAsTheAlias: true }, size: { id: 'the old id', sameIdAsTheAlias: true } }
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
