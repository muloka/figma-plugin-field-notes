// Figma Plugin Field Notes — Plugin Data Keys After Clearing Probe
// Does getSharedPluginDataKeys() (and getPluginDataKeys()) still list keys cleared with "" earlier in the
// same run, on nodes whose keys were written in an earlier run? Run it in the fresh dev-plugin runner
// (probes/manifest.example.json) in a Design file. It takes three runs and keeps its state in
// figma.clientStorage between them:
//   1. Creates a frame of 300 rectangles on the current page and a page named "Field notes plugin-data page"
//      with 30 more, and writes two shared keys and one private key on each. No JSON.
//   2. In a fresh run, clears the keys on most of them and lists the keys straight away, after a timer,
//      through a fresh lookup, and through a second walk of the frame. Leaves 20 rectangles untouched as a
//      control. No JSON.
//   3. In another fresh run, lists every rectangle's keys, logs JSON for runs 2 and 3, and removes the page
//      and frame.

var STATE_KEY = 'fn_probe_plugin_data_keys_state';
var NS = 'fn_probe_other';
var PAGE_NAME = 'Field notes plugin-data page';
var FRAME_NAME = 'Field notes plugin-data probe';
var CURRENT_PAGE_COUNT = 300;
var OTHER_PAGE_COUNT = 30;
var CONTROL_COUNT = 20;

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function errorText(e) { return e && e.message ? e.message : String(e); }

function writeKeys(node) {
  node.setSharedPluginData(NS, 'k1', 'v1');
  node.setSharedPluginData(NS, 'k2', 'v2');
  node.setPluginData('pk1', 'v1');
}

function clearKeys(node) {
  node.setSharedPluginData(NS, 'k1', '');
  node.setSharedPluginData(NS, 'k2', '');
  node.setPluginData('pk1', '');
}

// How many nodes still list keys, and what the first one lists and reads.
function keyCensus(nodes) {
  var out = { nodes: nodes.length, stillListingShared: 0, stillListingPrivate: 0, stillReadingShared: 0 };
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i].getSharedPluginDataKeys(NS).length) out.stillListingShared++;
    if (nodes[i].getPluginDataKeys().length) out.stillListingPrivate++;
    if (nodes[i].getSharedPluginData(NS, 'k1') !== '') out.stillReadingShared++;
  }
  if (nodes.length) {
    out.firstNode = {
      sharedKeys: nodes[0].getSharedPluginDataKeys(NS),
      privateKeys: nodes[0].getPluginDataKeys(),
      sharedK1: nodes[0].getSharedPluginData(NS, 'k1')
    };
  }
  return out;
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
  if (state) {
    // State left by a run whose nodes were deleted since (a stray hot-reload run, say): start over.
    var leftFrame = await figma.getNodeByIdAsync(state.frameId);
    var leftPage = await figma.getNodeByIdAsync(state.pageId);
    if (!leftFrame || !leftPage) {
      if (leftFrame) leftFrame.remove();
      if (leftPage) leftPage.remove();
      await figma.clientStorage.deleteAsync(STATE_KEY);
      state = null;
      console.log('[field-notes probe] ' + PROBE + ': cleared state from an earlier run whose nodes are gone; starting at step 1.');
    }
  }

  if (!state) {
    // 1. Step 1: write the keys on rectangles on two pages
    var frame = figma.createFrame();
    frame.name = FRAME_NAME;
    frame.resize(600, 300);
    figma.currentPage.appendChild(frame);
    for (var i = 0; i < CURRENT_PAGE_COUNT; i++) {
      var r = figma.createRectangle();
      r.resize(10, 10);
      r.x = (i % 30) * 20;
      r.y = Math.floor(i / 30) * 20;
      frame.appendChild(r);
      writeKeys(r);
    }
    var page = figma.createPage();
    page.name = PAGE_NAME;
    var otherFrame = figma.createFrame();
    otherFrame.name = FRAME_NAME;
    page.appendChild(otherFrame);
    for (var j = 0; j < OTHER_PAGE_COUNT; j++) {
      var r2 = figma.createRectangle();
      r2.resize(10, 10);
      r2.x = j * 20;
      otherFrame.appendChild(r2);
      writeKeys(r2);
    }
    await figma.clientStorage.setAsync(STATE_KEY, { frameId: frame.id, pageId: page.id, otherFrameId: otherFrame.id, step: 1 });
    say('step 1 of 3 done. Close this plugin and run it again.');
    return null;
  }

  if (state.step === 1) {
    // 2. Step 2, a fresh run: clear the keys and list them in the same run
    var step2 = {};
    try {
      var frame2 = await figma.getNodeByIdAsync(state.frameId);
      var rects = frame2.children.slice();
      var control = rects.slice(0, CONTROL_COUNT);
      var byLoop = rects.slice(CONTROL_COUNT, 160);
      var byWalk = rects.slice(160);
      step2.controlBefore = keyCensus(control);
      step2.loopBefore = keyCensus(byLoop);

      for (var a = 0; a < byLoop.length; a++) clearKeys(byLoop[a]);
      step2.loopRightAfter = keyCensus(byLoop);
      await wait(0);
      step2.loopAfterTimer0 = keyCensus(byLoop);
      await wait(1000);
      step2.loopAfterTimer1000 = keyCensus(byLoop);
      var relooked = [];
      for (var b = 0; b < 5; b++) relooked.push(await figma.getNodeByIdAsync(byLoop[b].id));
      step2.loopFreshLookup = keyCensus(relooked);

      // The field report's shape: find the layers with a walk, clear them, then walk again to count
      var walkIds = {};
      byWalk.forEach(function (n) { walkIds[n.id] = true; });
      var walked = frame2.findAll(function (n) { return walkIds[n.id] === true; });
      step2.walkFound = walked.length;
      walked.forEach(clearKeys);
      var stillListing = frame2.findAll(function (n) { return n.getSharedPluginDataKeys(NS).length > 0; });
      step2.walkRecount = { stillListingShared: stillListing.length, includingControl: CONTROL_COUNT };

      var otherPage = await figma.getNodeByIdAsync(state.pageId);
      await otherPage.loadAsync();
      var otherFrame2 = await figma.getNodeByIdAsync(state.otherFrameId);
      var otherRects = otherFrame2.children.slice();
      step2.otherPageBefore = keyCensus(otherRects);
      otherRects.forEach(clearKeys);
      step2.otherPageRightAfter = keyCensus(otherRects);
      step2.controlAfter = keyCensus(control);
    } catch (e) {
      step2.error = errorText(e);
    }
    state.step = 2;
    state.step2 = step2;
    state.step2EndedAt = Date.now();
    await figma.clientStorage.setAsync(STATE_KEY, state);
    say('step 2 of 3 done. Close this plugin and run it again.');
    return null;
  }

  // 3. Step 3, another fresh run: list every rectangle's keys, then clean up
  results.meta.step = 3;
  results.meta.secondsSinceStep2 = Math.round((Date.now() - state.step2EndedAt) / 1000);
  results.checks.sameRunAfterClear = state.step2;
  var step3 = {};
  try {
    var frame3 = await figma.getNodeByIdAsync(state.frameId);
    var all = frame3.children.slice();
    step3.control = keyCensus(all.slice(0, CONTROL_COUNT));
    step3.cleared = keyCensus(all.slice(CONTROL_COUNT));
    var page3 = await figma.getNodeByIdAsync(state.pageId);
    await page3.loadAsync();
    var otherFrame3 = await figma.getNodeByIdAsync(state.otherFrameId);
    step3.otherPage = keyCensus(otherFrame3.children.slice());
  } catch (e) {
    step3.error = errorText(e);
  }
  results.checks.nextRunAfterClear = step3;
  try {
    var oldFrame = await figma.getNodeByIdAsync(state.frameId);
    if (oldFrame) oldFrame.remove();
    var oldPage = await figma.getNodeByIdAsync(state.pageId);
    if (oldPage) oldPage.remove();
  } catch (e) {
    results.scratchCleanupOk = false;
  }
  await figma.clientStorage.deleteAsync(STATE_KEY);
  say('step 3 of 3 done. Copy the JSON from the console.');
  finishProbe(results);
  return results;
}

var PROBE = 'plugin-data-keys-after-clear';
var EXPECTED = {
  sameRunAfterClear: {
    controlBefore: {
      nodes: 20,
      stillListingShared: 20,
      stillListingPrivate: 20,
      stillReadingShared: 20,
      firstNode: {
        sharedKeys: ['k1', 'k2'],
        privateKeys: ['pk1'],
        sharedK1: 'v1'
      }
    },
    loopBefore: {
      nodes: 140,
      stillListingShared: 140,
      stillListingPrivate: 140,
      stillReadingShared: 140,
      firstNode: {
        sharedKeys: ['k1', 'k2'],
        privateKeys: ['pk1'],
        sharedK1: 'v1'
      }
    },
    loopRightAfter: {
      nodes: 140,
      stillListingShared: 0,
      stillListingPrivate: 0,
      stillReadingShared: 0,
      firstNode: {
        sharedKeys: [],
        privateKeys: [],
        sharedK1: ''
      }
    },
    loopAfterTimer0: {
      nodes: 140,
      stillListingShared: 0,
      stillListingPrivate: 0,
      stillReadingShared: 0,
      firstNode: {
        sharedKeys: [],
        privateKeys: [],
        sharedK1: ''
      }
    },
    loopAfterTimer1000: {
      nodes: 140,
      stillListingShared: 0,
      stillListingPrivate: 0,
      stillReadingShared: 0,
      firstNode: {
        sharedKeys: [],
        privateKeys: [],
        sharedK1: ''
      }
    },
    loopFreshLookup: {
      nodes: 5,
      stillListingShared: 0,
      stillListingPrivate: 0,
      stillReadingShared: 0,
      firstNode: {
        sharedKeys: [],
        privateKeys: [],
        sharedK1: ''
      }
    },
    walkFound: 140,
    walkRecount: {
      stillListingShared: 20,
      includingControl: 20
    },
    otherPageBefore: {
      nodes: 30,
      stillListingShared: 30,
      stillListingPrivate: 30,
      stillReadingShared: 30,
      firstNode: {
        sharedKeys: ['k1', 'k2'],
        privateKeys: ['pk1'],
        sharedK1: 'v1'
      }
    },
    otherPageRightAfter: {
      nodes: 30,
      stillListingShared: 0,
      stillListingPrivate: 0,
      stillReadingShared: 0,
      firstNode: {
        sharedKeys: [],
        privateKeys: [],
        sharedK1: ''
      }
    },
    controlAfter: {
      nodes: 20,
      stillListingShared: 20,
      stillListingPrivate: 20,
      stillReadingShared: 20,
      firstNode: {
        sharedKeys: ['k1', 'k2'],
        privateKeys: ['pk1'],
        sharedK1: 'v1'
      }
    }
  },
  nextRunAfterClear: {
    control: {
      nodes: 20,
      stillListingShared: 20,
      stillListingPrivate: 20,
      stillReadingShared: 20,
      firstNode: {
        sharedKeys: ['k1', 'k2'],
        privateKeys: ['pk1'],
        sharedK1: 'v1'
      }
    },
    cleared: {
      nodes: 280,
      stillListingShared: 0,
      stillListingPrivate: 0,
      stillReadingShared: 0,
      firstNode: {
        sharedKeys: [],
        privateKeys: [],
        sharedK1: ''
      }
    },
    otherPage: {
      nodes: 30,
      stillListingShared: 0,
      stillListingPrivate: 0,
      stillReadingShared: 0,
      firstNode: {
        sharedKeys: [],
        privateKeys: [],
        sharedK1: ''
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
