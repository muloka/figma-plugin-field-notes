// Figma Plugin Field Notes — Slot Hand Edits Probe
// Whether a slot edited by hand in Figma, not by a plugin, also makes getInstancesAsync() return copies outside the
// document (see slot-limits.js instancesOffPage for the plugin-edited case), and whether the copies are still
// returned in a later plugin run. Run it in the fresh dev-plugin runner (probes/manifest.example.json) in a Design
// file. It takes two runs and keeps its state in figma.clientStorage between them:
//   1. Makes a component Inner, a component Outer whose slot Body holds an Inner instance, two Outer instances
//      ("Hand edited" and "Untouched") and a rectangle "Hand edit", all at the middle of the viewport. It selects the
//      rectangle and waits up to 90 s for you to drag it into the Body slot of "Hand edited", on the canvas or in the
//      Layers panel. It counts Inner.getInstancesAsync() before and after your edit. No JSON.
//   2. Counts again in a fresh run, then appends a rectangle to the slot of "Untouched" with appendChild() and
//      counts once more, as a control. Logs JSON for both runs and removes the instances and components. The
//      parentless frames that hold the copies can't be removed (see slot-limits.js offPageRemove).

var STATE_KEY = 'fn_probe_slot_hand_edits_state';
var NAME_PREFIX = 'Field notes hand edits: ';
var HAND_RECT = 'Hand edit';
var WAIT_MS = 90000;

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function say(text, ms) {
  figma.notify('Field Notes probe: ' + text, { timeout: ms || 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function errText(e) { return e && e.message ? e.message : String(e); }

function sortedNames(n) {
  return n && !n.removed && 'children' in n ? n.children.map(function (c) { return c.name; }).sort() : null;
}

// getInstancesAsync() results, split by whether each one's parent chain reaches the DOCUMENT
async function tally(comp) {
  var rec = { total: 0, inDocument: 0, outside: 0, outsideNames: [], outsideTops: [] };
  try {
    var list = await comp.getInstancesAsync();
    rec.total = list.length;
    list.forEach(function (n) {
      var top = n;
      var hops = 0;
      while (top.parent && hops < 100) { top = top.parent; hops++; }
      if (top.type === 'DOCUMENT') {
        rec.inDocument++;
      } else {
        rec.outside++;
        rec.outsideNames.push(n.name);
        rec.outsideTops.push(top.type + ' ' + top.name);
      }
    });
    rec.outsideNames.sort();
    rec.outsideTops.sort();
  } catch (e) {
    rec.error = errText(e);
  }
  return rec;
}

function slotOf(inst) {
  return inst.findOne(function (n) { return n.type === 'SLOT' || n.name === 'Body'; });
}

function rect(name, rgb) {
  var r = figma.createRectangle();
  r.name = name;
  r.resize(40, 24);
  r.fills = [{ type: 'SOLID', color: rgb }];
  return r;
}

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
    // 1. Step 1: build, wait for the hand edit, and count before and after it
    var at = figma.viewport.center;
    var inner = figma.createComponent();
    figma.currentPage.appendChild(inner);
    inner.name = NAME_PREFIX + 'Inner';
    inner.resize(40, 40);
    inner.x = at.x - 500;
    inner.y = at.y - 200;
    var outer = figma.createComponent();
    figma.currentPage.appendChild(outer);
    outer.name = NAME_PREFIX + 'Outer';
    outer.resize(200, 120);
    outer.x = at.x - 500;
    outer.y = at.y - 120;
    var body = outer.createSlot();
    body.name = 'Body';
    try { body.resize(160, 80); } catch (e) {} // a bigger drop target, if the slot allows it
    var innerInMain = inner.createInstance();
    innerInMain.name = 'Inner in main';
    body.appendChild(innerInMain);
    var handInst = outer.createInstance();
    figma.currentPage.appendChild(handInst);
    handInst.name = NAME_PREFIX + 'Hand edited';
    handInst.x = at.x - 50;
    handInst.y = at.y - 120;
    var plainInst = outer.createInstance();
    figma.currentPage.appendChild(plainInst);
    plainInst.name = NAME_PREFIX + 'Untouched';
    plainInst.x = at.x + 200;
    plainInst.y = at.y - 120;
    var handRect = rect(HAND_RECT, { r: 0.9, g: 0.2, b: 0.2 });
    figma.currentPage.appendChild(handRect);
    handRect.x = at.x - 50;
    handRect.y = at.y + 40;

    var sameRun = { before: await tally(inner) };
    var handSlot = slotOf(handInst);
    figma.currentPage.selection = [handRect];
    figma.viewport.scrollAndZoomIntoView([outer, handInst, plainInst, handRect]);
    say('drag the red rectangle "Hand edit" into the slot of the middle instance, "Hand edited", on the canvas, within 90 s.', WAIT_MS);
    var deadline = Date.now() + WAIT_MS;
    var moved = null;
    var inMain = function () { return body.children.filter(function (c) { return c.name === HAND_RECT; })[0] || null; };
    while (Date.now() < deadline) {
      try {
        var stray = inMain();
        if (stray) {
          // Dropped into the main component's slot: every instance shows it and no instance is edited, so put it back
          figma.currentPage.appendChild(stray);
          stray.x = at.x - 50;
          stray.y = at.y + 40;
          figma.currentPage.selection = [stray];
          say('that landed in the main component (left). Drag it into the slot of the middle instance instead.', WAIT_MS);
          deadline = Date.now() + WAIT_MS;
          moved = null;
        } else {
          moved = handSlot.children.filter(function (c) { return c.name === HAND_RECT; })[0] || null;
        }
      } catch (e) {
        moved = null;
      }
      if (moved) break;
      await wait(500);
    }
    if (!moved) {
      [handInst, plainInst, outer, inner, handRect].forEach(function (n) { try { if (!n.removed) n.remove(); } catch (e) {} });
      say('no hand edit seen in 90 s. Removed what this run made; run the probe again to retry.');
      return null;
    }
    sameRun.edit = {
      slotChildren: sortedNames(handSlot),
      sameNodeAsSelected: moved === handRect,
      sameId: moved.id === handRect.id,
      mainSlotChildren: sortedNames(body),
      untouchedSlotChildren: sortedNames(slotOf(plainInst))
    };
    sameRun.afterEdit = await tally(inner);
    await wait(250);
    sameRun.afterEdit250ms = await tally(inner);
    await figma.clientStorage.setAsync(STATE_KEY, {
      ids: { inner: inner.id, outer: outer.id, handInst: handInst.id, plainInst: plainInst.id },
      sameRun: sameRun
    });
    say('step 1 of 2 done. Stop the runner and run this plugin again.');
    return null;
  }

  // 2. Step 2, a fresh run: count again, make the same kind of edit with appendChild() as a control, and clean up
  results.meta.step = 2;
  var ids = state.ids || {};
  var handEdit = { sameRun: state.sameRun };
  var pluginEditControl = {};
  var innerNode = await figma.getNodeByIdAsync(ids.inner);
  var handNode = await figma.getNodeByIdAsync(ids.handInst);
  var plainNode = await figma.getNodeByIdAsync(ids.plainInst);
  var outerNode = await figma.getNodeByIdAsync(ids.outer);
  if (innerNode && handNode && plainNode) {
    handEdit.nextRun = await tally(innerNode);
    handEdit.slotChildrenNextRun = sortedNames(slotOf(handNode));
    handEdit.mainSlotChildrenNextRun = outerNode ? sortedNames(slotOf(outerNode)) : null;
    pluginEditControl.slotChildrenBefore = sortedNames(slotOf(plainNode));
    try {
      slotOf(plainNode).appendChild(rect('Plugin edit', { r: 0.2, g: 0.4, b: 0.9 }));
      pluginEditControl.append = 'ok';
    } catch (e) {
      pluginEditControl.appendError = errText(e);
    }
    pluginEditControl.slotChildren = sortedNames(slotOf(plainNode));
    pluginEditControl.afterEdit = await tally(innerNode);
  } else {
    handEdit.missing = { inner: !innerNode, handInst: !handNode, plainInst: !plainNode };
  }
  results.checks.handEdit = handEdit;
  results.checks.pluginEditControl = pluginEditControl;

  // Instances first, then the components
  [handNode, plainNode, outerNode, innerNode].forEach(function (n) {
    try {
      if (n && !n.removed) n.remove();
    } catch (e) {
      results.scratchCleanupOk = false;
    }
  });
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
var PROBE = 'slot-hand-edits';
var EXPECTED = {
  handEdit: {
    sameRun: {
      before: {
        total: 3,
        inDocument: 3,
        outside: 0,
        outsideNames: [],
        outsideTops: []
      },
      edit: {
        slotChildren: ['Hand edit', 'Inner in main'],
        sameNodeAsSelected: true,
        sameId: true,
        mainSlotChildren: ['Inner in main'],
        untouchedSlotChildren: ['Inner in main']
      },
      afterEdit: {
        total: 4,
        inDocument: 3,
        outside: 1,
        outsideNames: ['Inner in main'],
        outsideTops: ['FRAME Body']
      },
      afterEdit250ms: {
        total: 4,
        inDocument: 3,
        outside: 1,
        outsideNames: ['Inner in main'],
        outsideTops: ['FRAME Body']
      }
    },
    nextRun: {
      total: 4,
      inDocument: 3,
      outside: 1,
      outsideNames: ['Inner in main'],
      outsideTops: ['FRAME Body']
    },
    slotChildrenNextRun: ['Hand edit', 'Inner in main'],
    mainSlotChildrenNextRun: ['Inner in main']
  },
  pluginEditControl: {
    slotChildrenBefore: ['Inner in main'],
    append: 'ok',
    slotChildren: ['Inner in main', 'Plugin edit'],
    afterEdit: {
      total: 5,
      inDocument: 3,
      outside: 2,
      outsideNames: ['Inner in main', 'Inner in main'],
      outsideTops: ['FRAME Body', 'FRAME Body']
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
