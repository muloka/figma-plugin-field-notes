// Figma Plugin Field Notes — clientStorage Across Files Probe
// Run in the fresh dev-plugin runner, twice, in two different files (probes/manifest.example.json):
//   1. In file A it stores a marker in figma.clientStorage, shows a notification, and logs no JSON.
//   2. Optionally quit and reopen Figma Desktop. Then run it in file B, which must have a different
//      name: it reads the marker, deletes it, and logs JSON.
// clientStorage belongs to the plugin, so both runs must use the same runner. The file names stay in
// clientStorage on this machine; the results only record whether the two names matched.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };
  var KEY = 'fn_probe_cross_file_marker';

  // 1. Seed a marker in the first file, or read it back in the second
  var marker = await figma.clientStorage.getAsync(KEY);
  if (marker === undefined) {
    await figma.clientStorage.setAsync(KEY, { fileName: figma.root.name, writtenAt: Date.now() });
    var note = 'Field Notes probe: marker stored. Now run this probe again in a different file.';
    figma.notify(note, { timeout: 10000 });
    console.log('[field-notes probe] ' + PROBE + ': ' + note + ' (no JSON on this run)');
    return null;
  }

  try {
    var isObject = typeof marker === 'object' && marker !== null;
    results.checks.clientStorageAcrossFiles = {
      markerFound: true,
      markerIsObject: isObject,
      markerFromOtherFile: isObject && marker.fileName !== figma.root.name
    };
    results.meta.secondsSinceSeed = isObject && typeof marker.writtenAt === 'number'
      ? Math.round((Date.now() - marker.writtenAt) / 1000)
      : null;
  } catch (e) {
    results.fatalError = e && e.message ? e.message : String(e);
  } finally {
    try {
      await figma.clientStorage.deleteAsync(KEY);
      if ((await figma.clientStorage.getAsync(KEY)) !== undefined) results.scratchCleanupOk = false;
    } catch (e) {
      results.scratchCleanupOk = false;
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'client-storage-across-files';
var EXPECTED = {
  clientStorageAcrossFiles: { markerFound: true, markerIsObject: true, markerFromOtherFile: true }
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
