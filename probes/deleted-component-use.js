// Figma Plugin Field Notes — Deleted Component Use Probe
// What a plugin can still do with a component after remove(), given that it still resolves by id (see
// deleted-component-lookup.js): look up a deleted component set and its variants, create instances of a deleted
// component or variant, append children into a deleted component, and remove those children. Run it once in a
// Design file: in the fresh dev-plugin runner (probes/manifest.example.json), in Scripter, or via figma_execute under
// "documentAccess": "dynamic-page". It makes its nodes on the current page, at x -6000, and removes everything it
// can at the end.

var NAME = 'fn deleted component use';

function errText(e) { return e && e.message ? e.message : String(e); }

function attempt(fn) {
  try {
    var value = fn();
    return { threw: false, value: value };
  } catch (e) {
    return { threw: true, error: errText(e) };
  }
}

// The safe pattern from notes/dynamic-page-and-events.md.
function isInDocument(node) {
  if (!node || node.removed) return false;
  var p = node;
  while (p && p.type !== 'DOCUMENT') p = p.parent;
  return p !== null;
}

// What a node looks like: its type, removed flag, parent's type (or null), whether it's in the document, and, if
// parentId is given, whether its parent is that node.
function describe(node, parentId) {
  if (node === null) return { found: false };
  if (node === undefined) return { found: 'undefined' };
  var rec = { found: true };
  try { rec.type = node.type; } catch (e) { rec.type = 'threw: ' + errText(e); }
  try { rec.nameReadable = typeof node.name === 'string'; } catch (e) { rec.nameReadable = 'threw: ' + errText(e); }
  try { rec.removed = node.removed; } catch (e) { rec.removed = 'threw: ' + errText(e); }
  try { rec.parentType = node.parent === null ? null : node.parent.type; } catch (e) { rec.parentType = 'threw: ' + errText(e); }
  if (parentId) {
    try { rec.parentIsExpected = node.parent !== null && node.parent.id === parentId; } catch (e) { rec.parentIsExpected = 'threw: ' + errText(e); }
  }
  try { rec.inDocument = isInDocument(node); } catch (e) { rec.inDocument = 'threw: ' + errText(e); }
  return rec;
}

function onPage(node) {
  try {
    return figma.currentPage.findAll(function (n) { return n.id === node.id; }).length > 0;
  } catch (e) {
    return 'threw: ' + errText(e);
  }
}

function place(node, x) {
  node.x = -6000 + x;
  node.y = -6000;
}

// Instances, live components and moved children to remove at the end.
var made = [];

// createInstance() on a component (or variant), then what the instance and its main component look like.
async function instanceCase(component, componentId) {
  var rec = {};
  var r = attempt(function () { return component.createInstance(); });
  rec.threw = r.threw;
  if (r.threw) {
    rec.error = r.error;
    return rec;
  }
  var inst = r.value;
  made.push(inst);
  rec.instance = describe(inst);
  rec.instanceOnPage = onPage(inst);
  try {
    var main = await inst.getMainComponentAsync();
    rec.mainComponentIsTheSame = main !== null && main.id === componentId;
    rec.mainComponent = describe(main);
  } catch (e) {
    rec.mainComponentError = errText(e);
  }
  rec.componentAfter = describe(await figma.getNodeByIdAsync(componentId));
  return rec;
}

// 1. A component set deleted with remove(): does it still resolve, and do its variants, in the same run?
async function probeDeletedSet(state) {
  var rec = {};
  try {
    var s = figma.createComponent();
    s.name = 'Size=S';
    s.resize(40, 40);
    var l = figma.createComponent();
    l.name = 'Size=L';
    l.resize(60, 60);
    var set = figma.combineAsVariants([s, l], figma.currentPage);
    set.name = NAME + ' · set';
    place(set, 0);
    state.setId = set.id;
    state.sId = s.id;
    state.lId = l.id;
    set.remove();
    rec.heldSetRemoved = set.removed;
    rec.set = describe(await figma.getNodeByIdAsync(state.setId));
    rec.variantS = describe(await figma.getNodeByIdAsync(state.sId), state.setId);
    rec.variantL = describe(await figma.getNodeByIdAsync(state.lId), state.setId);
    var set2 = await figma.getNodeByIdAsync(state.setId);
    rec.childrenReadable = set2 ? set2.children.map(function (c) { return c.name; }).sort() : null;
  } catch (e) {
    rec.error = errText(e);
  }
  results.checks.deletedComponentSet = rec;
}

// 2. createInstance() on deleted components: a component deleted with remove() and looked up by id; another, used
//    through the object remove() was called on and never looked up first; a variant of the deleted set, found
//    through the set's children and looked up by id; and a live component (the control).
async function probeInstanceOfDeleted(state) {
  var rec = {};
  try {
    var a = figma.createComponent();
    a.name = NAME + ' · A';
    a.resize(40, 40);
    place(a, 200);
    var aId = a.id;
    a.remove();
    rec.deletedByLookup = await instanceCase(await figma.getNodeByIdAsync(aId), aId);
    var b = figma.createComponent();
    b.name = NAME + ' · B';
    b.resize(40, 40);
    place(b, 300);
    var bId = b.id;
    b.remove();
    rec.deletedHeldObject = await instanceCase(b, bId);

    var set = await figma.getNodeByIdAsync(state.setId);
    var large = set ? set.children.filter(function (c) { return c.name === 'Size=L'; })[0] : null;
    rec.variantFromDeletedSet = large ? await instanceCase(large, state.lId) : { error: 'no Size=L child' };
    rec.variantByLookup = await instanceCase(await figma.getNodeByIdAsync(state.sId), state.sId);

    var live = figma.createComponent();
    live.name = NAME + ' · live';
    live.resize(40, 40);
    place(live, 400);
    made.push(live);
    state.live = live;
    rec.liveControl = await instanceCase(live, live.id);
  } catch (e) {
    rec.error = errText(e);
  }
  results.checks.instanceOfDeletedComponent = rec;
}

// 3. appendChild() into a component deleted with remove(), looked up by id: a new rectangle and an instance of the
//    live component; and a rectangle appended into the live component (the control).
async function probeAppendIntoDeleted(state) {
  var rec = {};
  try {
    var p = figma.createComponent();
    p.name = NAME + ' · P';
    p.resize(80, 80);
    place(p, 600);
    var pId = p.id;
    p.remove();
    var target = await figma.getNodeByIdAsync(pId);
    state.pId = pId;

    var rect = figma.createRectangle();
    rect.name = NAME + ' · rect into P';
    var r1 = attempt(function () { return target.appendChild(rect); });
    rec.rectangle = { threw: r1.threw, error: r1.error, child: describe(rect, pId), onPage: onPage(rect) };
    state.rect = rect;

    var inst = state.live.createInstance();
    var r2 = attempt(function () { return target.appendChild(inst); });
    rec.instance = { threw: r2.threw, error: r2.error, child: describe(inst, pId), onPage: onPage(inst) };
    state.inst = inst;

    var ctrl = figma.createRectangle();
    ctrl.name = NAME + ' · rect into live';
    var r3 = attempt(function () { return state.live.appendChild(ctrl); });
    rec.liveControl = { threw: r3.threw, error: r3.error, child: describe(ctrl, state.live.id), onPage: onPage(ctrl) };
    state.ctrl = ctrl;
  } catch (e) {
    rec.error = errText(e);
  }
  results.checks.appendIntoDeletedComponent = rec;
}

// 4. remove() on the children section 3 appended into the deleted component, then on each after moving it to the
//    current page; and remove() on the control rectangle inside the live component.
function probeRemoveOrphans(state) {
  var rec = {};
  ['rect', 'inst'].forEach(function (k) {
    var node = state[k];
    if (!node) return;
    var out = {};
    var first = attempt(function () { return node.remove(); });
    out.removeInPlace = first.threw ? { threw: true, error: first.error } : { threw: false, removed: node.removed };
    if (first.threw) {
      var moved = attempt(function () { return figma.currentPage.appendChild(node); });
      out.moveToPage = moved.threw ? { threw: true, error: moved.error } : { threw: false, onPage: onPage(node) };
      var second = attempt(function () { return node.remove(); });
      out.removeAfterMove = second.threw ? { threw: true, error: second.error } : { threw: false, removed: node.removed };
      if (second.threw) made.push(node);
    }
    rec[k === 'rect' ? 'rectangle' : 'instance'] = out;
  });
  if (state.ctrl) {
    var c = attempt(function () { return state.ctrl.remove(); });
    rec.liveControl = c.threw ? { threw: true, error: c.error } : { threw: false, removed: state.ctrl.removed };
  }
  results.checks.removeOrphanedChild = rec;
}

var results;

async function runProbe() {
  results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };
  if (figma.editorType !== 'figma') {
    console.log('[field-notes probe] ' + PROBE + ': run this probe in a Design file.');
    return null;
  }
  var state = {};
  try {
    await probeDeletedSet(state);
    await probeInstanceOfDeleted(state);
    await probeAppendIntoDeleted(state);
    probeRemoveOrphans(state);
  } catch (e) {
    results.fatalError = errText(e);
  } finally {
    for (var i = made.length - 1; i >= 0; i--) {
      try {
        if (!made[i].removed) {
          if (!isInDocument(made[i])) figma.currentPage.appendChild(made[i]);
          made[i].remove();
        }
      } catch (e) {
        results.scratchCleanupOk = false;
      }
    }
  }
  finishProbe(results);
  return results;
}

var PROBE = 'deleted-component-use';
// Filled from the live run.
var EXPECTED = {
  deletedComponentSet: {
    heldSetRemoved: false,
    set: {
      found: true,
      type: 'COMPONENT_SET',
      nameReadable: true,
      removed: false,
      parentType: null,
      inDocument: false
    },
    variantS: {
      found: true,
      type: 'COMPONENT',
      nameReadable: true,
      removed: false,
      parentType: 'COMPONENT_SET',
      parentIsExpected: true,
      inDocument: false
    },
    variantL: {
      found: true,
      type: 'COMPONENT',
      nameReadable: true,
      removed: false,
      parentType: 'COMPONENT_SET',
      parentIsExpected: true,
      inDocument: false
    },
    childrenReadable: ['Size=L', 'Size=S']
  },
  instanceOfDeletedComponent: {
    deletedByLookup: {
      threw: false,
      instance: {
        found: true,
        type: 'INSTANCE',
        nameReadable: true,
        removed: false,
        parentType: 'PAGE',
        inDocument: true
      },
      instanceOnPage: true,
      mainComponentIsTheSame: true,
      mainComponent: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: null,
        inDocument: false
      },
      componentAfter: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: null,
        inDocument: false
      }
    },
    deletedHeldObject: {
      threw: false,
      instance: {
        found: true,
        type: 'INSTANCE',
        nameReadable: true,
        removed: false,
        parentType: 'PAGE',
        inDocument: true
      },
      instanceOnPage: true,
      mainComponentIsTheSame: true,
      mainComponent: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: null,
        inDocument: false
      },
      componentAfter: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: null,
        inDocument: false
      }
    },
    variantFromDeletedSet: {
      threw: false,
      instance: {
        found: true,
        type: 'INSTANCE',
        nameReadable: true,
        removed: false,
        parentType: 'PAGE',
        inDocument: true
      },
      instanceOnPage: true,
      mainComponentIsTheSame: true,
      mainComponent: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: 'COMPONENT_SET',
        inDocument: false
      },
      componentAfter: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: 'COMPONENT_SET',
        inDocument: false
      }
    },
    variantByLookup: {
      threw: false,
      instance: {
        found: true,
        type: 'INSTANCE',
        nameReadable: true,
        removed: false,
        parentType: 'PAGE',
        inDocument: true
      },
      instanceOnPage: true,
      mainComponentIsTheSame: true,
      mainComponent: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: 'COMPONENT_SET',
        inDocument: false
      },
      componentAfter: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: 'COMPONENT_SET',
        inDocument: false
      }
    },
    liveControl: {
      threw: false,
      instance: {
        found: true,
        type: 'INSTANCE',
        nameReadable: true,
        removed: false,
        parentType: 'PAGE',
        inDocument: true
      },
      instanceOnPage: true,
      mainComponentIsTheSame: true,
      mainComponent: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: 'PAGE',
        inDocument: true
      },
      componentAfter: {
        found: true,
        type: 'COMPONENT',
        nameReadable: true,
        removed: false,
        parentType: 'PAGE',
        inDocument: true
      }
    }
  },
  appendIntoDeletedComponent: {
    rectangle: {
      threw: false,
      child: {
        found: true,
        type: 'RECTANGLE',
        nameReadable: true,
        removed: false,
        parentType: 'COMPONENT',
        parentIsExpected: true,
        inDocument: false
      },
      onPage: false
    },
    instance: {
      threw: false,
      child: {
        found: true,
        type: 'INSTANCE',
        nameReadable: true,
        removed: false,
        parentType: 'COMPONENT',
        parentIsExpected: true,
        inDocument: false
      },
      onPage: false
    },
    liveControl: {
      threw: false,
      child: {
        found: true,
        type: 'RECTANGLE',
        nameReadable: true,
        removed: false,
        parentType: 'COMPONENT',
        parentIsExpected: true,
        inDocument: true
      },
      onPage: true
    }
  },
  removeOrphanedChild: {
    rectangle: {
      removeInPlace: {
        threw: true,
        error: 'in remove: Removing this node is not allowed'
      },
      moveToPage: {
        threw: false,
        onPage: true
      },
      removeAfterMove: {
        threw: false,
        removed: true
      }
    },
    instance: {
      removeInPlace: {
        threw: true,
        error: 'in remove: Removing this node is not allowed'
      },
      moveToPage: {
        threw: false,
        onPage: true
      },
      removeAfterMove: {
        threw: false,
        removed: true
      }
    },
    liveControl: {
      threw: false,
      removed: true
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
