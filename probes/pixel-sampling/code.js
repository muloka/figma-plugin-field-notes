// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI; ui.html decodes the exports)
// Figma Plugin Field Notes — Pixel Sampling Probe
// Builds small scenes on the current page, exports each one as a 1x PNG with exportAsync, and has ui.html decode
// the PNG on a canvas and read chosen pixels. Each pixel is classed by its dominant channel ('red', 'green',
// 'blue', 'white' or 'other'), since the export's colour handling can shift exact values; the raw RGBA is kept
// next to each class. Run once in a Design file: it logs the JSON and shows it with a Copy JSON button, and its
// Close button closes the plugin. Sections 1 and 2 are summarised here; sections 3 to 12 have their own comments.
//   - effectStackOrder: which of two opaque, overlapping drop shadows paints on top, red listed first and then
//     blue listed first.
//   - boundStrokeExplicitModeFirst: a stroke bound to a two-mode COLOR variable (A red, B blue; the paint passed
//     in is green), on a child added to a frame whose explicit mode B was set first; again after clearing and
//     setting mode B once more; and on a control frame whose child was bound before mode B was set.
// Caveat: an export is its own render, and may not match what the canvas draws. If a result looks off, set
// KEEP = true below and run again. The scenes then stay on the canvas as frames named "fn pixel probe · …"
// (sections 3 to 12 in sections), with the "__fn_pixel_probe__" collections and styles for comparison by eye;
// delete them by hand afterwards. With KEEP = false the probe removes everything it made.

var KEEP = false;

var NAME = 'fn pixel probe';
var COLLECTION_NAME = '__fn_pixel_probe__';
var UI_READY_MS = 10000;
var SAMPLE_MS = 10000;
var RED = { r: 1, g: 0, b: 0 };
var GREEN = { r: 0, g: 1, b: 0 };
var BLUE = { r: 0, g: 0, b: 1 };
var WHITE = { r: 1, g: 1, b: 1 };

var results = {
  meta: {
    editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
    apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
    mode: typeof figma.mode === 'string' ? figma.mode : null,
    keep: KEEP
  },
  checks: {},
  scratchCleanupOk: true
};

// Read by the cleanup in runProbe()'s finally, so declared up here.
var createdNodes = [];
var collection = null;
var variable = null;
var modeNames = {};

var uiReady = false;
var uiReadyWaiters = [];
var pendingSamples = {};
var nextSampleId = 1;

function errText(e) { return e && e.message ? e.message : String(e); }
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function round3(n) { return typeof n === 'number' ? Math.round(n * 1000) / 1000 : n; }

// Dominant-channel class of a 0–255 RGBA pixel.
function classOf(r, g, b, a) {
  if (a < 128) return 'other';
  if (r >= 200 && g >= 200 && b >= 200) return 'white';
  var ranked = [['red', r], ['green', g], ['blue', b]].sort(function (x, y) { return y[1] - x[1]; });
  if (ranked[0][1] >= 128 && ranked[0][1] - ranked[1][1] >= 80) return ranked[0][0];
  return 'other';
}

// The same class for an API colour with 0–1 channels.
function classOfColor(c) {
  if (!c || typeof c.r !== 'number') return null;
  return classOf(c.r * 255, c.g * 255, c.b * 255, typeof c.a === 'number' ? c.a * 255 : 255);
}

function roundColor(c) {
  if (!c || typeof c.r !== 'number') return c === undefined ? null : c;
  var out = { r: round3(c.r), g: round3(c.g), b: round3(c.b) };
  if (typeof c.a === 'number') out.a = round3(c.a);
  return out;
}

function solid(c) { return [{ type: 'SOLID', color: { r: c.r, g: c.g, b: c.b } }]; }

function status(text) {
  try { figma.ui.postMessage({ type: 'STATUS', text: text }); } catch (_) {}
}

function makeFrame(name, w, h, x, y) {
  var frame = figma.createFrame();
  createdNodes.push(frame);
  frame.name = name;
  frame.resize(w, h);
  frame.fills = solid(WHITE);
  frame.clipsContent = true;
  frame.x = x;
  frame.y = y;
  return frame;
}

function waitForUi() {
  if (uiReady) return Promise.resolve();
  return Promise.race([
    new Promise(function (resolve) { uiReadyWaiters.push(resolve); }),
    wait(UI_READY_MS)
  ]);
}

// Export `node` as a 1x PNG of exactly its bounds, have ui.html read the pixels at `points` (node coordinates),
// and return { image, classes, rgba }, or { error } / { exportError } when a step fails.
async function sampleNode(node, points) {
  var rec = {};
  if (!uiReady) {
    rec.error = 'ui.html never sent UI_READY';
    return rec;
  }
  var bytes;
  try {
    bytes = await node.exportAsync({ format: 'PNG', useAbsoluteBounds: true, constraint: { type: 'SCALE', value: 1 } });
  } catch (e) {
    // The frames clip and have no effects of their own, so their render bounds are their bounds anyway.
    rec.absoluteBoundsExportError = errText(e);
    try {
      bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: 1 } });
    } catch (e2) {
      rec.exportError = errText(e2);
      return rec;
    }
  }
  var id = nextSampleId++;
  var reply = await Promise.race([
    new Promise(function (resolve) {
      pendingSamples[id] = resolve;
      figma.ui.postMessage({ type: 'SAMPLE', id: id, bytes: bytes, nodeWidth: node.width, nodeHeight: node.height, points: points });
    }),
    wait(SAMPLE_MS).then(function () { return { timedOut: true }; })
  ]);
  delete pendingSamples[id];
  if (reply.timedOut) {
    rec.error = 'no SAMPLED reply after ' + SAMPLE_MS / 1000 + ' s';
    return rec;
  }
  if (reply.error) {
    rec.error = reply.error;
    return rec;
  }
  rec.image = { width: reply.width, height: reply.height, decodedWith: reply.decodedWith };
  rec.classes = {};
  rec.rgba = {};
  points.forEach(function (p) {
    var px = reply.rgba ? reply.rgba[p.name] : null;
    rec.rgba[p.name] = px || null;
    rec.classes[p.name] = px ? classOf(px[0], px[1], px[2], px[3]) : null;
  });
  return rec;
}

function shadow(c) {
  return {
    type: 'DROP_SHADOW',
    color: { r: c.r, g: c.g, b: c.b, a: 1 },
    offset: { x: 60, y: 60 },
    radius: 0,
    spread: 0,
    visible: true,
    blendMode: 'NORMAL'
  };
}

function effectColors(node) {
  return node.effects.map(function (e) { return classOfColor(e.color); });
}

// 1. Effect stack order: a green 80×80 rect at (30, 30) in a white 200×200 frame, with two opaque drop shadows
//    at the same (60, 60) offset, so they cover (90–170, 90–170). Red is listed first and blue second, then the
//    order is swapped. shadowOnly (150, 150) is covered by both shadows and not the rect, so its colour says
//    which shadow paints on top; rect and background are controls. onTop is 'first' when the shadow listed
//    first in effects shows there both times, 'last' when the one listed last does, 'unclear' otherwise.
async function probeEffectStackOrder(x, y) {
  var rec = {};
  try {
    var frame = makeFrame(NAME + ' · shadows blue then red', 200, 200, x, y);
    var rect = figma.createRectangle();
    frame.appendChild(rect);
    rect.x = 30;
    rect.y = 30;
    rect.resize(80, 80);
    rect.fills = solid(GREEN);
    var points = [
      { name: 'shadowOnly', x: 150, y: 150 },
      { name: 'rect', x: 50, y: 50 },
      { name: 'background', x: 180, y: 20 }
    ];
    var firstClass = null;
    var swappedClass = null;
    try {
      rect.effects = [shadow(RED), shadow(BLUE)];
      rec.redFirst = { effectsOrder: effectColors(rect), pixel: await sampleNode(frame, points) };
      firstClass = rec.redFirst.pixel.classes ? rec.redFirst.pixel.classes.shadowOnly : null;
      if (KEEP) {
        var copy = frame.clone();
        createdNodes.push(copy);
        copy.name = NAME + ' · shadows red then blue';
        copy.y = y + 240;
      }
    } catch (e) {
      rec.redFirstError = errText(e);
    }
    try {
      rect.effects = [shadow(BLUE), shadow(RED)];
      rec.blueFirst = { effectsOrder: effectColors(rect), pixel: await sampleNode(frame, points) };
      swappedClass = rec.blueFirst.pixel.classes ? rec.blueFirst.pixel.classes.shadowOnly : null;
    } catch (e) {
      rec.blueFirstError = errText(e);
    }
    rec.onTop = firstClass === 'red' && swappedClass === 'blue' ? 'first'
      : firstClass === 'blue' && swappedClass === 'red' ? 'last'
      : 'unclear';
  } catch (e) {
    rec.error = errText(e);
  }
  results.checks.effectStackOrder = rec;
}

function modeLabel(modeId) {
  if (modeId === undefined || modeId === null) return null;
  return Object.prototype.hasOwnProperty.call(modeNames, modeId) ? modeNames[modeId] : 'unknown mode';
}

// setExplicitVariableModeForCollection / clearExplicitVariableModeForCollection take the collection; older
// typings took its id. Try the collection first and return which form worked.
function setExplicit(node, modeId) {
  try {
    node.setExplicitVariableModeForCollection(collection, modeId);
    return 'collection';
  } catch (e1) {
    try {
      node.setExplicitVariableModeForCollection(collection.id, modeId);
      return 'collection id (the collection threw: ' + errText(e1) + ')';
    } catch (e2) {
      throw new Error('setExplicitVariableModeForCollection threw with the collection (' + errText(e1) + ') and with its id (' + errText(e2) + ')');
    }
  }
}

function clearExplicit(node) {
  try {
    node.clearExplicitVariableModeForCollection(collection);
    return 'collection';
  } catch (e1) {
    try {
      node.clearExplicitVariableModeForCollection(collection.id);
      return 'collection id (the collection threw: ' + errText(e1) + ')';
    } catch (e2) {
      throw new Error('clearExplicitVariableModeForCollection threw with the collection (' + errText(e1) + ') and with its id (' + errText(e2) + ')');
    }
  }
}

// An 80×80 rect at (20, 20) with no fill and an 8 px inside stroke, bound to the variable with a green paint.
function addBoundStrokeRect(frame) {
  var rect = figma.createRectangle();
  frame.appendChild(rect);
  rect.x = 20;
  rect.y = 20;
  rect.resize(80, 80);
  rect.fills = [];
  rect.strokeWeight = 8;
  rect.strokeAlign = 'INSIDE';
  rect.strokes = [figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: { r: GREEN.r, g: GREEN.g, b: GREEN.b } }, 'color', variable)];
  return rect;
}

// What the API says about the stroke, then the pixels now and 1 s later.
async function readStrokeStage(frame, rect, points) {
  var out = {};
  try {
    out.modes = {
      frameExplicit: modeLabel(frame.explicitVariableModes[collection.id]),
      rectResolved: modeLabel(rect.resolvedVariableModes[collection.id])
    };
  } catch (e) {
    out.modesError = errText(e);
  }
  try {
    var s = rect.strokes[0];
    out.strokeColor = roundColor(s.color);
    out.strokeColorClass = classOfColor(s.color);
    out.strokeBoundVariables = s.boundVariables || null;
  } catch (e) {
    out.strokeError = errText(e);
  }
  try {
    var resolved = variable.resolveForConsumer(rect);
    out.resolveForConsumer = { resolvedType: resolved.resolvedType, value: roundColor(resolved.value), valueClass: classOfColor(resolved.value) };
  } catch (e) {
    out.resolveError = errText(e);
  }
  out.pixel = await sampleNode(frame, points);
  await wait(1000);
  out.pixelAfter1s = await sampleNode(frame, points);
  return out;
}

// 2. Bound stroke on a frame whose explicit mode was set first. A collection with modes A and B and a COLOR
//    variable (A red, B blue). Frame F (white, 120×120): explicit mode B is set, then the child rect is added
//    and its stroke bound with a green paint (neither mode's value). Recorded: the modes, strokes[0].color and
//    boundVariables, resolveForConsumer(rect), and the pixel classes at stroke (24, 60), inside (60, 60) and
//    background (6, 6). Then F's explicit mode is cleared and set to B again, and the same is recorded. Control
//    frame G: the child is added and bound first, and mode B set after. Red pixels mean mode A, blue mode B,
//    green the paint passed in.
async function probeBoundStroke(x, y) {
  var rec = {};
  var points = [
    { name: 'stroke', x: 24, y: 60 },
    { name: 'inside', x: 60, y: 60 },
    { name: 'background', x: 6, y: 6 }
  ];
  try {
    collection = figma.variables.createVariableCollection(COLLECTION_NAME);
    var modeA = collection.modes[0].modeId;
    collection.renameMode(modeA, 'A');
    var modeB = collection.addMode('B');
    modeNames[modeA] = 'A';
    modeNames[modeB] = 'B';
    variable = figma.variables.createVariable('stroke', collection, 'COLOR');
    variable.setValueForMode(modeA, { r: RED.r, g: RED.g, b: RED.b, a: 1 });
    variable.setValueForMode(modeB, { r: BLUE.r, g: BLUE.g, b: BLUE.b, a: 1 });
    rec.setup = { modes: collection.modes.map(function (m) { return m.name; }) };
  } catch (e) {
    rec.setupError = errText(e);
    results.checks.boundStrokeExplicitModeFirst = rec;
    return;
  }

  var api = {};
  var f = null;
  var fRect = null;
  try {
    f = makeFrame(NAME + ' · mode B set first, then cleared and set again', 120, 120, x, y);
    api.setOnF = setExplicit(f, modeB);
    fRect = addBoundStrokeRect(f);
    rec.explicitFirst = await readStrokeStage(f, fRect, points);
  } catch (e) {
    rec.explicitFirstError = errText(e);
  }

  if (KEEP) {
    try {
      var kept = makeFrame(NAME + ' · mode B set first', 120, 120, x, y + 160);
      setExplicit(kept, modeB);
      addBoundStrokeRect(kept);
    } catch (e) {
      rec.keepError = errText(e);
    }
  }

  if (f && fRect) {
    try {
      api.clearOnF = clearExplicit(f);
      api.setAgainOnF = setExplicit(f, modeB);
      rec.afterClearAndReset = await readStrokeStage(f, fRect, points);
    } catch (e) {
      rec.afterClearAndResetError = errText(e);
    }
  }

  try {
    var g = makeFrame(NAME + ' · bound first, then mode B set', 120, 120, x + 160, y);
    var gRect = addBoundStrokeRect(g);
    api.setOnG = setExplicit(g, modeB);
    rec.controlBindFirst = await readStrokeStage(g, gRect, points);
  } catch (e) {
    rec.controlBindFirstError = errText(e);
  }

  rec.explicitModeApi = api;
  results.checks.boundStrokeExplicitModeFirst = rec;
}

var YELLOW = { r: 1, g: 1, b: 0 };
var MAGENTA = { r: 1, g: 0, b: 1 };
// The collections sections 3 to 12 make, removed in reverse order in runProbe()'s finally.
var aliasCollections = [];
// Section 3 runs passes 1 to TWO_COLLECTION_LAST_PASS. With KEEP = true, set it to 2 to leave the scenes on the
// canvas as they are after the second pass, before the clear-and-set fix.
var TWO_COLLECTION_LAST_PASS = 3;

// classOf() plus the two-channel colours section 3 uses ('yellow', and 'magenta' or 'cyan' if they turn up).
function classOfMixed(r, g, b, a) {
  if (a >= 128 && r >= 200 && g >= 200 && b < 80) return 'yellow';
  if (a >= 128 && r >= 200 && b >= 200 && g < 80) return 'magenta';
  if (a >= 128 && g >= 200 && b >= 200 && r < 80) return 'cyan';
  return classOf(r, g, b, a);
}

function classOfMixedColor(c) {
  if (!c || typeof c.r !== 'number') return null;
  return classOfMixed(c.r * 255, c.g * 255, c.b * 255, typeof c.a === 'number' ? c.a * 255 : 255);
}

// 3. The field setup behind a report of a stale bound stroke, followed step by step. Two collections:
//    Brand (One, Two) holds border/light (One red, Two blue), border/dark (One green, Two yellow) and
//    border/width (6); Theme (Light, Dark) holds border, an alias of border/light in Light and of border/dark in
//    Dark, and ring/offset (8). So the four mode combinations should draw four colours. In a section, each of
//    12 frames (kinds plain, ring and bottom × 4 combinations) gets explicit modes for both collections first.
//    Then an `element` frame is created inside it (resize, x/y, cornerRadius, fills = [], clipsContent = false).
//    For 'ring', ring/offset is read with resolveForConsumer(element) before binding, and a `focus-indicator`
//    frame is created inside the element, offset by that value. The stroked node gets a paint whose colour is
//    the default-modes value (red), bound with setBoundVariableForPaint and assigned, then strokeAlign, each
//    side's weight bound to border/width ('bottom' unbinds the other sides and sets them to 0), dashPattern and
//    strokeCap.
//    Pass 1 reads every frame. Pass 2 sets the same modes again and replaces each stroke the same way, like a
//    second run of the script. Pass 3 clears and sets each collection's mode on every frame except
//    'noExplicitModes', the fix used in the field. Each pass records, per frame, the colour class expected for
//    its modes, strokes[0].color, resolveForConsumer(), and the pixel on the stroke (each frame exported on its
//    own), straight away and 1 s later.
//    Five more Two/Dark frames, built like 'plain', isolate pass 2: 'strokeOnly' replaces the stroke without
//    setting the modes again, 'modesOnly' sets the modes again without replacing the stroke, 'clearFirst' sets
//    strokes = [] before the new stroke, 'resolvedColour' passes the node's resolved colour into the new paint,
//    and 'discardedReturn' assigns the paint passed in, not the one setBoundVariableForPaint returned (in passes
//    1 and 2). Three more check how general pass 2's result is, each re-bound in pass 2 with magenta passed in (no
//    mode draws magenta): 'noExplicitModes' (a frame with no explicit modes, so the default One/Light),
//    'fill' (the element's fill, Two/Dark) and 'brandOnly' (bound straight to border/dark, no alias, Two/Dark).
async function probeTwoCollectionAlias(x, y) {
  var rec = {};
  var brand, theme, brandOne, brandTwo, themeLight, themeDark, borderVar, widthVar, offsetVar, borderDark;
  var labels = {};
  function colorValue(c) { return { r: c.r, g: c.g, b: c.b, a: 1 }; }
  function label(coll, modeId) {
    if (modeId === undefined || modeId === null) return 'none';
    var key = coll.id + '|' + modeId;
    return Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : 'unknown mode';
  }
  try {
    brand = figma.variables.createVariableCollection(COLLECTION_NAME + ' brand');
    aliasCollections.push(brand);
    brandOne = brand.modes[0].modeId;
    brand.renameMode(brandOne, 'One');
    brandTwo = brand.addMode('Two');
    theme = figma.variables.createVariableCollection(COLLECTION_NAME + ' theme');
    aliasCollections.push(theme);
    themeLight = theme.modes[0].modeId;
    theme.renameMode(themeLight, 'Light');
    themeDark = theme.addMode('Dark');
    labels[brand.id + '|' + brandOne] = 'One';
    labels[brand.id + '|' + brandTwo] = 'Two';
    labels[theme.id + '|' + themeLight] = 'Light';
    labels[theme.id + '|' + themeDark] = 'Dark';
    var borderLight = figma.variables.createVariable('border/light', brand, 'COLOR');
    borderLight.setValueForMode(brandOne, colorValue(RED));
    borderLight.setValueForMode(brandTwo, colorValue(BLUE));
    borderDark = figma.variables.createVariable('border/dark', brand, 'COLOR');
    borderDark.setValueForMode(brandOne, colorValue(GREEN));
    borderDark.setValueForMode(brandTwo, colorValue(YELLOW));
    widthVar = figma.variables.createVariable('border/width', brand, 'FLOAT');
    widthVar.setValueForMode(brandOne, 6);
    widthVar.setValueForMode(brandTwo, 6);
    borderVar = figma.variables.createVariable('border', theme, 'COLOR');
    borderVar.setValueForMode(themeLight, figma.variables.createVariableAlias(borderLight));
    borderVar.setValueForMode(themeDark, figma.variables.createVariableAlias(borderDark));
    offsetVar = figma.variables.createVariable('ring/offset', theme, 'FLOAT');
    offsetVar.setValueForMode(themeLight, 8);
    offsetVar.setValueForMode(themeDark, 8);
    rec.setup = {
      brandModes: brand.modes.map(function (m) { return m.name; }),
      themeModes: theme.modes.map(function (m) { return m.name; }),
      lastPass: TWO_COLLECTION_LAST_PASS
    };
  } catch (e) {
    rec.setupError = errText(e);
    results.checks.boundStrokeTwoCollectionAlias = rec;
    return;
  }

  var container = null;
  try {
    container = figma.createSection();
    createdNodes.push(container);
    container.name = NAME + ' · two collections with an alias';
    container.x = x;
    container.y = y;
    container.resizeWithoutConstraints(580, 720);
    container.fills = solid(WHITE);
  } catch (e) {
    rec.sectionError = errText(e);
    container = makeFrame(NAME + ' · two collections with an alias (frame, not section)', 580, 720, x, y);
  }
  rec.containerType = container.type;

  var combos = [
    { name: 'One/Light', brand: brandOne, theme: themeLight, expected: 'red' },
    { name: 'Two/Light', brand: brandTwo, theme: themeLight, expected: 'blue' },
    { name: 'One/Dark', brand: brandOne, theme: themeDark, expected: 'green' },
    { name: 'Two/Dark', brand: brandTwo, theme: themeDark, expected: 'yellow' }
  ];
  var sides = ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];

  // The field script's stroke steps, on entry.target. `passColor` is the literal colour put in the paint. The
  // 'fill' kind binds the target's fill instead and stops there.
  function applyStroke(entry, passColor) {
    var t = entry.target;
    var c = passColor || RED;
    var paint = { type: 'SOLID', color: { r: c.r, g: c.g, b: c.b }, opacity: 1 };
    var returned = figma.variables.setBoundVariableForPaint(paint, 'color', entry.variable || borderVar);
    if (entry.kind === 'fill') {
      t.fills = [returned];
      return;
    }
    t.strokes = [entry.kind === 'discardedReturn' ? paint : returned];
    t.strokeAlign = 'INSIDE';
    sides.forEach(function (field) {
      if (entry.kind !== 'bottom' || field === 'strokeBottomWeight') {
        t.setBoundVariable(field, widthVar);
      } else {
        t.setBoundVariable(field, null);
        t[field] = 0;
      }
    });
    t.dashPattern = [];
    t.strokeCap = 'NONE';
  }

  function setModes(entry) {
    entry.frame.setExplicitVariableModeForCollection(brand, entry.combo.brand);
    entry.frame.setExplicitVariableModeForCollection(theme, entry.combo.theme);
  }

  function build(kind, combo, col, row, variable) {
    var entry = { name: kind + ' ' + combo.name, kind: kind, combo: combo, errors: [], variable: variable || borderVar };
    try {
      var f = figma.createFrame();
      container.appendChild(f);
      f.name = NAME + ' · ' + entry.name;
      f.resize(120, 120);
      f.x = 20 + col * 140;
      f.y = 20 + row * 140;
      f.fills = solid(WHITE);
      f.clipsContent = false;
      entry.frame = f;
      if (kind !== 'noExplicitModes') setModes(entry);
      var el = figma.createFrame();
      f.appendChild(el);
      el.name = 'element';
      el.resize(80, 80);
      el.x = 20;
      el.y = 20;
      el.cornerRadius = 8;
      el.fills = [];
      el.clipsContent = false;
      entry.target = el;
      // Sample points are in the frame's own coordinates, since each frame is exported on its own.
      if (kind === 'ring') {
        var offset = offsetVar.resolveForConsumer(el);
        entry.offsetReadBeforeBinding = offset ? offset.value : null;
        var o = offset && typeof offset.value === 'number' ? offset.value : 8;
        var ring = figma.createFrame();
        el.appendChild(ring);
        ring.name = 'focus-indicator';
        ring.resize(80 + 2 * o, 80 + 2 * o);
        ring.x = -o;
        ring.y = -o;
        ring.cornerRadius = 8 + o;
        ring.fills = [];
        entry.target = ring;
        entry.point = { x: 20 - o + 3, y: 60 };
      } else if (kind === 'fill') {
        entry.point = { x: 60, y: 60 };
      } else if (kind === 'bottom') {
        entry.point = { x: 60, y: 97 };
        entry.unusedSidePoint = { x: 23, y: 60 };
      } else {
        entry.point = { x: 23, y: 60 };
      }
      applyStroke(entry);
    } catch (e) {
      entry.errors.push(errText(e));
    }
    return entry;
  }

  var entries = [];
  ['plain', 'ring', 'bottom'].forEach(function (kind, row) {
    combos.forEach(function (combo, col) { entries.push(build(kind, combo, col, row)); });
  });
  var isolation = ['strokeOnly', 'modesOnly', 'clearFirst', 'resolvedColour'].map(function (kind, col) {
    return build(kind, combos[3], col, 3);
  });
  var discarded = build('discardedReturn', combos[3], 0, 4);
  var generality = [
    build('noExplicitModes', combos[0], 1, 4),
    build('fill', combos[3], 2, 4),
    build('brandOnly', combos[3], 3, 4, borderDark)
  ];
  var everything = entries.concat(isolation, [discarded], generality);

  function strokeWeights(t) {
    try {
      return [t.strokeTopWeight, t.strokeRightWeight, t.strokeBottomWeight, t.strokeLeftWeight];
    } catch (e) {
      return errText(e);
    }
  }

  async function sampleAll() {
    var out = {};
    for (var i = 0; i < everything.length; i++) {
      var en = everything[i];
      if (!en.frame || !en.point) continue;
      var points = [{ name: 'stroke', x: en.point.x, y: en.point.y }];
      if (en.unusedSidePoint) points.push({ name: 'unusedSide', x: en.unusedSidePoint.x, y: en.unusedSidePoint.y });
      out[en.name] = await sampleNode(en.frame, points);
    }
    return out;
  }

  async function readPass(withWeights) {
    var now = await sampleAll();
    await wait(1000);
    var later = await sampleAll();
    var out = { frames: {}, mismatches: [], isolation: {}, generality: {} };
    function pixelClass(sample, point) {
      var px = sample && sample.rgba ? sample.rgba[point] : null;
      return px ? classOfMixed(px[0], px[1], px[2], px[3]) : null;
    }
    function readOne(en) {
      var r = { expected: en.combo.expected };
      try {
        r.frameModes = label(brand, en.frame.explicitVariableModes[brand.id]) + '/' + label(theme, en.frame.explicitVariableModes[theme.id]);
        var resolvedModes = en.target.resolvedVariableModes;
        r.nodeModes = label(brand, resolvedModes[brand.id]) + '/' + label(theme, resolvedModes[theme.id]);
      } catch (e) {
        r.modesError = errText(e);
      }
      var strokeRgb = null;
      try {
        var s = en.target[en.kind === 'fill' ? 'fills' : 'strokes'][0];
        strokeRgb = roundColor(s.color);
        r.strokeColor = classOfMixedColor(s.color);
        r.bound = !!(s.boundVariables && s.boundVariables.color);
      } catch (e) {
        r.strokeError = errText(e);
      }
      try {
        r.resolved = classOfMixedColor(en.variable.resolveForConsumer(en.target).value);
      } catch (e) {
        r.resolveError = errText(e);
      }
      var sampleNow = now[en.name];
      r.pixel = pixelClass(sampleNow, 'stroke');
      r.pixelAfter1s = pixelClass(later[en.name], 'stroke');
      if (en.unusedSidePoint) r.unusedSidePixel = pixelClass(sampleNow, 'unusedSide');
      if (sampleNow && (sampleNow.error || sampleNow.exportError)) r.sampleError = sampleNow.error || sampleNow.exportError;
      if (withWeights) {
        if (en.kind !== 'fill') r.strokeWeights = en.target ? strokeWeights(en.target) : null;
        r.image = sampleNow && sampleNow.image ? sampleNow.image.width + 'x' + sampleNow.image.height : null;
      }
      if (en.offsetReadBeforeBinding !== undefined) r.offsetReadBeforeBinding = en.offsetReadBeforeBinding;
      if (en.errors.length) r.errors = en.errors.splice(0);
      var off = [r.strokeColor, r.resolved, r.pixel, r.pixelAfter1s].some(function (v) { return v !== r.expected; });
      if (off) {
        r.strokeRgb = strokeRgb;
        r.pixelRgba = sampleNow && sampleNow.rgba ? sampleNow.rgba.stroke : null;
      }
      return { r: r, off: off };
    }
    entries.forEach(function (en) {
      var one = readOne(en);
      out.frames[en.name] = one.r;
      if (one.off) out.mismatches.push(en.name);
    });
    isolation.forEach(function (en) { out.isolation[en.kind] = readOne(en).r; });
    out.discardedReturn = readOne(discarded).r;
    generality.forEach(function (en) { out.generality[en.kind] = readOne(en).r; });
    return out;
  }

  rec.pass1FirstRun = await readPass(true);

  if (TWO_COLLECTION_LAST_PASS >= 2) {
    everything.forEach(function (en) {
      if (!en.frame || !en.target) return;
      try {
        if (en.kind === 'strokeOnly') {
          applyStroke(en);
        } else if (en.kind === 'modesOnly') {
          setModes(en);
        } else if (en.kind === 'clearFirst') {
          setModes(en);
          en.target.strokes = [];
          applyStroke(en);
        } else if (en.kind === 'resolvedColour') {
          setModes(en);
          applyStroke(en, borderVar.resolveForConsumer(en.target).value);
        } else if (en.kind === 'noExplicitModes' || en.kind === 'fill' || en.kind === 'brandOnly') {
          applyStroke(en, MAGENTA);
        } else {
          setModes(en);
          applyStroke(en);
        }
      } catch (e) {
        en.errors.push(errText(e));
      }
    });
    rec.pass2SecondRun = await readPass(false);
  }

  if (TWO_COLLECTION_LAST_PASS >= 3) {
    everything.forEach(function (en) {
      if (!en.frame || en.kind === 'noExplicitModes') return;
      try {
        en.frame.clearExplicitVariableModeForCollection(brand);
        en.frame.setExplicitVariableModeForCollection(brand, en.combo.brand);
        en.frame.clearExplicitVariableModeForCollection(theme);
        en.frame.setExplicitVariableModeForCollection(theme, en.combo.theme);
      } catch (e) {
        en.errors.push(errText(e));
      }
    });
    rec.pass3ClearAndSet = await readPass(false);
  }

  results.checks.boundStrokeTwoCollectionAlias = rec;
}

// When true, the probe builds nothing: it reads the frames section 4 left on the canvas in an earlier run with
// KEEP = true, after the file was closed and reopened. That run's JSON is reported, not ingested. Delete what the
// KEEP run left (every section's frames and the "__fn_pixel_probe__" collections) by hand afterwards.
var REBIND_READ_EXISTING = false;
var REBIND_SECTION = NAME + ' · binding again';
var REBIND_KINDS = ['sameVar', 'differentVar', 'unboundNewPaint', 'unboundOwnPaint', 'fillSameVar', 'fillClearFirst',
  'repairStale', 'clearKeepsProps', 'replaceKeepsProps'];

function rebindCase(kind) {
  var isFill = kind.indexOf('fill') === 0;
  // The two *KeepsProps cases have an outside stroke and are only read through the API, so no sample point.
  var point = /KeepsProps$/.test(kind) ? null : isFill ? { x: 60, y: 60 } : { x: 23, y: 60 };
  return { kind: kind, isFill: isFill, point: point, errors: [] };
}

// Reads each case's first paint (stroke, or fill for the fill cases): its colour class, the name of the variable
// its colour is bound to, that variable's resolveForConsumer() class, and the pixel on the paint straight away
// and 1 s later.
async function rebindRead(cases) {
  var now = {};
  var later = {};
  var i;
  for (i = 0; i < cases.length; i++) {
    if (cases[i].frame && cases[i].point) now[cases[i].kind] = await sampleNode(cases[i].frame, [{ name: 'paint', x: cases[i].point.x, y: cases[i].point.y }]);
  }
  await wait(1000);
  for (i = 0; i < cases.length; i++) {
    if (cases[i].frame && cases[i].point) later[cases[i].kind] = await sampleNode(cases[i].frame, [{ name: 'paint', x: cases[i].point.x, y: cases[i].point.y }]);
  }
  function pixelClass(sample) {
    var px = sample && sample.rgba ? sample.rgba.paint : null;
    return px ? classOfMixed(px[0], px[1], px[2], px[3]) : null;
  }
  var out = {};
  for (i = 0; i < cases.length; i++) {
    var c = cases[i];
    var r = {};
    if (!c.target) {
      r.missing = true;
      out[c.kind] = r;
      continue;
    }
    var paint = null;
    try {
      var list = c.isFill ? c.target.fills : c.target.strokes;
      r.paints = list.length;
      paint = list.length ? list[0] : null;
    } catch (e) {
      r.readError = errText(e);
    }
    if (paint) {
      r.color = classOfMixedColor(paint.color);
      var alias = paint.boundVariables ? paint.boundVariables.color : null;
      r.boundTo = null;
      if (alias) {
        try {
          var v = await figma.variables.getVariableByIdAsync(alias.id);
          r.boundTo = v ? v.name : 'missing variable';
          if (v) r.resolved = classOfMixedColor(v.resolveForConsumer(c.target).value);
        } catch (e) {
          r.resolveError = errText(e);
        }
      }
    }
    if (c.point) {
      r.pixel = pixelClass(now[c.kind]);
      r.pixelAfter1s = pixelClass(later[c.kind]);
      var s = now[c.kind];
      if (s && (s.error || s.exportError)) r.sampleError = s.error || s.exportError;
    }
    if (c.errors.length) r.errors = c.errors.splice(0);
    out[c.kind] = r;
  }
  return out;
}

// 4. Binding a paint again: the cases section 3 left open. One collection with one mode holds a (blue), b (green)
//    and width (6). In a section, each case is a white 120×120 frame with an 80×80 `element` frame inside, stroked
//    on the inside with weight 6, or filled for the fill cases. No explicit modes and no aliases. Each new paint
//    passed to setBoundVariableForPaint is red, which no variable resolves to, so a bound paint that reads or
//    draws red kept the colour passed in; yellow is a plain paint with no binding, which unboundOwnPaint passes. Pass 1 sets each case up, pass 2 does the step under test, and pass
//    3 repairs repairStale and leaves the rest alone, to show whether they hold. Each pass records what
//    rebindRead() reads.
//    - sameVar: bound to a, then bound to a again (section 3's result, as a control).
//    - differentVar: bound to a, then bound to b.
//    - unboundNewPaint: a plain yellow stroke, then a new red paint bound to a.
//    - unboundOwnPaint: a plain yellow stroke, then the node's own paint bound to a, through a copy of `strokes`
//      (the safe pattern in the first entry of notes/variables-and-tokens.md).
//    - fillSameVar: a fill bound to a, then bound to a again.
//    - fillClearFirst: a fill bound to a, then fills = [] before binding to a again.
//    - repairStale: bound to a, bound to a again, then in pass 3 strokes = [] and bound to a once more.
//    - clearKeepsProps: a stroke bound to a, with strokeAlign OUTSIDE, each side's weight bound to width,
//      dashPattern [6, 4], strokeCap ROUND and strokeJoin ROUND. Pass 2 sets strokes = [] and reads those
//      properties, then assigns a new paint bound to a and reads them again.
//    - replaceKeepsProps: the same setup, the control for clearKeepsProps. Pass 2 assigns a new paint bound to b
//      without clearing first, and reads the properties.
async function probeRebind(x, y) {
  var rec = {};
  var aVar, bVar, widthV;
  try {
    var coll = figma.variables.createVariableCollection(COLLECTION_NAME + ' rebind');
    aliasCollections.push(coll);
    var m = coll.modes[0].modeId;
    aVar = figma.variables.createVariable('a', coll, 'COLOR');
    aVar.setValueForMode(m, { r: 0, g: 0, b: 1, a: 1 });
    bVar = figma.variables.createVariable('b', coll, 'COLOR');
    bVar.setValueForMode(m, { r: 0, g: 1, b: 0, a: 1 });
    widthV = figma.variables.createVariable('width', coll, 'FLOAT');
    widthV.setValueForMode(m, 6);
  } catch (e) {
    rec.setupError = errText(e);
    results.checks.boundPaintRebind = rec;
    return;
  }

  var container = null;
  try {
    container = figma.createSection();
    createdNodes.push(container);
    container.name = REBIND_SECTION;
    container.x = x;
    container.y = y;
    container.resizeWithoutConstraints(580, 440);
    container.fills = solid(WHITE);
  } catch (e) {
    rec.sectionError = errText(e);
    container = makeFrame(REBIND_SECTION + ' (frame, not section)', 580, 440, x, y);
  }

  var sides = ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];
  function redBoundTo(variable) {
    return figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 1 }, 'color', variable);
  }
  function setStroke(t, paint) {
    t.strokes = [paint];
    t.strokeAlign = 'INSIDE';
    t.strokeWeight = 6;
  }
  function step(c, fn) {
    if (!c.target) return;
    try { fn(c.target); } catch (e) { c.errors.push(errText(e)); }
  }
  function props(t) {
    var out = {};
    function get(name, fn) {
      try { out[name] = fn(); } catch (e) { out[name] = 'threw: ' + errText(e); }
    }
    get('strokes', function () { return t.strokes.length; });
    get('strokeAlign', function () { return t.strokeAlign; });
    get('weights', function () { return sides.map(function (f) { return t[f]; }); });
    get('weightBindings', function () {
      var bv = t.boundVariables || {};
      return sides.map(function (f) {
        var al = Array.isArray(bv[f]) ? bv[f][0] : bv[f];
        return al ? (al.id === widthV.id ? 'width' : 'other') : null;
      });
    });
    get('dashPattern', function () { return t.dashPattern.slice(); });
    get('strokeCap', function () { return t.strokeCap === figma.mixed ? 'mixed' : t.strokeCap; });
    get('strokeJoin', function () { return t.strokeJoin === figma.mixed ? 'mixed' : t.strokeJoin; });
    return out;
  }

  var cases = REBIND_KINDS.map(function (kind, i) {
    var c = rebindCase(kind);
    try {
      var f = figma.createFrame();
      container.appendChild(f);
      f.name = NAME + ' · ' + kind;
      f.resize(120, 120);
      f.x = 20 + (i % 4) * 140;
      f.y = 20 + Math.floor(i / 4) * 140;
      f.fills = solid(WHITE);
      f.clipsContent = true;
      var el = figma.createFrame();
      f.appendChild(el);
      el.name = 'element';
      el.resize(80, 80);
      el.x = 20;
      el.y = 20;
      el.fills = [];
      el.clipsContent = false;
      c.frame = f;
      c.target = el;
    } catch (e) {
      c.errors.push(errText(e));
    }
    return c;
  });
  function byKind(kind) { return cases.filter(function (c) { return c.kind === kind; })[0]; }

  // Pass 1: set each case up.
  cases.forEach(function (c) {
    if (c.kind === 'unboundNewPaint' || c.kind === 'unboundOwnPaint') {
      step(c, function (t) { setStroke(t, { type: 'SOLID', color: { r: 1, g: 1, b: 0 }, opacity: 1 }); });
    } else if (c.isFill) {
      step(c, function (t) { t.fills = [redBoundTo(aVar)]; });
    } else if (c.kind === 'clearKeepsProps' || c.kind === 'replaceKeepsProps') {
      step(c, function (t) { t.strokes = [redBoundTo(aVar)]; });
      step(c, function (t) { t.strokeAlign = 'OUTSIDE'; });
      step(c, function (t) { sides.forEach(function (f) { t.setBoundVariable(f, widthV); }); });
      step(c, function (t) { t.dashPattern = [6, 4]; });
      step(c, function (t) { t.strokeCap = 'ROUND'; });
      step(c, function (t) { t.strokeJoin = 'ROUND'; });
    } else {
      step(c, function (t) { setStroke(t, redBoundTo(aVar)); });
    }
  });
  var keep = byKind('clearKeepsProps');
  rec.clearKeepsProps = { before: keep.target ? props(keep.target) : null };
  var replace = byKind('replaceKeepsProps');
  rec.replaceKeepsProps = { before: replace.target ? props(replace.target) : null };
  rec.pass1Setup = await rebindRead(cases);

  // Pass 2: the step under test.
  cases.forEach(function (c) {
    if (c.kind === 'sameVar' || c.kind === 'repairStale' || c.kind === 'unboundNewPaint') {
      step(c, function (t) { setStroke(t, redBoundTo(aVar)); });
    } else if (c.kind === 'differentVar') {
      step(c, function (t) { setStroke(t, redBoundTo(bVar)); });
    } else if (c.kind === 'unboundOwnPaint') {
      step(c, function (t) {
        var copy = t.strokes.slice();
        copy[0] = figma.variables.setBoundVariableForPaint(copy[0], 'color', aVar);
        t.strokes = copy;
      });
    } else if (c.kind === 'fillSameVar') {
      step(c, function (t) { t.fills = [redBoundTo(aVar)]; });
    } else if (c.kind === 'fillClearFirst') {
      step(c, function (t) {
        t.fills = [];
        t.fills = [redBoundTo(aVar)];
      });
    } else if (c.kind === 'clearKeepsProps') {
      step(c, function (t) { t.strokes = []; });
      rec.clearKeepsProps.afterClear = c.target ? props(c.target) : null;
      step(c, function (t) { t.strokes = [redBoundTo(aVar)]; });
      rec.clearKeepsProps.afterNewPaint = c.target ? props(c.target) : null;
    } else if (c.kind === 'replaceKeepsProps') {
      step(c, function (t) { t.strokes = [redBoundTo(bVar)]; });
      rec.replaceKeepsProps.afterReplace = c.target ? props(c.target) : null;
    }
  });
  rec.pass2BindAgain = await rebindRead(cases);

  // Pass 3: repair the stale case; leave the rest alone.
  step(byKind('repairStale'), function (t) {
    t.strokes = [];
    setStroke(t, redBoundTo(aVar));
  });
  rec.pass3Repair = await rebindRead(cases);

  results.checks.boundPaintRebind = rec;
}

// The REBIND_READ_EXISTING run: find section 4's kept frames on the current page and read them.
async function readKeptRebind() {
  var rec = {};
  var section = null;
  try {
    section = figma.currentPage.findOne(function (n) { return n.name === REBIND_SECTION; });
  } catch (e) {
    rec.findError = errText(e);
  }
  rec.sectionFound = !!section;
  if (section) {
    var cases = REBIND_KINDS.map(function (kind) {
      var c = rebindCase(kind);
      c.frame = section.findChild(function (n) { return n.name === NAME + ' · ' + kind; });
      c.target = c.frame ? c.frame.findChild(function (n) { return n.name === 'element'; }) : null;
      return c;
    });
    rec.read = await rebindRead(cases);
  }
  results.checks.boundPaintRebindKept = rec;
}

// The shape valuesByMode reads back for a composed colour: 'alias' for an alias part, the rounded colour, or the
// number.
function composedShape(v) {
  if (v === null || typeof v !== 'object') return v === undefined ? null : v;
  if (v.type === 'VARIABLE_ALIAS') return 'alias';
  if (typeof v.r === 'number') return roundColor(v);
  if ('color' in v || 'opacity' in v) return { color: composedShape(v.color), opacity: composedShape(v.opacity) };
  return Object.keys(v).sort();
}

// 5. Composed colours: a COLOR variable whose value is { color, opacity }, a colour at an opacity percentage
//    (VariableComposedColor). Either part, or both, must be an alias. A primitives collection with one mode holds
//    blue (opaque), semi (blue at alpha 0.5), nearly (blue at alpha 0.99), red and pct40 (FLOAT 40); a second
//    collection, with modes One and Two, holds accent (blue in One, red in Two). Each case is a variable in the
//    primitives collection, bound with setBoundVariableForPaint to the fill of a 40×40 rectangle in its own white
//    60×60 frame. Each case records the value valuesByMode reads back, resolveForConsumer(rect), the fill's colour
//    and opacity, and the pixel at the rectangle's centre. pixelAlpha is the alpha the pixel implies over white,
//    from the two channels the base colour lacks, rounded to 0.05; pixelRgba is the raw pixel.
//    - opaque50, opaque0, opaque100: blue at 50, 0 and 100.
//    - opacityAlias40: a literal blue at the pct40 alias.
//    - semi80, semi30, semi100: semi at 80, 30 and 100. 80 can't tell "the opacity is ignored" from "the
//      smaller wins"; 30 can.
//    - nearly50: nearly at 50.
//    - literalSemiAlias40: a literal blue at alpha 0.5, at the pct40 alias.
//    - crossCollection: accent at 50, in a frame whose explicit mode for the second collection is Two (red).
//    - paintOpacity: blue at 50, bound to a paint passed in with opacity 0.3.
//    - paintOpacityOpaque: blue at 100, bound to a paint passed in with opacity 0.3.
async function probeComposedColor(x, y) {
  var rec = { cases: {} };
  var prims, accents, two, blueV, semiV, nearlyV, redV, pctV, accentV;
  try {
    prims = figma.variables.createVariableCollection(COLLECTION_NAME + ' composed');
    aliasCollections.push(prims);
    var pm = prims.modes[0].modeId;
    blueV = figma.variables.createVariable('blue', prims, 'COLOR');
    blueV.setValueForMode(pm, { r: 0, g: 0, b: 1, a: 1 });
    semiV = figma.variables.createVariable('semi', prims, 'COLOR');
    semiV.setValueForMode(pm, { r: 0, g: 0, b: 1, a: 0.5 });
    nearlyV = figma.variables.createVariable('nearly', prims, 'COLOR');
    nearlyV.setValueForMode(pm, { r: 0, g: 0, b: 1, a: 0.99 });
    redV = figma.variables.createVariable('red', prims, 'COLOR');
    redV.setValueForMode(pm, { r: 1, g: 0, b: 0, a: 1 });
    pctV = figma.variables.createVariable('pct40', prims, 'FLOAT');
    pctV.setValueForMode(pm, 40);
    accents = figma.variables.createVariableCollection(COLLECTION_NAME + ' composed accents');
    aliasCollections.push(accents);
    var one = accents.modes[0].modeId;
    accents.renameMode(one, 'One');
    two = accents.addMode('Two');
    accentV = figma.variables.createVariable('accent', accents, 'COLOR');
    accentV.setValueForMode(one, figma.variables.createVariableAlias(blueV));
    accentV.setValueForMode(two, figma.variables.createVariableAlias(redV));
  } catch (e) {
    rec.setupError = errText(e);
    results.checks.composedColor = rec;
    return;
  }
  function alias(v) { return figma.variables.createVariableAlias(v); }
  var cases = [
    ['opaque50', { color: alias(blueV), opacity: 50 }, 'blue'],
    ['opaque0', { color: alias(blueV), opacity: 0 }, 'blue'],
    ['opaque100', { color: alias(blueV), opacity: 100 }, 'blue'],
    ['opacityAlias40', { color: { r: 0, g: 0, b: 1 }, opacity: alias(pctV) }, 'blue'],
    ['semi80', { color: alias(semiV), opacity: 80 }, 'blue'],
    ['semi30', { color: alias(semiV), opacity: 30 }, 'blue'],
    ['semi100', { color: alias(semiV), opacity: 100 }, 'blue'],
    ['nearly50', { color: alias(nearlyV), opacity: 50 }, 'blue'],
    ['literalSemiAlias40', { color: { r: 0, g: 0, b: 1, a: 0.5 }, opacity: alias(pctV) }, 'blue'],
    ['crossCollection', { color: alias(accentV), opacity: 50 }, 'red'],
    ['paintOpacity', { color: alias(blueV), opacity: 50 }, 'blue'],
    ['paintOpacityOpaque', { color: alias(blueV), opacity: 100 }, 'blue']
  ];

  var container = null;
  try {
    container = figma.createSection();
    createdNodes.push(container);
    container.name = NAME + ' · composed colours';
    container.x = x;
    container.y = y;
    container.resizeWithoutConstraints(580, 200);
    container.fills = solid(WHITE);
  } catch (e) {
    rec.sectionError = errText(e);
    container = makeFrame(NAME + ' · composed colours (frame, not section)', 580, 200, x, y);
  }

  var built = [];
  for (var i = 0; i < cases.length; i++) {
    var name = cases[i][0];
    var c = { name: name, base: cases[i][2], out: {} };
    rec.cases[name] = c.out;
    try {
      var v = figma.variables.createVariable('composed/' + name, prims, 'COLOR');
      try {
        v.setValueForMode(prims.modes[0].modeId, cases[i][1]);
      } catch (e) {
        c.out.setError = errText(e);
        continue;
      }
      c.out.stored = composedShape(v.valuesByMode[prims.modes[0].modeId]);
      var f = figma.createFrame();
      container.appendChild(f);
      f.name = NAME + ' · ' + name;
      f.resize(60, 60);
      f.x = 20 + (i % 7) * 80;
      f.y = 20 + Math.floor(i / 7) * 80;
      f.fills = solid(WHITE);
      f.clipsContent = true;
      if (name === 'crossCollection') f.setExplicitVariableModeForCollection(accents, two);
      var r = figma.createRectangle();
      f.appendChild(r);
      r.resize(40, 40);
      r.x = 10;
      r.y = 10;
      var passed = { type: 'SOLID', color: { r: 0, g: 1, b: 0 }, opacity: /^paintOpacity/.test(name) ? 0.3 : 1 };
      r.fills = [figma.variables.setBoundVariableForPaint(passed, 'color', v)];
      c.variable = v;
      c.frame = f;
      c.rect = r;
      built.push(c);
    } catch (e) {
      c.out.error = errText(e);
    }
  }

  for (var j = 0; j < built.length; j++) {
    var b = built[j];
    try {
      var res = b.variable.resolveForConsumer(b.rect).value;
      b.out.resolved = roundColor(res);
      var fill = b.rect.fills[0];
      b.out.fillColor = roundColor(fill.color);
      b.out.fillOpacity = round3(fill.opacity);
    } catch (e) {
      b.out.readError = errText(e);
    }
    var sample = await sampleNode(b.frame, [{ name: 'centre', x: 30, y: 30 }]);
    var px = sample && sample.rgba ? sample.rgba.centre : null;
    if (px) {
      // Over white, a base colour at alpha a leaves 255 * (1 - a) in the channels it lacks.
      var lacking = b.base === 'red' ? (px[1] + px[2]) / 2 : (px[0] + px[1]) / 2;
      b.out.pixelAlpha = Math.round((1 - lacking / 255) * 20) / 20;
      b.out.pixelClass = classOfMixed(px[0], px[1], px[2], px[3]);
      b.out.pixelRgba = px;
    } else {
      b.out.sampleError = sample ? sample.error || sample.exportError || 'no pixel' : 'no sample';
    }
  }
  results.checks.composedColor = rec;
}

// 6. Opacity bound to a FLOAT variable: is the variable's value read as a fraction (0 to 1, like node.opacity) or
//    as a percentage? The string-id-forms probe bound opacity to 0.5 and read node.opacity 0.005. A collection
//    with one mode holds one FLOAT variable per case. Each case is an opaque blue 40×40 rectangle in its own
//    white 60×60 frame, with the rectangle's opacity bound with setBoundVariable('opacity', v). Each case records
//    the value valuesByMode reads back, resolveForConsumer(rect), whether the binding is there, rect.opacity, and
//    the pixel at the rectangle's centre. pixelAlpha is the alpha the pixel implies over white, from the red and
//    green channels, rounded to 0.01 (an 8-bit channel can't show less than about 0.004); pixelRgba is the raw
//    pixel.
//    - direct50: no variable, rect.opacity = 0.5 (the control).
//    - var50, varHalf, var1, var100: the variable at 50, 0.5, 1 and 100.
//    - var150, varMinus10: the variable outside 0 to 100.
//    - unbindNull: bound to a variable at 50, then setBoundVariable('opacity', null).
async function probeOpacityVariable(x, y) {
  var rec = { cases: {} };
  var coll, m;
  try {
    coll = figma.variables.createVariableCollection(COLLECTION_NAME + ' opacity');
    aliasCollections.push(coll);
    m = coll.modes[0].modeId;
  } catch (e) {
    rec.setupError = errText(e);
    results.checks.opacityVariable = rec;
    return;
  }
  var cases = [
    ['direct50', null],
    ['var50', 50],
    ['varHalf', 0.5],
    ['var1', 1],
    ['var100', 100],
    ['var150', 150],
    ['varMinus10', -10],
    ['unbindNull', 50]
  ];

  var container = null;
  try {
    container = figma.createSection();
    createdNodes.push(container);
    container.name = NAME + ' · opacity variable';
    container.x = x;
    container.y = y;
    container.resizeWithoutConstraints(580, 200);
    container.fills = solid(WHITE);
  } catch (e) {
    rec.sectionError = errText(e);
    container = makeFrame(NAME + ' · opacity variable (frame, not section)', 580, 200, x, y);
  }

  var built = [];
  for (var i = 0; i < cases.length; i++) {
    var name = cases[i][0];
    var c = { name: name, out: {} };
    rec.cases[name] = c.out;
    try {
      var f = figma.createFrame();
      container.appendChild(f);
      f.name = NAME + ' · ' + name;
      f.resize(60, 60);
      f.x = 20 + (i % 7) * 80;
      f.y = 20 + Math.floor(i / 7) * 80;
      f.fills = solid(WHITE);
      f.clipsContent = true;
      var r = figma.createRectangle();
      f.appendChild(r);
      r.resize(40, 40);
      r.x = 10;
      r.y = 10;
      r.fills = solid(BLUE);
      c.frame = f;
      c.rect = r;
      if (cases[i][1] === null) {
        r.opacity = 0.5;
      } else {
        var v = figma.variables.createVariable('opacity/' + name, coll, 'FLOAT');
        try {
          v.setValueForMode(m, cases[i][1]);
        } catch (e) {
          c.out.setError = errText(e);
          continue;
        }
        c.variable = v;
        c.out.stored = v.valuesByMode[m];
        try {
          r.setBoundVariable('opacity', v);
        } catch (e) {
          c.out.bindError = errText(e);
          continue;
        }
        if (name === 'unbindNull') {
          c.out.opacityWhileBound = round3(r.opacity);
          try {
            r.setBoundVariable('opacity', null);
          } catch (e) {
            c.out.unbindError = errText(e);
          }
        }
      }
      built.push(c);
    } catch (e) {
      c.out.error = errText(e);
    }
  }

  for (var j = 0; j < built.length; j++) {
    var b = built[j];
    try {
      if (b.variable) b.out.resolved = round3(b.variable.resolveForConsumer(b.rect).value);
      var bv = b.rect.boundVariables || {};
      b.out.bound = !!bv.opacity;
      b.out.nodeOpacity = round3(b.rect.opacity);
    } catch (e) {
      b.out.readError = errText(e);
    }
    var sample = await sampleNode(b.frame, [{ name: 'centre', x: 30, y: 30 }]);
    var px = sample && sample.rgba ? sample.rgba.centre : null;
    if (px) {
      // Over white, blue at alpha a leaves 255 * (1 - a) in the red and green channels.
      b.out.pixelAlpha = Math.round((1 - (px[0] + px[1]) / 2 / 255) * 100) / 100;
      b.out.pixelClass = classOfMixed(px[0], px[1], px[2], px[3]);
      b.out.pixelRgba = px;
    } else {
      b.out.sampleError = sample ? sample.error || sample.exportError || 'no pixel' : 'no sample';
    }
  }
  results.checks.opacityVariable = rec;
}

// A copy of a paint with some fields replaced, like { ...paint, opacity: 0.5 }.
function copyWith(paint, fields) {
  return Object.assign({}, paint, fields);
}

// Section 7's reading of a case's first paint (its fill, or its stroke).
async function readBoundOpacity(c) {
  var r = {};
  try {
    var list = c.isFill ? c.rect.fills : c.rect.strokes;
    r.paints = list.length;
    var p = list.length ? list[0] : null;
    if (p) {
      r.opacity = round3(p.opacity);
      r.color = classOfMixedColor(p.color);
      r.bound = !!(p.boundVariables && p.boundVariables.color);
    }
    var res = c.variable.resolveForConsumer(c.rect).value;
    r.resolved = classOfMixedColor({ r: res.r, g: res.g, b: res.b });
    r.resolvedAlpha = round3(res.a);
  } catch (e) {
    r.readError = errText(e);
  }
  var s = await sampleNode(c.frame, [{ name: 'paint', x: c.point.x, y: c.point.y }]);
  var px = s && s.rgba ? s.rgba.paint : null;
  if (px) {
    r.pixel = classOfMixed(px[0], px[1], px[2], px[3]);
    // Over white, a colour at alpha a leaves 255 * (1 - a) in its lowest channel (all three for black).
    r.pixelAlpha = Math.round((1 - Math.min(px[0], px[1], px[2]) / 255) * 20) / 20;
    r.pixelRgba = px;
  } else {
    r.sampleError = s ? s.error || s.exportError || 'no pixel' : 'no sample';
  }
  if (c.errors.length) r.errors = c.errors.splice(0);
  return r;
}

// 7. Opacity on a bound paint (issue #6, part 1). One collection with modes Light and Dark holds a COLOR
//    variable for each case and paint, so a value change touches one case only, and base, an opaque blue that
//    composed aliases. Each case runs twice, on a fill and on a stroke. In a section, each is a white 60×60 frame
//    with a 40×40 rectangle inside, filled, or with no fill and a 12 px inside stroke. A paint passed to
//    setBoundVariableForPaint is black unless the case says otherwise, so a colour class of 'other' (black)
//    means it kept the colour passed in. After each step, readBoundOpacity() records the paint's opacity, its
//    colour class, whether its colour is still bound, the class and alpha resolveForConsumer() gives, and the
//    pixel on the paint: its class, and pixelAlpha, the alpha over white (1 - lowest channel / 255, to 0.05).
//    - newBinding (blue): a paint with opacity 0.5, bound and assigned. returnedOpacity is the opacity of the
//      paint setBoundVariableForPaint returns.
//    - sameAssignment (blue): a paint bound and assigned as a copy with opacity 0.5, in one assignment.
//    - assignAgain (blue): bound and assigned; then the node's own paint assigned again as a copy with opacity
//      0.5, read straight away and 1 s later.
//    - bindAgain (blue): bound and assigned; then a blue paint with opacity 0.5 bound to the same variable and
//      assigned.
//    - modeSwitch (blue in Light, red in Dark), in a frame with explicit mode Light: assignAgain's steps, then
//      explicit mode Dark, then Light again.
//    - valueChange (the same values and mode): assignAgain's steps, then the Light value set to green.
//    - otherModeValueChange (the same): assignAgain's steps, then the Dark value, which the frame doesn't use,
//      set to green.
//    - composed ({ color: base, opacity: 50 }): a paint with opacity 0.9, bound and assigned; then the node's
//      own paint assigned again as a copy with opacity 0.9.
//    - translucent (blue at alpha 0.5, not composed): bound and assigned.
//    - staleValueChange (blue): bound and assigned; bound again with red passed in, which section 4 showed
//      keeps red; then the Light value set to green.
async function probeBoundPaintOpacity(x, y) {
  var rec = { fill: {}, stroke: {} };
  var coll, light, dark, base;
  try {
    coll = figma.variables.createVariableCollection(COLLECTION_NAME + ' paint opacity');
    aliasCollections.push(coll);
    light = coll.modes[0].modeId;
    coll.renameMode(light, 'Light');
    dark = coll.addMode('Dark');
    base = figma.variables.createVariable('base', coll, 'COLOR');
    base.setValueForMode(light, { r: 0, g: 0, b: 1, a: 1 });
    base.setValueForMode(dark, { r: 0, g: 0, b: 1, a: 1 });
  } catch (e) {
    rec.setupError = errText(e);
    results.checks.boundPaintOpacity = rec;
    return;
  }
  var OPAQUE_BLUE = { r: 0, g: 0, b: 1, a: 1 };
  var OPAQUE_RED = { r: 1, g: 0, b: 0, a: 1 };
  var OPAQUE_GREEN = { r: 0, g: 1, b: 0, a: 1 };
  var NAMES = ['newBinding', 'sameAssignment', 'assignAgain', 'bindAgain', 'modeSwitch', 'valueChange',
    'otherModeValueChange', 'composed', 'translucent', 'staleValueChange'];
  var THEMED = { modeSwitch: true, valueChange: true, otherModeValueChange: true };

  var container = null;
  try {
    container = figma.createSection();
    createdNodes.push(container);
    container.name = NAME + ' · bound-paint opacity';
    container.x = x;
    container.y = y;
    container.resizeWithoutConstraints(820, 180);
    container.fills = solid(WHITE);
  } catch (e) {
    rec.sectionError = errText(e);
    container = makeFrame(NAME + ' · bound-paint opacity (frame, not section)', 820, 180, x, y);
  }

  var cases = [];
  ['fill', 'stroke'].forEach(function (paintKind, row) {
    NAMES.forEach(function (name, i) {
      var c = { name: name, isFill: paintKind === 'fill', errors: [], out: {} };
      c.point = c.isFill ? { x: 30, y: 30 } : { x: 16, y: 30 };
      rec[paintKind][name] = c.out;
      try {
        var v = figma.variables.createVariable(paintKind + '/' + name, coll, 'COLOR');
        var lightValue = OPAQUE_BLUE;
        var darkValue = OPAQUE_BLUE;
        if (name === 'composed') {
          lightValue = darkValue = { color: figma.variables.createVariableAlias(base), opacity: 50 };
        } else if (name === 'translucent') {
          lightValue = darkValue = { r: 0, g: 0, b: 1, a: 0.5 };
        } else if (THEMED[name]) {
          darkValue = OPAQUE_RED;
        }
        v.setValueForMode(light, lightValue);
        v.setValueForMode(dark, darkValue);
        var f = figma.createFrame();
        container.appendChild(f);
        f.name = NAME + ' · ' + paintKind + ' · ' + name;
        f.resize(60, 60);
        f.x = 20 + i * 80;
        f.y = 20 + row * 80;
        f.fills = solid(WHITE);
        f.clipsContent = true;
        if (THEMED[name]) f.setExplicitVariableModeForCollection(coll, light);
        var r = figma.createRectangle();
        f.appendChild(r);
        r.resize(40, 40);
        r.x = 10;
        r.y = 10;
        if (!c.isFill) {
          // Set once, before any paint, so no later step touches the stroke's other properties.
          r.fills = [];
          r.strokeWeight = 12;
          r.strokeAlign = 'INSIDE';
        }
        c.variable = v;
        c.frame = f;
        c.rect = r;
        cases.push(c);
      } catch (e) {
        c.out.setupError = errText(e);
      }
    });
  });

  function paintOf(c) { return (c.isFill ? c.rect.fills : c.rect.strokes)[0]; }
  function assign(c, paint) {
    if (c.isFill) c.rect.fills = [paint];
    else c.rect.strokes = [paint];
  }
  function bind(c, passed) { return figma.variables.setBoundVariableForPaint(passed, 'color', c.variable); }
  function black(opacity) {
    var p = { type: 'SOLID', color: { r: 0, g: 0, b: 0 } };
    if (opacity !== undefined) p.opacity = opacity;
    return p;
  }
  function step(c, fn) {
    try { fn(); } catch (e) { c.errors.push(errText(e)); }
  }

  for (var i = 0; i < cases.length; i++) {
    var c = cases[i];
    var out = c.out;
    if (c.name === 'newBinding') {
      step(c, function () {
        var bound = bind(c, black(0.5));
        out.returnedOpacity = round3(bound.opacity);
        assign(c, bound);
      });
      out.bound = await readBoundOpacity(c);
    } else if (c.name === 'sameAssignment') {
      step(c, function () { assign(c, copyWith(bind(c, black()), { opacity: 0.5 })); });
      out.bound = await readBoundOpacity(c);
    } else if (c.name === 'bindAgain') {
      step(c, function () { assign(c, bind(c, black())); });
      out.bound = await readBoundOpacity(c);
      step(c, function () { assign(c, bind(c, { type: 'SOLID', color: { r: 0, g: 0, b: 1 }, opacity: 0.5 })); });
      out.again = await readBoundOpacity(c);
    } else if (c.name === 'composed') {
      step(c, function () { assign(c, bind(c, black(0.9))); });
      out.bound = await readBoundOpacity(c);
      step(c, function () { assign(c, copyWith(paintOf(c), { opacity: 0.9 })); });
      out.again = await readBoundOpacity(c);
    } else if (c.name === 'translucent') {
      step(c, function () { assign(c, bind(c, black())); });
      out.bound = await readBoundOpacity(c);
    } else if (c.name === 'staleValueChange') {
      step(c, function () { assign(c, bind(c, black())); });
      out.bound = await readBoundOpacity(c);
      step(c, function () { assign(c, bind(c, { type: 'SOLID', color: { r: 1, g: 0, b: 0 } })); });
      out.again = await readBoundOpacity(c);
      step(c, function () { c.variable.setValueForMode(light, OPAQUE_GREEN); });
      out.changed = await readBoundOpacity(c);
    } else {
      // assignAgain, modeSwitch, valueChange and otherModeValueChange start the same way.
      step(c, function () { assign(c, bind(c, black())); });
      out.bound = await readBoundOpacity(c);
      step(c, function () { assign(c, copyWith(paintOf(c), { opacity: 0.5 })); });
      out.again = await readBoundOpacity(c);
      if (c.name === 'assignAgain') {
        await wait(1000);
        out.againAfter1s = await readBoundOpacity(c);
      } else if (c.name === 'modeSwitch') {
        step(c, function () { c.frame.setExplicitVariableModeForCollection(coll, dark); });
        out.dark = await readBoundOpacity(c);
        step(c, function () { c.frame.setExplicitVariableModeForCollection(coll, light); });
        out.lightAgain = await readBoundOpacity(c);
      } else if (c.name === 'valueChange') {
        step(c, function () { c.variable.setValueForMode(light, OPAQUE_GREEN); });
        out.changed = await readBoundOpacity(c);
      } else if (c.name === 'otherModeValueChange') {
        step(c, function () { c.variable.setValueForMode(dark, OPAQUE_GREEN); });
        out.changed = await readBoundOpacity(c);
      }
    }
  }
  results.checks.boundPaintOpacity = rec;
}

// 8. Binding stroke weights (issue #6, parts 2 and 3). One collection with one mode holds paint (blue) and a
//    FLOAT variable for each case, at 3. In a section, each case is a white 60×60 frame with a 40×40 target
//    inside, a rectangle unless the case says otherwise, with no fill, strokeAlign INSIDE and strokeWeight 4. "A
//    stroke" is a plain blue one. After each step, weightState() records how many strokes the target has,
//    strokeWeight ('mixed' for figma.mixed), the four side weights, and which weight fields boundVariables
//    lists; created is that reading straight after the target is created, before anything is set. "v = 6" sets
//    the case's variable to 6.
//    - rectShorthand: a stroke; setBoundVariable('strokeWeight', v); v = 6; setBoundVariable('strokeWeight',
//      null); then null for each side.
//    - frameShorthand: the same on a frame.
//    - ellipseShorthand: the same on an ellipse, which has no side weights, so no step for the sides.
//    - strokedBindTop: a stroke; setBoundVariable('strokeTopWeight', v); v = 6. The control for the next two.
//    - emptyStrokes: a stroke; strokes = []; setBoundVariable('strokeTopWeight', v); v = 6; a stroke added.
//    - neverStroked: a rectangle that never had a stroke (strokeWeight 4 set all the same); then emptyStrokes'
//      steps from the binding on.
//    - restoreShorthand: a frame with a stroke and setBoundVariable('strokeWeight', v); then the save-and-restore
//      snippet from the `strokes = []` entry in notes/variables-and-tokens.md, with a new paint bound to paint;
//      v = 6. found lists the variable the snippet found for each side.
//    - restoreSides: the same, with each side bound to v instead of strokeWeight.
//    - restoreEmpty: restoreShorthand without the new paint, so strokes stays empty; v = 6; a stroke added.
//    - clearShorthand: a frame with a stroke and setBoundVariable('strokeWeight', v); strokes = []; v = 6. The
//      control for restoreShorthand.
//    - clearSidesRect: a rectangle with a stroke and each side bound to v; strokes = []; v = 6.
//    The last state of strokedBindTop, emptyStrokes, neverStroked and the restore cases is sampled at top14
//    (30, 14), inside a 6 px top stroke but not a 3 px one; top18 (30, 18), outside a 6 px one; and left (11, 30),
//    inside a left stroke of 2 px or more.
async function probeStrokeWeightBinding(x, y) {
  var rec = {};
  var coll, m, paintV;
  try {
    coll = figma.variables.createVariableCollection(COLLECTION_NAME + ' stroke weights');
    aliasCollections.push(coll);
    m = coll.modes[0].modeId;
    paintV = figma.variables.createVariable('paint', coll, 'COLOR');
    paintV.setValueForMode(m, { r: 0, g: 0, b: 1, a: 1 });
  } catch (e) {
    rec.setupError = errText(e);
    results.checks.strokeWeightBinding = rec;
    return;
  }
  var SIDES = ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];
  var WEIGHT_FIELDS = ['strokeWeight'].concat(SIDES);
  var NAMES = ['rectShorthand', 'frameShorthand', 'ellipseShorthand', 'strokedBindTop', 'emptyStrokes',
    'neverStroked', 'restoreShorthand', 'restoreSides', 'restoreEmpty', 'clearShorthand', 'clearSidesRect'];
  var POINTS = [{ name: 'top14', x: 30, y: 14 }, { name: 'top18', x: 30, y: 18 }, { name: 'left', x: 11, y: 30 }];

  var container = null;
  try {
    container = figma.createSection();
    createdNodes.push(container);
    container.name = NAME + ' · stroke weights';
    container.x = x;
    container.y = y;
    container.resizeWithoutConstraints(900, 100);
    container.fills = solid(WHITE);
  } catch (e) {
    rec.sectionError = errText(e);
    container = makeFrame(NAME + ' · stroke weights (frame, not section)', 900, 100, x, y);
  }

  function blueStroke() { return { type: 'SOLID', color: { r: 0, g: 0, b: 1 } }; }
  function step(c, fn) {
    try { fn(); } catch (e) { c.errors.push(errText(e)); }
  }
  function weightState(c) {
    var t = c.target;
    var s = {};
    function get(name, fn) {
      try { s[name] = fn(); } catch (e) { s[name] = 'threw: ' + errText(e); }
    }
    get('strokes', function () { return t.strokes.length; });
    get('strokeWeight', function () { return t.strokeWeight === figma.mixed ? 'mixed' : t.strokeWeight; });
    if (c.hasSides) get('sides', function () { return SIDES.map(function (f) { return t[f]; }); });
    get('bound', function () {
      var bv = t.boundVariables || {};
      var list = [];
      WEIGHT_FIELDS.forEach(function (f) {
        var al = Array.isArray(bv[f]) ? bv[f][0] : bv[f];
        if (al) list.push(al.id === c.variable.id ? f : f + ' (another variable)');
      });
      return list;
    });
    if (c.errors.length) s.errors = c.errors.splice(0);
    return s;
  }
  async function pixels(c) {
    var smp = await sampleNode(c.frame, POINTS);
    if (!smp || !smp.classes) return { sampleError: smp ? smp.error || smp.exportError || 'no pixel' : 'no sample' };
    return { top14: smp.classes.top14, top18: smp.classes.top18, left: smp.classes.left };
  }

  for (var i = 0; i < NAMES.length; i++) {
    var name = NAMES[i];
    var c = { name: name, errors: [], out: {}, hasSides: name !== 'ellipseShorthand' };
    rec[name] = c.out;
    var t = null;
    try {
      c.variable = figma.variables.createVariable('weight/' + name, coll, 'FLOAT');
      c.variable.setValueForMode(m, 3);
      var f = figma.createFrame();
      container.appendChild(f);
      f.name = NAME + ' · ' + name;
      f.resize(60, 60);
      f.x = 20 + i * 80;
      f.y = 20;
      f.fills = solid(WHITE);
      f.clipsContent = true;
      if (name === 'ellipseShorthand') t = figma.createEllipse();
      else if (name === 'frameShorthand' || name === 'clearShorthand' || /^restore/.test(name)) t = figma.createFrame();
      else t = figma.createRectangle();
      f.appendChild(t);
      c.target = t;
      c.out.created = weightState(c);
      t.resize(40, 40);
      t.x = 10;
      t.y = 10;
      t.fills = [];
      t.strokeAlign = 'INSIDE';
      if (name !== 'neverStroked') t.strokes = [blueStroke()];
      t.strokeWeight = 4;
      c.frame = f;
    } catch (e) {
      c.out.setupError = errText(e);
      continue;
    }
    var out = c.out;
    var v = c.variable;
    out.start = weightState(c);

    if (name === 'rectShorthand' || name === 'frameShorthand' || name === 'ellipseShorthand') {
      step(c, function () { t.setBoundVariable('strokeWeight', v); });
      out.bound = weightState(c);
      step(c, function () { v.setValueForMode(m, 6); });
      out.at6 = weightState(c);
      step(c, function () { t.setBoundVariable('strokeWeight', null); });
      out.shorthandNull = weightState(c);
      if (c.hasSides) {
        step(c, function () { SIDES.forEach(function (sf) { t.setBoundVariable(sf, null); }); });
        out.sidesNull = weightState(c);
      }
    } else if (name === 'strokedBindTop' || name === 'emptyStrokes' || name === 'neverStroked') {
      if (name === 'emptyStrokes') {
        step(c, function () { t.strokes = []; });
        out.cleared = weightState(c);
      }
      step(c, function () { t.setBoundVariable('strokeTopWeight', v); });
      out.bound = weightState(c);
      step(c, function () { v.setValueForMode(m, 6); });
      out.at6 = weightState(c);
      if (name !== 'strokedBindTop') {
        step(c, function () { t.strokes = [blueStroke()]; });
        out.strokeAdded = weightState(c);
      }
      out.pixels = await pixels(c);
    } else if (name === 'clearShorthand' || name === 'clearSidesRect') {
      if (name === 'clearSidesRect') step(c, function () { SIDES.forEach(function (sf) { t.setBoundVariable(sf, v); }); });
      else step(c, function () { t.setBoundVariable('strokeWeight', v); });
      out.bound = weightState(c);
      step(c, function () { t.strokes = []; });
      out.cleared = weightState(c);
      step(c, function () { v.setValueForMode(m, 6); });
      out.at6 = weightState(c);
    } else {
      if (name === 'restoreSides') step(c, function () { SIDES.forEach(function (sf) { t.setBoundVariable(sf, v); }); });
      else step(c, function () { t.setBoundVariable('strokeWeight', v); });
      out.bound = weightState(c);
      try {
        // The snippet from the entry, with `node` as t and `variable` as paintV.
        const node = t;
        const sides = ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight'];
        const bound = node.boundVariables || {};
        const weightVars = [];
        for (const sf of sides) {
          const alias = Array.isArray(bound[sf]) ? bound[sf][0] : bound[sf];
          weightVars.push(alias ? await figma.variables.getVariableByIdAsync(alias.id) : null);
        }
        node.strokes = [];
        if (name !== 'restoreEmpty') {
          const paint = figma.variables.setBoundVariableForPaint(
            { type: 'SOLID', color: { r: 0, g: 0, b: 0 } }, 'color', paintV);
          node.strokes = [paint];
        }
        sides.forEach((sf, k) => { if (weightVars[k]) node.setBoundVariable(sf, weightVars[k]); });
        out.found = weightVars.map(function (w) { return w ? (w.id === v.id ? 'v' : 'another variable') : null; });
      } catch (e) {
        c.errors.push(errText(e));
      }
      out.restored = weightState(c);
      step(c, function () { v.setValueForMode(m, 6); });
      out.at6 = weightState(c);
      if (name === 'restoreEmpty') {
        step(c, function () { t.strokes = [blueStroke()]; });
        out.strokeAdded = weightState(c);
      }
      out.pixels = await pixels(c);
    }
  }
  results.checks.strokeWeightBinding = rec;
}

var ONLY_NEW_SECTIONS = false;
var BLACK = { r: 0, g: 0, b: 0 };
var createdStyles = [];

var DROP_POINTS = [
  { name: 'shadow', x: 150, y: 150 }, { name: 'rect', x: 50, y: 50 }, { name: 'background', x: 180, y: 20 }
];
var INNER_POINTS = [
  { name: 'shadow', x: 45, y: 85 }, { name: 'rect', x: 95, y: 95 }, { name: 'background', x: 180, y: 20 }
];
var SPREAD_POINTS = {
  drop: [
    { name: 'ring', x: 26, y: 70 }, { name: 'centre', x: 70, y: 70 }, { name: 'background', x: 180, y: 20 }
  ],
  inner: [
    { name: 'ring', x: 34, y: 70 }, { name: 'centre', x: 70, y: 70 }, { name: 'background', x: 180, y: 20 }
  ]
};

function fxShadow(type, color, ox, oy, spread) {
  return {
    type: type, color: { r: color.r, g: color.g, b: color.b, a: 1 },
    offset: { x: ox, y: oy }, radius: 0, spread: spread, visible: true, blendMode: 'NORMAL'
  };
}

function cssShadowOrder(css) {
  var raw = css['box-shadow'] || css.filter || null;
  var tokens = raw && raw.match(/#(?:[a-f0-9]{8}|[a-f0-9]{6}|[a-f0-9]{3})\b|\brgba?\([^)]+\)/gi);
  var order = (tokens || []).map(function (token) {
    if (token[0] === '#') {
      var hex = token.slice(1);
      if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
      return classOf(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16), hex.length === 8 ? parseInt(hex.slice(6), 16) : 255);
    }
    var parts = token.slice(token.indexOf('(') + 1, -1).trim().split(/[\s,\/]+/);
    var channels = parts.map(function (p, i) {
      return parseFloat(p) * (/%$/.test(p) ? 255 / 100 : i === 3 ? 255 : 1);
    });
    return classOf(channels[0], channels[1], channels[2], parts.length === 4 ? channels[3] : 255);
  });
  return { raw: raw, order: order };
}

function restShadowOrder(json) {
  var effects = json && json.document && json.document.effects;
  return effects ? effects.map(function (effect) { return classOfColor(effect.color); }) : null;
}

function readShadow(effect) {
  if (!effect) return null;
  return {
    type: effect.type, colorClass: classOfColor(effect.color), color: roundColor(effect.color),
    spread: effect.spread, boundColor: !!(effect.boundVariables && effect.boundVariables.color)
  };
}

function shadowFieldDiff(written, read) {
  function flatten(obj) {
    var fields = {};
    function visit(value, path) {
      var keys = value && typeof value === 'object' ? Object.keys(value) : [];
      if (!keys.length) {
        if (path) fields[path] = value;
        return;
      }
      keys.forEach(function (key) { visit(value[key], path ? path + '.' + key : key); });
    }
    visit(obj, '');
    return fields;
  }
  var a = flatten(written);
  var b = flatten(read);
  var diff = [];
  Object.keys(Object.assign({}, a, b)).forEach(function (path) {
    var left = path in a ? a[path] : '(absent)';
    var right = path in b ? b[path] : '(absent)';
    if (typeof left === 'number' && typeof right === 'number' && Math.abs(left - right) <= 1e-6) return;
    if (JSON.stringify(left) !== JSON.stringify(right)) diff.push({ path: path, written: left, read: right });
  });
  return diff;
}

function makeContainer(rec, label, x, y, w, h) {
  var name = NAME + ' · ' + label;
  try {
    var container = figma.createSection();
    createdNodes.push(container);
    container.name = name;
    container.x = x;
    container.y = y;
    container.resizeWithoutConstraints(w, h);
    container.fills = solid(WHITE);
    return container;
  } catch (e) {
    rec.sectionError = errText(e);
    return makeFrame(name + ' (frame, not section)', w, h, x, y);
  }
}

function makeScene(container, name, col, row, rectFill) {
  var frame = figma.createFrame();
  createdNodes.push(frame);
  container.appendChild(frame);
  frame.name = NAME + ' · ' + name;
  frame.resize(200, 200);
  frame.fills = solid(WHITE);
  frame.clipsContent = true;
  frame.x = 20 + col * 220;
  frame.y = 20 + row * 220;
  var rect = figma.createRectangle();
  createdNodes.push(rect);
  frame.appendChild(rect);
  rect.name = frame.name + ' · rect';
  rect.resize(80, 80);
  rect.x = 30;
  rect.y = 30;
  rect.fills = solid(rectFill);
  return { frame: frame, rect: rect };
}

function newStyle(name) {
  var style = figma.createEffectStyle();
  createdStyles.push(style);
  style.name = COLLECTION_NAME + ' · ' + name;
  return style;
}

function modeName(node, coll, names) {
  return names[node.resolvedVariableModes[coll.id]] || null;
}

// 9. Shadow layer order (issue #16). Two opaque shadows overlap in each scene with a green rectangle, red first and
//    then blue first, on the rectangle itself and through an effect style. The drop shadows at offset (60, 60)
//    both cover (150, 150). The inner shadows at (30, 30) both cover (45, 85) in the left band. Compare the
//    colour there with each order in effects, CSS and the REST export. onTop follows section 1.
async function probeShadowLayerOrder(x, y) {
  var rec = {};
  results.checks.shadowLayerOrder = rec;
  var container;
  try {
    container = makeContainer(rec, 'shadow order', x, y, 900, 460);
  } catch (e) {
    rec.setupError = errText(e);
    return;
  }
  async function order(group, col, row, out) {
    var drop = group.indexOf('drop') === 0;
    var type = drop ? 'DROP_SHADOW' : 'INNER_SHADOW';
    var o = drop ? 60 : 30;
    var name = 'shadow order · ' + group + (row ? ' blue first' : ' red first');
    var scene, style;
    try {
      scene = makeScene(container, name, col, row, GREEN);
      var red = fxShadow(type, RED, o, o, 0);
      var blue = fxShadow(type, BLUE, o, o, 0);
      var effects = row ? [blue, red] : [red, blue];
      if (group.indexOf('Style') !== -1) {
        style = newStyle(name);
        style.effects = effects;
        await scene.rect.setEffectStyleIdAsync(style.id);
      } else {
        scene.rect.effects = effects;
      }
    } catch (e) {
      out.writeError = errText(e);
      return null;
    }
    try { out.effectsOrder = effectColors(scene.rect); } catch (e) { out.effectsError = errText(e); }
    if (style) {
      try { out.styleEffectsOrder = effectColors(style); } catch (e) { out.styleEffectsError = errText(e); }
    }
    try {
      out.css = cssShadowOrder(await scene.rect.getCSSAsync());
    } catch (e) {
      out.cssError = errText(e);
    }
    try {
      out.rest = restShadowOrder(await scene.rect.exportAsync({ format: 'JSON_REST_V1' }));
    } catch (e) {
      out.restError = errText(e);
    }
    try {
      out.pixel = await sampleNode(scene.frame, drop ? DROP_POINTS : INNER_POINTS);
      return out.pixel.classes ? out.pixel.classes.shadow : null;
    } catch (e) {
      out.pixelError = errText(e);
      return null;
    }
  }
  var groups = ['dropNode', 'dropStyle', 'innerNode', 'innerStyle'];
  for (var i = 0; i < groups.length; i++) {
    var group = groups[i];
    var out = { redFirst: {}, blueFirst: {} };
    rec[group] = out;
    var first = await order(group, i, 0, out.redFirst);
    var swapped = await order(group, i, 1, out.blueFirst);
    out.onTop = first === 'red' && swapped === 'blue' ? 'first'
      : first === 'blue' && swapped === 'red' ? 'last'
      : 'unclear';
  }
}

function readSceneShadows(c, read) {
  var out = {};
  try { out.node = read(c.rect.effects[0]); } catch (e) { out.nodeError = errText(e); }
  if (c.style) {
    try { out.style = read(c.style.effects[0]); } catch (e) { out.styleError = errText(e); }
  }
  return out;
}

async function sampleShadowScene(c, out) {
  try { out.pixel = await sampleNode(c.frame, c.points); } catch (e) { out.pixelError = errText(e); }
}

// 10. Bound shadow colour (issue #16). Does binding the same variable again on one node or style keep the
//     colour passed in? Try each shadow alone, then both orders of binding again and a clear between drop and inner.
//     Red is passed in, green is mode A and blue is mode B. The safe cases supply the resolved colour on a
//     node and the default colour on a style, then switch the wrapper from B to A. The rectangle is black.
//     Read every case after 1 s before exporting any of them, then read either side of each export. Three more
//     cases, added after the first test run: the same drop shadow bound twice, a different variable the second
//     time, and a style written twice before it is applied to its rectangle.
async function probeBoundShadowColor(x, y) {
  var rec = { cases: {}, summary: {}, replay: { cases: {} } };
  results.checks.boundShadowColor = rec;
  var container;
  try {
    container = makeContainer(rec, 'bound colour', x, y, 1340, 900);
  } catch (e) {
    rec.setupError = errText(e);
    return;
  }

  // Repeat the writes and reads of variables-and-tokens section 5 on its own node and style, without exports.
  function replay(out) {
    var coll = figma.variables.createVariableCollection(COLLECTION_NAME + ' shadow replay');
    aliasCollections.push(coll);
    var m = coll.defaultModeId;
    var color = figma.variables.createVariable('shadow-color', coll, 'COLOR');
    color.setValueForMode(m, { r: 0, g: 0.5, b: 0, a: 0.8 });
    var size = figma.variables.createVariable('shadow-size', coll, 'FLOAT');
    size.setValueForMode(m, 12);
    var style = newStyle('shadow replay');
    var rect = makeScene(container, 'shadow replay', 5, 3, BLACK).rect;
    function makeShadow(type) {
      var effect = {
        type: type, color: { r: 1, g: 0, b: 0, a: 0.5 }, offset: { x: 2, y: 3 },
        radius: 8, spread: 4, visible: true, blendMode: 'NORMAL'
      };
      if (type === 'DROP_SHADOW') effect.showShadowBehindNode = false;
      return effect;
    }
    var writes = [
      ['dropShadowColor', 'DROP_SHADOW', 'color', color],
      ['innerShadowColor', 'INNER_SHADOW', 'color', color],
      ['dropShadowRadius', 'DROP_SHADOW', 'radius', size],
      ['dropShadowSpread', 'DROP_SHADOW', 'spread', size]
    ];
    writes.forEach(function (w) {
      var result = {};
      out.cases[w[0]] = result;
      try {
        var bound = figma.variables.setBoundVariableForEffect(makeShadow(w[1]), w[2], w[3]);
        rect.effects = [bound];
        result.nodeColor = roundColor(rect.effects[0].color);
        style.effects = [bound];
        result.styleColor = roundColor(style.effects[0].color);
      } catch (e) {
        result.error = errText(e);
      }
    });
    try {
      var rebound = figma.variables.setBoundVariableForEffect(makeShadow('DROP_SHADOW'), 'color', color);
      var withSpread = {};
      for (var key in rebound) withSpread[key] = rebound[key];
      withSpread.spread = 4;
      rect.effects = [withSpread];
      out.spreadWrittenBackAfterBinding = { nodeColor: roundColor(rect.effects[0].color) };
    } catch (e) {
      out.spreadWrittenBackAfterBinding = { error: errText(e) };
    }
    // Keep the last two steps of the sequence, even though only the earlier colours go in the replay.
    try {
      var inner = figma.variables.setBoundVariableForEffect(makeShadow('INNER_SHADOW'), 'color', color);
      var fixed = {};
      for (var k in inner) fixed[k] = inner[k];
      fixed.spread = 4;
      fixed.color = color.resolveForConsumer(rect).value;
      rect.effects = [fixed];
      readShadow(rect.effects[0]);
    } catch (e) {
      out.innerFixedError = errText(e);
    }
    try {
      rect.effects = [makeShadow('DROP_SHADOW')];
      var fromNode = figma.variables.setBoundVariableForEffect(rect.effects[0], 'color', color);
      readShadow(rect.effects[0]);
      readShadow(fromNode);
    } catch (e) {
      out.fromNodeError = errText(e);
    }
    color.resolveForConsumer(rect);
  }
  try { replay(rec.replay); } catch (e) { rec.replay.error = errText(e); }

  var one, other, two, collTwo, a, b;
  var names = {};
  try {
    var collOne = figma.variables.createVariableCollection(COLLECTION_NAME + ' shadow one');
    aliasCollections.push(collOne);
    collOne.renameMode(collOne.defaultModeId, 'A');
    one = figma.variables.createVariable('one', collOne, 'COLOR');
    one.setValueForMode(collOne.defaultModeId, { r: 0, g: 1, b: 0, a: 1 });
    // A second variable with the same colour, for binding a different variable the second time.
    other = figma.variables.createVariable('other', collOne, 'COLOR');
    other.setValueForMode(collOne.defaultModeId, { r: 0, g: 1, b: 0, a: 1 });
  } catch (e) {
    rec.oneError = errText(e);
  }
  try {
    collTwo = figma.variables.createVariableCollection(COLLECTION_NAME + ' shadow two');
    aliasCollections.push(collTwo);
    a = collTwo.defaultModeId;
    collTwo.renameMode(a, 'A');
    b = collTwo.addMode('B');
    names[a] = 'A';
    names[b] = 'B';
    two = figma.variables.createVariable('two', collTwo, 'COLOR');
    two.setValueForMode(a, { r: 0, g: 1, b: 0, a: 1 });
    two.setValueForMode(b, { r: 0, g: 0, b: 1, a: 1 });
  } catch (e) {
    rec.twoError = errText(e);
  }

  function bind(kind, v) {
    var type = kind === 'drop' ? 'DROP_SHADOW' : 'INNER_SHADOW';
    var o = kind === 'drop' ? 60 : 30;
    return figma.variables.setBoundVariableForEffect(fxShadow(type, RED, o, o, 0), 'color', v);
  }

  var specs = [
    { name: 'dropNodeOne', kind: 'drop' },
    { name: 'dropNodeTwo', kind: 'drop', two: true },
    { name: 'dropStyleOne', kind: 'drop', style: true },
    { name: 'dropStyleTwo', kind: 'drop', style: true, two: true },
    { name: 'innerNodeOne', kind: 'inner' },
    { name: 'innerNodeTwo', kind: 'inner', two: true },
    { name: 'innerStyleOne', kind: 'inner', style: true },
    { name: 'innerStyleTwo', kind: 'inner', style: true, two: true },
    { name: 'againNodeDropThenInner', first: 'drop', kind: 'inner' },
    { name: 'againNodeInnerThenDrop', first: 'inner', kind: 'drop' },
    { name: 'againStyleDropThenInner', first: 'drop', kind: 'inner', style: true },
    { name: 'againStyleInnerThenDrop', first: 'inner', kind: 'drop', style: true },
    { name: 'clearFirstNode', first: 'drop', kind: 'inner', clear: true },
    { name: 'clearFirstStyle', first: 'drop', kind: 'inner', clear: true, style: true },
    { name: 'safeNodeDrop', kind: 'drop', two: true, safe: true },
    { name: 'safeNodeInner', kind: 'inner', two: true, safe: true },
    { name: 'safeStyleDrop', kind: 'drop', style: true, two: true, safe: true },
    { name: 'safeStyleInner', kind: 'inner', style: true, two: true, safe: true },
    { name: 'againNodeDropThenDrop', first: 'drop', kind: 'drop' },
    { name: 'againNodeDifferentVar', first: 'drop', kind: 'drop', secondVar: true },
    { name: 'againStyleLateApply', first: 'drop', kind: 'drop', style: true, late: true }
  ];
  var cases = [];
  for (var i = 0; i < specs.length; i++) {
    var spec = specs[i];
    var name = 'bound colour · ' + spec.name;
    var out = {};
    rec.cases[spec.name] = out;
    var v = spec.two ? two : one;
    try {
      var c = makeScene(container, name, i % 6, Math.floor(i / 6), BLACK);
      c.name = spec.name;
      c.out = out;
      c.safe = spec.safe;
      c.points = spec.kind === 'drop' ? DROP_POINTS : INNER_POINTS;
      if (spec.two) c.frame.setExplicitVariableModeForCollection(collTwo, b);
      if (spec.style) c.style = newStyle(name);
      var target = c.style || c.rect;
      if (spec.first) {
        if (c.style && !spec.late) await c.rect.setEffectStyleIdAsync(c.style.id);
        target.effects = [bind(spec.first, v)];
        out.afterFirstWrite = readSceneShadows(c, readShadow);
        if (spec.clear) target.effects = [];
      }
      var bound = bind(spec.kind, spec.secondVar ? other : v);
      if (spec.safe) {
        var copy = {};
        for (var key in bound) copy[key] = bound[key];
        copy.color = c.style ? two.valuesByMode[collTwo.defaultModeId] : two.resolveForConsumer(c.rect).value;
        bound = copy;
      }
      target.effects = [bound];
      // The style read straight after the write, before the await that applies it to the rectangle.
      if (c.style && (!spec.first || spec.late)) out.styleAtWrite = readShadow(c.style.effects[0]);
      if (c.style && (!spec.first || spec.late)) await c.rect.setEffectStyleIdAsync(c.style.id);
      out.t0 = readSceneShadows(c, readShadow);
      cases.push(c);
    } catch (e) {
      out.writeError = errText(e);
      continue;
    }
    if (spec.two) {
      out.modes = {};
      try { out.modes.rectMode = modeName(c.rect, collTwo, names); } catch (e) { out.modes.modeError = errText(e); }
      try {
        out.modes.resolves = classOfColor(v.resolveForConsumer(c.rect).value);
      } catch (e) {
        out.modes.resolveError = errText(e);
      }
    }
  }

  await wait(1000);
  cases.forEach(function (c) { c.out.t1 = readSceneShadows(c, readShadow); });
  function nodeClass(read) { return read.node ? read.node.colorClass : null; }
  for (var j = 0; j < cases.length; j++) {
    var scene = cases[j];
    var result = scene.out;
    result.beforeExport = readSceneShadows(scene, readShadow);
    await sampleShadowScene(scene, result);
    result.afterExport = readSceneShadows(scene, readShadow);
    rec.summary[scene.name] = {
      t0: nodeClass(result.t0), t1: nodeClass(result.t1), afterExport: nodeClass(result.afterExport),
      drawn: result.pixel && result.pixel.classes ? result.pixel.classes.shadow : null
    };
  }
  for (var k = 0; k < cases.length; k++) {
    var safe = cases[k];
    if (!safe.safe) continue;
    var switched = {};
    safe.out.afterSwitchToA = switched;
    try {
      safe.frame.setExplicitVariableModeForCollection(collTwo, a);
    } catch (e) {
      switched.modeError = errText(e);
      continue;
    }
    switched.read = readSceneShadows(safe, readShadow);
    await sampleShadowScene(safe, switched);
    switched.afterExport = readSceneShadows(safe, readShadow);
  }
}

// 11. A spread put back on an effect style (issue #16). With zero offset and radius, sample 4 px outside the
//     black rectangle for a drop shadow and 4 px inside for an inner shadow. Compare a style with spread 8,
//     the bound effect as returned, and copies with spread set back to 8 on a style and on a node.
async function probeStyleSpreadPutBack(x, y) {
  var rec = { drop: {}, inner: {} };
  results.checks.styleSpreadPutBack = rec;
  var container, one;
  try {
    var coll = figma.variables.createVariableCollection(COLLECTION_NAME + ' style spread');
    aliasCollections.push(coll);
    one = figma.variables.createVariable('one', coll, 'COLOR');
    one.setValueForMode(coll.defaultModeId, { r: 0, g: 1, b: 0, a: 1 });
    container = makeContainer(rec, 'style spread', x, y, 900, 460);
  } catch (e) {
    rec.setupError = errText(e);
    return;
  }

  var names = ['styleUnbound', 'styleBoundAsIs', 'styleBoundPutBack', 'nodeBoundPutBack'];
  var cases = [];
  for (var row = 0; row < 2; row++) {
    var kind = row === 0 ? 'drop' : 'inner';
    var type = row === 0 ? 'DROP_SHADOW' : 'INNER_SHADOW';
    for (var col = 0; col < names.length; col++) {
      var name = names[col];
      var label = 'style spread · ' + kind + ' · ' + name;
      var out = {};
      rec[kind][name] = out;
      try {
        var c = makeScene(container, label, col, row, BLACK);
        c.points = SPREAD_POINTS[kind];
        c.out = out;
        var effect = fxShadow(type, RED, 0, 0, 8);
        if (name === 'styleBoundAsIs') {
          effect = figma.variables.setBoundVariableForEffect(effect, 'color', one);
        } else if (name !== 'styleUnbound') {
          var bound = figma.variables.setBoundVariableForEffect(effect, 'color', one);
          effect = {};
          for (var key in bound) effect[key] = bound[key];
          effect.spread = 8;
        }
        if (name === 'nodeBoundPutBack') {
          c.rect.effects = [effect];
        } else {
          c.style = newStyle(label);
          c.style.effects = [effect];
          await c.rect.setEffectStyleIdAsync(c.style.id);
        }
        out.write = readSceneShadows(c, readShadow);
        cases.push(c);
      } catch (e) {
        out.writeError = errText(e);
      }
    }
  }
  for (var i = 0; i < cases.length; i++) {
    var scene = cases[i];
    await sampleShadowScene(scene, scene.out);
    scene.out.afterExport = readSceneShadows(scene, readShadow);
  }
}

// 12. Shadow round trip (issue #16). Compare every field of a drop and an inner shadow with what was written,
//     straight away and after 1 s. For styles, read both the style and the rectangle using it. For bindings,
//     compare the returned effect with the input separately, then write the returned effect unchanged.
async function probeShadowRoundTrip(x, y) {
  var rec = {};
  results.checks.shadowRoundTrip = rec;
  var container, rt;
  try {
    var coll = figma.variables.createVariableCollection(COLLECTION_NAME + ' round trip');
    aliasCollections.push(coll);
    rt = figma.variables.createVariable('rt', coll, 'COLOR');
    rt.setValueForMode(coll.defaultModeId, { r: 0.1, g: 0.7, b: 0.3, a: 1 });
    container = makeContainer(rec, 'round trip', x, y, 900, 460);
  } catch (e) {
    rec.setupError = errText(e);
    return;
  }

  function readDiff(c) {
    return readSceneShadows(c, function (effect) { return shadowFieldDiff(c.written, effect); });
  }
  var cases = [];
  for (var row = 0; row < 2; row++) {
    var kind = row === 0 ? 'drop' : 'inner';
    for (var col = 0; col < 4; col++) {
      var bound = col >= 2;
      var onStyle = col % 2 === 1;
      var name = kind + (bound ? 'Bound' : 'Unbound') + (onStyle ? 'Style' : 'Node');
      var label = 'round trip · ' + name;
      var out = {};
      rec[name] = out;
      try {
        var c = makeScene(container, label, col, row, BLACK);
        c.rect.resize(40, 40);
        c.out = out;
        var input = {
          type: kind === 'drop' ? 'DROP_SHADOW' : 'INNER_SHADOW',
          color: { r: 0.2, g: 0.4, b: 0.6, a: 0.8 }, offset: { x: 3, y: -5 },
          radius: 7, spread: 4, visible: true, blendMode: 'MULTIPLY'
        };
        if (kind === 'drop') input.showShadowBehindNode = true;
        c.written = input;
        if (bound) {
          c.written = figma.variables.setBoundVariableForEffect(input, 'color', rt);
          out.returnedDiff = shadowFieldDiff(input, c.written);
        }
        if (onStyle) {
          c.style = newStyle(label);
          c.style.effects = [c.written];
          await c.rect.setEffectStyleIdAsync(c.style.id);
        } else {
          c.rect.effects = [c.written];
        }
        out.t0 = readDiff(c);
        cases.push(c);
      } catch (e) {
        out.writeError = errText(e);
      }
    }
  }
  await wait(1000);
  cases.forEach(function (c) { c.out.t1 = readDiff(c); });
}

async function runProbe() {
  try {
    var center = figma.viewport.center;
    var x = Math.round(center.x);
    var y = Math.round(center.y);
    await waitForUi();
    results.meta.uiReady = uiReady;
    if (REBIND_READ_EXISTING) {
      results.meta.rebindReadExisting = true;
      status('Reading the kept binding-again frames…');
      await readKeptRebind();
    } else {
      if (!ONLY_NEW_SECTIONS) {
        status('Sampling the shadow scenes…');
        await probeEffectStackOrder(x, y);
        status('Sampling the bound-stroke scenes (about 8 s)…');
        await probeBoundStroke(x + 480, y);
        status('Sampling the two-collection scenes (about 6 s)…');
        await probeTwoCollectionAlias(x, y + 520);
        status('Sampling the binding-again scenes (about 10 s)…');
        await probeRebind(x, y + 1260);
        status('Sampling the composed-colour scenes…');
        await probeComposedColor(x, y + 1720);
        status('Sampling the opacity-variable scenes…');
        await probeOpacityVariable(x, y + 1960);
        status('Sampling the bound-paint opacity scenes (about 3 s)…');
        await probeBoundPaintOpacity(x, y + 2200);
        status('Sampling the stroke-weight scenes…');
        await probeStrokeWeightBinding(x, y + 2420);
      } else {
        results.meta.onlyNewSections = true;
      }
      status('Sampling the shadow-order scenes…');
      await probeShadowLayerOrder(x, y + 2600);
      status('Sampling the bound-shadow colour scenes (about 3 s)…');
      await probeBoundShadowColor(x, y + 3120);
      status('Sampling the shadow spread on effect styles…');
      await probeStyleSpreadPutBack(x, y + 4080);
      status('Reading shadow fields back (about 1 s)…');
      await probeShadowRoundTrip(x, y + 4600);
    }
  } catch (e) {
    results.fatalError = errText(e);
  } finally {
    if (KEEP) {
      var kept = createdNodes.filter(function (n) { return !n.removed; });
      results.meta.keptStyles = createdStyles.map(function (s) { return s.name; });
      results.meta.keptOnCanvas = kept.map(function (n) { return n.name; });
      try { figma.viewport.scrollAndZoomIntoView(kept); } catch (_) {}
    } else {
      for (var i = createdNodes.length - 1; i >= 0; i--) {
        try {
          if (!createdNodes[i].removed) createdNodes[i].remove();
        } catch (e) {
          results.scratchCleanupOk = false;
        }
      }
      for (var j = createdStyles.length - 1; j >= 0; j--) {
        try { createdStyles[j].remove(); } catch (e) { results.scratchCleanupOk = false; }
      }
      if (variable) {
        try { variable.remove(); } catch (e) { results.scratchCleanupOk = false; }
      }
      if (collection) {
        try { collection.remove(); } catch (e) { results.scratchCleanupOk = false; }
      }
      for (var c = aliasCollections.length - 1; c >= 0; c--) {
        try { aliasCollections[c].remove(); } catch (e) { results.scratchCleanupOk = false; }
      }
    }
  }

  finishProbe(results);
  try {
    figma.ui.postMessage({ type: 'SHOW_JSON', results: results });
  } catch (_) {}
  return results;
}

figma.showUI(__html__, { width: 560, height: 460, themeColors: true });

figma.ui.onmessage = function (msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'CLOSE_PLUGIN') {
    figma.closePlugin();
    return;
  }
  if (msg.type === 'UI_READY') {
    uiReady = true;
    uiReadyWaiters.splice(0).forEach(function (resolve) { resolve(); });
    return;
  }
  if (msg.type === 'SAMPLED' && pendingSamples[msg.id]) {
    pendingSamples[msg.id](msg);
  }
};

var PROBE = 'pixel-sampling';
// Filled from the live run, without the rgba values and image details, which depend on the export's colour
// handling and the decoder; the dominant-channel classes are kept.
var EXPECTED = {
  effectStackOrder: {
    redFirst: {
      effectsOrder: ['red', 'blue'],
      pixel: {
        classes: {
          shadowOnly: 'blue',
          rect: 'green',
          background: 'white'
        }
      }
    },
    blueFirst: {
      effectsOrder: ['blue', 'red'],
      pixel: {
        classes: {
          shadowOnly: 'red',
          rect: 'green',
          background: 'white'
        }
      }
    },
    onTop: 'last'
  },
  boundStrokeExplicitModeFirst: {
    setup: {
      modes: ['A', 'B']
    },
    explicitFirst: {
      modes: {
        frameExplicit: 'B',
        rectResolved: 'B'
      },
      strokeColor: {
        r: 0,
        g: 0,
        b: 1
      },
      strokeColorClass: 'blue',
      strokeBoundVariables: {
        color: {
          type: 'VARIABLE_ALIAS',
          id: 'VariableID:<id>'
        }
      },
      resolveForConsumer: {
        resolvedType: 'COLOR',
        value: {
          r: 0,
          g: 0,
          b: 1,
          a: 1
        },
        valueClass: 'blue'
      },
      pixel: {
        classes: {
          stroke: 'blue',
          inside: 'white',
          background: 'white'
        }
      },
      pixelAfter1s: {
        classes: {
          stroke: 'blue',
          inside: 'white',
          background: 'white'
        }
      }
    },
    afterClearAndReset: {
      modes: {
        frameExplicit: 'B',
        rectResolved: 'B'
      },
      strokeColor: {
        r: 0,
        g: 0,
        b: 1
      },
      strokeColorClass: 'blue',
      strokeBoundVariables: {
        color: {
          type: 'VARIABLE_ALIAS',
          id: 'VariableID:<id>'
        }
      },
      resolveForConsumer: {
        resolvedType: 'COLOR',
        value: {
          r: 0,
          g: 0,
          b: 1,
          a: 1
        },
        valueClass: 'blue'
      },
      pixel: {
        classes: {
          stroke: 'blue',
          inside: 'white',
          background: 'white'
        }
      },
      pixelAfter1s: {
        classes: {
          stroke: 'blue',
          inside: 'white',
          background: 'white'
        }
      }
    },
    controlBindFirst: {
      modes: {
        frameExplicit: 'B',
        rectResolved: 'B'
      },
      strokeColor: {
        r: 0,
        g: 0,
        b: 1
      },
      strokeColorClass: 'blue',
      strokeBoundVariables: {
        color: {
          type: 'VARIABLE_ALIAS',
          id: 'VariableID:<id>'
        }
      },
      resolveForConsumer: {
        resolvedType: 'COLOR',
        value: {
          r: 0,
          g: 0,
          b: 1,
          a: 1
        },
        valueClass: 'blue'
      },
      pixel: {
        classes: {
          stroke: 'blue',
          inside: 'white',
          background: 'white'
        }
      },
      pixelAfter1s: {
        classes: {
          stroke: 'blue',
          inside: 'white',
          background: 'white'
        }
      }
    },
    explicitModeApi: {
      setOnF: 'collection',
      clearOnF: 'collection',
      setAgainOnF: 'collection',
      setOnG: 'collection'
    }
  },
  boundStrokeTwoCollectionAlias: {
    setup: {
      brandModes: ['One', 'Two'],
      themeModes: ['Light', 'Dark'],
      lastPass: 3
    },
    containerType: 'SECTION',
    pass1FirstRun: {
      frames: {
        'plain One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          strokeWeights: [6, 6, 6, 6]
        },
        'plain Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'blue',
          bound: true,
          resolved: 'blue',
          pixel: 'blue',
          pixelAfter1s: 'blue',
          strokeWeights: [6, 6, 6, 6]
        },
        'plain One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'green',
          bound: true,
          resolved: 'green',
          pixel: 'green',
          pixelAfter1s: 'green',
          strokeWeights: [6, 6, 6, 6]
        },
        'plain Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          strokeWeights: [6, 6, 6, 6]
        },
        'ring One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          strokeWeights: [6, 6, 6, 6],
          offsetReadBeforeBinding: 8
        },
        'ring Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'blue',
          bound: true,
          resolved: 'blue',
          pixel: 'blue',
          pixelAfter1s: 'blue',
          strokeWeights: [6, 6, 6, 6],
          offsetReadBeforeBinding: 8
        },
        'ring One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'green',
          bound: true,
          resolved: 'green',
          pixel: 'green',
          pixelAfter1s: 'green',
          strokeWeights: [6, 6, 6, 6],
          offsetReadBeforeBinding: 8
        },
        'ring Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          strokeWeights: [6, 6, 6, 6],
          offsetReadBeforeBinding: 8
        },
        'bottom One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          unusedSidePixel: 'white',
          strokeWeights: [0, 0, 6, 0]
        },
        'bottom Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'blue',
          bound: true,
          resolved: 'blue',
          pixel: 'blue',
          pixelAfter1s: 'blue',
          unusedSidePixel: 'white',
          strokeWeights: [0, 0, 6, 0]
        },
        'bottom One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'green',
          bound: true,
          resolved: 'green',
          pixel: 'green',
          pixelAfter1s: 'green',
          unusedSidePixel: 'white',
          strokeWeights: [0, 0, 6, 0]
        },
        'bottom Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          unusedSidePixel: 'white',
          strokeWeights: [0, 0, 6, 0]
        }
      },
      mismatches: [],
      isolation: {
        strokeOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          strokeWeights: [6, 6, 6, 6]
        },
        modesOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          strokeWeights: [6, 6, 6, 6]
        },
        clearFirst: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          strokeWeights: [6, 6, 6, 6]
        },
        resolvedColour: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          strokeWeights: [6, 6, 6, 6]
        }
      },
      generality: {
        noExplicitModes: {
          expected: 'red',
          frameModes: 'none/none',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          strokeWeights: [6, 6, 6, 6]
        },
        fill: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        brandOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/none',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          strokeWeights: [6, 6, 6, 6]
        }
      },
      discardedReturn: {
        expected: 'yellow',
        frameModes: 'Two/Dark',
        nodeModes: 'Two/none',
        strokeColor: 'red',
        bound: false,
        resolved: 'yellow',
        pixel: 'red',
        pixelAfter1s: 'red',
        strokeWeights: [6, 6, 6, 6],
        strokeRgb: {
          r: 1,
          g: 0,
          b: 0
        }
      }
    },
    pass2SecondRun: {
      frames: {
        'plain One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red'
        },
        'plain Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'blue',
          pixel: 'red',
          pixelAfter1s: 'red',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'plain One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'red',
          bound: true,
          resolved: 'green',
          pixel: 'red',
          pixelAfter1s: 'red',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'plain Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'red',
          bound: true,
          resolved: 'yellow',
          pixel: 'red',
          pixelAfter1s: 'red',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'ring One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          offsetReadBeforeBinding: 8
        },
        'ring Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'blue',
          pixel: 'red',
          pixelAfter1s: 'red',
          offsetReadBeforeBinding: 8,
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'ring One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'red',
          bound: true,
          resolved: 'green',
          pixel: 'red',
          pixelAfter1s: 'red',
          offsetReadBeforeBinding: 8,
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'ring Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'red',
          bound: true,
          resolved: 'yellow',
          pixel: 'red',
          pixelAfter1s: 'red',
          offsetReadBeforeBinding: 8,
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'bottom One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          unusedSidePixel: 'white'
        },
        'bottom Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'blue',
          pixel: 'red',
          pixelAfter1s: 'red',
          unusedSidePixel: 'white',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'bottom One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'red',
          bound: true,
          resolved: 'green',
          pixel: 'red',
          pixelAfter1s: 'red',
          unusedSidePixel: 'white',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        'bottom Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'red',
          bound: true,
          resolved: 'yellow',
          pixel: 'red',
          pixelAfter1s: 'red',
          unusedSidePixel: 'white',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        }
      },
      mismatches: ['plain Two/Light', 'plain One/Dark', 'plain Two/Dark', 'ring Two/Light', 'ring One/Dark', 'ring Two/Dark', 'bottom Two/Light', 'bottom One/Dark', 'bottom Two/Dark'],
      isolation: {
        strokeOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'red',
          bound: true,
          resolved: 'yellow',
          pixel: 'red',
          pixelAfter1s: 'red',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 0
          }
        },
        modesOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        clearFirst: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        resolvedColour: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        }
      },
      generality: {
        noExplicitModes: {
          expected: 'red',
          frameModes: 'none/none',
          nodeModes: 'One/Light',
          strokeColor: 'magenta',
          bound: true,
          resolved: 'red',
          pixel: 'magenta',
          pixelAfter1s: 'magenta',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 1
          }
        },
        fill: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'magenta',
          bound: true,
          resolved: 'yellow',
          pixel: 'magenta',
          pixelAfter1s: 'magenta',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 1
          }
        },
        brandOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/none',
          strokeColor: 'magenta',
          bound: true,
          resolved: 'yellow',
          pixel: 'magenta',
          pixelAfter1s: 'magenta',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 1
          }
        }
      },
      discardedReturn: {
        expected: 'yellow',
        frameModes: 'Two/Dark',
        nodeModes: 'Two/none',
        strokeColor: 'red',
        bound: false,
        resolved: 'yellow',
        pixel: 'red',
        pixelAfter1s: 'red',
        strokeRgb: {
          r: 1,
          g: 0,
          b: 0
        }
      }
    },
    pass3ClearAndSet: {
      frames: {
        'plain One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red'
        },
        'plain Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'blue',
          bound: true,
          resolved: 'blue',
          pixel: 'blue',
          pixelAfter1s: 'blue'
        },
        'plain One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'green',
          bound: true,
          resolved: 'green',
          pixel: 'green',
          pixelAfter1s: 'green'
        },
        'plain Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        'ring One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          offsetReadBeforeBinding: 8
        },
        'ring Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'blue',
          bound: true,
          resolved: 'blue',
          pixel: 'blue',
          pixelAfter1s: 'blue',
          offsetReadBeforeBinding: 8
        },
        'ring One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'green',
          bound: true,
          resolved: 'green',
          pixel: 'green',
          pixelAfter1s: 'green',
          offsetReadBeforeBinding: 8
        },
        'ring Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          offsetReadBeforeBinding: 8
        },
        'bottom One/Light': {
          expected: 'red',
          frameModes: 'One/Light',
          nodeModes: 'One/Light',
          strokeColor: 'red',
          bound: true,
          resolved: 'red',
          pixel: 'red',
          pixelAfter1s: 'red',
          unusedSidePixel: 'white'
        },
        'bottom Two/Light': {
          expected: 'blue',
          frameModes: 'Two/Light',
          nodeModes: 'Two/Light',
          strokeColor: 'blue',
          bound: true,
          resolved: 'blue',
          pixel: 'blue',
          pixelAfter1s: 'blue',
          unusedSidePixel: 'white'
        },
        'bottom One/Dark': {
          expected: 'green',
          frameModes: 'One/Dark',
          nodeModes: 'One/Dark',
          strokeColor: 'green',
          bound: true,
          resolved: 'green',
          pixel: 'green',
          pixelAfter1s: 'green',
          unusedSidePixel: 'white'
        },
        'bottom Two/Dark': {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow',
          unusedSidePixel: 'white'
        }
      },
      mismatches: [],
      isolation: {
        strokeOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        modesOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        clearFirst: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        resolvedColour: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        }
      },
      generality: {
        noExplicitModes: {
          expected: 'red',
          frameModes: 'none/none',
          nodeModes: 'One/Light',
          strokeColor: 'magenta',
          bound: true,
          resolved: 'red',
          pixel: 'magenta',
          pixelAfter1s: 'magenta',
          strokeRgb: {
            r: 1,
            g: 0,
            b: 1
          }
        },
        fill: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/Dark',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        },
        brandOnly: {
          expected: 'yellow',
          frameModes: 'Two/Dark',
          nodeModes: 'Two/none',
          strokeColor: 'yellow',
          bound: true,
          resolved: 'yellow',
          pixel: 'yellow',
          pixelAfter1s: 'yellow'
        }
      },
      discardedReturn: {
        expected: 'yellow',
        frameModes: 'Two/Dark',
        nodeModes: 'Two/none',
        strokeColor: 'red',
        bound: false,
        resolved: 'yellow',
        pixel: 'red',
        pixelAfter1s: 'red',
        strokeRgb: {
          r: 1,
          g: 0,
          b: 0
        }
      }
    }
  },
  boundPaintRebind: {
    clearKeepsProps: {
      before: {
        strokes: 1,
        strokeAlign: 'OUTSIDE',
        weights: [6, 6, 6, 6],
        weightBindings: ['width', 'width', 'width', 'width'],
        dashPattern: [6, 4],
        strokeCap: 'ROUND',
        strokeJoin: 'ROUND'
      },
      afterClear: {
        strokes: 0,
        strokeAlign: 'OUTSIDE',
        weights: [6, 6, 6, 6],
        weightBindings: [null, null, null, null],
        dashPattern: [6, 4],
        strokeCap: 'ROUND',
        strokeJoin: 'ROUND'
      },
      afterNewPaint: {
        strokes: 1,
        strokeAlign: 'OUTSIDE',
        weights: [6, 6, 6, 6],
        weightBindings: [null, null, null, null],
        dashPattern: [6, 4],
        strokeCap: 'ROUND',
        strokeJoin: 'ROUND'
      }
    },
    replaceKeepsProps: {
      before: {
        strokes: 1,
        strokeAlign: 'OUTSIDE',
        weights: [6, 6, 6, 6],
        weightBindings: ['width', 'width', 'width', 'width'],
        dashPattern: [6, 4],
        strokeCap: 'ROUND',
        strokeJoin: 'ROUND'
      },
      afterReplace: {
        strokes: 1,
        strokeAlign: 'OUTSIDE',
        weights: [6, 6, 6, 6],
        weightBindings: ['width', 'width', 'width', 'width'],
        dashPattern: [6, 4],
        strokeCap: 'ROUND',
        strokeJoin: 'ROUND'
      }
    },
    pass1Setup: {
      sameVar: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      differentVar: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      unboundNewPaint: {
        paints: 1,
        color: 'yellow',
        boundTo: null,
        pixel: 'yellow',
        pixelAfter1s: 'yellow'
      },
      unboundOwnPaint: {
        paints: 1,
        color: 'yellow',
        boundTo: null,
        pixel: 'yellow',
        pixelAfter1s: 'yellow'
      },
      fillSameVar: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      fillClearFirst: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      repairStale: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      clearKeepsProps: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue'
      },
      replaceKeepsProps: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue'
      }
    },
    pass2BindAgain: {
      sameVar: {
        paints: 1,
        color: 'red',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'red',
        pixelAfter1s: 'red'
      },
      differentVar: {
        paints: 1,
        color: 'green',
        boundTo: 'b',
        resolved: 'green',
        pixel: 'green',
        pixelAfter1s: 'green'
      },
      unboundNewPaint: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      unboundOwnPaint: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      fillSameVar: {
        paints: 1,
        color: 'red',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'red',
        pixelAfter1s: 'red'
      },
      fillClearFirst: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      repairStale: {
        paints: 1,
        color: 'red',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'red',
        pixelAfter1s: 'red'
      },
      clearKeepsProps: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue'
      },
      replaceKeepsProps: {
        paints: 1,
        color: 'green',
        boundTo: 'b',
        resolved: 'green'
      }
    },
    pass3Repair: {
      sameVar: {
        paints: 1,
        color: 'red',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'red',
        pixelAfter1s: 'red'
      },
      differentVar: {
        paints: 1,
        color: 'green',
        boundTo: 'b',
        resolved: 'green',
        pixel: 'green',
        pixelAfter1s: 'green'
      },
      unboundNewPaint: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      unboundOwnPaint: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      fillSameVar: {
        paints: 1,
        color: 'red',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'red',
        pixelAfter1s: 'red'
      },
      fillClearFirst: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      repairStale: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue',
        pixel: 'blue',
        pixelAfter1s: 'blue'
      },
      clearKeepsProps: {
        paints: 1,
        color: 'blue',
        boundTo: 'a',
        resolved: 'blue'
      },
      replaceKeepsProps: {
        paints: 1,
        color: 'green',
        boundTo: 'b',
        resolved: 'green'
      }
    }
  },
  composedColor: {
    cases: {
      opaque50: {
        stored: {
          color: 'alias',
          opacity: 50
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.5
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      opaque0: {
        stored: {
          color: 'alias',
          opacity: 0
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0,
        pixelAlpha: 0,
        pixelClass: 'white'
      },
      opaque100: {
        stored: {
          color: 'alias',
          opacity: 100
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 1
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 1,
        pixelAlpha: 1,
        pixelClass: 'blue'
      },
      opacityAlias40: {
        stored: {
          color: {
            r: 0,
            g: 0,
            b: 1,
            a: 1
          },
          opacity: 'alias'
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.4
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.4,
        pixelAlpha: 0.4,
        pixelClass: 'blue'
      },
      semi80: {
        stored: {
          color: 'alias',
          opacity: 80
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.5
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      semi30: {
        stored: {
          color: 'alias',
          opacity: 30
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.5
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      semi100: {
        stored: {
          color: 'alias',
          opacity: 100
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.5
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      nearly50: {
        stored: {
          color: 'alias',
          opacity: 50
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.99
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.99,
        pixelAlpha: 1,
        pixelClass: 'blue'
      },
      literalSemiAlias40: {
        stored: {
          color: {
            r: 0,
            g: 0,
            b: 1,
            a: 0.5
          },
          opacity: 'alias'
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.5
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      crossCollection: {
        stored: {
          color: 'alias',
          opacity: 50
        },
        resolved: {
          r: 1,
          g: 0,
          b: 0,
          a: 0.5
        },
        fillColor: {
          r: 1,
          g: 0,
          b: 0
        },
        fillOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'red'
      },
      paintOpacity: {
        stored: {
          color: 'alias',
          opacity: 50
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 0.5
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      paintOpacityOpaque: {
        stored: {
          color: 'alias',
          opacity: 100
        },
        resolved: {
          r: 0,
          g: 0,
          b: 1,
          a: 1
        },
        fillColor: {
          r: 0,
          g: 0,
          b: 1
        },
        fillOpacity: 1,
        pixelAlpha: 1,
        pixelClass: 'blue'
      }
    }
  },
  opacityVariable: {
    cases: {
      direct50: {
        bound: false,
        nodeOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      var50: {
        stored: 50,
        resolved: 50,
        bound: true,
        nodeOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      },
      varHalf: {
        stored: 0.5,
        resolved: 0.5,
        bound: true,
        nodeOpacity: 0.005,
        pixelAlpha: 0,
        pixelClass: 'white'
      },
      var1: {
        stored: 1,
        resolved: 1,
        bound: true,
        nodeOpacity: 0.01,
        pixelAlpha: 0.01,
        pixelClass: 'white'
      },
      var100: {
        stored: 100,
        resolved: 100,
        bound: true,
        nodeOpacity: 1,
        pixelAlpha: 1,
        pixelClass: 'blue'
      },
      var150: {
        stored: 150,
        resolved: 150,
        bound: true,
        nodeOpacity: 1,
        pixelAlpha: 1,
        pixelClass: 'blue'
      },
      varMinus10: {
        stored: -10,
        resolved: -10,
        bound: true,
        nodeOpacity: 0,
        pixelAlpha: 0,
        pixelClass: 'white'
      },
      unbindNull: {
        stored: 50,
        opacityWhileBound: 0.5,
        resolved: 50,
        bound: false,
        nodeOpacity: 0.5,
        pixelAlpha: 0.5,
        pixelClass: 'blue'
      }
    }
  },
  boundPaintOpacity: {
    fill: {
      newBinding: {
        returnedOpacity: 0.5,
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        }
      },
      sameAssignment: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        }
      },
      assignAgain: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        againAfter1s: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      bindAgain: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      modeSwitch: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        dark: {
          paints: 1,
          opacity: 1,
          color: 'red',
          bound: true,
          resolved: 'red',
          resolvedAlpha: 1,
          pixel: 'red',
          pixelAlpha: 1
        },
        lightAgain: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        }
      },
      valueChange: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        changed: {
          paints: 1,
          opacity: 1,
          color: 'green',
          bound: true,
          resolved: 'green',
          resolvedAlpha: 1,
          pixel: 'green',
          pixelAlpha: 1
        }
      },
      otherModeValueChange: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        changed: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      composed: {
        bound: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 0.5,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        again: {
          paints: 1,
          opacity: 0.9,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 0.5,
          pixel: 'blue',
          pixelAlpha: 0.9
        }
      },
      translucent: {
        bound: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 0.5,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      staleValueChange: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 1,
          color: 'red',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'red',
          pixelAlpha: 1
        },
        changed: {
          paints: 1,
          opacity: 1,
          color: 'green',
          bound: true,
          resolved: 'green',
          resolvedAlpha: 1,
          pixel: 'green',
          pixelAlpha: 1
        }
      }
    },
    stroke: {
      newBinding: {
        returnedOpacity: 0.5,
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        }
      },
      sameAssignment: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        }
      },
      assignAgain: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        againAfter1s: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      bindAgain: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      modeSwitch: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        dark: {
          paints: 1,
          opacity: 1,
          color: 'red',
          bound: true,
          resolved: 'red',
          resolvedAlpha: 1,
          pixel: 'red',
          pixelAlpha: 1
        },
        lightAgain: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        }
      },
      valueChange: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        changed: {
          paints: 1,
          opacity: 1,
          color: 'green',
          bound: true,
          resolved: 'green',
          resolvedAlpha: 1,
          pixel: 'green',
          pixelAlpha: 1
        }
      },
      otherModeValueChange: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        changed: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      composed: {
        bound: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 0.5,
          pixel: 'blue',
          pixelAlpha: 0.5
        },
        again: {
          paints: 1,
          opacity: 0.9,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 0.5,
          pixel: 'blue',
          pixelAlpha: 0.9
        }
      },
      translucent: {
        bound: {
          paints: 1,
          opacity: 0.5,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 0.5,
          pixel: 'blue',
          pixelAlpha: 0.5
        }
      },
      staleValueChange: {
        bound: {
          paints: 1,
          opacity: 1,
          color: 'blue',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'blue',
          pixelAlpha: 1
        },
        again: {
          paints: 1,
          opacity: 1,
          color: 'red',
          bound: true,
          resolved: 'blue',
          resolvedAlpha: 1,
          pixel: 'red',
          pixelAlpha: 1
        },
        changed: {
          paints: 1,
          opacity: 1,
          color: 'green',
          bound: true,
          resolved: 'green',
          resolvedAlpha: 1,
          pixel: 'green',
          pixelAlpha: 1
        }
      }
    }
  },
  strokeWeightBinding: {
    rectShorthand: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      at6: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      shorthandNull: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      sidesNull: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: []
      }
    },
    frameShorthand: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      at6: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      shorthandNull: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      sidesNull: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: []
      }
    },
    ellipseShorthand: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        bound: ['strokeWeight']
      },
      at6: {
        strokes: 1,
        strokeWeight: 6,
        bound: ['strokeWeight']
      },
      shorthandNull: {
        strokes: 1,
        strokeWeight: 6,
        bound: []
      }
    },
    strokedBindTop: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 'mixed',
        sides: [3, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      at6: {
        strokes: 1,
        strokeWeight: 'mixed',
        sides: [6, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      pixels: {
        top14: 'blue',
        top18: 'white',
        left: 'blue'
      }
    },
    emptyStrokes: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      cleared: {
        strokes: 0,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 0,
        strokeWeight: 'mixed',
        sides: [3, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      at6: {
        strokes: 0,
        strokeWeight: 'mixed',
        sides: [6, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      strokeAdded: {
        strokes: 1,
        strokeWeight: 'mixed',
        sides: [6, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      pixels: {
        top14: 'blue',
        top18: 'white',
        left: 'blue'
      }
    },
    neverStroked: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 0,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 0,
        strokeWeight: 'mixed',
        sides: [3, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      at6: {
        strokes: 0,
        strokeWeight: 'mixed',
        sides: [6, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      strokeAdded: {
        strokes: 1,
        strokeWeight: 'mixed',
        sides: [6, 4, 4, 4],
        bound: ['strokeTopWeight']
      },
      pixels: {
        top14: 'blue',
        top18: 'white',
        left: 'blue'
      }
    },
    restoreShorthand: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      found: ['v', 'v', 'v', 'v'],
      restored: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      at6: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      pixels: {
        top14: 'blue',
        top18: 'white',
        left: 'blue'
      }
    },
    restoreSides: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      found: ['v', 'v', 'v', 'v'],
      restored: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      at6: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      pixels: {
        top14: 'blue',
        top18: 'white',
        left: 'blue'
      }
    },
    restoreEmpty: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      found: ['v', 'v', 'v', 'v'],
      restored: {
        strokes: 0,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      at6: {
        strokes: 0,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      strokeAdded: {
        strokes: 1,
        strokeWeight: 6,
        sides: [6, 6, 6, 6],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      pixels: {
        top14: 'blue',
        top18: 'white',
        left: 'blue'
      }
    },
    clearShorthand: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      cleared: {
        strokes: 0,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: []
      },
      at6: {
        strokes: 0,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: []
      }
    },
    clearSidesRect: {
      created: {
        strokes: 0,
        strokeWeight: 1,
        sides: [1, 1, 1, 1],
        bound: []
      },
      start: {
        strokes: 1,
        strokeWeight: 4,
        sides: [4, 4, 4, 4],
        bound: []
      },
      bound: {
        strokes: 1,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: ['strokeTopWeight', 'strokeRightWeight', 'strokeBottomWeight', 'strokeLeftWeight']
      },
      cleared: {
        strokes: 0,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: []
      },
      at6: {
        strokes: 0,
        strokeWeight: 3,
        sides: [3, 3, 3, 3],
        bound: []
      }
    }
  },
  shadowLayerOrder: {
    dropNode: {
      redFirst: {
        effectsOrder: ['red', 'blue'],
        css: {
          raw: '60px 60px 0 0 #00F, 60px 60px 0 0 #F00',
          order: ['blue', 'red']
        },
        rest: ['red', 'blue'],
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'green',
            background: 'white'
          }
        }
      },
      blueFirst: {
        effectsOrder: ['blue', 'red'],
        css: {
          raw: '60px 60px 0 0 #F00, 60px 60px 0 0 #00F',
          order: ['red', 'blue']
        },
        rest: ['blue', 'red'],
        pixel: {
          classes: {
            shadow: 'red',
            rect: 'green',
            background: 'white'
          }
        }
      },
      onTop: 'last'
    },
    dropStyle: {
      redFirst: {
        effectsOrder: ['red', 'blue'],
        styleEffectsOrder: ['red', 'blue'],
        css: {
          raw: '60px 60px 0 0 #00F, 60px 60px 0 0 #F00',
          order: ['blue', 'red']
        },
        rest: ['red', 'blue'],
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'green',
            background: 'white'
          }
        }
      },
      blueFirst: {
        effectsOrder: ['blue', 'red'],
        styleEffectsOrder: ['blue', 'red'],
        css: {
          raw: '60px 60px 0 0 #F00, 60px 60px 0 0 #00F',
          order: ['red', 'blue']
        },
        rest: ['blue', 'red'],
        pixel: {
          classes: {
            shadow: 'red',
            rect: 'green',
            background: 'white'
          }
        }
      },
      onTop: 'last'
    },
    innerNode: {
      redFirst: {
        effectsOrder: ['red', 'blue'],
        css: {
          raw: '30px 30px 0 0 #00F inset, 30px 30px 0 0 #F00 inset',
          order: ['blue', 'red']
        },
        rest: ['red', 'blue'],
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'green',
            background: 'white'
          }
        }
      },
      blueFirst: {
        effectsOrder: ['blue', 'red'],
        css: {
          raw: '30px 30px 0 0 #F00 inset, 30px 30px 0 0 #00F inset',
          order: ['red', 'blue']
        },
        rest: ['blue', 'red'],
        pixel: {
          classes: {
            shadow: 'red',
            rect: 'green',
            background: 'white'
          }
        }
      },
      onTop: 'last'
    },
    innerStyle: {
      redFirst: {
        effectsOrder: ['red', 'blue'],
        styleEffectsOrder: ['red', 'blue'],
        css: {
          raw: '30px 30px 0 0 #00F inset, 30px 30px 0 0 #F00 inset',
          order: ['blue', 'red']
        },
        rest: ['red', 'blue'],
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'green',
            background: 'white'
          }
        }
      },
      blueFirst: {
        effectsOrder: ['blue', 'red'],
        styleEffectsOrder: ['blue', 'red'],
        css: {
          raw: '30px 30px 0 0 #F00 inset, 30px 30px 0 0 #00F inset',
          order: ['red', 'blue']
        },
        rest: ['blue', 'red'],
        pixel: {
          classes: {
            shadow: 'red',
            rect: 'green',
            background: 'white'
          }
        }
      },
      onTop: 'last'
    }
  },
  boundShadowColor: {
    cases: {
      dropNodeOne: {
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      dropNodeTwo: {
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      dropStyleOne: {
        styleAtWrite: {
          type: 'DROP_SHADOW',
          colorClass: 'green',
          color: {
            r: 0,
            g: 1,
            b: 0,
            a: 1
          },
          spread: 0,
          boundColor: true
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      dropStyleTwo: {
        styleAtWrite: {
          type: 'DROP_SHADOW',
          colorClass: 'green',
          color: {
            r: 0,
            g: 1,
            b: 0,
            a: 1
          },
          spread: 0,
          boundColor: true
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      innerNodeOne: {
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      innerNodeTwo: {
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      innerStyleOne: {
        styleAtWrite: {
          type: 'INNER_SHADOW',
          colorClass: 'green',
          color: {
            r: 0,
            g: 1,
            b: 0,
            a: 1
          },
          spread: 0,
          boundColor: true
        },
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      innerStyleTwo: {
        styleAtWrite: {
          type: 'INNER_SHADOW',
          colorClass: 'green',
          color: {
            r: 0,
            g: 1,
            b: 0,
            a: 1
          },
          spread: 0,
          boundColor: true
        },
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      againNodeDropThenInner: {
        afterFirstWrite: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'red',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      againNodeInnerThenDrop: {
        afterFirstWrite: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'red',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      againStyleDropThenInner: {
        afterFirstWrite: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      againStyleInnerThenDrop: {
        afterFirstWrite: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      clearFirstNode: {
        afterFirstWrite: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      clearFirstStyle: {
        afterFirstWrite: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      safeNodeDrop: {
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        afterSwitchToA: {
          read: {
            node: {
              type: 'DROP_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          },
          pixel: {
            classes: {
              shadow: 'green',
              rect: 'other',
              background: 'white'
            }
          },
          afterExport: {
            node: {
              type: 'DROP_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          }
        }
      },
      safeNodeInner: {
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        afterSwitchToA: {
          read: {
            node: {
              type: 'INNER_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          },
          pixel: {
            classes: {
              shadow: 'green',
              rect: 'other',
              background: 'white'
            }
          },
          afterExport: {
            node: {
              type: 'INNER_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          }
        }
      },
      safeStyleDrop: {
        styleAtWrite: {
          type: 'DROP_SHADOW',
          colorClass: 'green',
          color: {
            r: 0,
            g: 1,
            b: 0,
            a: 1
          },
          spread: 0,
          boundColor: true
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        afterSwitchToA: {
          read: {
            node: {
              type: 'DROP_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            },
            style: {
              type: 'DROP_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          },
          pixel: {
            classes: {
              shadow: 'green',
              rect: 'other',
              background: 'white'
            }
          },
          afterExport: {
            node: {
              type: 'DROP_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            },
            style: {
              type: 'DROP_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          }
        }
      },
      safeStyleInner: {
        styleAtWrite: {
          type: 'INNER_SHADOW',
          colorClass: 'green',
          color: {
            r: 0,
            g: 1,
            b: 0,
            a: 1
          },
          spread: 0,
          boundColor: true
        },
        t0: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        modes: {
          rectMode: 'B',
          resolves: 'blue'
        },
        t1: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'blue',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'blue',
            color: {
              r: 0,
              g: 0,
              b: 1,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        afterSwitchToA: {
          read: {
            node: {
              type: 'INNER_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            },
            style: {
              type: 'INNER_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          },
          pixel: {
            classes: {
              shadow: 'green',
              rect: 'other',
              background: 'white'
            }
          },
          afterExport: {
            node: {
              type: 'INNER_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            },
            style: {
              type: 'INNER_SHADOW',
              colorClass: 'green',
              color: {
                r: 0,
                g: 1,
                b: 0,
                a: 1
              },
              spread: 0,
              boundColor: true
            }
          }
        }
      },
      againNodeDropThenDrop: {
        afterFirstWrite: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'red',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      againNodeDifferentVar: {
        afterFirstWrite: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      againStyleLateApply: {
        afterFirstWrite: {
          node: null,
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        styleAtWrite: {
          type: 'DROP_SHADOW',
          colorClass: 'red',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 1
          },
          spread: 0,
          boundColor: true
        },
        t0: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        t1: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        beforeExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            shadow: 'green',
            rect: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      }
    },
    summary: {
      dropNodeOne: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      dropNodeTwo: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      dropStyleOne: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      dropStyleTwo: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      innerNodeOne: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      innerNodeTwo: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      innerStyleOne: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      innerStyleTwo: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      againNodeDropThenInner: {
        t0: 'red',
        t1: 'red',
        afterExport: 'red',
        drawn: 'red'
      },
      againNodeInnerThenDrop: {
        t0: 'red',
        t1: 'red',
        afterExport: 'red',
        drawn: 'red'
      },
      againStyleDropThenInner: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      againStyleInnerThenDrop: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      clearFirstNode: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      clearFirstStyle: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      safeNodeDrop: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      safeNodeInner: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      safeStyleDrop: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      safeStyleInner: {
        t0: 'blue',
        t1: 'blue',
        afterExport: 'blue',
        drawn: 'blue'
      },
      againNodeDropThenDrop: {
        t0: 'red',
        t1: 'red',
        afterExport: 'red',
        drawn: 'red'
      },
      againNodeDifferentVar: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      },
      againStyleLateApply: {
        t0: 'green',
        t1: 'green',
        afterExport: 'green',
        drawn: 'green'
      }
    },
    replay: {
      cases: {
        dropShadowColor: {
          nodeColor: {
            r: 0,
            g: 0.5,
            b: 0,
            a: 0.8
          },
          styleColor: {
            r: 0,
            g: 0.5,
            b: 0,
            a: 0.8
          }
        },
        innerShadowColor: {
          nodeColor: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          styleColor: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          }
        },
        dropShadowRadius: {
          nodeColor: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          styleColor: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          }
        },
        dropShadowSpread: {
          nodeColor: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          styleColor: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          }
        }
      },
      spreadWrittenBackAfterBinding: {
        nodeColor: {
          r: 0,
          g: 0.5,
          b: 0,
          a: 0.8
        }
      }
    }
  },
  styleSpreadPutBack: {
    drop: {
      styleUnbound: {
        write: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          }
        },
        pixel: {
          classes: {
            ring: 'red',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          }
        }
      },
      styleBoundAsIs: {
        write: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            ring: 'white',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      styleBoundPutBack: {
        write: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            ring: 'green',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          },
          style: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        }
      },
      nodeBoundPutBack: {
        write: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            ring: 'green',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'DROP_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        }
      }
    },
    inner: {
      styleUnbound: {
        write: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          }
        },
        pixel: {
          classes: {
            ring: 'red',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'red',
            color: {
              r: 1,
              g: 0,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: false
          }
        }
      },
      styleBoundAsIs: {
        write: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            ring: 'other',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 0,
            boundColor: true
          }
        }
      },
      styleBoundPutBack: {
        write: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            ring: 'green',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          },
          style: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        }
      },
      nodeBoundPutBack: {
        write: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        },
        pixel: {
          classes: {
            ring: 'green',
            centre: 'other',
            background: 'white'
          }
        },
        afterExport: {
          node: {
            type: 'INNER_SHADOW',
            colorClass: 'green',
            color: {
              r: 0,
              g: 1,
              b: 0,
              a: 1
            },
            spread: 8,
            boundColor: true
          }
        }
      }
    }
  },
  shadowRoundTrip: {
    dropUnboundNode: {
      t0: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      }
    },
    dropUnboundStyle: {
      t0: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ],
        style: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ],
        style: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      }
    },
    dropBoundNode: {
      returnedDiff: [
        {
          path: 'spread',
          written: 4,
          read: 0
        },
        {
          path: 'boundVariables.color.type',
          written: '(absent)',
          read: 'VARIABLE_ALIAS'
        },
        {
          path: 'boundVariables.color.id',
          written: '(absent)',
          read: 'VariableID:<id>'
        }
      ],
      t0: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
      }
    },
    dropBoundStyle: {
      returnedDiff: [
        {
          path: 'spread',
          written: 4,
          read: 0
        },
        {
          path: 'boundVariables.color.type',
          written: '(absent)',
          read: 'VARIABLE_ALIAS'
        },
        {
          path: 'boundVariables.color.id',
          written: '(absent)',
          read: 'VariableID:<id>'
        }
      ],
      t0: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ],
        style: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ],
        style: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
      }
    },
    innerUnboundNode: {
      t0: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      }
    },
    innerUnboundStyle: {
      t0: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ],
        style: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ],
        style: [
          {
            path: 'boundVariables',
            written: '(absent)',
            read: {}
          }
        ]
      }
    },
    innerBoundNode: {
      returnedDiff: [
        {
          path: 'spread',
          written: 4,
          read: 0
        },
        {
          path: 'boundVariables.color.type',
          written: '(absent)',
          read: 'VARIABLE_ALIAS'
        },
        {
          path: 'boundVariables.color.id',
          written: '(absent)',
          read: 'VariableID:<id>'
        }
      ],
      t0: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
      }
    },
    innerBoundStyle: {
      returnedDiff: [
        {
          path: 'spread',
          written: 4,
          read: 0
        },
        {
          path: 'boundVariables.color.type',
          written: '(absent)',
          read: 'VARIABLE_ALIAS'
        },
        {
          path: 'boundVariables.color.id',
          written: '(absent)',
          read: 'VariableID:<id>'
        }
      ],
      t0: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ],
        style: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
      },
      t1: {
        node: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ],
        style: [
          {
            path: 'color.r',
            written: 0.2,
            read: 0.10000000149011612
          },
          {
            path: 'color.g',
            written: 0.4,
            read: 0.699999988079071
          },
          {
            path: 'color.b',
            written: 0.6,
            read: 0.30000001192092896
          },
          {
            path: 'color.a',
            written: 0.8,
            read: 1
          }
        ]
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
