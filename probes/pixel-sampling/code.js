// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI; ui.html decodes the exports)
// Figma Plugin Field Notes — Pixel Sampling Probe
// Builds small scenes on the current page, exports each one as a 1x PNG with exportAsync, and has ui.html decode
// the PNG on a canvas and read chosen pixels. Each pixel is classed by its dominant channel ('red', 'green',
// 'blue', 'white' or 'other'), since the export's colour handling can shift exact values; the raw RGBA is kept
// next to each class. Run once in a Design file: it logs the JSON and shows it with a Copy JSON button, and its
// Close button closes the plugin. Sections 1 and 2 are summarised here; section 3 has its own comment below.
//   - effectStackOrder: which of two opaque, overlapping drop shadows paints on top, red listed first and then
//     blue listed first.
//   - boundStrokeExplicitModeFirst: a stroke bound to a two-mode COLOR variable (A red, B blue; the paint passed
//     in is green), on a child added to a frame whose explicit mode B was set first; again after clearing and
//     setting mode B once more; and on a control frame whose child was bound before mode B was set.
// Caveat: an export is its own render, and may not match what the canvas draws. If a result looks off, set
// KEEP = true below and run again. The scenes then stay on the canvas as frames named "fn pixel probe · …"
// (section 3's inside a section), with the "__fn_pixel_probe__" collections, so they can be compared by eye;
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
// The two collections section 3 makes, removed in reverse order in runProbe()'s finally.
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

async function runProbe() {
  try {
    var center = figma.viewport.center;
    var x = Math.round(center.x);
    var y = Math.round(center.y);
    await waitForUi();
    results.meta.uiReady = uiReady;
    status('Sampling the shadow scenes…');
    await probeEffectStackOrder(x, y);
    status('Sampling the bound-stroke scenes (about 8 s)…');
    await probeBoundStroke(x + 480, y);
    status('Sampling the two-collection scenes (about 6 s)…');
    await probeTwoCollectionAlias(x, y + 520);
  } catch (e) {
    results.fatalError = errText(e);
  } finally {
    if (KEEP) {
      var kept = createdNodes.filter(function (n) { return !n.removed; });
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
