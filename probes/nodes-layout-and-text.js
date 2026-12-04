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
    alParent.resize(300, 100);
    var hugAfter = alParent.layoutSizingHorizontal;

    var alChild = figma.createFrame();
    alParent.appendChild(alChild);
    alChild.layoutSizingHorizontal = 'FILL';
    var fillBefore = alChild.layoutSizingHorizontal;
    alChild.resize(120, 40);
    var fillAfter = alChild.layoutSizingHorizontal;
    results.checks.resizeResetsSizing = {
      fillBefore: fillBefore,
      fillAfter: fillAfter,
      hugBefore: hugBefore,
      hugAfter: hugAfter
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

    // 5. figma.mixed on multi-style TextNode + space-sensitive font style names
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

    // 6. appendChild local coordinate preservation on reparenting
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

    // 7. absoluteRenderBounds on invisible node vs empty frame vs visible rectangle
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
  } finally {
    if (orphanChild && !orphanChild.removed) {
      try { orphanChild.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  console.log(JSON.stringify(results, null, 2));
  return results;
}

runProbe();
