// Figma Plugin Field Notes — IDs Across Files Probe
// How far are Figma's ids unique? The same script builds the same things in two new files, and the probe compares
// their ids and keys. Then: what an id from one file finds in the other, what changes the part before the colon,
// what a duplicated file keeps, and what a library variable's ids look like in a file that uses it.
//
// Five runs of one fresh dev-plugin runner (probes/manifest.example.json) over three Design files made for it, in a
// team project on a paid plan (it adds a mode, and step 5 needs a published library):
//   1. In a new, empty file, the first file.
//   2. In another new, empty file, the second file.
//   3. In the second file again, without closing it. Before the run, make a collection named exactly "by hand" in
//      the Variables panel, with one variable of any type.
//   4. In a copy of the first file: duplicate it in the file browser and open the copy.
//   5. Publish the first file as a library. Close the second file, open it again, and run the probe there. This
//      run logs the JSON.
// Each run says what to do next, and refuses a file that isn't the one it needs. The probe leaves what it made in
// the files, so delete all three afterwards (unpublish the first one before that).
//
// Between runs its notes are in figma.clientStorage: file names, ids and keys. The JSON has no names and no keys.
// RESET = true deletes the notes, to start again with new files.

var RESET = false;
var STATE_KEY = 'fn_probe_ids_across_files';
var PREFIX = 'FN ids · ';
var BY_HAND = 'by hand';
var UNCHANGED = '(unchanged)';
var IMPORT_LIMIT_MS = 20000;
// The two files differ only in their names and values, so a lookup says whose variable it found
var VALUES = {
  first: { color: { r: 1, g: 0, b: 0, a: 1 }, size: 11 },
  second: { color: { r: 0, g: 0, b: 1, a: 1 }, size: 22 }
};
// In the order they're made
var ITEMS = ['theme', 'color', 'size', 'label', 'other', 'gap', 'rectangle', 'component', 'style'];
var KEYED = ['theme', 'color', 'size', 'label', 'other', 'gap', 'component', 'style'];

function errMsg(e) { return e && e.message ? e.message : String(e); }
function hideKeys(text) { return text.replace(/[0-9a-f]{40}/g, '<key>'); }

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 20000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

// The two numbers at the end of an id, as [before the colon, after it]
function numbers(id) {
  var m = /(\d+):(\d+)$/.exec(id);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function relation(id, earlierId) {
  var now = numbers(id);
  var then = numbers(earlierId);
  if (!now || !then) return 'not two numbers';
  return now[0] === then[0] ? 'same' : now[0] > then[0] ? 'higher' : 'lower';
}

function sortBySame(names, isSame) {
  return { same: names.filter(isSame), different: names.filter(function (n) { return !isSame(n); }) };
}

function sameColor(a, b) { return !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b; }

function whose(variable) {
  if (!variable) return 'nothing';
  return variable.name.indexOf('first/') === 0 ? "the first file's"
    : variable.name.indexOf('second/') === 0 ? "the second file's" : 'another';
}

function describe(things, theme, other) {
  var out = { items: {}, modes: { light: theme.modes[0].modeId, dark: theme.modes[1].modeId, other: other.modes[0].modeId } };
  ITEMS.forEach(function (name) {
    out.items[name] = { id: things[name].id, key: KEYED.indexOf(name) === -1 ? null : things[name].key };
  });
  return out;
}

function build(label) {
  var t = {};
  t.theme = figma.variables.createVariableCollection(PREFIX + label + ' theme');
  t.theme.renameMode(t.theme.defaultModeId, 'Light');
  t.theme.addMode('Dark');
  t.color = figma.variables.createVariable(label + '/color', t.theme, 'COLOR');
  t.size = figma.variables.createVariable(label + '/size', t.theme, 'FLOAT');
  t.label = figma.variables.createVariable(label + '/label', t.theme, 'STRING');
  t.other = figma.variables.createVariableCollection(PREFIX + label + ' other');
  t.gap = figma.variables.createVariable(label + '/gap', t.other, 'FLOAT');
  t.theme.modes.forEach(function (m) {
    t.color.setValueForMode(m.modeId, VALUES[label].color);
    t.size.setValueForMode(m.modeId, VALUES[label].size);
  });
  t.rectangle = figma.createRectangle();
  t.rectangle.name = PREFIX + label + ' rectangle';
  t.component = figma.createComponent();
  t.component.name = PREFIX + label + ' component';
  t.component.x = 200;
  t.style = figma.createPaintStyle();
  t.style.name = PREFIX + label + ' style';
  return t;
}

// What build() made, found by name, since the ids and keys are what's being compared. null if it isn't all there.
async function find(label) {
  var t = {};
  var collections = await figma.variables.getLocalVariableCollectionsAsync();
  var variables = await figma.variables.getLocalVariablesAsync();
  var styles = await figma.getLocalPaintStylesAsync();
  var named = function (list, name) { return list.filter(function (x) { return x.name === name; })[0]; };
  t.theme = named(collections, PREFIX + label + ' theme');
  t.other = named(collections, PREFIX + label + ' other');
  ['color', 'size', 'label', 'gap'].forEach(function (n) { t[n] = named(variables, label + '/' + n); });
  t.rectangle = named(figma.currentPage.children, PREFIX + label + ' rectangle');
  t.component = named(figma.currentPage.children, PREFIX + label + ' component');
  t.style = named(styles, PREFIX + label + ' style');
  return ITEMS.every(function (n) { return !!t[n]; }) ? t : null;
}

async function isNewFile() {
  return figma.root.children.length === 1 && figma.currentPage.children.length === 0 &&
    (await figma.variables.getLocalVariableCollectionsAsync()).length === 0;
}

// A new variable, for its id
function another(collection, name) {
  return figma.variables.createVariable('later/' + name + ' ' + Date.now(), collection, 'FLOAT');
}

function setAndRead(variable, modeId, value, consumer) {
  var before = JSON.stringify(variable.valuesByMode[modeId]);
  var rec = { threw: false };
  try { variable.setValueForMode(modeId, value); } catch (e) { rec.threw = true; rec.error = hideKeys(errMsg(e)); }
  var now = variable.valuesByMode[modeId];
  if (JSON.stringify(now) === before) { rec.stored = UNCHANGED; return rec; }
  rec.stored = now && now.type === 'VARIABLE_ALIAS' ? (now.id === value.id ? 'an alias with that id' : 'an alias with another id') : now;
  try { rec.resolved = variable.resolveForConsumer(consumer).value; } catch (e) { rec.resolveError = hideKeys(errMsg(e)); }
  return rec;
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

// An id or message with the first file's keys and ids named, and any other key hidden
function withoutKeys(text, first) {
  KEYED.forEach(function (n) { text = text.split(first.items[n].key).join('<key of ' + n + '>'); });
  return text.replace(/[0-9a-f]{40}/g, '<another key>');
}
function shapeOf(id, name, first) {
  var own = numbers(first.items[name].id).join(':');
  return withoutKeys(id, first).replace(new RegExp('(^|[^0-9])' + own + '$'), '$1<its numbers in the first file>');
}

async function stepOne(state) {
  if (!(await isNewFile())) return 'step 1 needs a new, empty Design file. Nothing was changed.';
  var t = build('first');
  state.first = describe(t, t.theme, t.other);
  state.first.fileName = figma.root.name;
  return null;
}

async function stepTwo(state, results) {
  if (!(await isNewFile())) return 'step 2 needs another new, empty Design file. Nothing was changed.';
  var t = build('second');
  var first = state.first;
  var second = state.second = describe(t, t.theme, t.other);
  second.fileName = figma.root.name;

  // 1. The ids the same script gave in two new files. `steps` is how far each number after the colon is from the
  // one before it, in the order the things were made: all 1 if they share one count. The style has no such number.
  var counted = ITEMS.filter(function (n) { return n !== 'style'; });
  var ids = sortBySame(ITEMS, function (n) { return first.items[n].id === second.items[n].id; });
  ids.modesSame = ['light', 'dark', 'other'].every(function (m) { return first.modes[m] === second.modes[m]; });
  ids.steps = counted.slice(1).map(function (n, i) {
    return numbers(second.items[n].id)[1] - numbers(second.items[counted[i]].id)[1];
  });
  ids.modeSteps = [
    numbers(second.modes.dark)[1] - numbers(second.modes.light)[1],
    numbers(second.modes.other)[1] - numbers(second.modes.dark)[1]
  ];
  results.checks.idsFromOneScript = ids;

  // 2. The keys the same script gave in two new files
  results.checks.keysFromOneScript = sortBySame(KEYED, function (n) { return first.items[n].key === second.items[n].key; });

  // 3. What the first file's ids find in the second file, and what an alias to one of them points at. The key is
  // the control: the first file isn't published yet, so it should find nothing.
  var tests = figma.variables.createVariableCollection(PREFIX + 'tests');
  var aliasing = figma.variables.createVariable('tests/by id', tests, 'COLOR');
  aliasing.setValueForMode(tests.defaultModeId, { r: 0, g: 1, b: 0, a: 1 });
  var foreign = {};
  foreign.variableFound = whose(await figma.variables.getVariableByIdAsync(first.items.color.id));
  var node = await figma.getNodeByIdAsync(first.items.rectangle.id);
  foreign.nodeFound = !node ? 'nothing' : node.name === PREFIX + 'second rectangle' ? "the second file's" : 'another';
  foreign.alias = setAndRead(aliasing, tests.defaultModeId, { type: 'VARIABLE_ALIAS', id: first.items.color.id }, t.rectangle);
  foreign.aliasGives = sameColor(foreign.alias.resolved, VALUES.second.color) ? "the second file's colour"
    : sameColor(foreign.alias.resolved, VALUES.first.color) ? "the first file's colour" : 'neither';
  var unpublished = await importByKey(first.items.color.key);
  foreign.byKey = unpublished.variable ? { found: whose(unpublished.variable) } : { error: withoutKeys(unpublished.error, first) };
  results.checks.idFromAnotherFile = foreign;
  return null;
}

async function stepThree(state, results) {
  var t = await find('second');
  if (!t) return 'step 3 runs in the second file. Nothing was changed.';
  var hand = (await figma.variables.getLocalVariableCollectionsAsync()).filter(function (c) { return c.name === BY_HAND; })[0];
  if (!hand || !hand.variableIds.length) {
    return 'step 3 needs a collection named "' + BY_HAND + '" with one variable, made in the Variables panel. Nothing was changed.';
  }

  // 4. The part before the colon, against the one build() got in the same file (steps 3 to 5): in a second run
  // with the file still open, for things made by hand, in a duplicated file, and after closing and reopening
  var built = state.second.items.color.id;
  var later = another(t.other, 'same tab');
  results.checks.partBeforeTheColon = {
    secondRunSameTab: relation(later.id, built),
    collectionByHand: relation(hand.id, built),
    variableByHand: relation(hand.variableIds[0], built),
    modeByHand: relation(hand.defaultModeId, state.second.modes.light)
  };
  state.seen.second = numbers(built);
  state.seen.secondModes = [state.second.modes.light, state.second.modes.dark, state.second.modes.other].map(numbers);
  state.seen.sameTab = numbers(later.id);
  state.seen.byHand = [hand.id, hand.variableIds[0], hand.defaultModeId].map(numbers);
  state.sameTabId = later.id;
  return null;
}

async function stepFour(state, results) {
  var t = await find('first');
  if (!t) return 'step 4 runs in a copy of the first file. Nothing was changed.';
  if (figma.root.name === state.first.fileName) {
    return 'this file has the first file\'s name. Step 4 runs in a copy of it, with another name. Nothing was changed.';
  }
  var first = state.first;
  var copy = describe(t, t.theme, t.other);

  // 5. The ids and keys in a copy of the first file, against the first file's own
  var dup = {
    ids: sortBySame(ITEMS, function (n) { return first.items[n].id === copy.items[n].id; }),
    keys: sortBySame(KEYED, function (n) { return first.items[n].key === copy.items[n].key; })
  };
  dup.modesSame = ['light', 'dark', 'other'].every(function (m) { return first.modes[m] === copy.modes[m]; });
  results.checks.duplicatedFile = dup;

  var later = another(t.other, 'in the copy');
  results.checks.partBeforeTheColon.inTheCopy = relation(later.id, first.items.color.id);
  state.seen.first = numbers(first.items.color.id);
  state.seen.inTheCopy = numbers(later.id);
  return null;
}

async function stepFive(state, results) {
  var t = await find('second');
  if (!t) return 'step 5 runs in the second file, after you close it and open it again. Nothing was changed.';
  var first = state.first;
  var second = state.second;
  var color = await importByKey(first.items.color.key);
  var size = color.variable ? await importByKey(first.items.size.key) : color;
  if (color.error || size.error) {
    state.importErrors.push(withoutKeys(color.error || size.error, first));
    return 'the first file\'s variables can\'t be imported yet (' + state.importErrors[state.importErrors.length - 1] +
      '). Publish the first file as a library, with its variables, then run step 5 again. If it\'s published already, ' +
      'turn that library on for this file (Assets panel, Libraries) and run step 5 again.';
  }

  // 6. The second file's own ids and keys after it was closed and opened again, against the ones from step 2
  var now = describe(t, t.theme, t.other);
  results.checks.afterReopening = {
    ids: sortBySame(ITEMS, function (n) { return second.items[n].id === now.items[n].id; }),
    keys: sortBySame(KEYED, function (n) { return second.items[n].key === now.items[n].key; }),
    modesSame: ['light', 'dark', 'other'].every(function (m) { return second.modes[m] === now.modes[m]; })
  };
  var later = another(t.other, 'after reopening');
  results.checks.partBeforeTheColon.afterReopening = relation(later.id, state.sameTabId);
  state.seen.afterReopening = numbers(later.id);

  // 7. The first file's variable imported into the second, as a library variable: its ids, keys and modes there,
  // and whose variable its id in the first file finds now
  var lib = color.variable;
  var libCol = await figma.variables.getVariableCollectionByIdAsync(lib.variableCollectionId);
  var local = await figma.variables.getLocalVariablesAsync();
  var firstModes = [first.modes.light, first.modes.dark];
  results.checks.libraryVariable = {
    remote: lib.remote,
    keySame: lib.key === first.items.color.key,
    id: shapeOf(lib.id, 'color', first),
    collectionId: shapeOf(lib.variableCollectionId, 'theme', first),
    collectionRemote: libCol ? libCol.remote : null,
    collectionKeySame: libCol ? libCol.key === first.items.theme.key : null,
    modeIdsSame: Object.keys(lib.valuesByMode).sort().join() === firstModes.slice().sort().join(),
    foundByItsId: whose(await figma.variables.getVariableByIdAsync(lib.id)),
    foundByItsIdInTheFirstFile: whose(await figma.variables.getVariableByIdAsync(first.items.color.id)),
    listedAsLocal: local.some(function (v) { return v.id === lib.id; })
  };

  // 8. Aliases from the second file to library variables: of the same type (the controls), and of another
  var tests = (await figma.variables.getLocalVariableCollectionsAsync()).filter(function (c) { return c.name === PREFIX + 'tests'; })[0];
  var aliasCase = function (type, start, target) {
    try {
      var v = figma.variables.createVariable('tests/' + type + ' to library ' + target.resolvedType + ' ' + Date.now(), tests, type);
      v.setValueForMode(tests.defaultModeId, start);
      return setAndRead(v, tests.defaultModeId, { type: 'VARIABLE_ALIAS', id: target.id }, t.rectangle);
    } catch (e) {
      return { caseError: hideKeys(errMsg(e)) };
    }
  };
  var green = { r: 0, g: 1, b: 0, a: 1 };
  results.checks.aliasToLibrary = {
    COLORtoCOLOR: aliasCase('COLOR', green, color.variable),
    FLOATtoFLOAT: aliasCase('FLOAT', 7, size.variable),
    FLOATtoCOLOR: aliasCase('FLOAT', 7, color.variable),
    COLORtoFLOAT: aliasCase('COLOR', green, size.variable),
    STRINGtoFLOAT: aliasCase('STRING', 'start', size.variable)
  };
  return null;
}

var STEPS = [stepOne, stepTwo, stepThree, stepFour, stepFive];
var NEXT = [
  'Now run it in another new, empty Design file.',
  'Keep this file open. Make a collection named "' + BY_HAND + '" with one variable in the Variables panel, then run it here again.',
  'Now duplicate the first file, open the copy and run it there.',
  'Now publish the first file as a library, close the second file, open it again and run it there.'
];

async function runProbe() {
  if (RESET) {
    await figma.clientStorage.deleteAsync(STATE_KEY);
    say('notes deleted. Set RESET back to false and start with a new, empty Design file.');
    return null;
  }
  var state = (await figma.clientStorage.getAsync(STATE_KEY)) || {
    step: 1,
    seen: {},
    importErrors: [],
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

  var refusal = null;
  try {
    refusal = await STEPS[step - 1](state, results);
  } catch (e) {
    say('step ' + step + ' failed: ' + errMsg(e) + '. Its results weren\'t kept.' +
      (step <= 2 ? ' Run it again in a new, empty Design file.' : ' Run it again.'));
    return null;
  }
  if (refusal) {
    // importErrors is the one thing a refused step keeps
    if (step === 5) {
      var kept = await figma.clientStorage.getAsync(STATE_KEY);
      kept.importErrors = state.importErrors;
      await figma.clientStorage.setAsync(STATE_KEY, kept);
    }
    say(refusal);
    return null;
  }
  if (step < STEPS.length) {
    state.step = step + 1;
    await figma.clientStorage.setAsync(STATE_KEY, state);
    say('step ' + step + ' of 5 done. ' + NEXT[step - 1]);
    return null;
  }

  results.meta.seen = state.seen;
  results.meta.importErrors = state.importErrors;
  try {
    await figma.clientStorage.deleteAsync(STATE_KEY);
  } catch (e) {
    results.scratchCleanupOk = false;
  }
  finishProbe(results);
  figma.notify('Field Notes probe: step 5 of 5 done. Copy the JSON from the console.', { timeout: 15000 });
  return results;
}

var PROBE = 'ids-across-files';
// In libraryVariable, `id` ends in two numbers that aren't the variable's own in the first file (<id> stands for any).
var EXPECTED = {
  idsFromOneScript: {
    same: ['theme', 'color', 'size', 'label', 'other', 'gap', 'rectangle', 'component'],
    different: ['style'],
    modesSame: true,
    steps: [1, 1, 1, 1, 1, 1, 1],
    modeSteps: [1, 1]
  },
  keysFromOneScript: {
    same: [],
    different: ['theme', 'color', 'size', 'label', 'other', 'gap', 'component', 'style']
  },
  idFromAnotherFile: {
    variableFound: 'the second file\'s',
    nodeFound: 'the second file\'s',
    alias: { threw: false, stored: 'an alias with that id', resolved: { r: 0, g: 0, b: 1, a: 1 } },
    aliasGives: 'the second file\'s colour',
    byKey: { error: 'could not find variable with key "<key of color>"' }
  },
  partBeforeTheColon: {
    secondRunSameTab: 'same',
    collectionByHand: 'same',
    variableByHand: 'same',
    modeByHand: 'same',
    inTheCopy: 'higher',
    afterReopening: 'higher'
  },
  duplicatedFile: {
    ids: {
      same: ['theme', 'color', 'size', 'label', 'other', 'gap', 'rectangle', 'component'],
      different: ['style']
    },
    keys: { same: [], different: ['theme', 'color', 'size', 'label', 'other', 'gap', 'component', 'style'] },
    modesSame: true
  },
  afterReopening: {
    ids: {
      same: ['theme', 'color', 'size', 'label', 'other', 'gap', 'rectangle', 'component', 'style'],
      different: []
    },
    keys: { same: ['theme', 'color', 'size', 'label', 'other', 'gap', 'component', 'style'], different: [] },
    modesSame: true
  },
  libraryVariable: {
    remote: true,
    keySame: true,
    id: 'VariableID:<key of color>/<id>',
    collectionId: 'VariableCollectionId:<key of theme>/<its numbers in the first file>',
    collectionRemote: true,
    collectionKeySame: true,
    modeIdsSame: true,
    foundByItsId: 'the first file\'s',
    foundByItsIdInTheFirstFile: 'the second file\'s',
    listedAsLocal: false
  },
  aliasToLibrary: {
    COLORtoCOLOR: { threw: false, stored: 'an alias with that id', resolved: { r: 1, g: 0, b: 0, a: 1 } },
    FLOATtoFLOAT: { threw: false, stored: 'an alias with that id', resolved: 11 },
    FLOATtoCOLOR: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    COLORtoFLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    STRINGtoFLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    }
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
