// Figma Plugin Field Notes — Easing & Timing Variables Probe
// Can a plugin create EASING and TIMING variables, and write to ones that already exist? The typings
// (@figma/plugin-typings 1.143.0) list both in VariableResolvedDataType and MotionEasing in VariableValue.
// Safe to run in a scratch dev plugin (probes/manifest.example.json), Scripter, or MCP figma_execute, in a scratch
// Design file. The last check adds modes to a collection, which needs a paid plan.
//
// Before the run, by hand in the Variables panel, make a collection named exactly "by hand" with two variables:
//   - an easing variable set to the "Ease out" preset;
//   - a timing variable set to 300 ms.
// Their own names don't matter. The probe sets a new value on both and puts the old one back; it changes nothing
// else about them. Without the collection it still runs, but handMadeReads and existingWrites report drift.
//
// Every other case is on a new variable of its own. If Figma refuses to create one, the values are tried on the
// hand-made variable instead, and the check's `source` says so. Each case starts from a known value, and is a
// `caseError` if that value can't be set, so "(unchanged)" means the case's own write did nothing. The probe's own
// collections are removed in `finally`; set KEEP to true to leave them there and look at them in the Variables panel.

var KEEP = false;
var NAME = '__fn_easing_timing__';
var MODES_NAME = NAME + 'modes';
var BY_HAND = 'by hand';
var UNCHANGED = '(unchanged)';
var MOTION_TYPES = ['EASING', 'TIMING'];
// What each case starts from: exact in 32 bits, and not a value any case writes
var START = {
  EASING: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.125, y1: 0.25, x2: 0.5, y2: 0.75 } },
  TIMING: 0.5
};

function errMsg(e) { return e && e.message ? e.message : String(e); }

// JSON turns NaN and Infinity into null and drops undefined, so name them
function plain(value) {
  if (value === undefined) return '(undefined)';
  if (typeof value === 'number' && !isFinite(value)) return '(' + String(value) + ')';
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(plain);
  var out = {};
  for (var k in value) out[k] = plain(value[k]);
  return out;
}

function same(a, b) { return JSON.stringify(plain(a)) === JSON.stringify(plain(b)); }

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

  var col = null;
  var modesCol = null;
  var frame = null;
  var hand = { EASING: null, TIMING: null };
  var handModeId = null;
  var handBefore = {};
  var creatable = {};

  // A variable to try a case on, set to its type's START value: a new one, or the hand-made one
  function target(type, label) {
    var variable = creatable[type] ? figma.variables.createVariable(label, col, type) : hand[type];
    if (!variable) throw new Error('no ' + type + ' variable to test on');
    var modeId = creatable[type] ? col.defaultModeId : handModeId;
    variable.setValueForMode(modeId, START[type]);
    var start = plain(variable.valuesByMode[modeId]);
    if (!same(start, START[type])) throw new Error('the starting value was not stored');
    return { variable: variable, modeId: modeId, start: start };
  }

  function sourceOf(type) { return creatable[type] ? 'created' : hand[type] ? 'hand-made' : null; }

  function write(t, value) {
    var rec = { threw: false };
    try {
      t.variable.setValueForMode(t.modeId, value);
    } catch (e) {
      rec.threw = true;
      rec.error = errMsg(e);
    }
    var now = plain(t.variable.valuesByMode[t.modeId]);
    rec.stored = same(now, t.start) ? UNCHANGED : now;
    return rec;
  }

  // Each case in its own try, so one that fails costs only itself
  function tryCases(type, prefix, cases) {
    var out = { source: sourceOf(type) };
    if (!out.source) return out;
    cases.forEach(function (c) {
      try { out[c[0]] = write(target(type, prefix + '/' + c[0]), c[1]); } catch (e) { out[c[0]] = { caseError: errMsg(e) }; }
    });
    return out;
  }

  try {
    var collections = await figma.variables.getLocalVariableCollectionsAsync();
    collections.forEach(function (c) { if (c.name === NAME || c.name === MODES_NAME) c.remove(); }); // left by a run that crashed or had KEEP on
    col = figma.variables.createVariableCollection(NAME);
    frame = figma.createFrame();
    frame.name = NAME;

    // 1. createVariable() for each type, with FLOAT as the control and a made-up type for the message it gives. That
    // message lists UNIT_NUMBER, which the typings don't have.
    var created = {};
    var createTypes = ['FLOAT', 'EASING', 'TIMING', 'UNIT_NUMBER', 'NOT_A_TYPE'];
    for (var ci = 0; ci < createTypes.length; ci++) {
      var cType = createTypes[ci];
      try {
        var cVar = figma.variables.createVariable('created/' + cType, col, cType);
        creatable[cType] = true;
        created[cType] = {
          threw: false,
          resolvedType: cVar.resolvedType,
          scopes: cVar.scopes,
          firstValue: plain(cVar.valuesByMode[col.defaultModeId])
        };
      } catch (e) {
        created[cType] = { threw: true, error: errMsg(e) };
        continue;
      }
      try {
        var listed = await figma.variables.getLocalVariablesAsync(cType);
        created[cType].listedByType = listed.some(function (v) { return v.id === cVar.id; });
      } catch (e) {
        created[cType].listError = errMsg(e);
      }
    }
    results.checks.createdByType = created;

    // 2. What the two variables made by hand in the Variables panel read as
    var reads = { collectionFound: false };
    var handCol = collections.filter(function (c) { return !c.removed && c.name === BY_HAND; })[0];
    if (handCol) {
      reads.collectionFound = true;
      handModeId = handCol.defaultModeId;
      for (var hi = 0; hi < handCol.variableIds.length; hi++) {
        var hVar = await figma.variables.getVariableByIdAsync(handCol.variableIds[hi]);
        if (hVar && MOTION_TYPES.indexOf(hVar.resolvedType) !== -1 && !hand[hVar.resolvedType]) hand[hVar.resolvedType] = hVar;
      }
    }
    MOTION_TYPES.forEach(function (type) {
      if (!hand[type]) { reads[type] = { found: false }; return; }
      handBefore[type] = hand[type].valuesByMode[handModeId];
      reads[type] = { found: true, value: plain(handBefore[type]), scopes: hand[type].scopes };
    });
    results.checks.handMadeReads = reads;

    // 3. setValueForMode() on the hand-made variables: what it was, a new value, then what it was again
    var existing = {};
    MOTION_TYPES.forEach(function (type) {
      if (!hand[type]) { existing[type] = { found: false }; return; }
      var t = { variable: hand[type], modeId: handModeId, start: plain(handBefore[type]) };
      existing[type] = { found: true, sameValue: write(t, handBefore[type]), newValue: write(t, START[type]) };
      t.start = plain(t.variable.valuesByMode[t.modeId]);
      existing[type].putBack = write(t, handBefore[type]);
    });
    results.checks.existingWrites = existing;

    // 4. Each MotionEasing type on its own, with no curve or spring beside it
    results.checks.easingTypes = tryCases('EASING', 'type', [
      'LINEAR', 'EASE_IN', 'EASE_OUT', 'EASE_IN_AND_OUT', 'EASE_IN_BACK', 'EASE_OUT_BACK', 'EASE_IN_AND_OUT_BACK',
      'CUSTOM_CUBIC_BEZIER', 'GENTLE', 'QUICK', 'BOUNCY', 'SLOW', 'CUSTOM_SPRING', 'HOLD', 'NOT_A_TYPE'
    ].map(function (type) { return [type, { type: type }]; }));
    // The self-check ignores fields it doesn't expect, so list HOLD's: it's the one type with neither curve nor spring
    var hold = results.checks.easingTypes.HOLD;
    if (hold && hold.stored && hold.stored !== UNCHANGED) hold.fields = Object.keys(hold.stored);

    // 5. EASING values with a curve or a spring, and values that aren't a MotionEasing
    var curve = function (x1, y1, x2, y2) { return { x1: x1, y1: y1, x2: x2, y2: y2 }; };
    results.checks.easingShapes = tryCases('EASING', 'shape', [
      ['customCurve', { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: curve(0.1, 0.2, 0.3, 0.4) }],
      ['curveYOutside0To1', { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: curve(0.25, -0.5, 0.75, 1.5) }],
      ['curveXAbove1', { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: curve(1.5, 0, 0.5, 1) }],
      ['curveX1Below0X2Above1', { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: curve(-0.5, 0, 1.5, 1) }],
      ['curveMissingY2', { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.25, y1: 0, x2: 0.5 } }],
      ['presetWithItsCurve', { type: 'EASE_OUT', easingFunctionCubicBezier: curve(0, 0, 0.58, 1) }],
      ['presetWithAnotherCurve', { type: 'EASE_OUT', easingFunctionCubicBezier: curve(0.25, 0, 0.75, 1) }],
      ['presetWithBrokenCurve', { type: 'EASE_OUT', easingFunctionCubicBezier: { x1: 0.25 } }],
      // Not 0.25: that's what CUSTOM_SPRING gets with no spring
      ['springWithBounce', { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: 0.6 } }],
      ['springBounceBelow0', { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: -0.25 } }],
      ['springBounceAbove1', { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: 1.5 } }],
      ['springFromPrototype', { type: 'CUSTOM_SPRING', easingFunctionSpring: { mass: 1, stiffness: 100, damping: 15, initialVelocity: 0 } }],
      ['namedSpringWithBounce', { type: 'BOUNCY', easingFunctionSpring: { bounce: 0.25 } }],
      ['typeName', 'EASE_OUT'],
      ['curveArray', [0, 0, 0.58, 1]],
      ['number', 0.25]
    ]);

    // 6. TIMING values: the unit is seconds if 300 ms reads 0.3 in handMadeReads
    results.checks.timingValues = tryCases('TIMING', 'timing', [
      ['fraction', 0.3],
      ['zero', 0],
      ['negative', -1],
      ['threeHundred', 300],
      ['oneMillion', 1000000],
      ['notANumber', NaN],
      ['infinity', Infinity],
      ['numberString', '0.3'],
      ['unitString', '300ms'],
      ['valueAndUnit', { value: 300, unit: 'ms' }],
      ['boolean', true]
    ]);

    // 7. Aliases to and from both types, and what the ones that are accepted resolve to
    var aliases = {};
    [['EASING', 'EASING'], ['TIMING', 'TIMING'], ['TIMING', 'FLOAT'], ['FLOAT', 'TIMING'], ['EASING', 'TIMING'], ['EASING', 'FLOAT'], ['TIMING', 'EASING'], ['FLOAT', 'EASING']].forEach(function (pair) {
      var key = pair[0] + 'to' + pair[1];
      try {
        var pick = function (type, role) {
          if (type !== 'FLOAT') return target(type, 'alias/' + key + '/' + role);
          return { variable: figma.variables.createVariable('alias/' + key + '/' + role, col, 'FLOAT'), modeId: col.defaultModeId };
        };
        var to = pick(pair[1], 'to');
        var from = pick(pair[0], 'from');
        if (to.variable.id === from.variable.id) { aliases[key] = { notRun: 'only one ' + pair[0] + ' variable' }; return; }
        from.start = plain(from.variable.valuesByMode[from.modeId]);
        aliases[key] = write(from, figma.variables.createVariableAlias(to.variable));
        if (aliases[key].stored && aliases[key].stored.type === 'VARIABLE_ALIAS') {
          aliases[key].stored = { type: 'VARIABLE_ALIAS', isTarget: aliases[key].stored.id === to.variable.id };
          try {
            var resolved = from.variable.resolveForConsumer(frame);
            aliases[key].resolved = { resolvedType: resolved.resolvedType, value: plain(resolved.value) };
          } catch (e) {
            aliases[key].resolveError = errMsg(e);
          }
        }
      } catch (e) {
        aliases[key] = { caseError: errMsg(e) };
      }
    });
    results.checks.motionAliases = aliases;

    // 8. The rest of a variable the plugin made: name, description, code syntax, scopes, and remove()
    var rest = {};
    MOTION_TYPES.forEach(function (type) {
      if (!creatable[type]) { rest[type] = { notRun: 'Figma refused to create one, and the hand-made one is left alone' }; return; }
      rest[type] = {};
      var v = figma.variables.createVariable('rest/' + type, col, type);
      var id = v.id;
      [
        ['rename', function () { v.name = 'rest/renamed ' + type; }, function () { return v.name; }],
        ['describe', function () { v.description = 'by the probe'; }, function () { return v.description; }],
        ['codeSyntax', function () { v.setVariableCodeSyntax('WEB', 'var(--probe)'); }, function () { return v.codeSyntax.WEB; }],
        ['scopesEmpty', function () { v.scopes = []; }, function () { return v.scopes; }],
        ['scopesGap', function () { v.scopes = ['GAP']; }, function () { return v.scopes; }],
        ['scopesAll', function () { v.scopes = ['ALL_SCOPES']; }, function () { return v.scopes; }],
        ['remove', function () { v.remove(); }, function () { return col.variableIds.indexOf(id) === -1 ? 'gone' : 'still in the collection'; }]
      ].forEach(function (c) {
        var rec = { threw: false };
        try { c[1](); } catch (e) { rec.threw = true; rec.error = errMsg(e); }
        try { rec.reads = plain(c[2]()); } catch (e) { rec.readError = errMsg(e); }
        rest[type][c[0]] = rec;
      });
    });
    results.checks.otherWrites = rest;

    // 9. More modes: what one nobody set reads, and what a mode added after it was set gets
    var modes = {};
    try {
      modesCol = figma.variables.createVariableCollection(MODES_NAME);
      var modeVars = {};
      MOTION_TYPES.forEach(function (type) { if (creatable[type]) modeVars[type] = figma.variables.createVariable(type, modesCol, type); });
      var second = modesCol.addMode('Second');
      for (var mt in modeVars) {
        modes[mt] = { secondUnset: plain(modeVars[mt].valuesByMode[second]) };
        modeVars[mt].setValueForMode(second, START[mt]);
      }
      var third = modesCol.addMode('Third');
      for (var mu in modeVars) {
        modes[mu].firstStillUnset = plain(modeVars[mu].valuesByMode[modesCol.defaultModeId]);
        modes[mu].third = plain(modeVars[mu].valuesByMode[third]);
        modes[mu].thirdCopiesSecond = same(modeVars[mu].valuesByMode[third], modeVars[mu].valuesByMode[second]);
      }
    } catch (e) {
      modes.error = errMsg(e);
    }
    results.checks.motionModes = modes;
  } catch (e) { results.fatalError = errMsg(e); } finally {
    // Put the hand-made values back, then read them to be sure
    MOTION_TYPES.forEach(function (type) {
      if (!hand[type] || !Object.prototype.hasOwnProperty.call(handBefore, type)) return;
      try {
        if (!same(hand[type].valuesByMode[handModeId], handBefore[type])) hand[type].setValueForMode(handModeId, handBefore[type]);
        if (!same(hand[type].valuesByMode[handModeId], handBefore[type])) throw new Error('the ' + type + ' variable made by hand has another value than before');
      } catch (e) {
        results.scratchCleanupOk = false;
        results.putBackError = errMsg(e);
      }
    });
    if (frame && !frame.removed) {
      try { frame.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    [col, modesCol].forEach(function (c) {
      if (!c || KEEP) return;
      try { c.remove(); } catch (e) { results.scratchCleanupOk = false; }
    });
  }

  finishProbe(results);
  figma.notify(results.fatalError ? 'Field Notes probe: failed, see the console'
    : !hand.EASING || !hand.TIMING ? 'Field Notes probe: done, but the "' + BY_HAND + '" collection or one of its variables is missing'
    : 'Field Notes probe: done. Copy the JSON from the console.', { timeout: 15000 });
  return results;
}

var PROBE = 'easing-and-timing-variables';
// Where a value matches none of a variable's shapes, Figma's message runs to dozens of lines. Those cases expect
// only `threw`, and the message is in the results file.
var EXPECTED = {
  createdByType: {
    FLOAT: { threw: false, resolvedType: 'FLOAT', scopes: ['ALL_SCOPES'], firstValue: 0, listedByType: true },
    EASING: {
      threw: false,
      resolvedType: 'EASING',
      scopes: ['ALL_SCOPES'],
      firstValue: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.5, y1: 0, x2: 0.5, y2: 1 } },
      listedByType: true
    },
    TIMING: { threw: false, resolvedType: 'TIMING', scopes: ['ALL_SCOPES'], firstValue: 0, listedByType: true },
    UNIT_NUMBER: { threw: true, error: 'in createVariable: UNIT_NUMBER variable creation is not currently available' },
    NOT_A_TYPE: {
      threw: true,
      error: 'in createVariable: Property "resolvedType" failed validation: Invalid option: expected one of "BOOLEAN"|"COLOR"|"FLOAT"|"STRING"|"EASING"|"TIMING"|"UNIT_NUMBER"'
    }
  },
  handMadeReads: {
    collectionFound: true,
    EASING: {
      found: true,
      value: { type: 'EASE_OUT', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 } },
      scopes: ['ALL_SCOPES']
    },
    TIMING: { found: true, value: 0.30000001192092896, scopes: ['ALL_SCOPES'] }
  },
  existingWrites: {
    EASING: {
      found: true,
      sameValue: { threw: false, stored: '(unchanged)' },
      newValue: {
        threw: false,
        stored: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.125, y1: 0.25, x2: 0.5, y2: 0.75 } }
      },
      putBack: { threw: false, stored: { type: 'EASE_OUT', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 } } }
    },
    TIMING: {
      found: true,
      sameValue: { threw: false, stored: '(unchanged)' },
      newValue: { threw: false, stored: 0.5 },
      putBack: { threw: false, stored: 0.30000001192092896 }
    }
  },
  easingTypes: {
    source: 'created',
    LINEAR: { threw: false, stored: { type: 'LINEAR', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 1, y2: 1 } } },
    EASE_IN: { threw: false, stored: { type: 'EASE_IN', easingFunctionCubicBezier: { x1: 0.42, y1: 0, x2: 1, y2: 1 } } },
    EASE_OUT: { threw: false, stored: { type: 'EASE_OUT', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 } } },
    EASE_IN_AND_OUT: {
      threw: false,
      stored: { type: 'EASE_IN_AND_OUT', easingFunctionCubicBezier: { x1: 0.42, y1: 0, x2: 0.58, y2: 1 } }
    },
    EASE_IN_BACK: {
      threw: false,
      stored: { type: 'EASE_IN_BACK', easingFunctionCubicBezier: { x1: 0.3, y1: -0.05, x2: 0.7, y2: -0.5 } }
    },
    EASE_OUT_BACK: {
      threw: false,
      stored: { type: 'EASE_OUT_BACK', easingFunctionCubicBezier: { x1: 0.45, y1: 1.45, x2: 0.8, y2: 1 } }
    },
    EASE_IN_AND_OUT_BACK: {
      threw: false,
      stored: { type: 'EASE_IN_AND_OUT_BACK', easingFunctionCubicBezier: { x1: 0.7, y1: -0.4, x2: 0.4, y2: 1.4 } }
    },
    CUSTOM_CUBIC_BEZIER: {
      threw: false,
      stored: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 } }
    },
    GENTLE: { threw: false, stored: { type: 'GENTLE', easingFunctionSpring: { bounce: 0.25 } } },
    QUICK: { threw: false, stored: { type: 'QUICK', easingFunctionSpring: { bounce: 0.42264973081037427 } } },
    BOUNCY: { threw: false, stored: { type: 'BOUNCY', easingFunctionSpring: { bounce: 0.6938137821521027 } } },
    SLOW: { threw: false, stored: { type: 'SLOW', easingFunctionSpring: { bounce: 0 } } },
    CUSTOM_SPRING: { threw: false, stored: { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: 0.25 } } },
    HOLD: { threw: false, stored: { type: 'HOLD' }, fields: ['type'] },
    NOT_A_TYPE: { threw: true, stored: '(unchanged)' }
  },
  easingShapes: {
    source: 'created',
    customCurve: {
      threw: false,
      stored: {
        type: 'CUSTOM_CUBIC_BEZIER',
        easingFunctionCubicBezier: { x1: 0.10000000149011612, y1: 0.20000000298023224, x2: 0.30000001192092896, y2: 0.4000000059604645 }
      }
    },
    curveYOutside0To1: {
      threw: false,
      stored: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.25, y1: -0.5, x2: 0.75, y2: 1.5 } }
    },
    curveXAbove1: {
      threw: false,
      stored: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 1.5, y1: 0, x2: 0.5, y2: 1 } }
    },
    curveX1Below0X2Above1: {
      threw: false,
      stored: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: -0.5, y1: 0, x2: 1.5, y2: 1 } }
    },
    curveMissingY2: { threw: true, stored: '(unchanged)' },
    presetWithItsCurve: { threw: false, stored: { type: 'EASE_OUT', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 } } },
    presetWithAnotherCurve: { threw: false, stored: { type: 'EASE_OUT', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 0.58, y2: 1 } } },
    presetWithBrokenCurve: { threw: true, stored: '(unchanged)' },
    springWithBounce: { threw: false, stored: { type: 'CUSTOM_SPRING', easingFunctionSpring: { bounce: 0.6 } } },
    springBounceBelow0: {
      threw: true,
      error: 'in setValueForMode: Property "newValue" failed validation: Too small: expected number to be >=0 at .easingFunctionSpring.bounce',
      stored: '(unchanged)'
    },
    springBounceAbove1: {
      threw: true,
      error: 'in setValueForMode: Property "newValue" failed validation: Too big: expected number to be <=1 at .easingFunctionSpring.bounce',
      stored: '(unchanged)'
    },
    springFromPrototype: { threw: true, stored: '(unchanged)' },
    namedSpringWithBounce: { threw: false, stored: { type: 'BOUNCY', easingFunctionSpring: { bounce: 0.6938137821521027 } } },
    typeName: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    curveArray: { threw: true, stored: '(unchanged)' },
    number: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    }
  },
  timingValues: {
    source: 'created',
    fraction: { threw: false, stored: 0.30000001192092896 },
    zero: { threw: false, stored: 0 },
    negative: { threw: false, stored: -1 },
    threeHundred: { threw: false, stored: 300 },
    oneMillion: { threw: false, stored: 1000000 },
    notANumber: { threw: true, stored: '(unchanged)' },
    infinity: { threw: true, stored: '(unchanged)' },
    numberString: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    unitString: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    valueAndUnit: { threw: true, stored: '(unchanged)' },
    boolean: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    }
  },
  motionAliases: {
    EASINGtoEASING: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', isTarget: true },
      resolved: {
        resolvedType: 'EASING',
        value: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.125, y1: 0.25, x2: 0.5, y2: 0.75 } }
      }
    },
    TIMINGtoTIMING: {
      threw: false,
      stored: { type: 'VARIABLE_ALIAS', isTarget: true },
      resolved: { resolvedType: 'TIMING', value: 0.5 }
    },
    TIMINGtoFLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    FLOATtoTIMING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    EASINGtoTIMING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    EASINGtoFLOAT: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    TIMINGtoEASING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    },
    FLOATtoEASING: {
      threw: true,
      error: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
      stored: '(unchanged)'
    }
  },
  otherWrites: {
    EASING: {
      rename: { threw: false, reads: 'rest/renamed EASING' },
      describe: { threw: false, reads: 'by the probe' },
      codeSyntax: { threw: false, reads: 'var(--probe)' },
      scopesEmpty: { threw: true, error: 'in set_scopes: Cannot set scopes on this variable type', reads: ['ALL_SCOPES'] },
      scopesGap: { threw: true, error: 'in set_scopes: Cannot set scopes on this variable type', reads: ['ALL_SCOPES'] },
      scopesAll: { threw: true, error: 'in set_scopes: Cannot set scopes on this variable type', reads: ['ALL_SCOPES'] },
      remove: { threw: false, reads: 'gone' }
    },
    TIMING: {
      rename: { threw: false, reads: 'rest/renamed TIMING' },
      describe: { threw: false, reads: 'by the probe' },
      codeSyntax: { threw: false, reads: 'var(--probe)' },
      scopesEmpty: { threw: true, error: 'in set_scopes: Cannot set scopes on this variable type', reads: ['ALL_SCOPES'] },
      scopesGap: { threw: true, error: 'in set_scopes: Cannot set scopes on this variable type', reads: ['ALL_SCOPES'] },
      scopesAll: { threw: true, error: 'in set_scopes: Cannot set scopes on this variable type', reads: ['ALL_SCOPES'] },
      remove: { threw: false, reads: 'gone' }
    }
  },
  motionModes: {
    EASING: {
      secondUnset: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.5, y1: 0, x2: 0.5, y2: 1 } },
      firstStillUnset: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.5, y1: 0, x2: 0.5, y2: 1 } },
      third: { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1: 0.125, y1: 0.25, x2: 0.5, y2: 0.75 } },
      thirdCopiesSecond: true
    },
    TIMING: { secondUnset: 0, firstStillUnset: 0, third: 0.5, thirdCopiesSecond: true }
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
