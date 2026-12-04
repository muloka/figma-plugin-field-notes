// Figma Plugin Field Notes — Storage & Plugin Data Probe
// Run in a scratch dev plugin, Scripter, or via an MCP bridge (figma_execute).
// Creates temporary nodes and a unique clientStorage key, cleans up all in finally, and logs JSON results.

async function runProbe() {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null
    },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  var csKey = '__field_notes_probe_cs__';
  try {
    root = figma.createFrame();
    root.name = '__field_notes_probe_storage__';

    // 1. setPluginData & setSharedPluginData string-only enforcement and "" key deletion
    var r1 = figma.createRectangle();
    root.appendChild(r1);
    var stringOnly = {};
    var badInputs = [
      ['number', 123],
      ['object', { a: 1 }],
      ['nullVal', null]
    ];
    for (var i = 0; i < badInputs.length; i++) {
      var label = badInputs[i][0];
      var val = badInputs[i][1];
      try {
        r1.setPluginData('k', val);
        stringOnly[label] = { threw: false };
      } catch (e) {
        stringOnly[label] = { threw: true, error: e && e.message ? e.message : String(e) };
      }
    }
    r1.setPluginData('k', 'a');
    var keysAfterSet = r1.getPluginDataKeys();
    r1.setPluginData('k', '');
    var keysAfterEmpty = r1.getPluginDataKeys();

    r1.setSharedPluginData('fn_probe_ns', 'k', 'a');
    var sharedKeysAfterSet = r1.getSharedPluginDataKeys('fn_probe_ns');
    r1.setSharedPluginData('fn_probe_ns', 'k', '');
    var sharedKeysAfterEmpty = r1.getSharedPluginDataKeys('fn_probe_ns');

    results.checks.stringOnlyAndEmptyDeletion = {
      nonStringInputs: stringOnly,
      keysAfterSet: keysAfterSet,
      keysAfterEmpty: keysAfterEmpty,
      sharedKeysAfterSet: sharedKeysAfterSet,
      sharedKeysAfterEmpty: sharedKeysAfterEmpty
    };

    // 2. getPluginData / getSharedPluginData on missing key
    var missingPluginVal = r1.getPluginData('nonexistent_key');
    var missingSharedVal = r1.getSharedPluginData('fn_probe_ns', 'nonexistent_key');
    results.checks.missingKeyReads = {
      pluginDataValue: missingPluginVal,
      pluginDataTypeof: typeof missingPluginVal,
      pluginDataKeys: r1.getPluginDataKeys(),
      sharedPluginDataValue: missingSharedVal,
      sharedPluginDataTypeof: typeof missingSharedVal,
      sharedPluginDataKeys: r1.getSharedPluginDataKeys('fn_probe_ns')
    };

    // 3. setSharedPluginData namespace validation rules
    var nsCases = ['', 'bad space', 'a', 'ab', 'bad/slash', 'fn_valid_ns.1-2'];
    var nsResults = {};
    for (var nIdx = 0; nIdx < nsCases.length; nIdx++) {
      var ns = nsCases[nIdx];
      try {
        r1.setSharedPluginData(ns, 'k', 'v');
        nsResults[ns] = { accepted: true };
        try { r1.setSharedPluginData(ns, 'k', ''); } catch (_) {}
      } catch (e) {
        nsResults[ns] = { accepted: false, error: e && e.message ? e.message : String(e) };
      }
    }
    results.checks.sharedNamespaceValidation = nsResults;

    // 4. node.clone() inheritance of pluginData and sharedPluginData
    var srcRect = figma.createRectangle();
    root.appendChild(srcRect);
    srcRect.setPluginData('externalId', 'ext-42');
    srcRect.setSharedPluginData('fn_probe_ns', 'tag', 'shared-42');
    var clonedRect = srcRect.clone();
    root.appendChild(clonedRect);
    results.checks.cloneInheritance = {
      clonedPluginData: clonedRect.getPluginData('externalId'),
      clonedPluginDataKeys: clonedRect.getPluginDataKeys(),
      clonedSharedPluginData: clonedRect.getSharedPluginData('fn_probe_ns', 'tag'),
      clonedSharedPluginDataKeys: clonedRect.getSharedPluginDataKeys('fn_probe_ns')
    };

    // 5. Exact size ceiling for pluginData and sharedPluginData, per entry vs per node
    function measureCeiling(writeFn, clearFn) {
      var keyName = 'k';
      var cap = 8 * 1024 * 1024;
      function tryLen(len) {
        var payload = new Array(len + 1).join('x');
        try {
          writeFn(keyName, payload);
          return { ok: true, error: null };
        } catch (e) {
          return { ok: false, error: e && e.message ? e.message : String(e) };
        } finally {
          try { clearFn(keyName); } catch (_) {}
        }
      }

      var low = 0;
      var high = 64 * 1024;
      var rejectError = null;
      var noLimitBelowCap = false;
      var firstProbe = tryLen(high);
      if (firstProbe.ok) {
        low = high;
        while (true) {
          var nextLen = low * 2;
          if (nextLen > cap) {
            var capProbe = tryLen(cap);
            if (capProbe.ok) {
              noLimitBelowCap = true;
              low = cap;
              high = null;
            } else {
              high = cap;
              rejectError = capProbe.error;
            }
            break;
          }
          var stepProbe = tryLen(nextLen);
          if (stepProbe.ok) {
            low = nextLen;
          } else {
            high = nextLen;
            rejectError = stepProbe.error;
            break;
          }
        }
      } else {
        rejectError = firstProbe.error;
      }

      if (!noLimitBelowCap) {
        while (high - low > 1) {
          var mid = Math.floor((low + high) / 2);
          var midProbe = tryLen(mid);
          if (midProbe.ok) {
            low = mid;
          } else {
            high = mid;
            rejectError = midProbe.error;
          }
        }
      }

      var out = {
        keyName: keyName,
        maxAcceptedLength: low,
        rejectedAtLength: high,
        rejectError: rejectError,
        noLimitBelowCap: noLimitBelowCap
      };

      if (!noLimitBelowCap && low > 0) {
        var partLen = Math.ceil(low * 0.6);
        var partStr = new Array(partLen + 1).join('x');
        var perNode = { keyName: 'k1,k2', partLength: partLen, firstAccepted: false, secondAccepted: false, secondError: null };
        try {
          writeFn('k1', partStr);
          perNode.firstAccepted = true;
          try {
            writeFn('k2', partStr);
            perNode.secondAccepted = true;
          } catch (e2) {
            perNode.secondError = e2 && e2.message ? e2.message : String(e2);
          }
        } catch (e1) {
          perNode.firstError = e1 && e1.message ? e1.message : String(e1);
        } finally {
          try { clearFn('k1'); } catch (_) {}
          try { clearFn('k2'); } catch (_) {}
        }
        out.perEntryVsPerNode = perNode;
      }
      return out;
    }

    var sizeRect = figma.createRectangle();
    root.appendChild(sizeRect);
    results.checks.sizeCeiling = {
      pluginData: measureCeiling(
        function (k, v) { sizeRect.setPluginData(k, v); },
        function (k) { sizeRect.setPluginData(k, ''); }
      ),
      sharedPluginData: measureCeiling(
        function (k, v) { sizeRect.setSharedPluginData('fn_probe_ns', k, v); },
        function (k) { sizeRect.setSharedPluginData('fn_probe_ns', k, ''); }
      )
    };

    // 6. figma.clientStorage round-trip, undefined, Uint8Array, and non-cloneable value
    async function testClientStorageValue(val) {
      var rec = { setThrew: false, setError: null };
      try {
        await figma.clientStorage.setAsync(csKey, val);
      } catch (e) {
        rec.setThrew = true;
        rec.setError = e && e.message ? e.message : String(e);
        return rec;
      }
      try {
        var got = await figma.clientStorage.getAsync(csKey);
        rec.gotTypeof = typeof got;
        rec.gotIsUndefined = got === undefined;
        rec.gotIsUint8Array = got instanceof Uint8Array;
        rec.gotConstructorName = got !== null && got !== undefined && got.constructor ? got.constructor.name : null;
        if (got instanceof Uint8Array) {
          rec.gotValues = Array.from(got);
        } else if (got !== null && typeof got === 'object') {
          rec.gotValues = got;
        } else {
          rec.gotValues = got === undefined ? null : got;
        }
      } catch (e2) {
        rec.getError = e2 && e2.message ? e2.message : String(e2);
      }
      return rec;
    }

    var csResults = {};
    csResults.plainObject = await testClientStorageValue({ a: 1, b: 'ok' });
    csResults.uint8Array = await testClientStorageValue(new Uint8Array([1, 2, 3]));
    csResults.undefinedVal = await testClientStorageValue(undefined);
    csResults.nonCloneableFunction = await testClientStorageValue(function () {});

    await figma.clientStorage.setAsync(csKey, 'present');
    var keysBefore = await figma.clientStorage.keysAsync();
    csResults.keyPresentBeforeDelete = keysBefore.indexOf(csKey) !== -1;
    await figma.clientStorage.deleteAsync(csKey);
    var keysAfter = await figma.clientStorage.keysAsync();
    csResults.keyPresentAfterDelete = keysAfter.indexOf(csKey) !== -1;
    results.checks.clientStorage = csResults;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    try { await figma.clientStorage.deleteAsync(csKey); } catch (e) { results.scratchCleanupOk = false; }
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'storage-and-plugin-data';
var EXPECTED = {
  stringOnlyAndEmptyDeletion: {
    nonStringInputs: {
      number: { threw: true, error: 'in setPluginData: Property "value" failed validation: Expected string, received number' },
      object: { threw: true, error: 'in setPluginData: Property "value" failed validation: Expected string, received object' },
      nullVal: { threw: true, error: 'in setPluginData: Property "value" failed validation: Expected string, received null' }
    },
    keysAfterSet: ['k'],
    keysAfterEmpty: [],
    sharedKeysAfterSet: ['k'],
    sharedKeysAfterEmpty: []
  },
  missingKeyReads: {
    pluginDataValue: '',
    pluginDataTypeof: 'string',
    pluginDataKeys: [],
    sharedPluginDataValue: '',
    sharedPluginDataTypeof: 'string',
    sharedPluginDataKeys: []
  },
  sharedNamespaceValidation: {
    '': { accepted: false, error: 'in setSharedPluginData: The namespace must be at least 3 characters' },
    'bad space': { accepted: false, error: 'in setSharedPluginData: The namespace can only consist of alphanumeric characters, _ or .' },
    'a': { accepted: false, error: 'in setSharedPluginData: The namespace must be at least 3 characters' },
    'ab': { accepted: false, error: 'in setSharedPluginData: The namespace must be at least 3 characters' },
    'bad/slash': { accepted: false, error: 'in setSharedPluginData: The namespace can only consist of alphanumeric characters, _ or .' },
    'fn_valid_ns.1-2': { accepted: false, error: 'in setSharedPluginData: The namespace can only consist of alphanumeric characters, _ or .' }
  },
  cloneInheritance: {
    clonedPluginData: 'ext-42',
    clonedPluginDataKeys: ['externalId'],
    clonedSharedPluginData: 'shared-42',
    clonedSharedPluginDataKeys: ['tag']
  },
  sizeCeiling: {
    pluginData: {
      keyName: 'k',
      maxAcceptedLength: 102399,
      rejectedAtLength: 102400,
      rejectError: 'in setPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false,
      perEntryVsPerNode: {
        keyName: 'k1,k2',
        partLength: 61440,
        firstAccepted: true,
        secondAccepted: true,
        secondError: null
      }
    },
    sharedPluginData: {
      keyName: 'k',
      maxAcceptedLength: 102388,
      rejectedAtLength: 102389,
      rejectError: 'in setSharedPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false,
      perEntryVsPerNode: {
        keyName: 'k1,k2',
        partLength: 61433,
        firstAccepted: true,
        secondAccepted: true,
        secondError: null
      }
    }
  },
  clientStorage: {
    plainObject: {
      setThrew: false,
      setError: null,
      gotTypeof: 'object',
      gotIsUndefined: false,
      gotIsUint8Array: false,
      gotConstructorName: 'Object',
      gotValues: { a: 1, b: 'ok' }
    },
    uint8Array: {
      setThrew: false,
      setError: null,
      gotTypeof: 'object',
      gotIsUndefined: false,
      gotIsUint8Array: true,
      gotConstructorName: 'Uint8Array',
      gotValues: [1, 2, 3]
    },
    undefinedVal: {
      setThrew: false,
      setError: null,
      gotTypeof: 'undefined',
      gotIsUndefined: true,
      gotIsUint8Array: false,
      gotConstructorName: null,
      gotValues: null
    },
    nonCloneableFunction: {
      setThrew: true,
      setError: 'in setAsync: Cannot unwrap function'
    },
    keyPresentBeforeDelete: true,
    keyPresentAfterDelete: false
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
