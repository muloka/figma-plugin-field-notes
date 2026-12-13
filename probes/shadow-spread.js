// Figma Plugin Field Notes — Shadow Spread Probe
// Where a drop shadow's or inner shadow's spread is drawn, whether it's stored after the write, and what reads
// report when it isn't drawn: effects[0].spread, absoluteRenderBounds, getCSSAsync() and a JSON_REST_V1 export.
// Run it once in a Design file, in the fresh dev-plugin runner (probes/manifest.example.json), in Scripter, or via
// figma_execute under "documentAccess": "dynamic-page". It takes about 10 s.
//
// Method: each test node sits alone in a clipped 160×160 white wrapper frame, and the probe exports the WRAPPER as
// a 1× PNG, so a node whose render bounds grow can't change the export's size. Shadows are opaque red with blur 0.
// "Drawn" means the PNG bytes at spread 8 differ from those at spread 0 (offset 0 for both), compared byte for
// byte here, with no pixel decoding. Controls on every node and shadow type: spread 0 exported twice (before and
// after spread 8) must match; spread 2 against spread 8 (a spread that is really drawn changes with its size);
// spread 0 against no effect; and an offset-only shadow (4, 4) against no effect, which says whether the shadow
// is drawn at all. Figma reports an ignored spread only with a warning in the console. To see whether those
// warnings reach code.js, the probe replaces console.warn for the whole run, checks that a warning it sends itself
// arrives, and records what it receives. It also logs a line before each case, shadow type, spread-8 write and
// read, so the warnings Figma prints in the console can be matched to them (save the console to keep them).
//
// Nodes are made on the current page around x -12000, y -12000. With KEEP = false the probe removes everything it
// made. To compare with the canvas by eye, set KEEP = true: each wrapper then keeps its node with a spread-8 drop
// shadow, a copy 1000 px below has a spread-8 inner shadow, the four clip-toggle frames keep their spread-8
// shadow, and the main components of the instances stay above.
// Delete the frames named "fn shadow spread · …" and those components by hand afterwards; a KEEP run's JSON
// isn't ingested.

var NAME = 'fn shadow spread';
var KEEP = false;

var WRAP = 160;
var SIZE = 60;
var ORIGIN_X = -12000;
var ORIGIN_Y = -12000;
var COLS = 10;
var GAP = 40;
var MARGIN = 16;
var FONT = { family: 'Inter', style: 'Regular' };

var WHITE = { r: 1, g: 1, b: 1 };
var BLUE = { r: 0, g: 0.2, b: 1 };
var GREEN = { r: 0, g: 0.8, b: 0.2 };

function errText(e) { return e && e.message ? e.message : String(e); }

function attempt(fn) {
  try {
    var value = fn();
    return { threw: false, value: value };
  } catch (e) {
    return { threw: true, error: errText(e) };
  }
}

// Figma reports some ignored values only as console warnings, not as errors. The probe replaces console.warn for
// the whole run: every message goes to allWarnings, and also to warnLog while warnLog is an array.
var warnLog = null;
var allWarnings = [];
var originalWarn = null;
var HOOK_CHECK = '[field-notes probe] shadow-spread: console.warn check';

function hookWarnings() {
  try {
    originalWarn = console.warn;
    console.warn = function () {
      var parts = [];
      for (var i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
      var message = parts.join(' ');
      allWarnings.push(message);
      if (warnLog) warnLog.push(message);
      if (originalWarn) return originalWarn.apply(console, arguments);
    };
    return true;
  } catch (e) {
    return errText(e);
  }
}

function unhookWarnings() {
  try {
    if (originalWarn) console.warn = originalWarn;
  } catch (e) {
    // nothing to restore
  }
}

function startWarnings() { warnLog = []; }

function stopWarnings() {
  var w = warnLog || [];
  warnLog = null;
  return w;
}

// A line in the console, so Figma's own warnings there can be matched to the step that gave them.
function mark(text) {
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function r2(v) {
  var r = Math.round(v * 100) / 100;
  return r === 0 ? 0 : r;
}

function solid(color) {
  return [{ type: 'SOLID', color: color }];
}

// The four fill setups the docs' "visible fill paints" condition turns on.
function fillsFor(kind) {
  if (kind === 'visible') return solid(BLUE);
  if (kind === 'opacity0') return [{ type: 'SOLID', color: BLUE, opacity: 0 }];
  if (kind === 'hidden') return [{ type: 'SOLID', color: BLUE, visible: false }];
  return [];
}

// An opaque red shadow with blur 0. showShadowBehindNode is left out, as tools that write shadow tokens leave it.
function shadow(type, x, y, spread) {
  return {
    type: type,
    color: { r: 1, g: 0, b: 0, a: 1 },
    offset: { x: x, y: y },
    radius: 0,
    spread: spread,
    visible: true,
    blendMode: 'NORMAL'
  };
}

var wrappers = [];
var slots = 0; // grid position; KEEP copies join wrappers but don't take a slot
var mains = [];
var fontError = null;

function makeWrapper(label) {
  var w = figma.createFrame();
  w.name = NAME + ' · ' + label;
  w.resize(WRAP, WRAP);
  w.fills = solid(WHITE);
  w.strokes = [];
  w.clipsContent = true;
  w.x = ORIGIN_X + (slots % COLS) * (WRAP + GAP);
  w.y = ORIGIN_Y + Math.floor(slots / COLS) * (WRAP + GAP);
  slots++;
  wrappers.push(w);
  return w;
}

function center(node) {
  node.x = Math.round((WRAP - node.width) / 2);
  node.y = Math.round((WRAP - node.height) / 2);
}

async function exportPng(wrapper) {
  return wrapper.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: 1 } });
}

function sameBytes(a, b) {
  if (!a || !b) return null;
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

// Width and height from the PNG's IHDR chunk (bytes 16–23, big-endian).
function pngSize(bytes) {
  if (!bytes || bytes.length < 24) return null;
  var w = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
  var h = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
  return [w, h];
}

function renderBounds(node) {
  try {
    var b = node.absoluteRenderBounds;
    return b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null;
  } catch (e) {
    return null;
  }
}

// How far each side of the render bounds moved out between two states (negative: moved in).
function growth(before, after) {
  if (!before || !after) return null;
  return {
    left: r2(before.x - after.x),
    top: r2(before.y - after.y),
    right: r2(after.x + after.width - (before.x + before.width)),
    bottom: r2(after.y + after.height - (before.y + before.height))
  };
}

function paintSummary(paints) {
  if (!Array.isArray(paints)) return 'mixed';
  return paints.map(function (p) {
    return { type: p.type, visible: p.visible !== false, opacity: p.opacity === undefined ? 1 : r2(p.opacity) };
  });
}

function fitsWithMargin(node, wrapper) {
  var a = node.absoluteBoundingBox;
  var w = wrapper.absoluteBoundingBox;
  if (!a || !w) return null;
  return a.x - w.x >= MARGIN && a.y - w.y >= MARGIN &&
    w.x + w.width - (a.x + a.width) >= MARGIN && w.y + w.height - (a.y + a.height) >= MARGIN;
}

// The node's setup as Figma reports it: what the docs' condition depends on, and what else could cast a shadow.
function describeSetup(node, wrapper) {
  var s = { type: node.type };
  try {
    if ('clipsContent' in node) s.clipsContent = node.clipsContent;
    s.fills = 'fills' in node ? paintSummary(node.fills) : 'none on this type';
    s.visibleStrokes = 'strokes' in node && Array.isArray(node.strokes)
      ? node.strokes.filter(function (p) { return p.visible !== false; }).length
      : 'none on this type';
    s.childCount = 'children' in node ? node.children.length : 0;
    if (node.type === 'COMPONENT_SET') {
      s.size = [Math.round(node.width), Math.round(node.height)];
      s.cornerRadius = typeof node.cornerRadius === 'number' ? node.cornerRadius : 'mixed';
      s.dashPattern = Array.isArray(node.dashPattern) ? node.dashPattern.slice() : node.dashPattern;
    }
    s.fitsWithMargin = fitsWithMargin(node, wrapper);
  } catch (e) {
    s.error = errText(e);
  }
  return s;
}

function readSpread(node) {
  var effects = node.effects;
  var e0 = effects[0];
  return {
    effectCount: effects.length,
    hasSpread: e0 ? 'spread' in e0 : null,
    spreadRead: e0 && e0.spread !== undefined ? e0.spread : null
  };
}

// getCSSAsync() keys that carry a shadow: box-shadow, text-shadow, filter.
async function cssShadow(node) {
  try {
    var css = await node.getCSSAsync();
    var keys = Object.keys(css || {}).sort();
    var picked = {};
    keys.forEach(function (k) {
      if (/shadow|filter/i.test(k)) picked[k] = css[k];
    });
    return { empty: keys.length === 0, shadow: picked };
  } catch (e) {
    return { error: errText(e) };
  }
}

// The node's own JSON_REST_V1 export: its first effect's spread.
async function restEffect(node) {
  try {
    var json = await node.exportAsync({ format: 'JSON_REST_V1' });
    var effects = json && json.document ? json.document.effects : undefined;
    if (!Array.isArray(effects)) return { effects: effects === undefined ? 'missing' : typeof effects };
    if (!effects.length) return { count: 0 };
    var e0 = effects[0];
    return {
      count: effects.length,
      type: e0.type,
      hasSpread: Object.prototype.hasOwnProperty.call(e0, 'spread'),
      spread: e0.spread === undefined ? null : e0.spread
    };
  } catch (e) {
    return { error: errText(e) };
  }
}

var STEPS = [
  { key: 'offsetOnly', x: 4, y: 4, spread: 0 },
  { key: 'spread0', x: 0, y: 0, spread: 0 },
  { key: 'spread2', x: 0, y: 0, spread: 2 },
  { key: 'spread8', x: 0, y: 0, spread: 8 },
  { key: 'spread0Again', x: 0, y: 0, spread: 0 }
];

// One shadow type on one node: write each step, export the wrapper after each write that went through, and read
// what Figma reports straight after the spread-8 write. warnings lists the console warnings during the spread-0
// and spread-8 writes, the getCSSAsync() call and the JSON_REST_V1 export. When child is given (a container with
// one child), offsetMatchesChildShadow says whether the container's offset-only shadow exports the same bytes as
// that shadow on the child, with the container's effects cleared.
async function measureShadow(node, wrapper, type, noEffect, child, label) {
  var out = {};
  var png = {};
  var bounds = {};
  var otherErrors = {};
  var warnings = {};
  for (var i = 0; i < STEPS.length; i++) {
    var step = STEPS[i];
    if (step.key === 'spread8') mark(label + ' · ' + type + ' · spread 8 write');
    startWarnings();
    var w = attempt(function () { node.effects = [shadow(type, step.x, step.y, step.spread)]; });
    var writeWarnings = stopWarnings();
    if (step.key === 'spread0' || step.key === 'spread8') warnings[step.key + 'Write'] = writeWarnings;
    if (step.key === 'spread8') {
      out.writeThrew = w.threw;
      if (w.threw) out.writeError = w.error;
    } else if (w.threw) {
      otherErrors[step.key + 'WriteError'] = w.error;
    }
    if (w.threw) continue;
    if (step.key === 'spread8') {
      var read = attempt(function () { return readSpread(node); });
      if (read.threw) {
        out.readError = read.error;
      } else {
        out.effectCount = read.value.effectCount;
        out.hasSpread = read.value.hasSpread;
        out.spreadRead = read.value.spreadRead;
      }
      mark(label + ' · ' + type + ' · getCSSAsync');
      startWarnings();
      out.css = await cssShadow(node);
      warnings.css = stopWarnings();
      mark(label + ' · ' + type + ' · JSON_REST_V1');
      startWarnings();
      out.rest = await restEffect(node);
      warnings.rest = stopWarnings();
      mark(label + ' · ' + type + ' · reads done');
    }
    try {
      png[step.key] = await exportPng(wrapper);
    } catch (e) {
      otherErrors[step.key + 'ExportError'] = errText(e);
    }
    bounds[step.key] = renderBounds(node);
  }
  if (Object.keys(otherErrors).length) out.otherErrors = otherErrors;
  var spread0 = sameBytes(png.spread8, png.spread0);
  out.drawn = spread0 === null ? null : !spread0;
  var two = sameBytes(png.spread2, png.spread8);
  out.spread2DiffersFrom8 = two === null ? null : !two;
  var offset = sameBytes(png.offsetOnly, noEffect);
  out.offsetShadowDrawn = offset === null ? null : !offset;
  out.spread0MatchesNoEffect = sameBytes(png.spread0, noEffect);
  out.repeatMatches = sameBytes(png.spread0, png.spread0Again);
  out.exportsKeptSize = STEPS.every(function (s) {
    var size = pngSize(png[s.key]);
    return size !== null && size[0] === WRAP && size[1] === WRAP;
  });
  out.renderBoundsGrowth = growth(bounds.spread0, bounds.spread8);
  out.warnings = warnings;
  if (child) {
    var moved = attempt(function () {
      node.effects = [];
      child.effects = [shadow(type, 4, 4, 0)];
    });
    if (moved.threw) {
      out.childShadowError = moved.error;
    } else {
      try {
        out.offsetMatchesChildShadow = sameBytes(png.offsetOnly, await exportPng(wrapper));
      } catch (e) {
        out.childShadowError = errText(e);
      }
    }
    attempt(function () { child.effects = []; });
  }
  return out;
}

// Build one case in its own wrapper, then measure a drop shadow and an inner shadow on it. With compareChild, a
// node with one child also gets offsetMatchesChildShadow.
async function runCase(label, build, compareChild) {
  var rec = {};
  try {
    var wrapper = makeWrapper(label);
    var node = await build(wrapper);
    center(node);
    rec.setup = describeSetup(node, wrapper);
    var child = compareChild && node.children && node.children.length === 1 ? node.children[0] : null;
    var noEffect = null;
    try {
      noEffect = await exportPng(wrapper);
      rec.exportSize = pngSize(noEffect);
    } catch (e) {
      rec.exportError = errText(e);
    }
    mark(label + ' · DROP_SHADOW');
    rec.drop = await measureShadow(node, wrapper, 'DROP_SHADOW', noEffect, child, label);
    mark(label + ' · INNER_SHADOW');
    rec.inner = await measureShadow(node, wrapper, 'INNER_SHADOW', noEffect, child, label);
    if (KEEP) keepForEyeCheck(wrapper, node);
    else attempt(function () { node.effects = []; });
  } catch (e) {
    rec.error = errText(e);
  }
  return rec;
}

// KEEP only: leave the spread-8 drop shadow on the node, and a copy of the wrapper 1000 px below with a spread-8
// inner shadow.
function keepForEyeCheck(wrapper, node) {
  attempt(function () { node.effects = [shadow('DROP_SHADOW', 0, 0, 8)]; });
  var copy = attempt(function () { return wrapper.clone(); });
  if (copy.threw) return;
  wrappers.push(copy.value);
  copy.value.y = wrapper.y + 1000;
  copy.value.name = wrapper.name + ' · inner';
  attempt(function () { copy.value.children[0].effects = [shadow('INNER_SHADOW', 0, 0, 8)]; });
}

function addRect(parent, w, h, color) {
  var r = figma.createRectangle();
  parent.appendChild(r);
  r.resize(w, h);
  r.fills = solid(color);
  r.strokes = [];
  return r;
}

function setBox(node, fillKind, clip) {
  node.resize(SIZE, SIZE);
  node.fills = fillsFor(fillKind);
  node.strokes = [];
  if (clip !== undefined) node.clipsContent = clip;
}

// A main component outside any wrapper, for an instance. It never gets effects.
function makeMain(fillKind, clip) {
  var main = figma.createComponent();
  main.name = NAME + ' · main ' + mains.length;
  setBox(main, fillKind, clip);
  main.x = ORIGIN_X + mains.length * (SIZE + GAP);
  main.y = ORIGIN_Y - 300;
  mains.push(main);
  return main;
}

// 1. Shapes: rectangle, ellipse, polygon, star, vector, boolean, group and text, each 60×60 or so and blue, with
//    no strokes. The vector and the boolean are the same L shape; the group holds one rectangle; the text is an
//    Inter Regular "H" at 72 px.
async function probeShapes() {
  var rec = {};
  rec.rectangle = await runCase('rectangle', function (w) {
    return addRect(w, SIZE, SIZE, BLUE);
  });
  rec.ellipse = await runCase('ellipse', function (w) {
    var e = figma.createEllipse();
    w.appendChild(e);
    setBox(e, 'visible');
    return e;
  });
  rec.polygon = await runCase('polygon', function (w) {
    var p = figma.createPolygon();
    w.appendChild(p);
    setBox(p, 'visible');
    return p;
  });
  rec.star = await runCase('star', function (w) {
    var s = figma.createStar();
    w.appendChild(s);
    setBox(s, 'visible');
    return s;
  });
  rec.vector = await runCase('vector', function (w) {
    var v = figma.createVector();
    w.appendChild(v);
    v.vectorPaths = [{ windingRule: 'NONZERO', data: 'M 0 0 L 30 0 L 30 30 L 60 30 L 60 60 L 0 60 Z' }];
    v.fills = solid(BLUE);
    v.strokes = [];
    return v;
  });
  rec.booleanUnion = await runCase('boolean', function (w) {
    var top = addRect(w, 30, 30, BLUE);
    var bottom = addRect(w, SIZE, 30, BLUE);
    top.x = 0;
    top.y = 0;
    bottom.x = 0;
    bottom.y = 30;
    var u = figma.union([top, bottom], w);
    u.fills = solid(BLUE);
    u.strokes = [];
    return u;
  });
  rec.group = await runCase('group', function (w) {
    var r = addRect(w, SIZE, SIZE, BLUE);
    return figma.group([r], w);
  }, true);
  rec.text = await runCase('text', function (w) {
    if (fontError) throw new Error('loadFontAsync failed: ' + fontError);
    var t = figma.createText();
    w.appendChild(t);
    t.fontName = FONT;
    t.characters = 'H';
    t.fontSize = 72;
    t.fills = solid(BLUE);
    return t;
  });
  results.checks.spreadOnShapes = rec;
}

// 2. Frames: Clip content on and off × a fill that's visible, at opacity 0, hidden or missing, each once empty
//    and once with a 20×20 green child at (20, 20). The empty frames show what the frame's own shape draws; the
//    child gives a frame without a visible fill something to cast a shadow from. The inner shadow's offsetOnly
//    result on the clipped frames says whether an inner shadow without spread is drawn there at all. With no
//    fill, also a 60×60 child that fills the frame, so render bounds grown around the content reach the frame's
//    edges.
async function probeFrames() {
  var rec = {};
  var fills = [['VisibleFill', 'visible'], ['FillOpacity0', 'opacity0'], ['HiddenFill', 'hidden'], ['NoFill', 'none']];
  var clips = [true, false];
  for (var c = 0; c < clips.length; c++) {
    for (var f = 0; f < fills.length; f++) {
      for (var withChild = 0; withChild < 2; withChild++) {
        var clip = clips[c];
        var fill = fills[f];
        var child = withChild === 1;
        var label = (clip ? 'clipOn' : 'clipOff') + fill[0] + (child ? 'WithChild' : '');
        rec[label] = await runCase('frame ' + label, function (w) {
          var fr = figma.createFrame();
          w.appendChild(fr);
          setBox(fr, fill[1], clip);
          if (child) {
            var inner = addRect(fr, 20, 20, GREEN);
            inner.x = 20;
            inner.y = 20;
          }
          return fr;
        }, child);
      }
    }
  }
  for (var k = 0; k < clips.length; k++) {
    var fullClip = clips[k];
    var fullLabel = (fullClip ? 'clipOn' : 'clipOff') + 'NoFillFullChild';
    rec[fullLabel] = await runCase('frame ' + fullLabel, function (w) {
      var fr = figma.createFrame();
      w.appendChild(fr);
      setBox(fr, 'none', fullClip);
      addRect(fr, SIZE, SIZE, GREEN);
      return fr;
    }, true);
  }
  results.checks.spreadOnFrames = rec;
}

// 3. Components, instances and component sets. Components (no children): Clip content on with a visible fill,
//    off with a visible fill, and on with no fill. An instance of each setup, with the effects on the instance;
//    its main component sits outside the wrappers and never gets effects. A component set of two 60×28 variants,
//    as combineAsVariants() makes it, and with Clip content on, a visible fill and its strokes cleared.
async function probeComponents() {
  var rec = {};
  var setups = [['ClipOnFill', 'visible', true], ['ClipOffFill', 'visible', false], ['ClipOnNoFill', 'none', true]];
  for (var i = 0; i < setups.length; i++) {
    var s = setups[i];
    rec['component' + s[0]] = await runCase('component ' + s[0], function (w) {
      var comp = figma.createComponent();
      w.appendChild(comp);
      setBox(comp, s[1], s[2]);
      return comp;
    });
    rec['instance' + s[0]] = await runCase('instance ' + s[0], function (w) {
      var inst = makeMain(s[1], s[2]).createInstance();
      w.appendChild(inst);
      return inst;
    });
  }
  var buildSet = function (w, clipFill) {
    var va = figma.createComponent();
    var vb = figma.createComponent();
    w.appendChild(va);
    w.appendChild(vb);
    va.name = 'Variant=A';
    vb.name = 'Variant=B';
    va.resize(SIZE, 28);
    vb.resize(SIZE, 28);
    va.fills = solid(BLUE);
    vb.fills = solid(BLUE);
    va.strokes = [];
    vb.strokes = [];
    va.x = 0;
    va.y = 0;
    vb.x = 0;
    vb.y = 32;
    var set = figma.combineAsVariants([va, vb], w);
    if (clipFill) {
      set.fills = solid(BLUE);
      set.strokes = [];
      set.clipsContent = true;
    }
    return set;
  };
  rec.setAsMade = await runCase('set as made', function (w) { return buildSet(w, false); });
  rec.setClipOnFill = await runCase('set clip on fill', function (w) { return buildSet(w, true); });
  results.checks.spreadOnComponents = rec;
}

// 4. Clip content switched on a frame with a visible fill and no children, for each shadow type. Spread 8 is
//    written once, with Clip content on (then off, then on) or off (then on, then off), and the effects aren't
//    written again. Each step's export is compared with a spread-0 export made under the same Clip setting.
async function toggleRun(type, writeClip) {
  var rec = {};
  var label = 'toggle ' + type + ' written clip ' + (writeClip ? 'on' : 'off');
  try {
    var wrapper = makeWrapper(label);
    var fr = figma.createFrame();
    wrapper.appendChild(fr);
    setBox(fr, 'visible', true);
    center(fr);
    fr.effects = [shadow(type, 0, 0, 0)];
    var base = {};
    fr.clipsContent = true;
    base.on = await exportPng(wrapper);
    fr.clipsContent = false;
    base.off = await exportPng(wrapper);
    var sizes = [pngSize(base.on), pngSize(base.off)];
    fr.clipsContent = writeClip;
    mark(label + ' · spread 8 write');
    startWarnings();
    var w = attempt(function () { fr.effects = [shadow(type, 0, 0, 8)]; });
    rec.writeWarnings = stopWarnings();
    rec.writeThrew = w.threw;
    if (w.threw) rec.writeError = w.error;
    var order = [writeClip, !writeClip, writeClip];
    rec.steps = [];
    for (var i = 0; i < order.length; i++) {
      mark(label + ' · clip ' + (order[i] ? 'on' : 'off'));
      startWarnings();
      fr.clipsContent = order[i];
      var png = await exportPng(wrapper);
      var warnings = stopWarnings();
      sizes.push(pngSize(png));
      var same = sameBytes(png, order[i] ? base.on : base.off);
      var read = readSpread(fr);
      rec.steps.push({
        clipsContent: fr.clipsContent,
        spreadRead: read.spreadRead,
        drawn: same === null ? null : !same,
        warnings: warnings
      });
    }
    rec.exportsKeptSize = sizes.every(function (size) { return size !== null && size[0] === WRAP && size[1] === WRAP; });
    if (!KEEP) fr.effects = [];
  } catch (e) {
    rec.error = errText(e);
  }
  return rec;
}

async function probeClipToggle() {
  var rec = {};
  rec.dropWrittenClipOn = await toggleRun('DROP_SHADOW', true);
  rec.dropWrittenClipOff = await toggleRun('DROP_SHADOW', false);
  rec.innerWrittenClipOn = await toggleRun('INNER_SHADOW', true);
  rec.innerWrittenClipOff = await toggleRun('INNER_SHADOW', false);
  results.checks.clipToggle = rec;
}

// 5. The console.warn replacement: whether it was installed, whether a warning the probe sends itself right after
//    installing it arrived (so an empty log means Figma's warnings didn't come through it, not that it failed),
//    and every other message it received during the whole run.
function probeWarningCapture(installed, selfTest) {
  results.checks.warningCapture = {
    installed: installed,
    selfTestReceived: selfTest.length === 1 && selfTest[0] === HOOK_CHECK,
    otherWarnings: allWarnings.filter(function (m) { return m !== HOOK_CHECK; })
  };
}

var results;

async function runProbe() {
  results = {
    meta: { editorType: figma.editorType || null, keep: KEEP },
    checks: {},
    scratchCleanupOk: true
  };
  if (figma.editorType !== 'figma') {
    console.log('[field-notes probe] ' + PROBE + ': run this probe in a Design file.');
    return null;
  }
  var installed = hookWarnings();
  results.meta.warnHook = installed;
  startWarnings();
  attempt(function () { console.warn(HOOK_CHECK); });
  var selfTest = stopWarnings();
  try {
    try {
      await figma.loadFontAsync(FONT);
    } catch (e) {
      fontError = errText(e);
    }
    await probeShapes();
    await probeFrames();
    await probeComponents();
    await probeClipToggle();
    probeWarningCapture(installed, selfTest);
  } catch (e) {
    results.fatalError = errText(e);
  } finally {
    if (!KEEP) {
      // Wrappers first (they hold the instances), then the main components.
      var all = wrappers.concat(mains);
      for (var i = 0; i < all.length; i++) {
        try {
          if (!all[i].removed) all[i].remove();
        } catch (e) {
          results.scratchCleanupOk = false;
        }
      }
    }
    unhookWarnings();
  }
  finishProbe(results);
  return results;
}

var PROBE = 'shadow-spread';
// Filled from the live run.
var EXPECTED = {
  spreadOnShapes: {
    rectangle: {
      setup: {
        type: 'RECTANGLE',
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    ellipse: {
      setup: {
        type: 'ELLIPSE',
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    polygon: {
      setup: {
        type: 'POLYGON',
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    star: {
      setup: {
        type: 'STAR',
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    vector: {
      setup: {
        type: 'VECTOR',
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 0 #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    booleanUnion: {
      setup: {
        type: 'BOOLEAN_OPERATION',
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 2,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 0 #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    group: {
      setup: {
        type: 'GROUP',
        fills: 'none on this type',
        visibleStrokes: 'none on this type',
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    text: {
      setup: {
        type: 'TEXT',
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: false,
          shadow: {
            'text-shadow': '0 0 0 #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 0,
        css: {
          empty: false,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: false,
          spread: null
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    }
  },
  spreadOnFrames: {
    clipOnVisibleFill: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOnVisibleFillWithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: false
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: false
      }
    },
    clipOnFillOpacity0: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 0
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOnFillOpacity0WithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 0
          }
        ],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    clipOnHiddenFill: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: false,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOnHiddenFillWithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: false,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    clipOnNoFill: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOnNoFillWithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    clipOffVisibleFill: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOffVisibleFillWithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: false
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: false
      }
    },
    clipOffFillOpacity0: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 0
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOffFillOpacity0WithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 0
          }
        ],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    clipOffHiddenFill: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: false,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOffHiddenFillWithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: false,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    clipOffNoFill: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    clipOffNoFillWithChild: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    clipOnNoFillFullChild: {
      setup: {
        type: 'FRAME',
        clipsContent: true,
        fills: [],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: false
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    },
    clipOffNoFillFullChild: {
      setup: {
        type: 'FRAME',
        clipsContent: false,
        fills: [],
        visibleStrokes: 0,
        childCount: 1,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            filter: 'drop-shadow(0 0 0 #F00)'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        },
        offsetMatchesChildShadow: true
      }
    }
  },
  spreadOnComponents: {
    componentClipOnFill: {
      setup: {
        type: 'COMPONENT',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    instanceClipOnFill: {
      setup: {
        type: 'INSTANCE',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    componentClipOffFill: {
      setup: {
        type: 'COMPONENT',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    instanceClipOffFill: {
      setup: {
        type: 'INSTANCE',
        clipsContent: false,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    componentClipOnNoFill: {
      setup: {
        type: 'COMPONENT',
        clipsContent: true,
        fills: [],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    instanceClipOnNoFill: {
      setup: {
        type: 'INSTANCE',
        clipsContent: true,
        fills: [],
        visibleStrokes: 0,
        childCount: 0,
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00'
          }
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: false,
          shadow: {
            'box-shadow': '0 0 0 8px #F00 inset'
          }
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: false,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    setAsMade: {
      setup: {
        type: 'COMPONENT_SET',
        clipsContent: true,
        fills: [],
        visibleStrokes: 0,
        childCount: 2,
        size: [60, 60],
        cornerRadius: 5,
        dashPattern: [10, 5],
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: false,
        spread2DiffersFrom8: false,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    },
    setClipOnFill: {
      setup: {
        type: 'COMPONENT_SET',
        clipsContent: true,
        fills: [
          {
            type: 'SOLID',
            visible: true,
            opacity: 1
          }
        ],
        visibleStrokes: 0,
        childCount: 2,
        size: [60, 60],
        cornerRadius: 5,
        dashPattern: [10, 5],
        fitsWithMargin: true
      },
      exportSize: [160, 160],
      drop: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'DROP_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 8,
          top: 8,
          right: 8,
          bottom: 8
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      },
      inner: {
        writeThrew: false,
        effectCount: 1,
        hasSpread: true,
        spreadRead: 8,
        css: {
          empty: true,
          shadow: {}
        },
        rest: {
          count: 1,
          type: 'INNER_SHADOW',
          hasSpread: true,
          spread: 8
        },
        drawn: true,
        spread2DiffersFrom8: true,
        offsetShadowDrawn: true,
        spread0MatchesNoEffect: true,
        repeatMatches: true,
        exportsKeptSize: true,
        renderBoundsGrowth: {
          left: 0,
          top: 0,
          right: 0,
          bottom: 0
        },
        warnings: {
          spread0Write: [],
          spread8Write: [],
          css: [],
          rest: []
        }
      }
    }
  },
  clipToggle: {
    dropWrittenClipOn: {
      writeWarnings: [],
      writeThrew: false,
      steps: [
        {
          clipsContent: true,
          spreadRead: 8,
          drawn: true,
          warnings: []
        },
        {
          clipsContent: false,
          spreadRead: 8,
          drawn: false,
          warnings: []
        },
        {
          clipsContent: true,
          spreadRead: 8,
          drawn: true,
          warnings: []
        }
      ],
      exportsKeptSize: true
    },
    dropWrittenClipOff: {
      writeWarnings: [],
      writeThrew: false,
      steps: [
        {
          clipsContent: false,
          spreadRead: 8,
          drawn: false,
          warnings: []
        },
        {
          clipsContent: true,
          spreadRead: 8,
          drawn: true,
          warnings: []
        },
        {
          clipsContent: false,
          spreadRead: 8,
          drawn: false,
          warnings: []
        }
      ],
      exportsKeptSize: true
    },
    innerWrittenClipOn: {
      writeWarnings: [],
      writeThrew: false,
      steps: [
        {
          clipsContent: true,
          spreadRead: 8,
          drawn: true,
          warnings: []
        },
        {
          clipsContent: false,
          spreadRead: 8,
          drawn: false,
          warnings: []
        },
        {
          clipsContent: true,
          spreadRead: 8,
          drawn: true,
          warnings: []
        }
      ],
      exportsKeptSize: true
    },
    innerWrittenClipOff: {
      writeWarnings: [],
      writeThrew: false,
      steps: [
        {
          clipsContent: false,
          spreadRead: 8,
          drawn: false,
          warnings: []
        },
        {
          clipsContent: true,
          spreadRead: 8,
          drawn: true,
          warnings: []
        },
        {
          clipsContent: false,
          spreadRead: 8,
          drawn: false,
          warnings: []
        }
      ],
      exportsKeptSize: true
    }
  },
  warningCapture: {
    installed: true,
    selfTestReceived: true,
    otherWarnings: []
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
