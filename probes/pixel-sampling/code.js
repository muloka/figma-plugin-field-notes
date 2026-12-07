// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI; ui.html decodes the exports)
// Figma Plugin Field Notes — Pixel Sampling Probe
// Builds small scenes on the current page, exports each one as a 1x PNG with exportAsync, and has ui.html decode
// the PNG on a canvas and read chosen pixels. Each pixel is classed by its dominant channel ('red', 'green',
// 'blue', 'white' or 'other'), since the export's colour handling can shift exact values; the raw RGBA is kept
// next to each class. Run once in a Design file: it logs the JSON and shows it with a Copy JSON button, and its
// Close button closes the plugin.
//   - effectStackOrder: which of two opaque, overlapping drop shadows paints on top, red listed first and then
//     blue listed first.
//   - boundStrokeExplicitModeFirst: a stroke bound to a two-mode COLOR variable (A red, B blue; the paint passed
//     in is green), on a child added to a frame whose explicit mode B was set first; again after clearing and
//     setting mode B once more; and on a control frame whose child was bound before mode B was set.
// Caveat: an export is its own render, and may not match what the canvas draws. If a result looks off, set
// KEEP = true below and run again. The scenes then stay on the canvas as top-level frames named
// "fn pixel probe · …", with the variable collection "__fn_pixel_probe__", so they can be compared by eye;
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
