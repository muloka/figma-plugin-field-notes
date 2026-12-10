// Figma Plugin Field Notes — getNodeByIdAsync Timing Probe
// Times figma.getNodeByIdAsync() for ids that exist, never existed, were deleted, are malformed, sit on
// an unloaded page, or belong to another open file. Run in the fresh dev-plugin runner
// (probes/manifest.example.json), in two Design files with different pages. It takes four runs and keeps
// its state in figma.clientStorage between them:
//   1. File A: creates a page named "Field notes probe page" holding one frame. No JSON.
//   2. File B: creates a frame named "Field notes probe marker" and stores its id. No JSON. Keep file B open.
//   3. File A, after closing and reopening its tab: times the lookups with the file in front, then asks you
//      to switch to another tab and times them again there (come back after 2 minutes). Logs JSON.
//   4. File A, after it has sat untouched for 30 minutes or more: times them once more, logs JSON with all
//      three conditions, deletes the probe page, and clears the stored state.
// Delete the marker frame in file B by hand after step 4. Each lookup can take about 10 s when it is slow.

var STATE_KEY = 'fn_probe_node_lookup_state';
var PAGE_NAME = 'Field notes probe page';
var MARKER_NAME = 'Field notes probe marker';
var NEVER_IN_FILE_ID = '98765:4321';

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

// Time one lookup. No limit under 20 s, so a slow lookup can finish on its own (about 10 s).
async function timeLookup(id) {
  var rec = {};
  var start = Date.now();
  var lookup = figma.getNodeByIdAsync(id);
  lookup.catch(function () {});
  try {
    var node = await Promise.race([lookup, wait(20000).then(function () { return 'no-answer'; })]);
    rec.outcome = node === 'no-answer' ? 'no-answer-after-20s' : node === null ? 'null' : 'node';
  } catch (e) {
    rec.outcome = 'threw';
    rec.error = e && e.message ? e.message : String(e);
  }
  rec.ms = Date.now() - start;
  return rec;
}

async function timeAllLookups(state, runStart) {
  var phase = { startedAfterRunStartS: Math.round((Date.now() - runStart) / 1000) };
  var t = Date.now();
  await wait(100);
  phase.timerFor100msTookMs = Date.now() - t; // well above 100 when the tab's timers are throttled
  var existing = figma.createFrame();
  existing.name = 'fn-lookup-existing';
  var deleted = figma.createFrame();
  var deletedId = deleted.id;
  deleted.remove();
  try {
    phase.cases = {
      existingNode: await timeLookup(existing.id),
      neverInFile: await timeLookup(NEVER_IN_FILE_ID),
      neverInFileAgain: await timeLookup(NEVER_IN_FILE_ID),
      deletedThisRun: await timeLookup(deletedId),
      malformedId: await timeLookup('not-an-id'),
      nodeOnProbePage: await timeLookup(state.pageNodeId),
      nodeInOtherFile: await timeLookup(state.otherFileNodeId)
    };
  } finally {
    existing.remove();
  }
  return phase;
}

async function runProbe() {
  var results = { meta: { editorType: figma.editorType || null }, checks: {}, scratchCleanupOk: true };
  var runStart = Date.now();
  var state = (await figma.clientStorage.getAsync(STATE_KEY)) || null;
  var probePage = state ? figma.root.children.filter(function (p) { return p.id === state.pageId && p.name === PAGE_NAME; })[0] : null;

  // 1. Step 1, file A: a page that stays unloaded once the file is reopened
  if (!state) {
    var page = figma.createPage();
    page.name = PAGE_NAME;
    var onPage = figma.createFrame();
    page.appendChild(onPage);
    await figma.clientStorage.setAsync(STATE_KEY, { pageId: page.id, pageNodeId: onPage.id });
    say('step 1 of 4 done. Now run this probe in another file (file B).');
    return null;
  }

  // 2. Step 2, file B: a marker node whose id file A looks up
  if (!probePage) {
    if (state.otherFileNodeId) {
      say('run this in the file that has the page "' + PAGE_NAME + '" (file A).');
      return null;
    }
    var marker = figma.createFrame();
    marker.name = MARKER_NAME;
    figma.currentPage.appendChild(marker);
    state.otherFileNodeId = marker.id;
    await figma.clientStorage.setAsync(STATE_KEY, state);
    say('step 2 of 4 done. Keep this file open, close and reopen file A, then run this probe there.');
    return null;
  }
  if (!state.otherFileNodeId) {
    say('run this probe in another file (file B) first.');
    return null;
  }

  try {
    if (!state.front) {
      // 3. Step 3, file A reopened: in front, then in a background tab
      results.meta.step = 3;
      results.checks.lookupsFront = await timeAllLookups(state, runStart);
      say('switch to another tab now (file B is fine) and come back after 2 minutes.');
      await wait(15000);
      results.checks.lookupsBackgroundTab = await timeAllLookups(state, runStart);
      state.front = results.checks.lookupsFront;
      state.backgroundTab = results.checks.lookupsBackgroundTab;
      state.step3EndedAt = Date.now();
      await figma.clientStorage.setAsync(STATE_KEY, state);
      say('step 3 of 4 done. Leave this file untouched for 30 minutes or more, then run this probe here again.');
    } else {
      // 4. Step 4, file A after sitting idle: one more pass, then clean up
      results.meta.step = 4;
      results.meta.minutesSinceStep3 = Math.round((Date.now() - state.step3EndedAt) / 60000);
      results.checks.lookupsFront = state.front;
      results.checks.lookupsBackgroundTab = state.backgroundTab;
      results.checks.lookupsAfterIdle = await timeAllLookups(state, runStart);
      try {
        await probePage.loadAsync();
        probePage.remove();
      } catch (e) {
        results.scratchCleanupOk = false;
      }
      await figma.clientStorage.deleteAsync(STATE_KEY);
      say('step 4 of 4 done. Delete the "' + MARKER_NAME + '" frame in file B.');
    }
  } catch (e) {
    results.fatalError = e && e.message ? e.message : String(e);
  }

  finishProbe(results);
  return results;
}

var PROBE = 'get-node-by-id-async-timing';
// Only outcomes are expected: the ms timings, the timer check and the start offsets vary run to run.
// A slow lookup that throws after about 10 s shows up as behavior drift in the missing-id cases.
var EXPECTED = {
  lookupsFront: {
    cases: {
      existingNode: { outcome: 'node' },
      neverInFile: { outcome: 'null' },
      neverInFileAgain: { outcome: 'null' },
      deletedThisRun: { outcome: 'null' },
      malformedId: { outcome: 'null' },
      nodeOnProbePage: { outcome: 'node' },
      nodeInOtherFile: { outcome: 'null' }
    }
  },
  lookupsBackgroundTab: {
    cases: {
      existingNode: { outcome: 'node' },
      neverInFile: { outcome: 'null' },
      neverInFileAgain: { outcome: 'null' },
      deletedThisRun: { outcome: 'null' },
      malformedId: { outcome: 'null' },
      nodeOnProbePage: { outcome: 'node' },
      nodeInOtherFile: { outcome: 'null' }
    }
  },
  lookupsAfterIdle: {
    cases: {
      existingNode: { outcome: 'node' },
      neverInFile: { outcome: 'null' },
      neverInFileAgain: { outcome: 'null' },
      deletedThisRun: { outcome: 'null' },
      malformedId: { outcome: 'null' },
      nodeOnProbePage: { outcome: 'node' },
      nodeInOtherFile: { outcome: 'null' }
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
