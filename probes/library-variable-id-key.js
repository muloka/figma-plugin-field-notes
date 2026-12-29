// Figma Plugin Field Notes — Library Variable Id and Key Probe
// After a library update has given a variable a new id, does the new id still hold the variable's key? And does the
// key taken out of the id import the same variable?
//
// One run, in the second file library-variable-update.js leaves (it has aliases to two variables of a published
// library, and the library has changed one of them, first/color, since), in the same runner
// (probes/manifest.example.json). first/size, which the library didn't change, is the control. It makes nothing and
// changes nothing, and says so if it's in another file. The JSON has no keys.

var IMPORT_LIMIT_MS = 20000;
var TARGETS = { color: 'first/color', size: 'first/size' };
var NAMES = ['color', 'size'];
// The value ids-across-files.js gave first/color. While it still has it, the library hasn't changed it.
var FIRST_COLOR = { r: 1, g: 0, b: 0 };

function errMsg(e) { return e && e.message ? e.message : String(e); }
function hideKeys(text) { return text.replace(/[0-9a-f]{40}/g, '<another key>'); }

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 20000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

// The library variables this file's aliases point at, as the ids in those aliases find them: { color, size }
async function libraryTargets() {
  var found = {};
  var locals = await figma.variables.getLocalVariablesAsync();
  for (var i = 0; i < locals.length; i++) {
    for (var modeId in locals[i].valuesByMode) {
      var value = locals[i].valuesByMode[modeId];
      if (!value || value.type !== 'VARIABLE_ALIAS') continue;
      var target = await figma.variables.getVariableByIdAsync(value.id);
      if (!target || !target.remote) continue;
      NAMES.forEach(function (n) {
        if (target.name === TARGETS[n] && !found[n]) found[n] = { aliasId: value.id, variable: target };
      });
    }
  }
  return found.color && found.size ? found : null;
}

function isFirstColor(variable) {
  return Object.keys(variable.valuesByMode).some(function (modeId) {
    var v = variable.valuesByMode[modeId];
    return !!v && v.r === FIRST_COLOR.r && v.g === FIRST_COLOR.g && v.b === FIRST_COLOR.b;
  });
}

// An id with its own key named, and any other key hidden
function formOf(id, key) { return hideKeys(id.split(key).join('<its key>')); }

async function importByKey(key) {
  var timer = null;
  try {
    var limit = new Promise(function (done, fail) {
      timer = setTimeout(function () { fail(new Error('no answer in ' + IMPORT_LIMIT_MS / 1000 + ' s')); }, IMPORT_LIMIT_MS);
    });
    return { variable: await Promise.race([figma.variables.importVariableByKeyAsync(key), limit]) };
  } catch (e) {
    return { error: hideKeys(errMsg(e)) };
  } finally {
    clearTimeout(timer);
  }
}

async function runProbe() {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null
    },
    checks: {},
    scratchCleanupOk: true
  };
  var targets = await libraryTargets();
  if (!targets) {
    say('this runs in the second file from ids-across-files.js, after library-variable-update.js. This file has no aliases to ' +
      'the library\'s ' + TARGETS.color + ' and ' + TARGETS.size + '. Nothing was changed.');
    return null;
  }
  if (isFirstColor(targets.color.variable)) {
    say(TARGETS.color + ' still has its first value here. Run library-variable-update.js first. Nothing was changed.');
    return null;
  }

  // 1. Each id's form: the one the alias holds, the variable's own and its collection's
  results.checks.idForms = {};
  for (var i = 0; i < NAMES.length; i++) {
    var t = targets[NAMES[i]];
    var collection = await figma.variables.getVariableCollectionByIdAsync(t.variable.variableCollectionId);
    results.checks.idForms[NAMES[i]] = {
      alias: formOf(t.aliasId, t.variable.key),
      variable: formOf(t.variable.id, t.variable.key),
      collection: collection ? formOf(collection.id, collection.key) : null
    };
  }

  // 2. The key as the notes' safe pattern takes it out of the id, and what it imports
  results.checks.keyFromTheId = {};
  for (var k = 0; k < NAMES.length; k++) {
    var target = targets[NAMES[k]];
    var match = /^VariableID:([0-9a-f]{40})\//.exec(target.aliasId);
    var rec = results.checks.keyFromTheId[NAMES[k]] = { found: !!match };
    if (!match) continue;
    rec.isTheVariables = match[1] === target.variable.key;
    var got = await importByKey(match[1]);
    if (got.error) rec.error = got.error;
    else rec.importGivesTheAliasId = got.variable.id === target.aliasId;
  }

  finishProbe(results);
  figma.notify('Field Notes probe: done. Copy the JSON from the console.', { timeout: 15000 });
  return results;
}

var PROBE = 'library-variable-id-key';
var EXPECTED = {
  idForms: {
    color: {
      alias: 'VariableID:<its key>/<id>',
      variable: 'VariableID:<its key>/<id>',
      collection: 'VariableCollectionId:<its key>/<id>'
    },
    size: {
      alias: 'VariableID:<its key>/<id>',
      variable: 'VariableID:<its key>/<id>',
      collection: 'VariableCollectionId:<its key>/<id>'
    }
  },
  keyFromTheId: {
    color: { found: true, isTheVariables: true, importGivesTheAliasId: true },
    size: { found: true, isTheVariables: true, importGivesTheAliasId: true }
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
