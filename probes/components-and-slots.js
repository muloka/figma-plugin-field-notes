// Figma Plugin Field Notes — Components, Properties, Slots & Annotations Probe
// Run in a scratch dev plugin, Scripter, or via figma_execute.
// Creates one temporary frame, cleans up in finally, and logs JSON results.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  try {
    root = figma.createFrame();
    root.name = '__field_notes_probe_components__';

    // 1. Suffixed property keys (TEXT/BOOLEAN) vs unsuffixed VARIANT keys + setProperties
    var c1 = figma.createComponent();
    root.appendChild(c1);
    c1.name = 'Size=sm';
    c1.resize(80, 32);
    var c2 = figma.createComponent();
    root.appendChild(c2);
    c2.name = 'Size=lg';
    c2.resize(120, 44);

    var set = figma.combineAsVariants([c1, c2], root);
    set.name = '__fn_button_set__';
    var textKey = set.addComponentProperty('Label', 'TEXT', 'Click');
    var boolKey = set.addComponentProperty('Disabled', 'BOOLEAN', false);
    var defs = set.componentPropertyDefinitions;
    var inst = c1.createInstance();
    root.appendChild(inst);

    var unsuffixedErr = null;
    try {
      inst.setProperties({ Label: 'Updated' });
    } catch (e) {
      unsuffixedErr = e && e.message ? e.message : String(e);
    }
    var suffixedOk = false;
    try {
      var p = {};
      p[textKey] = 'Updated';
      p['Size'] = 'lg';
      inst.setProperties(p);
      suffixedOk = true;
    } catch (e) {
      suffixedOk = String(e);
    }
    results.checks.propertyKeys = {
      definitionKeys: Object.keys(defs),
      returnedTextKey: textKey,
      returnedBoolKey: boolKey,
      unsuffixedTextError: unsuffixedErr,
      suffixedTextAndUnsuffixedVariantOk: suffixedOk
    };

    // 2. componentPropertyDefinitions on variant COMPONENT inside COMPONENT_SET
    try {
      var variantDefs = c1.componentPropertyDefinitions;
      results.checks.variantPropertyDefs = { threw: false, keys: Object.keys(variantDefs) };
    } catch (e) {
      results.checks.variantPropertyDefs = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 3. addComponentProperty with empty string default (VARIANT vs TEXT)
    var emptyDefault = {};
    try {
      set.addComponentProperty('Tone', 'VARIANT', '');
      emptyDefault.variantThrew = false;
    } catch (e) {
      emptyDefault.variantThrew = true;
      emptyDefault.variantError = e && e.message ? e.message : String(e);
    }
    try {
      set.addComponentProperty('EmptyText', 'TEXT', '');
      emptyDefault.textThrew = false;
    } catch (e) {
      emptyDefault.textThrew = true;
      emptyDefault.textError = e && e.message ? e.message : String(e);
    }
    results.checks.emptyDefaults = emptyDefault;

    // 4. combineAsVariants on non-"Prop=Value" names and names containing stray "=" / ","
    var plainA = figma.createComponent();
    root.appendChild(plainA);
    plainA.name = 'Primary';
    var plainB = figma.createComponent();
    root.appendChild(plainB);
    plainB.name = 'Secondary';
    var derivedSet = figma.combineAsVariants([plainA, plainB], root);

    var commaA = figma.createComponent();
    root.appendChild(commaA);
    commaA.name = 'Size=a,b';
    var commaB = figma.createComponent();
    root.appendChild(commaB);
    commaB.name = 'Size=c';
    var commaSet = figma.combineAsVariants([commaA, commaB], root);
    var commaCheck = { childNames: [commaA.name, commaB.name] };
    try {
      commaCheck.derivedAxes = Object.keys(commaSet.componentPropertyDefinitions);
      commaCheck.threw = false;
    } catch (e) {
      commaCheck.threw = true;
      commaCheck.error = e && e.message ? e.message : String(e);
    }

    results.checks.combineAsVariantsParsing = {
      plainDerivedDefs: derivedSet.componentPropertyDefinitions,
      plainChildNames: [plainA.name, plainB.name],
      commaSet: commaCheck
    };

    // 5. Figma Slots (SlotNode)
    var slotInfo = {
      createSlotOnSetType: typeof set.createSlot,
      createSlotOnVariantType: typeof c1.createSlot
    };
    if (typeof c1.createSlot === 'function') {
      var slot = c1.createSlot();
      slot.name = 'Content';
      slot.resize(60, 20);
      var slotInst = c1.createInstance();
      root.appendChild(slotInst);
      var slotDefKey = null;
      var updatedDefs = set.componentPropertyDefinitions;
      for (var k in updatedDefs) {
        if (updatedDefs[k].type === 'SLOT') slotDefKey = k;
      }
      slotInfo.slotPropertyKey = slotDefKey;
      if (slotDefKey) {
        try {
          var sp = {};
          sp[slotDefKey] = 'invalid';
          slotInst.setProperties(sp);
          slotInfo.setPropertiesOnSlotThrew = false;
        } catch (e) {
          slotInfo.setPropertiesOnSlotThrew = true;
          slotInfo.setPropertiesOnSlotError = e && e.message ? e.message : String(e);
        }
      }
      var instSlot = slotInst.findOne(function(n) { return n.type === 'SLOT'; });
      if (instSlot) {
        var chip = figma.createRectangle();
        root.appendChild(chip);
        chip.x = 99;
        chip.y = 77;
        var cloned = chip.clone();
        instSlot.appendChild(cloned);
        slotInfo.clonePosInNoneLayoutSlot = { x: cloned.x, y: cloned.y, slotLayoutMode: instSlot.layoutMode };
      }
    }
    results.checks.slots = slotInfo;

    // 6. Annotations read/write asymmetry + clean round-trip
    var annNode = figma.createFrame();
    root.appendChild(annNode);
    if ('annotations' in annNode) {
      try {
        annNode.annotations = [{ labelMarkdown: '**Bold note**' }];
        var readBack = annNode.annotations;
        var writeBothErr = null;
        try {
          annNode.annotations = readBack;
        } catch (e) {
          writeBothErr = e && e.message ? e.message : String(e);
        }
        var cleanRoundTripOk = false;
        var cleanRoundTripErr = null;
        try {
          var cleaned = readBack.map(function(a) {
            var out = {};
            if (a.labelMarkdown !== undefined) out.labelMarkdown = a.labelMarkdown;
            else if (a.label !== undefined) out.label = a.label;
            if (a.categoryId !== undefined) out.categoryId = a.categoryId;
            if (a.properties !== undefined) out.properties = a.properties;
            return out;
          });
          annNode.annotations = cleaned;
          cleanRoundTripOk = true;
        } catch (e) {
          cleanRoundTripErr = e && e.message ? e.message : String(e);
        }
        results.checks.annotations = {
          supported: true,
          readBackKeys: readBack && readBack[0] ? Object.keys(readBack[0]) : [],
          roundTripBothError: writeBothErr,
          cleanRoundTripOk: cleanRoundTripOk,
          cleanRoundTripError: cleanRoundTripErr
        };
      } catch (e) {
        results.checks.annotations = { supported: true, writeError: e && e.message ? e.message : String(e) };
      }
    } else {
      results.checks.annotations = { supported: false };
    }
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'components-and-slots';
var EXPECTED = {
  propertyKeys: {
    definitionKeys: ['Label#<id>', 'Disabled#<id>', 'Size'],
    returnedTextKey: 'Label#<id>',
    returnedBoolKey: 'Disabled#<id>',
    unsuffixedTextError: "in setProperties: Could not find a component property with name: 'Label'",
    suffixedTextAndUnsuffixedVariantOk: true
  },
  variantPropertyDefs: {
    threw: true,
    error: 'in get_componentPropertyDefinitions: Can only get component property definitions of a component set or non-variant component'
  },
  emptyDefaults: {
    variantThrew: true,
    variantError: 'in addComponentProperty: Component property default value cannot be empty',
    textThrew: false
  },
  combineAsVariantsParsing: {
    plainChildNames: ['Property 1=Primary', 'Property 1=Secondary'],
    commaSet: {
      childNames: ['Property 1=Size=a,b', 'Size=c'],
      threw: true,
      error: 'in get_componentPropertyDefinitions: Component set has existing errors'
    }
  },
  slots: {
    createSlotOnSetType: 'undefined',
    createSlotOnVariantType: 'function',
    slotPropertyKey: 'Content#<id>',
    setPropertiesOnSlotThrew: true,
    setPropertiesOnSlotError: 'in setProperties: Slot component property values cannot be edited',
    clonePosInNoneLayoutSlot: { x: 99, y: 77, slotLayoutMode: 'NONE' }
  },
  annotations: {
    supported: true,
    readBackKeys: ['label', 'labelMarkdown'],
    roundTripBothError: 'in set_annotations: Property "annotations" failed validation: Only one of label or labelMarkdown should be given. at index 0',
    cleanRoundTripOk: true,
    cleanRoundTripError: null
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
