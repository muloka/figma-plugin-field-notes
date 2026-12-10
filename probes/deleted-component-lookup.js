// Figma Plugin Field Notes — Deleted Component Lookup Probe
// What figma.getNodeByIdAsync() and instance.getMainComponentAsync() return for a main component that
// was deleted, with and without instances, by remove() and by hand. Run it in the fresh dev-plugin runner
// (probes/manifest.example.json) in a Design file. It takes two runs and keeps its state in
// figma.clientStorage between them:
//   1. Creates a page named "Field notes deleted-component page" and a frame on the current page, deletes a
//      plain frame and three components with remove(), then selects a component named "Field notes: delete
//      me by hand" and waits up to 60 s for you to press Delete (delete only it, not the instance beside it).
//      No JSON.
//   2. Looks the same ids up again in a fresh run, logs JSON for both runs, and removes the page and frame.

var STATE_KEY = 'fn_probe_deleted_component_state';
var PAGE_NAME = 'Field notes deleted-component page';
var FRAME_NAME = 'Field notes deleted-component probe';
var BY_HAND_NAME = 'Field notes: delete me by hand';

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function errorText(e) { return e && e.message ? e.message : String(e); }

// What a lookup returned: null, or the node's type, removed flag, parent, and the page its parent chain reaches.
function describeNode(node, expectedId) {
  if (node === null) return { found: false };
  if (node === undefined) return { found: 'undefined' };
  var rec = { found: true, idMatches: node.id === expectedId };
  try { rec.type = node.type; } catch (e) { rec.typeError = errorText(e); }
  try { rec.removed = node.removed; } catch (e) { rec.removedError = errorText(e); }
  try { rec.name = node.name; } catch (e) { rec.nameError = errorText(e); }
  try {
    rec.parentType = node.parent ? node.parent.type : null;
    var p = node.parent;
    var hops = 0;
    while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT' && hops < 50) { p = p.parent; hops++; }
    rec.reachesPage = !!p && p.type === 'PAGE';
  } catch (e) {
    rec.parentError = errorText(e);
  }
  return rec;
}

async function lookUp(id) {
  try {
    return describeNode(await figma.getNodeByIdAsync(id), id);
  } catch (e) {
    return { threw: true, error: errorText(e) };
  }
}

async function mainOf(instance, expectedId) {
  if (!instance) return { instanceFound: false };
  try {
    return describeNode(await instance.getMainComponentAsync(), expectedId);
  } catch (e) {
    return { threw: true, error: errorText(e) };
  }
}

function newComponent(parent, name) {
  var c = figma.createComponent();
  parent.appendChild(c);
  c.name = name;
  c.resize(60, 40);
  c.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.3, b: 0.3 } }];
  return c;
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
    // 1. Step 1: delete components with remove() and by hand, and look them up in the same run
    var page = figma.createPage();
    page.name = PAGE_NAME;
    var frame = figma.createFrame();
    frame.name = FRAME_NAME;
    frame.resize(600, 200);
    figma.currentPage.appendChild(frame);
    var sameRun = {};
    var ids = {};

    var plainFrame = figma.createFrame();
    frame.appendChild(plainFrame);
    ids.plainFrame = { component: plainFrame.id };
    plainFrame.remove();
    sameRun.removePlainFrameControl = { lookup: await lookUp(ids.plainFrame.component), objectRemoved: plainFrame.removed };

    var lone = newComponent(frame, 'no instances');
    ids.noInstances = { component: lone.id };
    lone.remove();
    sameRun.removeNoInstances = { lookup: await lookUp(ids.noInstances.component), objectRemoved: lone.removed };

    var withLocal = newComponent(frame, 'instance on this page');
    var localInst = withLocal.createInstance();
    frame.appendChild(localInst);
    ids.instanceSamePage = { component: withLocal.id, instance: localInst.id };
    withLocal.remove();
    sameRun.removeInstanceSamePage = {
      lookup: await lookUp(ids.instanceSamePage.component),
      objectRemoved: withLocal.removed,
      mainComponent: await mainOf(localInst, ids.instanceSamePage.component)
    };

    var withRemote = newComponent(frame, 'instance on another page');
    var remoteInst = withRemote.createInstance();
    page.appendChild(remoteInst);
    ids.instanceOtherPage = { component: withRemote.id, instance: remoteInst.id };
    withRemote.remove();
    sameRun.removeInstanceOtherPage = {
      lookup: await lookUp(ids.instanceOtherPage.component),
      objectRemoved: withRemote.removed,
      mainComponent: await mainOf(remoteInst, ids.instanceOtherPage.component)
    };

    var byHand = newComponent(frame, BY_HAND_NAME);
    var byHandInst = byHand.createInstance();
    frame.appendChild(byHandInst);
    byHandInst.x = 300;
    ids.byHand = { component: byHand.id, instance: byHandInst.id };
    figma.currentPage.selection = [byHand];
    figma.viewport.scrollAndZoomIntoView([byHand, byHandInst]);
    say('press Delete now to delete only the selected component "' + BY_HAND_NAME + '", not the instance beside it (waiting up to 60 s).');
    // A deleted component keeps removed === false (see step 1's remove() cases), so watch for its parent going null.
    var waitStart = Date.now();
    while (byHand.parent !== null && Date.now() - waitStart < 60000) await wait(250);
    var deletedByHand = byHand.parent === null;
    sameRun.deleteByHandInstanceSamePage = {
      deletedByHand: deletedByHand,
      msUntilDeleted: deletedByHand ? Date.now() - waitStart : null,
      objectRemoved: byHand.removed,
      instanceStillInFile: describeNode(await figma.getNodeByIdAsync(ids.byHand.instance), ids.byHand.instance),
      lookup: await lookUp(ids.byHand.component),
      mainComponent: await mainOf(byHandInst, ids.byHand.component)
    };

    await figma.clientStorage.setAsync(STATE_KEY, { pageId: page.id, frameId: frame.id, ids: ids, sameRun: sameRun, step1EndedAt: Date.now() });
    say(deletedByHand ? 'step 1 of 2 done. Run this plugin again.' : 'no delete seen in 60 s; step 1 of 2 done anyway. Run this plugin again.');
    return null;
  }

  // 2. Step 2, a fresh run: the same lookups again, then clean up
  results.meta.step = 2;
  results.meta.secondsSinceStep1 = Math.round((Date.now() - state.step1EndedAt) / 1000);
  var nextRun = {};
  try {
    var names = ['plainFrame', 'noInstances', 'instanceSamePage', 'instanceOtherPage', 'byHand'];
    for (var i = 0; i < names.length; i++) {
      var entry = state.ids[names[i]];
      nextRun[names[i]] = { lookup: await lookUp(entry.component) };
    }
    var probePage = await figma.getNodeByIdAsync(state.pageId);
    if (probePage) await probePage.loadAsync();
    for (var j = 2; j < names.length; j++) {
      var ent = state.ids[names[j]];
      var inst = await figma.getNodeByIdAsync(ent.instance);
      nextRun[names[j]].mainComponent = await mainOf(inst, ent.component);
    }
  } catch (e) {
    results.fatalError = errorText(e);
  }
  results.checks.sameRunLookups = state.sameRun;
  results.checks.nextRunLookups = nextRun;

  try {
    var oldFrame = await figma.getNodeByIdAsync(state.frameId);
    if (oldFrame) oldFrame.remove();
    var oldPage = await figma.getNodeByIdAsync(state.pageId);
    if (oldPage) oldPage.remove();
  } catch (e) {
    results.scratchCleanupOk = false;
  }
  await figma.clientStorage.deleteAsync(STATE_KEY);
  say('step 2 of 2 done. Copy the JSON from the console.');
  finishProbe(results);
  return results;
}

var PROBE = 'deleted-component-lookup';
var EXPECTED = {
  sameRunLookups: {
    removePlainFrameControl: {
      lookup: {
        found: false
      },
      objectRemoved: true
    },
    removeNoInstances: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'no instances',
        parentType: null,
        reachesPage: false
      },
      objectRemoved: false
    },
    removeInstanceSamePage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      },
      objectRemoved: false,
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      }
    },
    removeInstanceOtherPage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      },
      objectRemoved: false,
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      }
    },
    deleteByHandInstanceSamePage: {
      deletedByHand: true,
      objectRemoved: false,
      instanceStillInFile: {
        found: true,
        idMatches: true,
        type: 'INSTANCE',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: 'FRAME',
        reachesPage: true
      },
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: null,
        reachesPage: false
      },
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: null,
        reachesPage: false
      }
    }
  },
  nextRunLookups: {
    plainFrame: {
      lookup: {
        found: false
      }
    },
    noInstances: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'no instances',
        parentType: null,
        reachesPage: false
      }
    },
    instanceSamePage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      },
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      }
    },
    instanceOtherPage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      },
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      }
    },
    byHand: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: null,
        reachesPage: false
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
