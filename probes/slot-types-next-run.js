// Figma Plugin Field Notes — Slot Types Next-Run Probe
// What type slot layers read in a main component, in the run that changed them and in a later plugin run that
// holds no node objects from it: a FRAME bound to a SLOT property (addComponentProperty() plus
// componentPropertyReferences), a createSlot() layer whose property was deleted, a createSlot() layer moved into
// another slot, and a bound frame unbound again. See components-and-slots.js sections 13, 14 and 16 for the
// same-run reads. Run it in the fresh dev-plugin runner (probes/manifest.example.json) in a Design file. It takes
// two runs and keeps its state in figma.clientStorage between them:
//   1. Makes four components and their instances at x -6000 on the current page, changes them, and reads them.
//      No JSON.
//   2. Looks the same layers up by id in a fresh run, reads them again, logs JSON for both runs, and removes the
//      nodes.

var STATE_KEY = 'fn_probe_slot_types_state';
var NAME_PREFIX = 'Field notes slot types: ';

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function errText(e) { return e && e.message ? e.message : String(e); }

function namesOf(n) { return n && 'children' in n ? n.children.map(function (c) { return c.name; }) : null; }

function refFieldsOf(n) {
  var refs = n.componentPropertyReferences;
  return refs ? Object.keys(refs).sort() : null;
}

// Whether the layer's slotContentId names a SLOT property of the component
function refIsSlotProperty(comp, layer) {
  var refs = layer.componentPropertyReferences;
  var defs = comp.componentPropertyDefinitions;
  return !!refs && !!refs.slotContentId && !!defs[refs.slotContentId] && defs[refs.slotContentId].type === 'SLOT';
}

// What a layer reads through this node object
function readLayer(layer, comp) {
  if (!layer) return null;
  var rec = {};
  try {
    rec.type = layer.type;
    rec.removed = layer.removed;
    rec.refFields = refFieldsOf(layer);
    if (comp) rec.refIsSlotProperty = refIsSlotProperty(comp, layer);
    rec.typeofResetSlot = typeof layer.resetSlot;
    rec.limitViolations = layer.limitViolations === undefined ? 'undefined' : layer.limitViolations;
    rec.children = namesOf(layer);
  } catch (e) {
    rec.error = errText(e);
  }
  return rec;
}

// Both ways to look for slots under a node, and what the criteria search returns for the target
function slotSearch(n, target) {
  var byCriteria = n.findAllWithCriteria({ types: ['SLOT'] });
  var byTypeTest = n.findAll(function (d) { return d.type === 'SLOT'; });
  var hit = byCriteria.filter(function (d) { return d.id === target.id; })[0];
  return {
    byCriteria: byCriteria.length,
    byTypeTest: byTypeTest.length,
    criteriaReturnsTarget: !!hit,
    criteriaReturnsHeldObject: hit === target,
    typeOfReturnedTarget: hit ? hit.type : null
  };
}

// The type Figma itself reports for the first layer named `name` under `node`, from a REST-style JSON export
async function restTypeOf(node, name) {
  try {
    var json = await node.exportAsync({ format: 'JSON_REST_V1' });
    var found = null;
    var walk = function (n) {
      if (found || !n) return;
      if (n !== json.document && n.name === name) { found = n; return; }
      (n.children || []).forEach(walk);
    };
    walk(json.document);
    return found ? found.type : 'not found';
  } catch (e) {
    return { error: errText(e) };
  }
}

// The type of the layer named `name` in a fresh clone of the component (new node objects); the clone is removed
function cloneTypeOf(comp, name) {
  try {
    var copy = comp.clone();
    var layer = copy.findOne(function (n) { return n.name === name; });
    var rec = layer ? { type: layer.type, typeofResetSlot: typeof layer.resetSlot } : 'not found';
    copy.remove();
    return rec;
  } catch (e) {
    return { error: errText(e) };
  }
}

function newComp(name, y) {
  var c = figma.createComponent();
  figma.currentPage.appendChild(c);
  c.name = NAME_PREFIX + name;
  c.x = -6000;
  c.y = y;
  c.resize(200, 100);
  return c;
}

function newInstance(comp, x) {
  var i = comp.createInstance();
  figma.currentPage.appendChild(i);
  i.x = comp.x + x;
  i.y = comp.y;
  return i;
}

function rect(name) {
  var r = figma.createRectangle();
  r.name = name;
  r.resize(20, 20);
  return r;
}

function bindFrame(comp, frame) {
  var key = comp.addComponentProperty(frame.name, 'SLOT', '');
  frame.componentPropertyReferences = { slotContentId: key };
  return key;
}

// Step 1's cases. Each returns { ids, reads }: ids of comp, layer, inst, instLayer (and more), reads in this run
var CASES = {
  // A frame bound to a SLOT property, with one instance made before binding and one after
  boundFrame: async function () {
    var comp = newComp('bound frame', 0);
    var area = figma.createFrame();
    comp.appendChild(area);
    area.name = 'Area';
    area.resize(120, 60);
    area.appendChild(rect('Inside'));
    var before = newInstance(comp, 300);
    var beforeLayer = before.findChild(function (n) { return n.name === 'Area'; });
    var beforeLayerType = beforeLayer ? beforeLayer.type : null;
    bindFrame(comp, area);
    var after = newInstance(comp, 600);
    var afterLayer = after.findChild(function (n) { return n.name === 'Area'; });
    var beforeLayerAgain = before.findChild(function (n) { return n.name === 'Area'; });
    var lookedUp = await figma.getNodeByIdAsync(area.id);
    return {
      ids: { comp: comp.id, layer: area.id, inst: after.id, instLayer: afterLayer ? afterLayer.id : null, instBefore: before.id },
      reads: {
        mainLayer: readLayer(area, comp),
        search: slotSearch(comp, area),
        lookupIsHeldObject: lookedUp === area,
        restType: await restTypeOf(comp, 'Area'),
        clone: cloneTypeOf(comp, 'Area'),
        instanceLayer: readLayer(afterLayer, null),
        instanceRestType: await restTypeOf(after, 'Area'),
        instanceMadeBeforeBind: {
          layerTypeBeforeBind: beforeLayerType,
          heldLayer: readLayer(beforeLayer, null),
          foundAgain: readLayer(beforeLayerAgain, null),
          foundAgainIsHeldObject: beforeLayerAgain === beforeLayer,
          restType: await restTypeOf(before, 'Area')
        }
      }
    };
  },
  // A createSlot() layer whose property is deleted
  deletedProperty: async function () {
    var comp = newComp('deleted property', 200);
    var slot = comp.createSlot();
    slot.name = 'Gone';
    slot.appendChild(rect('Kept'));
    var key = slot.componentPropertyReferences.slotContentId;
    var inst = newInstance(comp, 300);
    comp.deleteComponentProperty(key);
    var instLayer = inst.findOne(function (n) { return n.name === 'Gone'; });
    var foundAgain = comp.findOne(function (n) { return n.name === 'Gone'; });
    return {
      ids: { comp: comp.id, layer: slot.id, inst: inst.id, instLayer: instLayer ? instLayer.id : null },
      reads: {
        mainLayer: readLayer(slot, comp),
        foundAgainIsHeldObject: foundAgain === slot,
        search: slotSearch(comp, slot),
        restType: await restTypeOf(comp, 'Gone'),
        clone: cloneTypeOf(comp, 'Gone'),
        instanceLayer: readLayer(instLayer, null),
        instanceRestType: await restTypeOf(inst, 'Gone')
      }
    };
  },
  // A createSlot() layer moved into another slot of the same component
  slotInSlot: async function () {
    var comp = newComp('slot in slot', 400);
    var outer = comp.createSlot();
    outer.name = 'Outer';
    var inner = comp.createSlot();
    inner.name = 'Inner';
    outer.appendChild(inner);
    var inst = newInstance(comp, 300);
    var instLayer = inst.findOne(function (n) { return n.name === 'Inner'; });
    return {
      ids: { comp: comp.id, layer: inner.id, inst: inst.id, instLayer: instLayer ? instLayer.id : null },
      reads: {
        mainLayer: readLayer(inner, comp),
        search: slotSearch(comp, inner),
        restType: await restTypeOf(comp, 'Inner'),
        clone: cloneTypeOf(comp, 'Inner'),
        instanceLayer: readLayer(instLayer, null),
        instanceRestType: await restTypeOf(inst, 'Inner')
      }
    };
  },
  // A bound frame unbound again, with an instance whose slot was given a child
  unbound: async function () {
    var comp = newComp('unbound', 600);
    var area = figma.createFrame();
    comp.appendChild(area);
    area.name = 'Area';
    area.resize(120, 60);
    area.appendChild(rect('Inside'));
    bindFrame(comp, area);
    var inst = newInstance(comp, 300);
    var instLayer = inst.findChild(function (n) { return n.name === 'Area'; });
    instLayer.appendChild(rect('Added'));
    var beforeUnbind = { instanceLayer: readLayer(instLayer, null) };
    area.componentPropertyReferences = {};
    var instLayerAgain = inst.findChild(function (n) { return n.name === 'Area'; });
    var newInst = newInstance(comp, 600);
    var newInstLayer = newInst.findChild(function (n) { return n.name === 'Area'; });
    return {
      ids: { comp: comp.id, layer: area.id, inst: inst.id, instLayer: instLayerAgain ? instLayerAgain.id : null, newInst: newInst.id },
      reads: {
        beforeUnbind: beforeUnbind,
        mainLayer: readLayer(area, comp),
        slotPropertyCount: Object.keys(comp.componentPropertyDefinitions).filter(function (k) { return comp.componentPropertyDefinitions[k].type === 'SLOT'; }).length,
        restType: await restTypeOf(comp, 'Area'),
        instanceHeldLayer: readLayer(instLayer, null),
        instanceLayerFoundAgain: readLayer(instLayerAgain, null),
        instanceFoundAgainIsHeldObject: instLayerAgain === instLayer,
        instanceRestType: await restTypeOf(inst, 'Area'),
        newInstanceLayer: readLayer(newInstLayer, null)
      }
    };
  }
};

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null, step: null },
    checks: {},
    scratchCleanupOk: true
  };
  if (figma.editorType !== 'figma') {
    say('run this probe in a Design file.');
    return null;
  }
  var state = await figma.clientStorage.getAsync(STATE_KEY);

  if (!state) {
    // 1. Step 1: make and change the slot layers, read them in the same run, and store the ids
    var ids = {};
    var sameRun = {};
    var names = Object.keys(CASES);
    for (var i = 0; i < names.length; i++) {
      try {
        var out = await CASES[names[i]]();
        ids[names[i]] = out.ids;
        sameRun[names[i]] = out.reads;
      } catch (e) {
        sameRun[names[i]] = { error: errText(e) };
      }
    }
    await figma.clientStorage.setAsync(STATE_KEY, { ids: ids, sameRun: sameRun });
    say('step 1 of 2 done. Run this plugin again.');
    return null;
  }

  // 2. Step 2, a fresh run: look the same layers up by id and read them again, then clean up
  results.meta.step = 2;
  var nextRun = {};
  var caseNames = Object.keys(state.ids || {});
  for (var j = 0; j < caseNames.length; j++) {
    var key = caseNames[j];
    var cid = state.ids[key];
    try {
      var comp = await figma.getNodeByIdAsync(cid.comp);
      var layer = await figma.getNodeByIdAsync(cid.layer);
      var inst = await figma.getNodeByIdAsync(cid.inst);
      var instLayer = cid.instLayer ? await figma.getNodeByIdAsync(cid.instLayer) : null;
      var rec = { found: { comp: !!comp, layer: !!layer, inst: !!inst, instLayer: !!instLayer } };
      if (comp && layer) {
        var layerName = layer.name;
        rec.mainLayer = readLayer(layer, comp);
        rec.search = slotSearch(comp, layer);
        rec.restType = await restTypeOf(comp, layerName);
        rec.instanceLayer = readLayer(instLayer, null);
        if (inst) rec.instanceRestType = await restTypeOf(inst, layerName);
      }
      if (cid.instBefore) {
        var before = await figma.getNodeByIdAsync(cid.instBefore);
        var beforeLayer = before ? before.findChild(function (n) { return n.name === 'Area'; }) : null;
        rec.instanceMadeBeforeBind = { layer: readLayer(beforeLayer, null), restType: before ? await restTypeOf(before, 'Area') : null };
      }
      if (cid.newInst) {
        var newInst = await figma.getNodeByIdAsync(cid.newInst);
        var newLayer = newInst ? newInst.findChild(function (n) { return n.name === 'Area'; }) : null;
        rec.newInstanceLayer = readLayer(newLayer, null);
      }
      nextRun[key] = rec;
    } catch (e) {
      nextRun[key] = { error: errText(e) };
    }
  }
  results.checks.sameRunReads = state.sameRun;
  results.checks.nextRunReads = nextRun;

  // Instances first, then their components, then anything else left with the probe's name
  for (var k = 0; k < caseNames.length; k++) {
    var c = state.ids[caseNames[k]];
    var made = [c.inst, c.instBefore, c.newInst, c.comp];
    for (var m = 0; m < made.length; m++) {
      try {
        var n = made[m] ? await figma.getNodeByIdAsync(made[m]) : null;
        if (n && !n.removed) n.remove();
      } catch (e) {
        results.scratchCleanupOk = false;
      }
    }
  }
  try {
    figma.currentPage.findAll(function (n) { return n.name.indexOf(NAME_PREFIX) === 0; }).forEach(function (n) { if (!n.removed) n.remove(); });
  } catch (e) {
    results.scratchCleanupOk = false;
  }
  await figma.clientStorage.deleteAsync(STATE_KEY);
  say('step 2 of 2 done. Copy the JSON from the console.');
  finishProbe(results);
  return results;
}

var PROBE = 'slot-types-next-run';
var EXPECTED = {
  sameRunReads: {
    boundFrame: {
      mainLayer: {
        type: 'FRAME',
        removed: false,
        refFields: ['slotContentId'],
        refIsSlotProperty: true,
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Inside']
      },
      search: {
        byCriteria: 1,
        byTypeTest: 0,
        criteriaReturnsTarget: true,
        criteriaReturnsHeldObject: true,
        typeOfReturnedTarget: 'FRAME'
      },
      lookupIsHeldObject: true,
      restType: 'SLOT',
      clone: {
        type: 'SLOT',
        typeofResetSlot: 'function'
      },
      instanceLayer: {
        type: 'SLOT',
        removed: false,
        refFields: ['slotContentId'],
        typeofResetSlot: 'function',
        limitViolations: [],
        children: ['Inside']
      },
      instanceRestType: 'SLOT',
      instanceMadeBeforeBind: {
        layerTypeBeforeBind: 'FRAME',
        heldLayer: {
          type: 'FRAME',
          removed: false,
          refFields: ['slotContentId'],
          typeofResetSlot: 'undefined',
          limitViolations: 'undefined',
          children: ['Inside']
        },
        foundAgain: {
          type: 'FRAME',
          removed: false,
          refFields: ['slotContentId'],
          typeofResetSlot: 'undefined',
          limitViolations: 'undefined',
          children: ['Inside']
        },
        foundAgainIsHeldObject: true,
        restType: 'SLOT'
      }
    },
    deletedProperty: {
      mainLayer: {
        type: 'SLOT',
        removed: false,
        refFields: [],
        refIsSlotProperty: false,
        typeofResetSlot: 'function',
        limitViolations: [],
        children: ['Kept']
      },
      foundAgainIsHeldObject: true,
      search: {
        byCriteria: 0,
        byTypeTest: 1,
        criteriaReturnsTarget: false,
        criteriaReturnsHeldObject: false,
        typeOfReturnedTarget: null
      },
      restType: 'FRAME',
      clone: {
        type: 'FRAME',
        typeofResetSlot: 'undefined'
      },
      instanceLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Kept']
      },
      instanceRestType: 'FRAME'
    },
    slotInSlot: {
      mainLayer: {
        type: 'SLOT',
        removed: false,
        refFields: [],
        refIsSlotProperty: false,
        typeofResetSlot: 'function',
        limitViolations: [],
        children: []
      },
      search: {
        byCriteria: 1,
        byTypeTest: 2,
        criteriaReturnsTarget: false,
        criteriaReturnsHeldObject: false,
        typeOfReturnedTarget: null
      },
      restType: 'FRAME',
      clone: {
        type: 'FRAME',
        typeofResetSlot: 'undefined'
      },
      instanceLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: []
      },
      instanceRestType: 'FRAME'
    },
    unbound: {
      beforeUnbind: {
        instanceLayer: {
          type: 'SLOT',
          removed: false,
          refFields: ['slotContentId'],
          typeofResetSlot: 'function',
          limitViolations: [],
          children: ['Inside', 'Added']
        }
      },
      mainLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        refIsSlotProperty: false,
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Inside']
      },
      slotPropertyCount: 1,
      restType: 'FRAME',
      instanceHeldLayer: {
        type: 'SLOT',
        removed: false,
        refFields: [],
        typeofResetSlot: 'function',
        limitViolations: [],
        children: ['Inside']
      },
      instanceLayerFoundAgain: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Inside']
      },
      instanceFoundAgainIsHeldObject: false,
      instanceRestType: 'FRAME',
      newInstanceLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Inside']
      }
    }
  },
  nextRunReads: {
    boundFrame: {
      found: {
        comp: true,
        layer: true,
        inst: true,
        instLayer: true
      },
      mainLayer: {
        type: 'SLOT',
        removed: false,
        refFields: ['slotContentId'],
        refIsSlotProperty: true,
        typeofResetSlot: 'function',
        limitViolations: [],
        children: ['Inside']
      },
      search: {
        byCriteria: 1,
        byTypeTest: 1,
        criteriaReturnsTarget: true,
        criteriaReturnsHeldObject: true,
        typeOfReturnedTarget: 'SLOT'
      },
      restType: 'SLOT',
      instanceLayer: {
        type: 'SLOT',
        removed: false,
        refFields: ['slotContentId'],
        typeofResetSlot: 'function',
        limitViolations: [],
        children: ['Inside']
      },
      instanceRestType: 'SLOT',
      instanceMadeBeforeBind: {
        layer: {
          type: 'SLOT',
          removed: false,
          refFields: ['slotContentId'],
          typeofResetSlot: 'function',
          limitViolations: [],
          children: ['Inside']
        },
        restType: 'SLOT'
      }
    },
    deletedProperty: {
      found: {
        comp: true,
        layer: true,
        inst: true,
        instLayer: true
      },
      mainLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        refIsSlotProperty: false,
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Kept']
      },
      search: {
        byCriteria: 0,
        byTypeTest: 0,
        criteriaReturnsTarget: false,
        criteriaReturnsHeldObject: false,
        typeOfReturnedTarget: null
      },
      restType: 'FRAME',
      instanceLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Kept']
      },
      instanceRestType: 'FRAME'
    },
    slotInSlot: {
      found: {
        comp: true,
        layer: true,
        inst: true,
        instLayer: true
      },
      mainLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        refIsSlotProperty: false,
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: []
      },
      search: {
        byCriteria: 1,
        byTypeTest: 1,
        criteriaReturnsTarget: false,
        criteriaReturnsHeldObject: false,
        typeOfReturnedTarget: null
      },
      restType: 'FRAME',
      instanceLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: []
      },
      instanceRestType: 'FRAME'
    },
    unbound: {
      found: {
        comp: true,
        layer: true,
        inst: true,
        instLayer: true
      },
      mainLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        refIsSlotProperty: false,
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Inside']
      },
      search: {
        byCriteria: 0,
        byTypeTest: 0,
        criteriaReturnsTarget: false,
        criteriaReturnsHeldObject: false,
        typeOfReturnedTarget: null
      },
      restType: 'FRAME',
      instanceLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Inside']
      },
      instanceRestType: 'FRAME',
      newInstanceLayer: {
        type: 'FRAME',
        removed: false,
        refFields: [],
        typeofResetSlot: 'undefined',
        limitViolations: 'undefined',
        children: ['Inside']
      }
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
