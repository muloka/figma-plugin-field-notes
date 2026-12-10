// Figma Plugin Field Notes — Storage & Plugin Data Probe
// Run in the fresh dev-plugin runner: the clientStorage limit checks briefly fill this plugin's 5 MB quota and
// write and delete the '' key, so the plugin must store nothing else in clientStorage.
// Creates temporary nodes and clientStorage keys, cleans up all in finally, and logs JSON results.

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
    var nsCases = ['', 'bad space', 'a', 'ab', 'bad/slash', 'fn_valid_ns.1-2', 'fn.probe.ns'];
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
    function measureCeiling(writeFn, clearFn, opts) {
      opts = opts || {};
      var keyName = opts.keyName || 'k';
      var fillChar = opts.fillChar || 'x';
      var cap = 8 * 1024 * 1024;
      function tryLen(len) {
        var payload = new Array(len + 1).join(fillChar);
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
      if (opts.fillChar) {
        var fillCode = fillChar.charCodeAt(0);
        out.fillCharCode = fillCode;
        out.fillCharUtf8Bytes = fillCode < 0x80 ? 1 : fillCode < 0x800 ? 2 : 3;
      }

      if (!opts.skipPerNode && !noLimitBelowCap && low > 0) {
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
      ),
      // Does the key count toward the limit? Same setter, 10-character key.
      pluginDataLongKey: measureCeiling(
        function (k, v) { sizeRect.setPluginData(k, v); },
        function (k) { sizeRect.setPluginData(k, ''); },
        { keyName: 'fn_key_10c', skipPerNode: true }
      ),
      // Bytes or characters? '\u20ac' is 1 UTF-16 code unit and 3 UTF-8 bytes.
      pluginDataMultiByte: measureCeiling(
        function (k, v) { sizeRect.setPluginData(k, v); },
        function (k) { sizeRect.setPluginData(k, ''); },
        { fillChar: '\u20ac', skipPerNode: true }
      ),
      // Does the namespace count? Same search with a 3-character and a 100-character namespace.
      sharedPluginDataNamespace3: measureCeiling(
        function (k, v) { sizeRect.setSharedPluginData('fnp', k, v); },
        function (k) { sizeRect.setSharedPluginData('fnp', k, ''); },
        { skipPerNode: true }
      ),
      sharedPluginDataNamespace100: measureCeiling(
        function (k, v) { sizeRect.setSharedPluginData(new Array(101).join('n'), k, v); },
        function (k) { sizeRect.setSharedPluginData(new Array(101).join('n'), k, ''); },
        { skipPerNode: true }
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

    // 7. Key and namespace length limits for pluginData, sharedPluginData, and clientStorage
    // Error text is cut to 300 characters in case Figma echoes a very long key back.
    function errText(e) { return String(e && e.message ? e.message : e).slice(0, 300); }
    function repeatChar(ch, n) {
      var out = '';
      var piece = ch;
      while (n > 0) {
        if (n % 2 === 1) out += piece;
        n = Math.floor(n / 2);
        if (n > 0) piece += piece;
      }
      return out;
    }
    // Largest n in [0, cap] for which tryFn(n) resolves { ok: true }; assumes 0 is accepted.
    async function searchMax(tryFn, startHigh, cap) {
      var low = 0;
      var high = startHigh;
      var rejectError = null;
      var noLimitBelowCap = false;
      var first = await tryFn(high);
      if (first.ok) {
        low = high;
        while (true) {
          var next = low * 2;
          if (next > cap) {
            var capRes = await tryFn(cap);
            if (capRes.ok) { noLimitBelowCap = true; low = cap; high = null; } else { high = cap; rejectError = capRes.error; }
            break;
          }
          var step = await tryFn(next);
          if (step.ok) { low = next; } else { high = next; rejectError = step.error; break; }
        }
      } else {
        rejectError = first.error;
      }
      if (!noLimitBelowCap) {
        while (high - low > 1) {
          var mid = Math.floor((low + high) / 2);
          var midRes = await tryFn(mid);
          if (midRes.ok) { low = mid; } else { high = mid; rejectError = midRes.error; }
        }
      }
      return { maxAccepted: low, rejectedAt: high, rejectError: rejectError, noLimitBelowCap: noLimitBelowCap };
    }

    var keyRect = figma.createRectangle();
    root.appendChild(keyRect);
    var keyLimits = { pluginData: {}, sharedPluginData: {}, clientStorage: {} };
    try {
      keyRect.setPluginData('', 'v');
      keyLimits.pluginData.emptyKey = { accepted: true, readBack: keyRect.getPluginData(''), keys: keyRect.getPluginDataKeys() };
      try { keyRect.setPluginData('', ''); } catch (_) {}
    } catch (e) {
      keyLimits.pluginData.emptyKey = { accepted: false, error: errText(e) };
    }
    keyLimits.pluginData.maxKeyLength = await searchMax(function (len) {
      var key = repeatChar('k', len);
      try { keyRect.setPluginData(key, 'v'); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { keyRect.setPluginData(key, ''); } catch (_) {} }
    }, 64 * 1024, 8 * 1024 * 1024);
    // Same search with a key of '\u20ac' (1 UTF-16 code unit, 3 UTF-8 bytes each)
    keyLimits.pluginData.maxKeyLengthMultiByte = await searchMax(function (len) {
      var key = repeatChar('\u20ac', len);
      try { keyRect.setPluginData(key, 'v'); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { keyRect.setPluginData(key, ''); } catch (_) {} }
    }, 16 * 1024, 8 * 1024 * 1024);

    try {
      keyRect.setSharedPluginData('fn_probe_ns', '', 'v');
      keyLimits.sharedPluginData.emptyKey = { accepted: true, readBack: keyRect.getSharedPluginData('fn_probe_ns', ''), keys: keyRect.getSharedPluginDataKeys('fn_probe_ns') };
      try { keyRect.setSharedPluginData('fn_probe_ns', '', ''); } catch (_) {}
    } catch (e) {
      keyLimits.sharedPluginData.emptyKey = { accepted: false, error: errText(e) };
    }
    keyLimits.sharedPluginData.maxKeyLength = await searchMax(function (len) {
      var key = repeatChar('k', len);
      try { keyRect.setSharedPluginData('fn_probe_ns', key, 'v'); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { keyRect.setSharedPluginData('fn_probe_ns', key, ''); } catch (_) {} }
    }, 64 * 1024, 8 * 1024 * 1024);
    keyLimits.sharedPluginData.maxNamespaceLength = await searchMax(function (len) {
      var nsName = repeatChar('n', len);
      try { keyRect.setSharedPluginData(nsName, 'k', 'v'); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { keyRect.setSharedPluginData(nsName, 'k', ''); } catch (_) {} }
    }, 64 * 1024, 8 * 1024 * 1024);

    var csEmptyKeyWritten = false;
    try {
      await figma.clientStorage.setAsync('', 'v');
      csEmptyKeyWritten = true;
      keyLimits.clientStorage.emptyKey = { accepted: true, readBack: await figma.clientStorage.getAsync('') };
    } catch (e) {
      keyLimits.clientStorage.emptyKey = { accepted: false, error: errText(e) };
    } finally {
      if (csEmptyKeyWritten) {
        try { await figma.clientStorage.deleteAsync(''); } catch (e) { results.scratchCleanupOk = false; }
      }
    }
    keyLimits.clientStorage.maxKeyLength = await searchMax(async function (len) {
      var key = repeatChar('k', len);
      try { await figma.clientStorage.setAsync(key, 'v'); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { await figma.clientStorage.deleteAsync(key); } catch (_) { results.scratchCleanupOk = false; } }
    }, 64 * 1024, 1024 * 1024);
    results.checks.keyLengthLimits = keyLimits;

    // 8. Per-node key count and total bytes for pluginData and sharedPluginData
    function fillNode(writeFn, clearFn, keyPrefix, value, cap) {
      var written = [];
      var stoppedError = null;
      try {
        for (var n = 0; n < cap; n++) {
          var fillKey = keyPrefix + n;
          try { writeFn(fillKey, value); written.push(fillKey); } catch (e) { stoppedError = errText(e); break; }
        }
      } finally {
        for (var w = 0; w < written.length; w++) {
          try { clearFn(written[w]); } catch (_) { results.scratchCleanupOk = false; }
        }
      }
      return { entriesAccepted: written.length, cap: cap, valueLength: value.length, stoppedError: stoppedError };
    }
    function scratchRect() {
      var r = figma.createRectangle();
      root.appendChild(r);
      return r;
    }
    var bigValue = repeatChar('x', 100000);
    var countRect = scratchRect();
    var bytesRect = scratchRect();
    var sharedCountRect = scratchRect();
    var sharedBytesRect = scratchRect();
    results.checks.perNodeTotals = {
      pluginDataKeyCount: fillNode(
        function (k, v) { countRect.setPluginData(k, v); },
        function (k) { countRect.setPluginData(k, ''); },
        'c', 'v', 10000
      ),
      pluginDataTotalBytes: fillNode(
        function (k, v) { bytesRect.setPluginData(k, v); },
        function (k) { bytesRect.setPluginData(k, ''); },
        'b', bigValue, 50
      ),
      sharedPluginDataKeyCount: fillNode(
        function (k, v) { sharedCountRect.setSharedPluginData('fn_probe_ns', k, v); },
        function (k) { sharedCountRect.setSharedPluginData('fn_probe_ns', k, ''); },
        'c', 'v', 10000
      ),
      sharedPluginDataTotalBytes: fillNode(
        function (k, v) { sharedBytesRect.setSharedPluginData('fn_probe_ns', k, v); },
        function (k) { sharedBytesRect.setSharedPluginData('fn_probe_ns', k, ''); },
        'b', bigValue, 50
      )
    };

    // 9. figma.clientStorage key count, largest single value, and total quota for this plugin
    var csLimits = {};
    var csSizeKey = 'fn_probe_cs_size';
    var csCountKeys = [];
    var csTotalKeys = [];
    async function deleteCsKeys(list) {
      for (var d = 0; d < list.length; d++) {
        try { await figma.clientStorage.deleteAsync(list[d]); } catch (_) { results.scratchCleanupOk = false; }
      }
    }
    var otherKeysBefore = (await figma.clientStorage.keysAsync()).length;

    var countAccepted = 0;
    var countStoppedError = null;
    try {
      for (var ck = 0; ck < 5000; ck++) {
        var countKey = 'fn_probe_cs_count_' + ck;
        csCountKeys.push(countKey);
        try { await figma.clientStorage.setAsync(countKey, 'v'); countAccepted++; } catch (e) { countStoppedError = errText(e); break; }
      }
    } finally {
      await deleteCsKeys(csCountKeys);
    }
    csLimits.keyCount = { keysAccepted: countAccepted, cap: 5000, stoppedError: countStoppedError, otherKeysBefore: otherKeysBefore };

    csLimits.maxValueLength = await searchMax(async function (len) {
      try { await figma.clientStorage.setAsync(csSizeKey, repeatChar('x', len)); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { await figma.clientStorage.deleteAsync(csSizeKey); } catch (_) { results.scratchCleanupOk = false; } }
    }, 1024 * 1024, 8 * 1024 * 1024);
    // Bytes or characters? Same search with '\u20ac' strings, then with Uint8Array byte length
    csLimits.maxValueLengthMultiByte = await searchMax(async function (len) {
      try { await figma.clientStorage.setAsync(csSizeKey, repeatChar('\u20ac', len)); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { await figma.clientStorage.deleteAsync(csSizeKey); } catch (_) { results.scratchCleanupOk = false; } }
    }, 512 * 1024, 8 * 1024 * 1024);
    csLimits.maxUint8ArrayLength = await searchMax(async function (len) {
      try { await figma.clientStorage.setAsync(csSizeKey, new Uint8Array(len)); return { ok: true }; } catch (e) { return { ok: false, error: errText(e) }; } finally { try { await figma.clientStorage.deleteAsync(csSizeKey); } catch (_) { results.scratchCleanupOk = false; } }
    }, 1024 * 1024, 16 * 1024 * 1024);

    var chunkLen = Math.min(1024 * 1024, Math.max(1, csLimits.maxValueLength.maxAccepted));
    var chunk = repeatChar('x', chunkLen);
    var chunksAccepted = 0;
    var totalStoppedError = null;
    try {
      for (var t = 0; t < 32; t++) {
        var totalKey = 'fn_probe_cs_total_' + t;
        csTotalKeys.push(totalKey);
        try { await figma.clientStorage.setAsync(totalKey, chunk); chunksAccepted++; } catch (e) { totalStoppedError = errText(e); break; }
      }
    } finally {
      await deleteCsKeys(csTotalKeys);
    }
    csLimits.totalQuota = { chunkLength: chunkLen, chunksAccepted: chunksAccepted, cap: 32, stoppedError: totalStoppedError };
    results.checks.clientStorageLimits = csLimits;

    // 10. Per-entry setPluginData ceiling on the document (figma.root) and the current page
    results.checks.documentAndPageCeiling = {
      document: measureCeiling(
        function (k, v) { figma.root.setPluginData(k, v); },
        function (k) { figma.root.setPluginData(k, ''); },
        { keyName: 'fn_probe_doc', skipPerNode: true }
      ),
      page: measureCeiling(
        function (k, v) { figma.currentPage.setPluginData(k, v); },
        function (k) { figma.currentPage.setPluginData(k, ''); },
        { keyName: 'fn_probe_doc', skipPerNode: true }
      )
    };

    // 11. Instances: do they see pluginData set on their main component and its children?
    var instCheck = {};
    try {
      var mainComp = figma.createComponent();
      root.appendChild(mainComp);
      var mainChild = figma.createRectangle();
      mainComp.appendChild(mainChild);
      mainComp.setPluginData('fn_main', 'main-val');
      mainComp.setSharedPluginData('fn_probe_ns', 'fn_main', 'main-shared');
      mainChild.setPluginData('fn_child', 'child-val');
      mainChild.setSharedPluginData('fn_probe_ns', 'fn_child', 'child-shared');
      var instNode = mainComp.createInstance();
      root.appendChild(instNode);
      var instChild = instNode.children[0];
      instCheck.instanceRoot = {
        pluginData: instNode.getPluginData('fn_main'),
        pluginDataKeys: instNode.getPluginDataKeys(),
        sharedPluginData: instNode.getSharedPluginData('fn_probe_ns', 'fn_main'),
        sharedPluginDataKeys: instNode.getSharedPluginDataKeys('fn_probe_ns')
      };
      instCheck.instanceSublayer = {
        pluginData: instChild.getPluginData('fn_child'),
        pluginDataKeys: instChild.getPluginDataKeys(),
        sharedPluginData: instChild.getSharedPluginData('fn_probe_ns', 'fn_child'),
        sharedPluginDataKeys: instChild.getSharedPluginDataKeys('fn_probe_ns')
      };
      // Written on the main component after the instance exists
      mainComp.setPluginData('fn_main_late', 'late-val');
      mainChild.setPluginData('fn_child_late', 'late-val');
      instCheck.setOnMainAfterInstance = {
        instanceRoot: instNode.getPluginData('fn_main_late'),
        instanceSublayer: instChild.getPluginData('fn_child_late')
      };
      try {
        instChild.setPluginData('fn_inst_child', 'inst-val');
        instCheck.writeOnInstanceSublayer = {
          threw: false,
          readBack: instChild.getPluginData('fn_inst_child'),
          mainChildSees: mainChild.getPluginData('fn_inst_child')
        };
      } catch (e) {
        instCheck.writeOnInstanceSublayer = { threw: true, error: errText(e) };
      }
    } catch (e) {
      instCheck.error = errText(e);
    }
    results.checks.instancePluginData = instCheck;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    try { await figma.clientStorage.deleteAsync(csKey); } catch (e) { results.scratchCleanupOk = false; }
    // Safety net if a section 9 loop aborted mid-way (deleting a missing key is harmless)
    var leftoverCsKeys = [csSizeKey].concat(csCountKeys || [], csTotalKeys || []);
    for (var y = 0; y < leftoverCsKeys.length; y++) {
      if (leftoverCsKeys[y]) {
        try { await figma.clientStorage.deleteAsync(leftoverCsKeys[y]); } catch (e) { results.scratchCleanupOk = false; }
      }
    }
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
    'fn_valid_ns.1-2': { accepted: false, error: 'in setSharedPluginData: The namespace can only consist of alphanumeric characters, _ or .' },
    'fn.probe.ns': { accepted: true }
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
    },
    pluginDataLongKey: {
      keyName: 'fn_key_10c',
      maxAcceptedLength: 102390,
      rejectedAtLength: 102391,
      rejectError: 'in setPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false
    },
    pluginDataMultiByte: {
      keyName: 'k',
      maxAcceptedLength: 34133,
      rejectedAtLength: 34134,
      rejectError: 'in setPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false,
      fillCharCode: 8364,
      fillCharUtf8Bytes: 3
    },
    sharedPluginDataNamespace3: {
      keyName: 'k',
      maxAcceptedLength: 102396,
      rejectedAtLength: 102397,
      rejectError: 'in setSharedPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false
    },
    sharedPluginDataNamespace100: {
      keyName: 'k',
      maxAcceptedLength: 102299,
      rejectedAtLength: 102300,
      rejectError: 'in setSharedPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false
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
  },
  keyLengthLimits: {
    pluginData: {
      emptyKey: { accepted: true, readBack: 'v', keys: [''] },
      maxKeyLength: {
        maxAccepted: 102399,
        rejectedAt: 102400,
        rejectError: 'in setPluginData: This pluginData entry exceeds 100 kB per entry limit.',
        noLimitBelowCap: false
      },
      maxKeyLengthMultiByte: {
        maxAccepted: 34133,
        rejectedAt: 34134,
        rejectError: 'in setPluginData: This pluginData entry exceeds 100 kB per entry limit.',
        noLimitBelowCap: false
      }
    },
    sharedPluginData: {
      emptyKey: { accepted: true, readBack: 'v', keys: [''] },
      maxKeyLength: {
        maxAccepted: 102388,
        rejectedAt: 102389,
        rejectError: 'in setSharedPluginData: This pluginData entry exceeds 100 kB per entry limit.',
        noLimitBelowCap: false
      },
      maxNamespaceLength: {
        maxAccepted: 1000,
        rejectedAt: 1001,
        rejectError: 'in setSharedPluginData: The namespace can be at most 1000 characters',
        noLimitBelowCap: false
      }
    },
    clientStorage: {
      emptyKey: { accepted: true, readBack: 'v' },
      maxKeyLength: { maxAccepted: 1048576, rejectedAt: null, rejectError: null, noLimitBelowCap: true }
    }
  },
  perNodeTotals: {
    pluginDataKeyCount: { entriesAccepted: 10000, cap: 10000, valueLength: 1, stoppedError: null },
    pluginDataTotalBytes: { entriesAccepted: 50, cap: 50, valueLength: 100000, stoppedError: null },
    sharedPluginDataKeyCount: { entriesAccepted: 10000, cap: 10000, valueLength: 1, stoppedError: null },
    sharedPluginDataTotalBytes: { entriesAccepted: 50, cap: 50, valueLength: 100000, stoppedError: null }
  },
  // clientStorageLimits assumes the runner plugin has no other clientStorage keys (otherKeysBefore: 0)
  clientStorageLimits: {
    keyCount: { keysAccepted: 5000, cap: 5000, stoppedError: null },
    maxValueLength: {
      maxAccepted: 5242862,
      rejectedAt: 5242863,
      rejectError: 'Failed to set client storage key "fn_probe_cs_size": Client storage quota (5 MB) exceeded for this plugin ID. Please use less client storage.',
      noLimitBelowCap: false
    },
    maxValueLengthMultiByte: {
      maxAccepted: 5242862,
      rejectedAt: 5242863,
      rejectError: 'Failed to set client storage key "fn_probe_cs_size": Client storage quota (5 MB) exceeded for this plugin ID. Please use less client storage.',
      noLimitBelowCap: false
    },
    maxUint8ArrayLength: {
      maxAccepted: 5242862,
      rejectedAt: 5242863,
      rejectError: 'Failed to set client storage key "fn_probe_cs_size": Client storage quota (5 MB) exceeded for this plugin ID. Please use less client storage.',
      noLimitBelowCap: false
    },
    totalQuota: {
      chunkLength: 1048576,
      chunksAccepted: 4,
      cap: 32,
      stoppedError: 'Failed to set client storage key "fn_probe_cs_total_4": Client storage quota (5 MB) exceeded for this plugin ID. Please use less client storage.'
    }
  },
  documentAndPageCeiling: {
    document: {
      keyName: 'fn_probe_doc',
      maxAcceptedLength: 102388,
      rejectedAtLength: 102389,
      rejectError: 'in setPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false
    },
    page: {
      keyName: 'fn_probe_doc',
      maxAcceptedLength: 102388,
      rejectedAtLength: 102389,
      rejectError: 'in setPluginData: This pluginData entry exceeds 100 kB per entry limit.',
      noLimitBelowCap: false
    }
  },
  instancePluginData: {
    instanceRoot: {
      pluginData: 'main-val',
      pluginDataKeys: ['fn_main'],
      sharedPluginData: 'main-shared',
      sharedPluginDataKeys: ['fn_main']
    },
    instanceSublayer: {
      pluginData: 'child-val',
      pluginDataKeys: ['fn_child'],
      sharedPluginData: 'child-shared',
      sharedPluginDataKeys: ['fn_child']
    },
    setOnMainAfterInstance: { instanceRoot: 'late-val', instanceSublayer: 'late-val' },
    writeOnInstanceSublayer: { threw: false, readBack: 'inst-val', mainChildSees: '' }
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
