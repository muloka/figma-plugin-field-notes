// Figma Plugin Field Notes — Rich Text Ranges & TextNode Geometry Probe
// Safe to run in a scratch dev plugin (probes/manifest.example.json), Scripter, or MCP figma_execute.
// Cleans up all created scratch nodes in `finally` and logs JSON results.

async function runProbe() {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
      mode: typeof figma.mode === 'string' ? figma.mode : null
    },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;

  try {
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });

    root = figma.createFrame();
    root.name = '__field_notes_probe_text_ranges__';
    root.resize(400, 400);
    figma.currentPage.appendChild(root);

    // 1. textAutoResize interactions with resize() and Auto Layout FILL
    var t1 = figma.createText();
    t1.characters = 'Hello world';
    root.appendChild(t1);
    var defaultAutoResize = t1.textAutoResize;
    t1.resize(200, 50);
    var afterResizeFromWidthAndHeight = t1.textAutoResize;

    t1.textAutoResize = 'HEIGHT';
    t1.resize(150, t1.height);
    var afterResizeSameHeightInHeightMode = t1.textAutoResize;

    t1.textAutoResize = 'HEIGHT';
    t1.resize(150, 50);
    var afterResizeFromHeight = t1.textAutoResize;

    var autoFrame = figma.createFrame();
    autoFrame.layoutMode = 'HORIZONTAL';
    autoFrame.resize(200, 100);
    root.appendChild(autoFrame);
    var tFill = figma.createText();
    tFill.characters = 'Auto layout fill text';
    autoFrame.appendChild(tFill);
    var beforeFillAutoResize = tFill.textAutoResize;
    tFill.layoutSizingHorizontal = 'FILL';
    var afterFillAutoResize = tFill.textAutoResize;

    results.checks.textAutoResizeAndResize = {
      defaultAutoResize: defaultAutoResize,
      afterResizeFromWidthAndHeight: afterResizeFromWidthAndHeight,
      afterResizeSameHeightInHeightMode: afterResizeSameHeightInHeightMode,
      afterResizeFromHeight: afterResizeFromHeight,
      beforeFillAutoResize: beforeFillAutoResize,
      afterFillAutoResize: afterFillAutoResize
    };

    // 2. UTF-16 code-unit indexing on setRange* (surrogate pairs, out-of-bounds, equal/reversed range)
    var tUtf = figma.createText();
    tUtf.characters = 'A\uD83D\uDE00B';
    root.appendChild(tUtf);
    var utfCheck = {
      charactersLength: tUtf.characters.length
    };

    try {
      tUtf.setRangeFontSize(1, 2, 24);
      utfCheck.splitSurrogate = {
        threw: false,
        range1To2: tUtf.getRangeFontSize(1, 2),
        range2To3: tUtf.getRangeFontSize(2, 3),
        range1To3: tUtf.getRangeFontSize(1, 3) === figma.mixed ? 'figma.mixed' : tUtf.getRangeFontSize(1, 3)
      };
    } catch (e) {
      utfCheck.splitSurrogate = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(1, 3, 28);
      utfCheck.fullSurrogate = {
        threw: false,
        range1To3: tUtf.getRangeFontSize(1, 3),
        wholeNodeMixed: tUtf.getRangeFontSize(0, 4) === figma.mixed
      };
    } catch (e) {
      utfCheck.fullSurrogate = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(0, 99, 16);
      utfCheck.outOfBounds = { threw: false };
    } catch (e) {
      utfCheck.outOfBounds = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(2, 2, 16);
      utfCheck.equalStartEnd = { threw: false };
    } catch (e) {
      utfCheck.equalStartEnd = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(3, 1, 16);
      utfCheck.reversedRange = { threw: false };
    } catch (e) {
      utfCheck.reversedRange = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.utf16RangeIndexing = utfCheck;

    // 3. setRangeFills creating figma.mixed fills and getStyledTextSegments() (including empty text)
    var tSeg = figma.createText();
    tSeg.characters = 'Hello World';
    root.appendChild(tSeg);
    tSeg.setRangeFills(0, 5, [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }]);
    tSeg.setRangeFills(6, 11, [{ type: 'SOLID', color: { r: 0, g: 0, b: 1 } }]);
    var segs = tSeg.getStyledTextSegments(['fills']);

    var tEmpty = figma.createText();
    root.appendChild(tEmpty);
    var emptySegsResult = {};
    try {
      var eSegs = tEmpty.getStyledTextSegments(['fills', 'fontName']);
      emptySegsResult = { threw: false, length: eSegs.length };
    } catch (e) {
      emptySegsResult = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    results.checks.mixedFillsAndSegments = {
      fillsIsMixed: tSeg.fills === figma.mixed,
      fillsIsArray: Array.isArray(tSeg.fills),
      segmentCount: segs.length,
      firstSegmentKeys: segs.length > 0 ? Object.keys(segs[0]).sort() : [],
      segmentRanges: segs.map(function (s) { return [s.start, s.end, s.characters]; }),
      emptyTextGetStyledSegments: emptySegsResult
    };

    // 4. setRangeHyperlink() validation (https URL, schemeless URL, javascript:, NODE target, isolated null clear)
    function describeLinkVal(v) {
      return {
        typeofVal: typeof v,
        isNull: v === null,
        isMixed: v === figma.mixed,
        objectTag: Object.prototype.toString.call(v),
        value: v === figma.mixed ? 'figma.mixed' : v
      };
    }

    var tLink = figma.createText();
    tLink.characters = 'Click here';
    root.appendChild(tLink);
    var linkCheck = {};

    linkCheck.untouchedReadBack = describeLinkVal(tLink.getRangeHyperlink(0, 5));

    try {
      tLink.setRangeHyperlink(0, 5, { type: 'URL', value: 'https://figma.com' });
      linkCheck.httpsUrl = { threw: false, readBack: tLink.getRangeHyperlink(0, 5) };
    } catch (e) {
      linkCheck.httpsUrl = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tLink.setRangeHyperlink(0, 5, { type: 'URL', value: 'figma.com' });
      linkCheck.schemelessUrl = { threw: false, readBack: tLink.getRangeHyperlink(0, 5) };
    } catch (e) {
      linkCheck.schemelessUrl = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tLink.setRangeHyperlink(0, 5, { type: 'URL', value: 'javascript:alert(1)' });
      linkCheck.javascriptUrl = { threw: false, readBack: tLink.getRangeHyperlink(0, 5) };
    } catch (e) {
      linkCheck.javascriptUrl = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var tInvalidNode = figma.createText();
    tInvalidNode.characters = 'Click here';
    root.appendChild(tInvalidNode);
    try {
      tInvalidNode.setRangeHyperlink(0, 5, { type: 'NODE', value: 'invalid-id' });
      linkCheck.invalidNodeTarget = {
        threw: false,
        readBack: describeLinkVal(tInvalidNode.getRangeHyperlink(0, 5)),
        segments: tInvalidNode.getStyledTextSegments(['hyperlink']).map(function (s) {
          return { start: s.start, end: s.end, hyperlink: s.hyperlink };
        })
      };
    } catch (e) {
      linkCheck.invalidNodeTarget = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var tValidNode = figma.createText();
    tValidNode.characters = 'Click here';
    root.appendChild(tValidNode);
    try {
      tValidNode.setRangeHyperlink(0, 5, { type: 'NODE', value: root.id });
      var nodeLink = tValidNode.getRangeHyperlink(0, 5);
      linkCheck.validNodeTarget = {
        threw: false,
        readBackType: nodeLink ? nodeLink.type : null,
        matchesRootId: !!(nodeLink && nodeLink.value === root.id)
      };
    } catch (e) {
      linkCheck.validNodeTarget = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // Isolated fresh text node: set only a URL link, then clear with null, and verify via both APIs
    var tClear = figma.createText();
    tClear.characters = 'Click here';
    root.appendChild(tClear);
    try {
      tClear.setRangeHyperlink(0, 5, { type: 'URL', value: 'https://figma.com' });
      var segBefore = tClear.getStyledTextSegments(['hyperlink']).map(function (s) {
        return { start: s.start, end: s.end, hyperlink: s.hyperlink };
      });
      tClear.setRangeHyperlink(0, 5, null);
      var afterClear = tClear.getRangeHyperlink(0, 5);
      var segAfter = tClear.getStyledTextSegments(['hyperlink']).map(function (s) {
        return { start: s.start, end: s.end, hyperlink: s.hyperlink };
      });
      linkCheck.clearUrlWithNull = {
        threw: false,
        segmentsBefore: segBefore,
        readBackAfter: describeLinkVal(afterClear),
        segmentsAfter: segAfter
      };
    } catch (e) {
      linkCheck.clearUrlWithNull = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.hyperlinkValidation = linkCheck;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'text-ranges-and-geometry';
var EXPECTED = {
  textAutoResizeAndResize: {
    defaultAutoResize: 'WIDTH_AND_HEIGHT',
    afterResizeFromWidthAndHeight: 'NONE',
    afterResizeSameHeightInHeightMode: 'HEIGHT',
    afterResizeFromHeight: 'NONE',
    beforeFillAutoResize: 'WIDTH_AND_HEIGHT',
    afterFillAutoResize: 'HEIGHT'
  },
  utf16RangeIndexing: {
    charactersLength: 4,
    splitSurrogate: { threw: false, range1To2: 24, range2To3: 24, range1To3: 24 },
    fullSurrogate: { threw: false, range1To3: 28, wholeNodeMixed: true },
    outOfBounds: {
      threw: true,
      error: "in setRangeFontSize: Range outside of available characters. 'start' must be less than node.characters.length and 'end' must be less than or equal to node.characters.length"
    },
    equalStartEnd: {
      threw: true,
      error: "in setRangeFontSize: Empty range selected. 'end' must be greater than 'start'"
    },
    reversedRange: {
      threw: true,
      error: "in setRangeFontSize: Empty range selected. 'end' must be greater than 'start'"
    }
  },
  mixedFillsAndSegments: {
    fillsIsMixed: true,
    fillsIsArray: false,
    segmentCount: 3,
    firstSegmentKeys: ['characters', 'end', 'fills', 'start'],
    segmentRanges: [[0, 5, 'Hello'], [5, 6, ' '], [6, 11, 'World']],
    emptyTextGetStyledSegments: { threw: false, length: 0 }
  },
  hyperlinkValidation: {
    untouchedReadBack: { typeofVal: 'number', isNull: false, isMixed: false, objectTag: '[object Number]', value: 1 },
    httpsUrl: { threw: false, readBack: { type: 'URL', value: 'https://figma.com' } },
    schemelessUrl: { threw: true, error: 'in setRangeHyperlink: Unsupported or invalid hyperlink url' },
    javascriptUrl: { threw: true, error: 'in setRangeHyperlink: Unsupported or invalid hyperlink url' },
    invalidNodeTarget: {
      threw: false,
      readBack: { typeofVal: 'number', isNull: false, isMixed: false, objectTag: '[object Number]', value: 1 },
      segments: [{ start: 0, end: 10, hyperlink: null }]
    },
    validNodeTarget: { threw: false, readBackType: 'NODE', matchesRootId: true },
    clearUrlWithNull: {
      threw: false,
      segmentsBefore: [
        { start: 0, end: 5, hyperlink: { type: 'URL', value: 'https://figma.com' } },
        { start: 5, end: 10, hyperlink: null }
      ],
      readBackAfter: { typeofVal: 'number', isNull: false, isMixed: false, objectTag: '[object Number]', value: 1 },
      segmentsAfter: [{ start: 0, end: 10, hyperlink: null }]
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
