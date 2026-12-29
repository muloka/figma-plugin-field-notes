// Figma Plugin Field Notes — Variable Names & Alias Types Probe
// Two questions about variables. Does Figma keep the names of collections, variables and modes unique? And what
// does setValueForMode() do with a well-formed alias it can't use: one to a variable of another type, to one that's
// gone, or one that makes a loop?
// Safe to run in a scratch dev plugin (probes/manifest.example.json), Scripter, or MCP figma_execute, in a scratch
// Design file. sameNameModes and the cases with two modes need a paid plan.
//
// Every case is on new variables of its own, in its own try, so one that fails costs only itself (`caseError`). A
// variable that gets an alias starts from START, which is never Figma's default for its type, so "(unchanged)"
// means the write did nothing. (itselfNeverSet is the one exception: it's about the default.) A stored alias is
// shown by its target's name, since ids change per run. The probe removes its own collections in `finally`; set
// KEEP to true to leave them there and look at them in the Variables panel.

var KEEP = false;
var PREFIX = '__fn_names_aliases__'; // every collection the probe makes starts with this
var UNCHANGED = '(unchanged)';
var TYPES = ['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'];
var START = { COLOR: { r: 0.25, g: 0.5, b: 0.75, a: 1 }, FLOAT: 7, STRING: 'start', BOOLEAN: true };
// What an alias's target holds: not START, so that a resolved value says which of the two it came from
var TARGET = { COLOR: { r: 0.75, g: 0.25, b: 0.5, a: 1 }, FLOAT: 40, STRING: 'target', BOOLEAN: false };

function errMsg(e) { return e && e.message ? e.message : String(e); }

// Equal whatever order the keys are in
function same(a, b) {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b;
  var keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(function (k) { return same(a[k], b[k]); });
}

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

  var cols = [];
  var frame = null;
  var nameById = {};

  function makeCol(suffix) {
    var c = figma.variables.createVariableCollection(PREFIX + suffix);
    cols.push(c);
    return c;
  }

  function make(name, col, type, value) {
    var v = figma.variables.createVariable(name, col, type);
    nameById[v.id] = name;
    if (value !== undefined) {
      v.setValueForMode(col.defaultModeId, value);
      if (!same(v.valuesByMode[col.defaultModeId], value)) throw new Error('the starting value of ' + name + ' was not stored');
    }
    return v;
  }

  function aliasTo(v) { return { type: 'VARIABLE_ALIAS', id: v.id }; }

  // A value as stored, with each alias's id replaced by its target's name
  function named(value) {
    if (value === undefined) return '(undefined)';
    if (value === null || typeof value !== 'object') return value;
    if (value.type === 'VARIABLE_ALIAS') return { type: 'VARIABLE_ALIAS', to: nameById[value.id] || 'an id the probe did not make' };
    var out = {};
    for (var k in value) out[k] = named(value[k]);
    return out;
  }

  function hasAlias(value) {
    if (value === null || typeof value !== 'object') return false;
    if (value.type === 'VARIABLE_ALIAS') return true;
    return Object.keys(value).some(function (k) { return hasAlias(value[k]); });
  }

  function attempt(fn) {
    var rec = { threw: false };
    try { fn(); } catch (e) { rec.threw = true; rec.error = errMsg(e); }
    return rec;
  }

  // Set one mode, and say what it holds afterwards
  function store(v, modeId, value) {
    var before = v.valuesByMode[modeId];
    var rec = attempt(function () { v.setValueForMode(modeId, value); });
    var now = v.valuesByMode[modeId];
    rec.stored = same(now, before) ? UNCHANGED : named(now);
    return rec;
  }

  function resolve(v) {
    try {
      var resolved = v.resolveForConsumer(frame);
      return { resolvedType: resolved.resolvedType, value: named(resolved.value) };
    } catch (e) {
      return { error: errMsg(e) };
    }
  }

  // The same, and what it resolves to if it now holds an alias
  function write(v, modeId, value) {
    var rec = store(v, modeId, value);
    if (hasAlias(v.valuesByMode[modeId])) rec.resolved = resolve(v);
    return rec;
  }

  // An alias the case needs before the one it's about
  function link(from, to, inMode) {
    var m = inMode || Object.keys(from.valuesByMode)[0];
    from.setValueForMode(m, aliasTo(to));
    if (!hasAlias(from.valuesByMode[m])) throw new Error('an earlier alias was not stored');
  }

  async function runCases(cases) {
    var out = {};
    for (var i = 0; i < cases.length; i++) {
      try { out[cases[i][0]] = await cases[i][1](cases[i][0]); } catch (e) { out[cases[i][0]] = { caseError: errMsg(e) }; }
    }
    return out;
  }

  try {
    (await figma.variables.getLocalVariableCollectionsAsync()).forEach(function (c) {
      if (c.name.indexOf(PREFIX) === 0) c.remove(); // left by a run that crashed or had KEEP on
    });
    frame = figma.createFrame();
    frame.name = PREFIX;

    // 1. Two collections made with one name, each with a variable of one name, and an alias to each of the two
    var twins = {};
    try {
      var one = makeCol('twin');
      var two = makeCol('twin');
      var listed = (await figma.variables.getLocalVariableCollectionsAsync()).filter(function (c) { return c.name === PREFIX + 'twin'; });
      twins.bothKeepTheName = one.name === PREFIX + 'twin' && two.name === PREFIX + 'twin';
      twins.idsDiffer = one.id !== two.id;
      twins.keysDiffer = !!one.key && !!two.key && one.key !== two.key;
      twins.listedWithTheName = listed.length;
      twins.firstListed = !listed.length ? null : listed[0].id === one.id ? 'made first' : listed[0].id === two.id ? 'made second' : 'another';
      var inOne = make('primary', one, 'FLOAT', 10);
      var inTwo = make('primary', two, 'FLOAT', 20);
      nameById[inOne.id] = 'primary in the first';
      nameById[inTwo.id] = 'primary in the second';
      var user = makeCol('twin user');
      twins.aliasToFirst = write(make('toFirst', user, 'FLOAT', 7), user.defaultModeId, aliasTo(inOne));
      twins.aliasToSecond = write(make('toSecond', user, 'FLOAT', 7), user.defaultModeId, aliasTo(inTwo));
    } catch (e) {
      twins.caseError = errMsg(e);
    }
    results.checks.sameNameCollections = twins;

    // 2. A collection renamed to a name another one has
    results.checks.renameCollection = await runCases([
      ['toTakenName', function () {
        var first = makeCol('taken');
        var c = makeCol('free');
        var rec = attempt(function () { c.name = PREFIX + 'taken'; });
        rec.name = c.name.slice(PREFIX.length);
        rec.nameOfTheFirst = first.name.slice(PREFIX.length);
        return rec;
      }]
    ]);

    // 3. A second variable with a name that's taken, or nearly: made with createVariable(), then by renaming
    var namesCol = makeCol('variable names');
    var otherCol = makeCol('variable names, other collection');
    var secondNamed = function (firstName, secondName, type, col) {
      return function (key) {
        make(key + '/' + firstName, namesCol, 'FLOAT', 7);
        var into = col || namesCol;
        var countBefore = into.variableIds.length;
        var made = null;
        var rec = attempt(function () { made = figma.variables.createVariable(key + '/' + secondName, into, type || 'FLOAT'); });
        rec.name = made ? made.name.slice(key.length + 1) : null;
        rec.added = into.variableIds.length - countBefore;
        return rec;
      };
    };
    var renamed = function (firstName, secondName, type) {
      return function (key) {
        var first = make('rename ' + key + '/' + firstName, namesCol, 'FLOAT', 7);
        var second = secondName === firstName ? first : make('rename ' + key + '/other', namesCol, type || 'FLOAT', START[type || 'FLOAT']);
        var rec = attempt(function () { second.name = 'rename ' + key + '/' + (secondName || firstName); });
        rec.name = second.name.slice(('rename ' + key + '/').length);
        return rec;
      };
    };
    results.checks.sameNameVariables = {
      created: await runCases([
        ['sameType', secondNamed('x', 'x')],
        ['anotherType', secondNamed('x', 'x', 'STRING')],
        ['anotherCollection', secondNamed('x', 'x', 'FLOAT', otherCol)],
        ['otherCase', secondNamed('x', 'X')],
        ['trailingSpace', secondNamed('x', 'x ')],
        ['leadingSpace', secondNamed('x', ' x')],
        ['spacesAroundSlash', secondNamed('a/x', 'a / x')],
        ['inAGroupOfThatName', secondNamed('x', 'x/y')],
        ['afterTheFirstIsRemoved', function (key) {
          make(key + '/x', namesCol, 'FLOAT', 7).remove();
          var rec = attempt(function () { make(key + '/x', namesCol, 'FLOAT', 7); });
          return rec;
        }]
      ]),
      renamed: await runCases([
        ['toTakenName', renamed('x')],
        ['toTakenNameAnotherType', renamed('x', null, 'STRING')],
        ['toItsOwnName', renamed('x', 'x')],
        ['toOtherCase', renamed('x', 'X')],
        ['toANameInAnotherCollection', function (key) {
          make('rename ' + key + '/x', otherCol, 'FLOAT', 7);
          var v = make('rename ' + key + '/other', namesCol, 'FLOAT', 7);
          var rec = attempt(function () { v.name = 'rename ' + key + '/x'; });
          rec.name = v.name.slice(('rename ' + key + '/').length);
          return rec;
        }],
        ['toARemovedName', function (key) {
          make('rename ' + key + '/x', namesCol, 'FLOAT', 7).remove();
          var v = make('rename ' + key + '/other', namesCol, 'FLOAT', 7);
          var rec = attempt(function () { v.name = 'rename ' + key + '/x'; });
          rec.name = v.name.slice(('rename ' + key + '/').length);
          return rec;
        }]
      ])
    };

    // 4. A second mode with a name that's taken: made with addMode(), then by renaming
    var modeNames = function (c) { return c.modes.map(function (m) { return m.name; }); };
    results.checks.sameNameModes = await runCases([
      ['addMode', function () {
        var c = makeCol('modes, added');
        c.renameMode(c.defaultModeId, 'Light');
        var rec = attempt(function () { c.addMode('Light'); });
        rec.modes = modeNames(c);
        return rec;
      }],
      ['renameMode', function () {
        var c = makeCol('modes, renamed');
        c.renameMode(c.defaultModeId, 'Light');
        var dark = c.addMode('Dark');
        var rec = attempt(function () { c.renameMode(dark, 'Light'); });
        rec.modes = modeNames(c);
        return rec;
      }]
    ]);

    // 5. An alias from each type to each type. The four to their own type are the controls.
    var aliasCol = makeCol('aliases');
    var modeId = aliasCol.defaultModeId;
    var targets = {};
    TYPES.forEach(function (type) { targets[type] = make('target ' + type, aliasCol, type, TARGET[type]); });
    var pairs = [];
    TYPES.forEach(function (from) {
      TYPES.forEach(function (to) {
        pairs.push([from + 'to' + to, function (key) {
          return write(make('pair/' + key, aliasCol, from, START[from]), modeId, aliasTo(targets[to]));
        }]);
      });
    });
    results.checks.aliasPairs = await runCases(pairs);

    // 6. What a variable nobody has set reads after its first write is refused, beside one that was never written to
    var fresh = [['COLOR', 'FLOAT'], ['FLOAT', 'COLOR'], ['STRING', 'FLOAT'], ['BOOLEAN', 'STRING']].map(function (pair) {
      return [pair[0], function (type) {
        var v = make('fresh/' + type, aliasCol, type);
        var untouched = make('untouched/' + type, aliasCol, type);
        var rec = attempt(function () { v.setValueForMode(modeId, aliasTo(targets[pair[1]])); });
        rec.reads = named(v.valuesByMode[modeId]);
        rec.sameAsUntouched = same(v.valuesByMode[modeId], untouched.valuesByMode[modeId]);
        return rec;
      }];
    });
    fresh.push(['secondModeRefused', function () {
      var c = makeCol('two modes');
      var second = c.addMode('Second');
      var v = make('color', c, 'COLOR', START.COLOR);
      var rec = attempt(function () { v.setValueForMode(second, aliasTo(targets.FLOAT)); });
      rec.first = named(v.valuesByMode[c.defaultModeId]);
      rec.second = named(v.valuesByMode[second]);
      return rec;
    }]);
    results.checks.refusedOnNewVariable = await runCases(fresh);

    // 7. Aliases inside a composed colour, { color, opacity }: the first three are the controls
    var blue = { r: 0, g: 0, b: 1, a: 1 };
    var composed = function (color, opacity) {
      return function (key) {
        return write(make('composed/' + key, aliasCol, 'COLOR', START.COLOR), modeId, { color: color, opacity: opacity });
      };
    };
    results.checks.composedParts = await runCases([
      ['opacityToFLOAT', composed(blue, aliasTo(targets.FLOAT))],
      ['colorToCOLOR', composed(aliasTo(targets.COLOR), 60)],
      ['bothAliases', composed(aliasTo(targets.COLOR), aliasTo(targets.FLOAT))],
      ['opacityToCOLOR', composed(blue, aliasTo(targets.COLOR))],
      ['opacityToSTRING', composed(blue, aliasTo(targets.STRING))],
      ['opacityToBOOLEAN', composed(blue, aliasTo(targets.BOOLEAN))],
      ['colorToFLOAT', composed(aliasTo(targets.FLOAT), 60)],
      ['colorToSTRING', composed(aliasTo(targets.STRING), 60)],
      ['colorToBOOLEAN', composed(aliasTo(targets.BOOLEAN), 60)],
      ['noAlias', composed(blue, 60)]
    ]);

    // 8. Aliases to a variable that has been removed, and to an id that was never a variable's
    var again = []; // what check 10 reads a second time
    var readAgain = function (key, v, goneId, goneCol, goneColId) {
      again.push({ key: key, id: v && v.id, modeId: modeId, before: START.FLOAT, goneId: goneId, goneCol: goneCol, goneColId: goneColId });
    };
    results.checks.aliasToMissing = await runCases([
      ['removedBefore', function (key) {
        var gone = make('id/gone ' + key, aliasCol, 'FLOAT', TARGET.FLOAT);
        var id = gone.id;
        gone.remove();
        var v = make('id/' + key, aliasCol, 'FLOAT', START.FLOAT);
        var rec = write(v, modeId, { type: 'VARIABLE_ALIAS', id: id });
        readAgain(key, v, id, aliasCol);
        return rec;
      }],
      ['removedAfter', function (key) {
        var gone = make('id/gone ' + key, aliasCol, 'FLOAT', TARGET.FLOAT);
        var id = gone.id;
        var v = make('id/' + key, aliasCol, 'FLOAT', START.FLOAT);
        link(v, gone);
        gone.remove();
        readAgain(key, v, id, aliasCol);
        return { stored: named(v.valuesByMode[modeId]), resolved: resolve(v) };
      }],
      ['removedWithItsCollection', function (key) {
        var c = makeCol('removed');
        var colId = c.id;
        var id = make('id/gone ' + key, c, 'FLOAT', TARGET.FLOAT).id;
        c.remove();
        cols.splice(cols.indexOf(c), 1);
        var v = make('id/' + key, aliasCol, 'FLOAT', START.FLOAT);
        var rec = write(v, modeId, { type: 'VARIABLE_ALIAS', id: id });
        readAgain(key, v, id, null, colId);
        return rec;
      }],
      ['collectionRemovedAfter', function (key) {
        var c = makeCol('removed after');
        var colId = c.id;
        var gone = make('id/gone ' + key, c, 'FLOAT', TARGET.FLOAT);
        var id = gone.id;
        var v = make('id/' + key, aliasCol, 'FLOAT', START.FLOAT);
        link(v, gone);
        c.remove();
        cols.splice(cols.indexOf(c), 1);
        readAgain(key, v, id, null, colId);
        return { stored: named(v.valuesByMode[modeId]), resolved: resolve(v) };
      }],
      // Nothing points at this one: check 10 looks for it before it gets an alias
      ['removedWithNoAlias', function (key) {
        var gone = make('id/gone ' + key, aliasCol, 'FLOAT', TARGET.FLOAT);
        readAgain(key, null, gone.id, aliasCol);
        return attempt(function () { gone.remove(); });
      }],
      ['madeUpId', function (key) {
        return write(make('id/' + key, aliasCol, 'FLOAT', START.FLOAT), modeId, { type: 'VARIABLE_ALIAS', id: 'VariableID:999999:999999' });
      }],
      ['collectionId', function (key) {
        return write(make('id/' + key, aliasCol, 'FLOAT', START.FLOAT), modeId, { type: 'VARIABLE_ALIAS', id: aliasCol.id });
      }]
    ]);

    // 9. The write that closes a loop of aliases. If Figma accepts one it isn't resolved here, since that might
    // never finish.
    var number = function (key, role, col) { return make('loop/' + key + '/' + role, col || aliasCol, 'FLOAT', START.FLOAT); };
    var close = function (key, v, inMode, value) {
      var before = v.valuesByMode[inMode];
      var rec = store(v, inMode, value);
      again.push({ key: key, id: v.id, modeId: inMode, before: before });
      return rec;
    };
    var itself = function (type) {
      return function (key) {
        var a = make('loop/' + key + '/a', aliasCol, type, START[type]);
        return close(key, a, modeId, aliasTo(a));
      };
    };
    results.checks.aliasLoops = await runCases([
      ['itself', function (key) {
        var a = number(key, 'a');
        return close(key, a, modeId, aliasTo(a));
      }],
      ['itselfNeverSet', function (key) {
        var a = make('loop/' + key + '/a', aliasCol, 'FLOAT');
        var rec = close(key, a, modeId, aliasTo(a));
        rec.reads = named(a.valuesByMode[modeId]);
        return rec;
      }],
      ['itselfCOLOR', itself('COLOR')],
      ['itselfSTRING', itself('STRING')],
      ['itselfBOOLEAN', itself('BOOLEAN')],
      ['twoVariables', function (key) {
        var a = number(key, 'a');
        var b = number(key, 'b');
        link(b, a);
        var rec = close(key, a, modeId, aliasTo(b));
        rec.earlierAlias = named(b.valuesByMode[modeId]);
        return rec;
      }],
      ['threeVariables', function (key) {
        var a = number(key, 'a');
        var b = number(key, 'b');
        var c = number(key, 'c');
        link(b, a);
        link(c, b);
        var rec = close(key, a, modeId, aliasTo(c));
        rec.earlierAliases = [named(b.valuesByMode[modeId]), named(c.valuesByMode[modeId])];
        return rec;
      }],
      ['twoCollections', function (key) {
        var c = makeCol('loop, other collection');
        var a = number(key, 'a');
        var b = number(key, 'b', c);
        link(b, a, c.defaultModeId);
        var rec = close(key, a, modeId, aliasTo(b));
        rec.earlierAlias = named(b.valuesByMode[c.defaultModeId]);
        return rec;
      }],
      // a points to b, and is to become a plain value with b pointing to a: the order of the two writes matters
      ['turnedRound', function (key) {
        var a = number(key, 'a');
        var b = number(key, 'b');
        link(a, b);
        var rec = { aliasFirst: store(b, modeId, aliasTo(a)) };
        rec.thenTheValue = store(a, modeId, TARGET.FLOAT);
        rec.aliasAgain = write(b, modeId, aliasTo(a));
        return rec;
      }],
      ['itselfInAComposedColour', function (key) {
        var a = make('loop/' + key + '/a', aliasCol, 'COLOR', START.COLOR);
        return close(key, a, modeId, { color: aliasTo(a), opacity: 60 });
      }],
      // a points to b in the first mode only, and b to a in the second only, so neither mode has a loop. The control
      // is another variable's alias to a, in that second mode.
      ['inDifferentModes', function (key) {
        var c = makeCol('loop in two modes');
        var second = c.addMode('Second');
        var a = number(key, 'a', c);
        var b = number(key, 'b', c);
        var other = number(key, 'other', c);
        a.setValueForMode(second, 8);
        b.setValueForMode(second, 41);
        link(a, b, c.defaultModeId);
        var control = store(other, second, aliasTo(a));
        var rec = close(key, b, second, aliasTo(a));
        rec.control = control;
        return rec;
      }]
    ]);

    // 10. A second later, looked up again: whether the first reading was too early, whether a removed variable can
    // still be found and aliased, and whether each variable that ignored a loop takes an alias that makes none
    await new Promise(function (done) { setTimeout(done, 1000); });
    var local = await figma.variables.getLocalVariablesAsync();
    results.checks.aSecondLater = await runCases(again.map(function (g) {
      return [g.key, async function (key) {
        var rec = {};
        var v = g.id ? await figma.variables.getVariableByIdAsync(g.id) : null;
        if (v) rec.stored = same(v.valuesByMode[g.modeId], g.before) ? UNCHANGED : named(v.valuesByMode[g.modeId]);
        if (!g.goneId) {
          rec.aliasWithoutALoop = store(v, g.modeId, aliasTo(targets[v.resolvedType]));
          return rec;
        }
        if (v) rec.resolved = resolve(v);
        var gone = await figma.variables.getVariableByIdAsync(g.goneId);
        rec.targetFoundById = !!gone;
        if (gone) {
          try { rec.targetRemote = gone.remote; } catch (e) { rec.targetRemoteError = errMsg(e); }
        }
        rec.targetListed = local.some(function (l) { return l.id === g.goneId; });
        if (g.goneCol) rec.targetInItsCollection = g.goneCol.variableIds.indexOf(g.goneId) !== -1;
        if (g.goneColId) rec.collectionFoundById = !!(await figma.variables.getVariableCollectionByIdAsync(g.goneColId));
        rec.newAlias = write(make('again/' + key, aliasCol, 'FLOAT', START.FLOAT), modeId, { type: 'VARIABLE_ALIAS', id: g.goneId });
        return rec;
      }];
    }));
  } catch (e) { results.fatalError = errMsg(e); } finally {
    if (frame && !frame.removed) {
      try { frame.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    cols.forEach(function (c) {
      if (KEEP) return;
      try { c.remove(); } catch (e) { results.scratchCleanupOk = false; }
    });
  }

  finishProbe(results);
  figma.notify(results.fatalError ? 'Field Notes probe: failed, see the console'
    : 'Field Notes probe: done. Copy the JSON from the console.', { timeout: 15000 });
  return results;
}

var PROBE = 'variable-names-and-alias-types';
// The message for a composed colour with no alias runs to dozens of lines, so noAlias has no
// `error` here. The message is in the results file.
var EXPECTED = {
  sameNameCollections: {
    bothKeepTheName: true,
    idsDiffer: true,
    keysDiffer: true,
    listedWithTheName: 2,
    firstListed: 'made first',
    aliasToFirst: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'primary in the first' },
      resolved: { resolvedType: 'FLOAT', value: 10 }
    },
    aliasToSecond: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'primary in the second' },
      resolved: { resolvedType: 'FLOAT', value: 20 }
    }
  },
  renameCollection: { toTakenName: { threw: false, name: 'taken', nameOfTheFirst: 'taken' } },
  sameNameVariables: {
    created: {
      sameType: { threw: true, error: 'in createVariable: duplicate variable name', name: null, added: 0 },
      anotherType: { threw: true, error: 'in createVariable: duplicate variable name', name: null, added: 0 },
      anotherCollection: { threw: false, name: 'x', added: 1 },
      otherCase: { threw: false, name: 'X', added: 1 },
      trailingSpace: { threw: false, name: 'x ', added: 1 },
      leadingSpace: { threw: false, name: ' x', added: 1 },
      spacesAroundSlash: { threw: false, name: 'a / x', added: 1 },
      inAGroupOfThatName: { threw: false, name: 'x/y', added: 1 },
      afterTheFirstIsRemoved: { threw: false }
    },
    renamed: {
      toTakenName: { threw: true, error: 'in set_name: duplicate variable name', name: 'other' },
      toTakenNameAnotherType: { threw: true, error: 'in set_name: duplicate variable name', name: 'other' },
      toItsOwnName: { threw: false, name: 'x' },
      toOtherCase: { threw: false, name: 'X' },
      toANameInAnotherCollection: { threw: false, name: 'x' },
      toARemovedName: { threw: false, name: 'x' }
    }
  },
  sameNameModes: {
    addMode: { threw: false, modes: ['Light', 'Light'] },
    renameMode: { threw: false, modes: ['Light', 'Light'] }
  },
  aliasPairs: {
    COLORtoCOLOR: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'target COLOR' },
      resolved: { resolvedType: 'COLOR', value: { r: 0.75, g: 0.25, b: 0.5, a: 1 } }
    },
    COLORtoFLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    COLORtoSTRING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    COLORtoBOOLEAN: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    FLOATtoCOLOR: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    FLOATtoFLOAT: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' },
      resolved: { resolvedType: 'FLOAT', value: 40 }
    },
    FLOATtoSTRING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    FLOATtoBOOLEAN: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    STRINGtoCOLOR: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    STRINGtoFLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    STRINGtoSTRING: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'target STRING' },
      resolved: { resolvedType: 'STRING', value: 'target' }
    },
    STRINGtoBOOLEAN: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    BOOLEANtoCOLOR: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    BOOLEANtoFLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    BOOLEANtoSTRING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    BOOLEANtoBOOLEAN: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'target BOOLEAN' },
      resolved: { resolvedType: 'BOOLEAN', value: false }
    }
  },
  refusedOnNewVariable: {
    COLOR: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      reads: { r: 1, g: 1, b: 1, a: 1 },
      sameAsUntouched: true
    },
    FLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      reads: 0,
      sameAsUntouched: true
    },
    STRING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      reads: 'String value',
      sameAsUntouched: true
    },
    BOOLEAN: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      reads: false,
      sameAsUntouched: true
    },
    secondModeRefused: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      first: { r: 0.25, g: 0.5, b: 0.75, a: 1 },
      second: { r: 1, g: 1, b: 1, a: 1 }
    }
  },
  composedParts: {
    opacityToFLOAT: {
      threw: false,
      stored: { color: { r: 0, g: 0, b: 1, a: 1 }, opacity: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' } },
      resolved: { resolvedType: 'COLOR', value: { r: 0, g: 0, b: 1, a: 0.4000000059604645 } }
    },
    colorToCOLOR: {
      threw: false,
      stored: { color: { type: 'VARIABLE_ALIAS', to: 'target COLOR' }, opacity: 60 },
      resolved: { resolvedType: 'COLOR', value: { r: 0.75, g: 0.25, b: 0.5, a: 0.6000000238418579 } }
    },
    bothAliases: {
      threw: false,
      stored: {
        color: { type: 'VARIABLE_ALIAS', to: 'target COLOR' },
        opacity: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' }
      },
      resolved: { resolvedType: 'COLOR', value: { r: 0.75, g: 0.25, b: 0.5, a: 0.4000000059604645 } }
    },
    opacityToCOLOR: {
      threw: true,
      error: 'in setValueForMode: COMPOSE_COLOR\'s second argument must be an opacity value or float variable, got: {"id":"VariableID:<id>","type":"VARIABLE_ALIAS"}',
      stored: '(unchanged)'
    },
    opacityToSTRING: {
      threw: true,
      error: 'in setValueForMode: COMPOSE_COLOR\'s second argument must be an opacity value or float variable, got: {"id":"VariableID:<id>","type":"VARIABLE_ALIAS"}',
      stored: '(unchanged)'
    },
    opacityToBOOLEAN: {
      threw: true,
      error: 'in setValueForMode: COMPOSE_COLOR\'s second argument must be an opacity value or float variable, got: {"id":"VariableID:<id>","type":"VARIABLE_ALIAS"}',
      stored: '(unchanged)'
    },
    colorToFLOAT: {
      threw: true,
      error: 'in setValueForMode: COMPOSE_COLOR\'s first argument must be a color or color variable, got: {"id":"VariableID:<id>","type":"VARIABLE_ALIAS"}',
      stored: '(unchanged)'
    },
    colorToSTRING: {
      threw: true,
      error: 'in setValueForMode: COMPOSE_COLOR\'s first argument must be a color or color variable, got: {"id":"VariableID:<id>","type":"VARIABLE_ALIAS"}',
      stored: '(unchanged)'
    },
    colorToBOOLEAN: {
      threw: true,
      error: 'in setValueForMode: COMPOSE_COLOR\'s first argument must be a color or color variable, got: {"id":"VariableID:<id>","type":"VARIABLE_ALIAS"}',
      stored: '(unchanged)'
    },
    noAlias: { threw: true, stored: '(unchanged)' }
  },
  aliasToMissing: {
    removedBefore: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedBefore' },
      resolved: { resolvedType: 'FLOAT', value: 40 }
    },
    removedAfter: {
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedAfter' },
      resolved: { resolvedType: 'FLOAT', value: 40 }
    },
    removedWithItsCollection: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedWithItsCollection' },
      resolved: { resolvedType: 'FLOAT', value: 40 }
    },
    collectionRemovedAfter: {
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone collectionRemovedAfter' },
      resolved: { resolvedType: 'FLOAT', value: 40 }
    },
    removedWithNoAlias: { threw: false },
    madeUpId: {
      threw: true,
      error: 'in setValueForMode: aliased variable with ID VariableID:<id> does not exist',
      stored: '(unchanged)'
    },
    collectionId: {
      threw: true,
      error: 'in setValueForMode: aliased variable with ID VariableCollectionId:<id> does not exist',
      stored: '(unchanged)'
    }
  },
  aliasLoops: {
    itself: { threw: false, stored: '(unchanged)' },
    itselfNeverSet: { threw: false, stored: '(unchanged)', reads: 0 },
    itselfCOLOR: { threw: false, stored: '(unchanged)' },
    itselfSTRING: { threw: false, stored: '(unchanged)' },
    itselfBOOLEAN: { threw: false, stored: '(unchanged)' },
    twoVariables: {
      threw: false,
      stored: '(unchanged)',
      earlierAlias: { type: 'VARIABLE_ALIAS', to: 'loop/twoVariables/a' }
    },
    threeVariables: {
      threw: false,
      stored: '(unchanged)',
      earlierAliases: [
        { type: 'VARIABLE_ALIAS', to: 'loop/threeVariables/a' },
        { type: 'VARIABLE_ALIAS', to: 'loop/threeVariables/b' }
      ]
    },
    twoCollections: {
      threw: false,
      stored: '(unchanged)',
      earlierAlias: { type: 'VARIABLE_ALIAS', to: 'loop/twoCollections/a' }
    },
    turnedRound: {
      aliasFirst: { threw: false, stored: '(unchanged)' },
      thenTheValue: { threw: false, stored: 40 },
      aliasAgain: {
        threw: false,
        stored: { type: 'VARIABLE_ALIAS', to: 'loop/turnedRound/a' },
        resolved: { resolvedType: 'FLOAT', value: 40 }
      }
    },
    itselfInAComposedColour: { threw: false, stored: '(unchanged)' },
    inDifferentModes: {
      threw: false,
      stored: '(unchanged)',
      control: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'loop/inDifferentModes/a' } }
    }
  },
  aSecondLater: {
    removedBefore: {
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedBefore' },
      resolved: { resolvedType: 'FLOAT', value: 40 },
      targetFoundById: true,
      targetRemote: false,
      targetListed: false,
      targetInItsCollection: false,
      newAlias: {
        threw: false,
        stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedBefore' },
        resolved: { resolvedType: 'FLOAT', value: 40 }
      }
    },
    removedAfter: {
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedAfter' },
      resolved: { resolvedType: 'FLOAT', value: 40 },
      targetFoundById: true,
      targetRemote: false,
      targetListed: false,
      targetInItsCollection: false,
      newAlias: {
        threw: false,
        stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedAfter' },
        resolved: { resolvedType: 'FLOAT', value: 40 }
      }
    },
    removedWithItsCollection: {
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedWithItsCollection' },
      resolved: { resolvedType: 'FLOAT', value: 40 },
      targetFoundById: true,
      targetRemote: false,
      targetListed: false,
      collectionFoundById: true,
      newAlias: {
        threw: false,
        stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedWithItsCollection' },
        resolved: { resolvedType: 'FLOAT', value: 40 }
      }
    },
    collectionRemovedAfter: {
      stored: { type: 'VARIABLE_ALIAS', to: 'id/gone collectionRemovedAfter' },
      resolved: { resolvedType: 'FLOAT', value: 40 },
      targetFoundById: true,
      targetRemote: false,
      targetListed: false,
      collectionFoundById: true,
      newAlias: {
        threw: false,
        stored: { type: 'VARIABLE_ALIAS', to: 'id/gone collectionRemovedAfter' },
        resolved: { resolvedType: 'FLOAT', value: 40 }
      }
    },
    removedWithNoAlias: {
      targetFoundById: true,
      targetRemote: false,
      targetListed: false,
      targetInItsCollection: false,
      newAlias: {
        threw: false,
        stored: { type: 'VARIABLE_ALIAS', to: 'id/gone removedWithNoAlias' },
        resolved: { resolvedType: 'FLOAT', value: 40 }
      }
    },
    itself: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' } }
    },
    itselfNeverSet: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' } }
    },
    itselfCOLOR: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target COLOR' } }
    },
    itselfSTRING: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target STRING' } }
    },
    itselfBOOLEAN: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target BOOLEAN' } }
    },
    twoVariables: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' } }
    },
    threeVariables: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' } }
    },
    twoCollections: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' } }
    },
    itselfInAComposedColour: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target COLOR' } }
    },
    inDifferentModes: {
      stored: '(unchanged)',
      aliasWithoutALoop: { threw: false, stored: { type: 'VARIABLE_ALIAS', to: 'target FLOAT' } }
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
