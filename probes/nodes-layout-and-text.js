// Figma Plugin Field Notes — Nodes, Layout & Text Probe
// Run in a scratch dev plugin, Scripter, or via figma_execute.
// Creates temporary nodes, cleans up all of them in finally, and logs JSON results.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  var orphanChild = null;
  try {
    root = figma.createFrame();
    root.name = '__field_notes_probe_layout__';
    root.resize(400, 300);

    // 1. Setting layoutSizingHorizontal = 'FILL' before appending to an auto-layout parent
    orphanChild = figma.createFrame();
    try {
      orphanChild.layoutSizingHorizontal = 'FILL';
      results.checks.fillBeforeAppend = { threw: false };
    } catch (e) {
      results.checks.fillBeforeAppend = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 2. Setting layoutSizingHorizontal = 'HUG' on a non-auto-layout frame
    var plainFrame = figma.createFrame();
    root.appendChild(plainFrame);
    try {
      plainFrame.layoutSizingHorizontal = 'HUG';
      results.checks.hugOnNonAutoLayout = { threw: false };
    } catch (e) {
      results.checks.hugOnNonAutoLayout = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 3. resize() resetting FILL and HUG back to FIXED
    var alParent = figma.createFrame();
    root.appendChild(alParent);
    alParent.layoutMode = 'HORIZONTAL';
    alParent.resize(300, 100);
    alParent.layoutSizingHorizontal = 'HUG';
    var hugBefore = alParent.layoutSizingHorizontal;
    var hugWidthBefore = alParent.width;
    alParent.resize(300, 100);
    var hugAfter = alParent.layoutSizingHorizontal;
    var hugWidthAfter = alParent.width;

    var alChild = figma.createFrame();
    alParent.appendChild(alChild);
    alChild.layoutSizingHorizontal = 'FILL';
    var fillBefore = alChild.layoutSizingHorizontal;
    var fillWidthBefore = alChild.width;
    alChild.resize(120, 40);
    var fillAfter = alChild.layoutSizingHorizontal;
    var fillWidthAfter = alChild.width;

    // A HUG frame with content, resized to a width it doesn't already have
    var hugFrame = figma.createFrame();
    root.appendChild(hugFrame);
    hugFrame.layoutMode = 'HORIZONTAL';
    var hugContent = figma.createFrame();
    hugFrame.appendChild(hugContent);
    hugContent.resize(50, 50);
    hugFrame.layoutSizingHorizontal = 'HUG';
    var hugChangeSizingBefore = hugFrame.layoutSizingHorizontal;
    var hugChangeWidthBefore = hugFrame.width;
    hugFrame.resize(hugChangeWidthBefore + 100, 100);
    var hugChange = {
      sizingBefore: hugChangeSizingBefore,
      widthBefore: hugChangeWidthBefore,
      requestedWidth: hugChangeWidthBefore + 100,
      sizingAfter: hugFrame.layoutSizingHorizontal,
      widthAfter: hugFrame.width
    };

    // A FILL child resized to the width it already has (only the height changes)
    var fixedParent = figma.createFrame();
    root.appendChild(fixedParent);
    fixedParent.layoutMode = 'HORIZONTAL';
    fixedParent.layoutSizingHorizontal = 'FIXED';
    fixedParent.resize(300, 100);
    var keepChild = figma.createFrame();
    fixedParent.appendChild(keepChild);
    keepChild.layoutSizingHorizontal = 'FILL';
    var keepSizingBefore = keepChild.layoutSizingHorizontal;
    var keepWidthBefore = keepChild.width;
    keepChild.resize(keepWidthBefore, 40);
    var fillKeepWidth = {
      sizingBefore: keepSizingBefore,
      widthBefore: keepWidthBefore,
      sizingAfter: keepChild.layoutSizingHorizontal,
      widthAfter: keepChild.width,
      heightAfter: keepChild.height
    };

    // Controlled pairs: identical setups, and each pair differs only in whether the resize changes the width
    function fillChildSetup() {
      var parent = figma.createFrame();
      root.appendChild(parent);
      parent.layoutMode = 'HORIZONTAL';
      parent.layoutSizingHorizontal = 'FIXED';
      parent.resize(300, 100);
      var kid = figma.createFrame();
      parent.appendChild(kid);
      kid.layoutSizingHorizontal = 'FILL';
      return kid;
    }
    function hugFrameSetup() {
      var frame = figma.createFrame();
      root.appendChild(frame);
      frame.layoutMode = 'HORIZONTAL';
      var content = figma.createFrame();
      frame.appendChild(content);
      content.resize(50, 50);
      frame.layoutSizingHorizontal = 'HUG';
      return frame;
    }
    function resizeAndRecord(node, newWidth, newHeight) {
      var rec = {
        sizingBefore: node.layoutSizingHorizontal,
        widthBefore: node.width,
        heightBefore: node.height,
        requested: [newWidth, newHeight]
      };
      node.resize(newWidth, newHeight);
      rec.sizingAfter = node.layoutSizingHorizontal;
      rec.widthAfter = node.width;
      rec.heightAfter = node.height;
      return rec;
    }
    var fillSame = fillChildSetup();
    var fillNew = fillChildSetup();
    var hugSame = hugFrameSetup();
    var hugNew = hugFrameSetup();
    var controlledPairs = {
      fillSameWidthNewHeight: resizeAndRecord(fillSame, fillSame.width, fillSame.height + 20),
      fillNewWidthNewHeight: resizeAndRecord(fillNew, fillNew.width - 100, fillNew.height + 20),
      hugSameWidthNewHeight: resizeAndRecord(hugSame, hugSame.width, hugSame.height + 20),
      hugNewWidthNewHeight: resizeAndRecord(hugNew, hugNew.width + 100, hugNew.height + 20)
    };
    results.checks.resizeResetsSizing = {
      controlledPairs: controlledPairs,
      fillBefore: fillBefore,
      fillAfter: fillAfter,
      hugBefore: hugBefore,
      hugAfter: hugAfter,
      hugWidthBefore: hugWidthBefore,
      hugWidthAfter: hugWidthAfter,
      fillWidthBefore: fillWidthBefore,
      fillWidthAfter: fillWidthAfter,
      hugResizedToNewWidth: hugChange,
      fillResizedToSameWidth: fillKeepWidth
    };

    // 4. Frozen/immutable fills, strokes, and effects arrays
    var rect = figma.createRectangle();
    root.appendChild(rect);
    rect.fills = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }];
    rect.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];
    rect.effects = [{ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.2 }, offset: { x: 0, y: 2 }, radius: 4, visible: true, blendMode: 'NORMAL' }];
    var frozenCheck = {};
    try { rect.fills[0].color.r = 0; frozenCheck.mutateFillsThrew = false; } catch (e) { frozenCheck.mutateFillsThrew = true; frozenCheck.mutateFillsError = e.message; }
    try { rect.fills.push({ type: 'SOLID', color: { r: 0, g: 1, b: 0 } }); frozenCheck.pushFillsThrew = false; } catch (e) { frozenCheck.pushFillsThrew = true; frozenCheck.pushFillsError = e.message; }
    try { rect.strokes.push({ type: 'SOLID', color: { r: 0, g: 1, b: 0 } }); frozenCheck.pushStrokesThrew = false; } catch (e) { frozenCheck.pushStrokesThrew = true; frozenCheck.pushStrokesError = e.message; }
    try { rect.effects.push(rect.effects[0]); frozenCheck.pushEffectsThrew = false; } catch (e) { frozenCheck.pushEffectsThrew = true; frozenCheck.pushEffectsError = e.message; }
    results.checks.frozenArrays = frozenCheck;

    // 5. Empty TextNode getRangeAllFontNames(0, 0) and unloaded default font
    var emptyText = figma.createText();
    root.appendChild(emptyText);
    var emptyTextCheck = {
      charactersLength: emptyText.characters.length,
      fontName: emptyText.fontName,
      validOnlyInFreshDevPluginRun: true
    };
    try {
      emptyTextCheck.rangeFonts = emptyText.getRangeAllFontNames(0, emptyText.characters.length);
      emptyTextCheck.rangeFontsThrew = false;
      emptyTextCheck.rangeFontsError = null;
    } catch (e) {
      emptyTextCheck.rangeFonts = null;
      emptyTextCheck.rangeFontsThrew = true;
      emptyTextCheck.rangeFontsError = e && e.message ? e.message : String(e);
    }
    try {
      emptyText.characters = 'x';
      emptyTextCheck.threw = false;
      emptyTextCheck.error = null;
    } catch (e) {
      emptyTextCheck.threw = true;
      emptyTextCheck.error = e && e.message ? e.message : String(e);
    }
    results.checks.emptyTextNodeFont = emptyTextCheck;

    // 6. figma.mixed on multi-style TextNode + space-sensitive font style names
    var regularFont = { family: 'Inter', style: 'Regular' };
    var semiBoldSpaced = { family: 'Inter', style: 'Semi Bold' };
    var semiBoldNoSpace = { family: 'Inter', style: 'SemiBold' };
    await figma.loadFontAsync(regularFont);
    try {
      await figma.loadFontAsync(semiBoldNoSpace);
      results.checks.fontNoSpace = { loaded: true };
    } catch (e) {
      results.checks.fontNoSpace = { loaded: false, error: e && e.message ? e.message : String(e) };
    }
    try {
      await figma.loadFontAsync(semiBoldSpaced);
      results.checks.fontWithSpace = { loaded: true };
    } catch (e) {
      results.checks.fontWithSpace = { loaded: false, error: e && e.message ? e.message : String(e) };
    }

    var textNode = figma.createText();
    root.appendChild(textNode);
    textNode.fontName = regularFont;
    textNode.characters = 'Hello World';
    if (results.checks.fontWithSpace.loaded) {
      textNode.setRangeFontName(6, 11, semiBoldSpaced);
      var fnVal = textNode.fontName;
      var mixedCheck = {
        isMixedSymbol: fnVal === figma.mixed,
        typeofFontName: typeof fnVal,
        rangeFonts: textNode.getRangeAllFontNames(0, textNode.characters.length)
      };
      try {
        await figma.loadFontAsync(fnVal);
        mixedCheck.loadMixedThrew = false;
      } catch (e) {
        mixedCheck.loadMixedThrew = true;
        mixedCheck.loadMixedError = e && e.message ? e.message : String(e);
      }
      results.checks.textMixedFontName = mixedCheck;
    }

    // 7. appendChild local coordinate preservation on reparenting
    var boxA = figma.createFrame();
    root.appendChild(boxA);
    boxA.x = 100;
    boxA.y = 50;
    boxA.resize(100, 100);
    var boxB = figma.createFrame();
    root.appendChild(boxB);
    boxB.x = 250;
    boxB.y = 80;
    boxB.resize(100, 100);
    var dot = figma.createRectangle();
    boxA.appendChild(dot);
    dot.x = 10;
    dot.y = 20;
    var absBefore = dot.absoluteBoundingBox ? { x: dot.absoluteBoundingBox.x, y: dot.absoluteBoundingBox.y } : null;
    boxB.appendChild(dot);
    var absAfter = dot.absoluteBoundingBox ? { x: dot.absoluteBoundingBox.x, y: dot.absoluteBoundingBox.y } : null;
    results.checks.reparentCoordinates = {
      localAfter: { x: dot.x, y: dot.y },
      absBefore: absBefore,
      absAfter: absAfter
    };

    // 8. absoluteRenderBounds on invisible node vs empty frame vs visible rectangle
    var emptyFrame = figma.createFrame();
    root.appendChild(emptyFrame);
    emptyFrame.fills = [];
    emptyFrame.resize(80, 40);
    var hiddenRect = figma.createRectangle();
    root.appendChild(hiddenRect);
    hiddenRect.visible = false;
    results.checks.renderBounds = {
      emptyFrameBoundingBox: emptyFrame.absoluteBoundingBox !== null,
      emptyFrameRenderBounds: emptyFrame.absoluteRenderBounds !== null,
      hiddenRectBoundingBox: hiddenRect.absoluteBoundingBox !== null,
      hiddenRectRenderBounds: hiddenRect.absoluteRenderBounds,
      visibleRectRenderBounds: rect.absoluteRenderBounds !== null
    };
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (orphanChild && !orphanChild.removed) {
      try { orphanChild.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'nodes-layout-and-text';
var EXPECTED = {
  fillBeforeAppend: { threw: true, error: 'in set_layoutSizingHorizontal: node must be an auto-layout frame or a child of an auto-layout frame' },
  hugOnNonAutoLayout: { threw: true, error: 'in set_layoutSizingHorizontal: node must be an auto-layout frame or a child of an auto-layout frame' },
  resizeResetsSizing: {
    controlledPairs: {
      fillSameWidthNewHeight: { sizingBefore: 'FILL', widthBefore: 300, heightBefore: 100, requested: [300, 120], sizingAfter: 'FILL', widthAfter: 300, heightAfter: 120 },
      fillNewWidthNewHeight: { sizingBefore: 'FILL', widthBefore: 300, heightBefore: 100, requested: [200, 120], sizingAfter: 'FIXED', widthAfter: 200, heightAfter: 120 },
      hugSameWidthNewHeight: { sizingBefore: 'HUG', widthBefore: 50, heightBefore: 100, requested: [50, 120], sizingAfter: 'HUG', widthAfter: 50, heightAfter: 120 },
      hugNewWidthNewHeight: { sizingBefore: 'HUG', widthBefore: 50, heightBefore: 100, requested: [150, 120], sizingAfter: 'FIXED', widthAfter: 150, heightAfter: 120 }
    },
    fillBefore: 'FILL',
    fillAfter: 'FIXED',
    hugBefore: 'HUG',
    hugAfter: 'HUG',
    hugWidthBefore: 300,
    hugWidthAfter: 300,
    fillWidthBefore: 100,
    fillWidthAfter: 120,
    hugResizedToNewWidth: { sizingBefore: 'HUG', widthBefore: 50, requestedWidth: 150, sizingAfter: 'FIXED', widthAfter: 150 },
    fillResizedToSameWidth: { sizingBefore: 'FILL', widthBefore: 300, sizingAfter: 'FILL', widthAfter: 300, heightAfter: 40 }
  },
  frozenArrays: {
    mutateFillsThrew: true,
    mutateFillsError: "'r' is read-only",
    pushFillsThrew: true,
    pushFillsError: 'object is not extensible',
    pushStrokesThrew: true,
    pushStrokesError: 'object is not extensible',
    pushEffectsThrew: true,
    pushEffectsError: 'object is not extensible'
  },
  emptyTextNodeFont: {
    charactersLength: 0,
    fontName: { family: 'Inter', style: 'Regular', variationSettings: { slnt: 0, wght: 400 } },
    validOnlyInFreshDevPluginRun: true,
    rangeFonts: null,
    rangeFontsThrew: true,
    rangeFontsError: "in getRangeAllFontNames: Empty range selected. 'end' must be greater than 'start'",
    threw: true,
    error: 'in set_characters: Cannot write to node with unloaded font "Inter Regular". Please call figma.loadFontAsync({ family: "Inter", style: "Regular" }) and await the returned promise first.'
  },
  fontNoSpace: { loaded: false, error: 'The font "Inter SemiBold" could not be loaded' },
  fontWithSpace: { loaded: true },
  textMixedFontName: {
    isMixedSymbol: true,
    typeofFontName: 'symbol',
    rangeFonts: [
      { family: 'Inter', style: 'Regular', variationSettings: { slnt: 0, wght: 400 } },
      { family: 'Inter', style: 'Semi Bold', variationSettings: { slnt: 0, wght: 600 } }
    ],
    loadMixedThrew: true,
    loadMixedError: 'in loadFontAsync: Cannot unwrap symbol'
  },
  reparentCoordinates: {
    localAfter: { x: 10, y: 20 },
    absBefore: { x: 110, y: 70 },
    absAfter: { x: 260, y: 100 }
  },
  renderBounds: {
    emptyFrameBoundingBox: true,
    emptyFrameRenderBounds: true,
    hiddenRectBoundingBox: true,
    hiddenRectRenderBounds: null,
    visibleRectRenderBounds: true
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
