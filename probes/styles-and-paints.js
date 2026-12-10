// Figma Plugin Field Notes — Styles, Effects & Paints Probe
// Safe to run in a scratch dev plugin (probes/manifest.example.json), Scripter, or MCP figma_execute.
// Cleans up all created nodes and local styles in `finally` and logs JSON results.

function make1x1Png() {
  return new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10,
    0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119, 83, 222,
    0, 0, 0, 15, 73, 68, 65, 84, 120, 1, 1, 4, 0, 251, 255, 0, 255, 0, 0, 3, 1, 1, 0, 141, 29, 229, 130,
    0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
  ]);
}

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
  var createdStyles = [];

  try {
    root = figma.createFrame();
    root.name = '__field_notes_probe_styles__';
    figma.currentPage.appendChild(root);

    // 1. Sync style getters and setters vs async equivalents under dynamic-page
    var styleApis = {};
    var paintStyle = figma.createPaintStyle();
    paintStyle.name = '__fn_probe_paint__';
    paintStyle.paints = [{ type: 'SOLID', color: { r: 0.2, g: 0.4, b: 0.8 } }];
    createdStyles.push(paintStyle);

    var effectStyle = figma.createEffectStyle();
    effectStyle.name = '__fn_probe_effect__';
    effectStyle.effects = [{ type: 'LAYER_BLUR', radius: 4, visible: true }];
    createdStyles.push(effectStyle);

    var textStyle = figma.createTextStyle();
    textStyle.name = '__fn_probe_text__';
    createdStyles.push(textStyle);

    var rect = figma.createRectangle();
    root.appendChild(rect);
    var txt = figma.createText();
    root.appendChild(txt);

    try {
      figma.getLocalPaintStyles();
      styleApis.syncGetLocalPaintStyles = { threw: false };
    } catch (e) {
      styleApis.syncGetLocalPaintStyles = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      figma.getLocalTextStyles();
      styleApis.syncGetLocalTextStyles = { threw: false };
    } catch (e) {
      styleApis.syncGetLocalTextStyles = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      figma.getLocalEffectStyles();
      styleApis.syncGetLocalEffectStyles = { threw: false };
    } catch (e) {
      styleApis.syncGetLocalEffectStyles = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      rect.fillStyleId = paintStyle.id;
      styleApis.syncSetFillStyleId = { threw: false };
    } catch (e) {
      styleApis.syncSetFillStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      await rect.setFillStyleIdAsync(paintStyle.id);
      styleApis.asyncSetFillStyleId = { threw: false, matched: rect.fillStyleId === paintStyle.id };
    } catch (e) {
      styleApis.asyncSetFillStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      rect.strokeStyleId = paintStyle.id;
      styleApis.syncSetStrokeStyleId = { threw: false };
    } catch (e) {
      styleApis.syncSetStrokeStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      await rect.setStrokeStyleIdAsync(paintStyle.id);
      styleApis.asyncSetStrokeStyleId = { threw: false, matched: rect.strokeStyleId === paintStyle.id };
    } catch (e) {
      styleApis.asyncSetStrokeStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      rect.effectStyleId = effectStyle.id;
      styleApis.syncSetEffectStyleId = { threw: false };
    } catch (e) {
      styleApis.syncSetEffectStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      await rect.setEffectStyleIdAsync(effectStyle.id);
      styleApis.asyncSetEffectStyleId = { threw: false, matched: rect.effectStyleId === effectStyle.id };
    } catch (e) {
      styleApis.asyncSetEffectStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      txt.textStyleId = textStyle.id;
      styleApis.syncSetTextStyleId = { threw: false };
    } catch (e) {
      styleApis.syncSetTextStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
      await txt.setTextStyleIdAsync(textStyle.id);
      styleApis.asyncSetTextStyleId = { threw: false, matched: txt.textStyleId === textStyle.id };
    } catch (e) {
      styleApis.asyncSetTextStyleId = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.syncStyleApis = styleApis;

    // 2. Gradient paint validation (gradientTransform 2x3, RGBA alpha, minimum stops)
    var gradRect = figma.createRectangle();
    root.appendChild(gradRect);
    var gradCheck = {};

    try {
      gradRect.fills = [{
        type: 'GRADIENT_LINEAR',
        gradientStops: [
          { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
          { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }
        ]
      }];
      gradCheck.missingTransform = { threw: false };
    } catch (e) {
      gradCheck.missingTransform = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      gradRect.fills = [{
        type: 'GRADIENT_LINEAR',
        gradientTransform: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
        gradientStops: [
          { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
          { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }
        ]
      }];
      gradCheck.matrix3x3 = { threw: false };
    } catch (e) {
      gradCheck.matrix3x3 = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      gradRect.fills = [{
        type: 'GRADIENT_LINEAR',
        gradientTransform: [[1, 0, 0], [0, 1, 0]],
        gradientStops: [
          { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }
        ]
      }];
      gradCheck.singleStop = { threw: false };
    } catch (e) {
      gradCheck.singleStop = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      gradRect.fills = [{
        type: 'GRADIENT_LINEAR',
        gradientTransform: [[1, 0, 0], [0, 1, 0]],
        gradientStops: [
          { position: 0, color: { r: 1, g: 0, b: 0 } },
          { position: 1, color: { r: 0, g: 0, b: 1 } }
        ]
      }];
      gradCheck.rgbWithoutAlpha = { threw: false };
    } catch (e) {
      gradCheck.rgbWithoutAlpha = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      gradRect.fills = [{
        type: 'GRADIENT_LINEAR',
        gradientTransform: [[1, 0, 0], [0, 1, 0]],
        gradientStops: [
          { position: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
          { position: 1, color: { r: 0, g: 0, b: 1, a: 1 } }
        ]
      }];
      gradCheck.validGradient = {
        threw: false,
        readBackKeys: Object.keys(gradRect.fills[0]).sort()
      };
    } catch (e) {
      gradCheck.validGradient = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.gradientValidation = gradCheck;

    // 3. Effect validation (required fields on DROP_SHADOW and LAYER_BLUR)
    var effRect = figma.createRectangle();
    root.appendChild(effRect);
    var effCheck = {};

    try {
      effRect.effects = [{
        type: 'DROP_SHADOW',
        color: { r: 0, g: 0, b: 0, a: 0.25 },
        offset: { x: 0, y: 4 },
        radius: 8
      }];
      effCheck.dropShadowMissingVisibleAndBlendMode = { threw: false };
    } catch (e) {
      effCheck.dropShadowMissingVisibleAndBlendMode = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      effRect.effects = [{
        type: 'DROP_SHADOW',
        color: { r: 0, g: 0, b: 0 },
        offset: { x: 0, y: 4 },
        radius: 8,
        visible: true,
        blendMode: 'NORMAL'
      }];
      effCheck.dropShadowRgbWithoutAlpha = { threw: false };
    } catch (e) {
      effCheck.dropShadowRgbWithoutAlpha = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      effRect.effects = [{
        type: 'DROP_SHADOW',
        color: { r: 0, g: 0, b: 0, a: 0.25 },
        offset: { x: 0, y: 4 },
        radius: 8,
        visible: true,
        blendMode: 'NORMAL'
      }];
      effCheck.validDropShadow = {
        threw: false,
        readBackKeys: Object.keys(effRect.effects[0]).sort()
      };
    } catch (e) {
      effCheck.validDropShadow = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      effRect.effects = [{ type: 'LAYER_BLUR', radius: 4 }];
      effCheck.layerBlurMissingVisible = { threw: false };
    } catch (e) {
      effCheck.layerBlurMissingVisible = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.effectValidation = effCheck;

    // 4. IMAGE paint validation (invalid imageHash, missing scaleMode, imageTransform)
    var imgRect = figma.createRectangle();
    root.appendChild(imgRect);
    var imgPaintCheck = {};

    try {
      imgRect.fills = [{ type: 'IMAGE', imageHash: 'not-a-real-hash', scaleMode: 'FILL' }];
      imgPaintCheck.invalidImageHash = { threw: false };
    } catch (e) {
      imgPaintCheck.invalidImageHash = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var img = figma.createImage(make1x1Png());
    try {
      imgRect.fills = [{ type: 'IMAGE', imageHash: img.hash }];
      imgPaintCheck.missingScaleMode = { threw: false };
    } catch (e) {
      imgPaintCheck.missingScaleMode = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      imgRect.fills = [{
        type: 'IMAGE',
        imageHash: img.hash,
        scaleMode: 'FILL',
        imageTransform: [[1, 0, 0], [0, 1, 0]]
      }];
      imgPaintCheck.imageTransformOnFillMode = {
        threw: false,
        hasImageTransformOnReadBack: 'imageTransform' in imgRect.fills[0]
      };
    } catch (e) {
      imgPaintCheck.imageTransformOnFillMode = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      imgRect.fills = [{
        type: 'IMAGE',
        imageHash: img.hash,
        scaleMode: 'CROP',
        imageTransform: [[1, 0, 0], [0, 1, 0]]
      }];
      imgPaintCheck.validCropWithTransform = {
        threw: false,
        readBackKeys: Object.keys(imgRect.fills[0]).sort()
      };
    } catch (e) {
      imgPaintCheck.validCropWithTransform = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // Is a non-identity imageTransform kept with FILL? Compare against a FILL baseline (no transform
    // passed) and against CROP with the same transform.
    function readImagePaint(paintIn) {
      try {
        imgRect.fills = [paintIn];
        var p = imgRect.fills[0];
        return {
          threw: false,
          scaleMode: p.scaleMode,
          hasImageTransform: 'imageTransform' in p,
          imageTransform: 'imageTransform' in p ? p.imageTransform : null
        };
      } catch (e) {
        return { threw: true, error: e && e.message ? e.message : String(e) };
      }
    }
    var halfScale = [[0.5, 0, 0.25], [0, 0.5, 0.25]];
    imgPaintCheck.fillModeBaseline = readImagePaint({ type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL' });
    imgPaintCheck.nonIdentityTransformOnFillMode = readImagePaint({
      type: 'IMAGE', imageHash: img.hash, scaleMode: 'FILL', imageTransform: halfScale
    });
    imgPaintCheck.nonIdentityTransformOnCropMode = readImagePaint({
      type: 'IMAGE', imageHash: img.hash, scaleMode: 'CROP', imageTransform: halfScale
    });
    results.checks.imagePaintValidation = imgPaintCheck;

    // 5. moveLocalEffectStyleAfter across "/" folders, plus the paint-style call
    var styleMoves = {};
    try {
      var makeEffectStyle = function (name) {
        var s = figma.createEffectStyle();
        s.name = name;
        s.effects = [{ type: 'LAYER_BLUR', radius: 2, visible: true }];
        createdStyles.push(s);
        return s;
      };
      var folderAOne = makeEffectStyle('__fnMoveA/one');
      var folderATwo = makeEffectStyle('__fnMoveA/two');
      var folderBThree = makeEffectStyle('__fnMoveB/three');
      var noFolder = makeEffectStyle('__fnMoveLoose');
      var moveOrder = async function () {
        var all = await figma.getLocalEffectStylesAsync();
        return all.filter(function (s) { return s.name.indexOf('__fnMove') === 0; }).map(function (s) { return s.name; });
      };
      var tryMove = async function (fn) {
        var rec;
        try {
          fn();
          rec = { threw: false };
        } catch (e) {
          rec = { threw: true, error: e && e.message ? e.message : String(e) };
        }
        rec.order = await moveOrder();
        return rec;
      };
      styleMoves.initialOrder = await moveOrder();
      styleMoves.sameFolder = await tryMove(function () { figma.moveLocalEffectStyleAfter(folderAOne, folderATwo); });
      styleMoves.crossFolder = await tryMove(function () { figma.moveLocalEffectStyleAfter(folderAOne, folderBThree); });
      styleMoves.folderStyleAfterLoose = await tryMove(function () { figma.moveLocalEffectStyleAfter(folderBThree, noFolder); });
      styleMoves.looseAfterFolderStyle = await tryMove(function () { figma.moveLocalEffectStyleAfter(noFolder, folderATwo); });
      // A null reference, on the second style in its folder: to the start of the folder, or of all styles?
      styleMoves.nullReference = await tryMove(function () { figma.moveLocalEffectStyleAfter(folderAOne, null); });
      // The workaround: rename the style into the reference's folder, then move it
      styleMoves.renameThenMove = await tryMove(function () {
        folderAOne.name = '__fnMoveB/one';
        figma.moveLocalEffectStyleAfter(folderAOne, folderBThree);
      });

      var paintA = figma.createPaintStyle();
      paintA.name = '__fnMoveA/paint';
      createdStyles.push(paintA);
      var paintB = figma.createPaintStyle();
      paintB.name = '__fnMoveB/paint';
      createdStyles.push(paintB);
      try {
        figma.moveLocalPaintStyleAfter(paintA, paintB);
        styleMoves.paintCrossFolder = { threw: false };
      } catch (e) {
        styleMoves.paintCrossFolder = { threw: true, error: e && e.message ? e.message : String(e) };
      }
    } catch (e) {
      styleMoves.error = e && e.message ? e.message : String(e);
    }
    results.checks.styleMoveAcrossFolders = styleMoves;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    for (var i = 0; i < createdStyles.length; i++) {
      try { createdStyles[i].remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'styles-and-paints';
var EXPECTED = {
  syncStyleApis: {
    syncGetLocalPaintStyles: { threw: true, error: 'in getLocalPaintStyles: Cannot call with documentAccess: dynamic-page. Use figma.getLocalPaintStylesAsync instead.' },
    syncGetLocalTextStyles: { threw: true, error: 'in getLocalTextStyles: Cannot call with documentAccess: dynamic-page. Use figma.getLocalTextStylesAsync instead.' },
    syncGetLocalEffectStyles: { threw: true, error: 'in getLocalEffectStyles: Cannot call with documentAccess: dynamic-page. Use figma.getLocalEffectStylesAsync instead.' },
    syncSetFillStyleId: { threw: true, error: 'in set_fillStyleId: Cannot call with documentAccess: dynamic-page. Use node.setFillStyleIdAsync instead.' },
    asyncSetFillStyleId: { threw: false, matched: true },
    syncSetStrokeStyleId: { threw: true, error: 'in set_strokeStyleId: Cannot call with documentAccess: dynamic-page. Use node.setStrokeStyleIdAsync instead.' },
    asyncSetStrokeStyleId: { threw: false, matched: true },
    syncSetEffectStyleId: { threw: true, error: 'in set_effectStyleId: Cannot call with documentAccess: dynamic-page. Use node.setEffectStyleIdAsync instead.' },
    asyncSetEffectStyleId: { threw: false, matched: true },
    syncSetTextStyleId: { threw: true, error: 'in set_textStyleId: Cannot call with documentAccess: dynamic-page. Use node.setTextStyleIdAsync instead.' },
    asyncSetTextStyleId: { threw: false, matched: true }
  },
  gradientValidation: {
    missingTransform: {
      threw: true,
      error: 'in set_fills: Property "fills" failed validation: Expected [0].gradientTransform to be one of the following, but none matched:\n  Required value missing at [0].gradientTransform'
    },
    matrix3x3: {
      threw: true,
      error: 'in set_fills: Property "fills" failed validation: Expected [0].gradientTransform to be one of the following, but none matched:\n  Too big: expected array to have exactly 2 items at [0].gradientTransform\n  Expected object, received array at [0].gradientTransform'
    },
    singleStop: { threw: false },
    rgbWithoutAlpha: {
      threw: true,
      error: 'in set_fills: Property "fills" failed validation: Required value missing at [0].gradientStops[0].color.a\nRequired value missing at [0].gradientStops[1].color.a'
    },
    validGradient: {
      threw: false,
      readBackKeys: ['blendMode', 'gradientStops', 'gradientTransform', 'opacity', 'type', 'visible']
    }
  },
  effectValidation: {
    dropShadowMissingVisibleAndBlendMode: { threw: true },
    dropShadowRgbWithoutAlpha: { threw: true },
    validDropShadow: {
      threw: false,
      readBackKeys: ['blendMode', 'boundVariables', 'color', 'offset', 'radius', 'showShadowBehindNode', 'spread', 'type', 'visible']
    },
    layerBlurMissingVisible: { threw: true }
  },
  imagePaintValidation: {
    invalidImageHash: { threw: true, error: 'in set_fills: Invalid SHA1 hash' },
    missingScaleMode: {
      threw: true,
      error: 'in set_fills: Property "fills" failed validation: Invalid option: expected one of "FILL"|"FIT"|"CROP"|"TILE" at [0].scaleMode'
    },
    imageTransformOnFillMode: { threw: false, hasImageTransformOnReadBack: true },
    validCropWithTransform: {
      threw: false,
      readBackKeys: ['blendMode', 'filters', 'imageHash', 'imageTransform', 'opacity', 'scaleMode', 'scalingFactor', 'type', 'visible']
    },
    fillModeBaseline: { threw: false, scaleMode: 'FILL', hasImageTransform: true, imageTransform: [[1, 0, 0], [0, 1, 0]] },
    nonIdentityTransformOnFillMode: {
      threw: false,
      scaleMode: 'FILL',
      hasImageTransform: true,
      imageTransform: [[0.5, 0, 0.25], [0, 0.5, 0.25]]
    },
    nonIdentityTransformOnCropMode: {
      threw: false,
      scaleMode: 'CROP',
      hasImageTransform: true,
      imageTransform: [[0.5, 0, 0.25], [0, 0.5, 0.25]]
    }
  },
  styleMoveAcrossFolders: {
    initialOrder: ['__fnMoveLoose', '__fnMoveA/one', '__fnMoveA/two', '__fnMoveB/three'],
    sameFolder: {
      threw: false,
      order: ['__fnMoveLoose', '__fnMoveA/two', '__fnMoveA/one', '__fnMoveB/three']
    },
    crossFolder: {
      threw: true,
      error: 'in moveLocalEffectStyleAfter: Target and reference node must live in the same folder.',
      order: ['__fnMoveLoose', '__fnMoveA/two', '__fnMoveA/one', '__fnMoveB/three']
    },
    folderStyleAfterLoose: {
      threw: true,
      error: 'in moveLocalEffectStyleAfter: Target and reference node must live in the same folder.',
      order: ['__fnMoveLoose', '__fnMoveA/two', '__fnMoveA/one', '__fnMoveB/three']
    },
    looseAfterFolderStyle: {
      threw: true,
      error: 'in moveLocalEffectStyleAfter: Target and reference node must live in the same folder.',
      order: ['__fnMoveLoose', '__fnMoveA/two', '__fnMoveA/one', '__fnMoveB/three']
    },
    nullReference: {
      threw: false,
      order: ['__fnMoveLoose', '__fnMoveA/one', '__fnMoveA/two', '__fnMoveB/three']
    },
    renameThenMove: {
      threw: false,
      order: ['__fnMoveLoose', '__fnMoveB/three', '__fnMoveB/one', '__fnMoveA/two']
    },
    paintCrossFolder: {
      threw: true,
      error: 'in moveLocalPaintStyleAfter: Target and reference node must live in the same folder.'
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
