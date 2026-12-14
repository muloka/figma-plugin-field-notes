// Figma Plugin Field Notes — Unloaded Page Children Probe
// Under "documentAccess": "dynamic-page", what does reading page.children do on a page the plugin hasn't loaded:
// throw, return [], or return part of the children? Do plugin-data reads and writes behave differently, on the
// page node itself or on a node reached by id? Figma's docs say PageNode.children throws on a page the plugin hasn't
// loaded, and that only the current page is guaranteed to be loaded. No API reports whether a page is loaded, so
// the probe builds pages with known counts first, then reads them after the file is reopened, and compares.
// It takes four runs in one fresh, dedicated Design file. Before each close, wait until the file has saved.
//   1. In the fresh dev-plugin runner (probes/manifest.example.json, "documentAccess": "dynamic-page"): builds
//      seven pages named "FN unloaded · …" in front of the file's own page, records their counts and switches to
//      "FN unloaded · Home". Building can take a minute. Then close the file and reopen it from Recents. Don't
//      click any other page.
//   2. Same runner, on Home: gives each page one first touch (a read, a plugin-data call, a lookup by id or a
//      load), then loads them all. If every page looked loaded already, it says so and stays on step 2: quit
//      Figma Desktop completely (Cmd+Q), relaunch it, open the file on Home and run step 2 again. Otherwise close
//      and reopen the file.
//   3. Same runner, on Home: runs a walk from figma.root.children exactly as written, counts the markers it
//      missed and resets them. Close and reopen the file.
//   4. In a copy of the runner whose manifest.json has no "documentAccess" (with its own name and id), on Home:
//      repeats step 2 and the walk with the whole document loaded, logs JSON for all the runs, and deletes the
//      probe pages and the stored state.
// The two runners are different plugins, so the state lives in shared plugin data on the document root
// (namespace fn_probe). Writes made while measuring go to fn_probe / write_test, never to the walk's markers.
// Steps 2 and 3 refuse to start within 15 s of the previous run: no save, close and reopen fits in that time.
// FINISH_EARLY = true, once step 2 is done, logs JSON for the runs so far and cleans up. RESET = true deletes the
// probe pages and the state, and logs nothing.

var NS = 'fn_probe';
var STATE_KEY = 'unloaded_page_children';
var RUN_SUFFIXES = ['_run2', '_run3', '_run4'];
var PREFIX = 'FN unloaded · ';
var TOKENS_NS = 'tokens';
var MARKER_KEY = 'color';
var OLD = 'color.old';
var NEW = 'color.new';
var WRITE_KEY = 'write_test';
var MIN_REOPEN_MS = 15000;
var FINISH_EARLY = false;
var RESET = false;

// Root order. firstTouch is each page's first operation in a measuring run (steps 2 and 4).
var PAGES = [
  { key: 'home', name: 'Home', layout: 'light', firstTouch: 'children' },
  { key: 'readLight', name: 'Read (light)', layout: 'light', firstTouch: 'children' },
  { key: 'readHeavy', name: 'Read (heavy)', layout: 'heavy', firstTouch: 'children' },
  { key: 'pageData', name: 'Page data', layout: 'light', firstTouch: 'getSharedPluginDataKeys' },
  { key: 'writeById', name: 'Write by id', layout: 'light', firstTouch: 'getNodeByIdAsync' },
  { key: 'readById', name: 'Read by id', layout: 'light', firstTouch: 'getNodeByIdAsync' },
  { key: 'untouched', name: 'Untouched', layout: 'heavy', firstTouch: 'loadAsync' }
];

// counts: children per level, from the top; the last level is rectangles, the rest frames. Markers go on the page
// node and on every node at markerDepth. light: top 3, deep 57, markers 7. heavy: top 30, deep 3330, markers 31.
var LAYOUTS = {
  light: { counts: [3, 2, 2, 3], markerDepth: 1, keepIds: 2 },
  heavy: { counts: [30, 10, 10], markerDepth: 0, keepIds: 0 }
};

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function errText(e) { return e && e.message ? e.message : String(e); }

// 'dynamic-page' when figma.getNodeById() throws for that reason, 'none' when it works.
function documentAccess() {
  try {
    figma.getNodeById(figma.root.id);
    return 'none';
  } catch (e) {
    return /dynamic-page/.test(errText(e)) ? 'dynamic-page' : 'unknown: ' + errText(e);
  }
}

function runnerName(mode) {
  return mode === 'none' ? 'the runner without "documentAccess"' : 'the runner with "documentAccess": "dynamic-page"';
}

function readJson(key) {
  try {
    var raw = figma.root.getSharedPluginData(NS, key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function writeJson(key, obj) {
  figma.root.setSharedPluginData(NS, key, obj === null ? '' : JSON.stringify(obj));
}

function isProbePage(page) { return page.name.indexOf(PREFIX) === 0; }

// The probe's pages by key, looked up by id. Reading id and name doesn't load a page.
function probePages(state) {
  var out = {};
  PAGES.forEach(function (def) {
    var id = state && state.pages && state.pages[def.key] ? state.pages[def.key].id : null;
    out[def.key] = figma.root.children.filter(function (p) { return p.id === id; })[0] || null;
  });
  return out;
}

function onHome(state) {
  var home = state.pages.home.id;
  return figma.currentPage.id === home && figma.root.children.length > 0 && figma.root.children[0].id === home;
}

// Removes the probe pages (by id, and any page whose name starts with PREFIX) and clears the stored state.
// A page can't be removed while it's current, or while it isn't loaded under dynamic-page.
async function cleanup(state) {
  var ok = true;
  var ids = {};
  if (state && state.pages) {
    for (var k in state.pages) ids[state.pages[k].id] = true;
  }
  var targets = figma.root.children.filter(function (p) { return ids[p.id] || isProbePage(p); });
  var keep = figma.root.children.filter(function (p) { return targets.indexOf(p) === -1; })[0] || null;
  try {
    if (!keep) {
      keep = figma.createPage();
      keep.name = 'Page 1';
    }
    if (figma.currentPage.id !== keep.id) await figma.setCurrentPageAsync(keep);
  } catch (e) {
    return false;
  }
  for (var i = 0; i < targets.length; i++) {
    try {
      await targets[i].loadAsync();
      targets[i].remove();
    } catch (e) {
      ok = false;
    }
  }
  try {
    writeJson(STATE_KEY, null);
    RUN_SUFFIXES.forEach(function (s) { writeJson(STATE_KEY + s, null); });
  } catch (e) {
    ok = false;
  }
  return ok;
}

// 1. Setup: seven pages in front of the file's own page, in PAGES order, each built from its layout. Records each
//    page's id, top-level child count, deep node count, marker count and (light pages) two marked frame ids.
function buildPage(page, layout) {
  var rec = { top: 0, deep: 0, markers: 1, nodeIds: [] };
  page.setSharedPluginData(TOKENS_NS, MARKER_KEY, OLD);
  function add(parent, depth) {
    var last = depth === layout.counts.length - 1;
    for (var i = 0; i < layout.counts[depth]; i++) {
      var node = last ? figma.createRectangle() : figma.createFrame();
      parent.appendChild(node);
      node.name = (last ? 'Rect ' : 'Frame ') + depth + '.' + i;
      if (depth === 0) {
        node.x = (i % 10) * 140;
        node.y = Math.floor(i / 10) * 140;
        rec.top++;
      }
      rec.deep++;
      if (depth === layout.markerDepth) {
        node.setSharedPluginData(TOKENS_NS, MARKER_KEY, OLD);
        rec.markers++;
        if (rec.nodeIds.length < layout.keepIds) rec.nodeIds.push(node.id);
      }
      if (!last) add(node, depth + 1);
    }
  }
  add(page, 0);
  return rec;
}

async function stepSetup(mode) {
  if (figma.root.children.some(isProbePage)) {
    say('this file already has "' + PREFIX + '…" pages but no stored state. Run once with RESET = true first.');
    return null;
  }
  var state = { step: 2, attempt: 1, otherPageId: null, pages: {}, runs: [] };
  var home = null;
  try {
    for (var i = 0; i < PAGES.length; i++) {
      var def = PAGES[i];
      var page = figma.createPage();
      page.name = PREFIX + def.name;
      figma.root.insertChild(i, page);
      var rec = buildPage(page, LAYOUTS[def.layout]);
      rec.id = page.id;
      state.pages[def.key] = rec;
      if (def.key === 'home') home = page;
    }
    var other = figma.root.children.filter(function (p) { return !isProbePage(p); })[0];
    state.otherPageId = other ? other.id : null;
    state.runs.push({ step: 1, mode: mode, attempt: 1, at: Date.now() });
    await figma.setCurrentPageAsync(home);
    writeJson(STATE_KEY, state);
  } catch (e) {
    say('setup failed (' + errText(e) + '). Run once with RESET = true to remove what it made.');
    return null;
  }
  say('step 1 of 4 done. Wait until the file has saved, close it, reopen it from Recents and stay on "' +
    PREFIX + 'Home". Then run this probe again in this runner.');
  return null;
}

// Reads page.children first (nothing else touches the page before it), then walks every level with its own try,
// counting nodes and OLD markers (page node included, read last). outcome compares with the recorded counts:
// 'threw', 'empty', 'partial' (fewer nodes, or a nested read threw), 'full' or 'more'. keep.node gets the first
// node returned, so a write can be tried on it before the page is loaded.
function readTree(page, recorded, keep) {
  var out = { outcome: null, length: null, deep: 0, markers: 0, error: null, nestedErrors: [] };
  function nestedError(depth, e) {
    if (out.nestedErrors.length < 5) out.nestedErrors.push({ depth: depth, error: errText(e) });
  }
  var kids;
  try {
    kids = page.children;
  } catch (e) {
    out.outcome = 'threw';
    out.error = errText(e);
    return out;
  }
  out.length = kids.length;
  if (keep && kids.length) keep.node = kids[0];
  function walk(nodes, depth) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      out.deep++;
      try {
        if (n.getSharedPluginData(TOKENS_NS, MARKER_KEY) === OLD) out.markers++;
      } catch (e) {
        nestedError(depth, e);
      }
      if (!('children' in n)) continue;
      var c;
      try {
        c = n.children;
      } catch (e) {
        nestedError(depth + 1, e);
        continue;
      }
      if (c) walk(c, depth + 1);
    }
  }
  walk(kids, 1);
  try {
    if (page.getSharedPluginData(TOKENS_NS, MARKER_KEY) === OLD) out.markers++;
  } catch (e) {
    nestedError(0, e);
  }
  if (out.length === 0 && recorded.top > 0) out.outcome = 'empty';
  else if (out.length < recorded.top || out.deep < recorded.deep || out.nestedErrors.length) out.outcome = 'partial';
  else if (out.length > recorded.top || out.deep > recorded.deep) out.outcome = 'more';
  else out.outcome = 'full';
  return out;
}

async function timeLoad(page) {
  var start = Date.now();
  try {
    await page.loadAsync();
    return { ms: Date.now() - start, error: null };
  } catch (e) {
    return { ms: Date.now() - start, error: errText(e) };
  }
}

// A first load clearly slower than a second one on the same page: the page wasn't loaded before the first.
function gap(first, second) {
  return first.ms >= 2 * second.ms && first.ms - second.ms >= 100;
}

function attemptCall(fn) {
  try {
    var v = fn();
    return { threw: false, error: null, value: v === undefined ? null : v };
  } catch (e) {
    return { threw: true, error: errText(e), value: null };
  }
}

// Reads back a write_test value: whether it equals the value this attempt wrote, not the value itself.
function readBack(node, value) {
  var r = attemptCall(function () { return node.getSharedPluginData(NS, WRITE_KEY); });
  return { threw: r.threw, error: r.error, matches: r.threw ? null : r.value === value };
}

// 2. The current page (Home), as a control: read before anything else in the run.
function measureCurrentPage(run, state, pages) {
  run.data.currentPageControl = readTree(pages.home, state.pages.home);
}

function reportCurrentPageControl(results, all) {
  if (all.run2) results.checks.currentPageControl = all.run2.data.currentPageControl;
}

// 3. Read (light), then Read (heavy): a bare page.children as each page's first touch, a write_test write on the
//    first node it returned (if any) before loading, then two timed loadAsync() calls and the same read again.
async function readUnloaded(run, page, recorded, idKey) {
  var rec = {};
  var keep = {};
  rec.firstTouch = readTree(page, recorded, keep);
  rec.writeBeforeLoad = { tried: false, threw: false, error: null };
  if (keep.node) {
    rec.writeBeforeLoad.tried = true;
    try {
      keep.node.setSharedPluginData(NS, WRITE_KEY, run.value);
      run.ids[idKey] = keep.node.id;
    } catch (e) {
      rec.writeBeforeLoad.threw = true;
      rec.writeBeforeLoad.error = errText(e);
    }
  }
  rec.firstLoad = await timeLoad(page);
  rec.secondLoad = await timeLoad(page);
  rec.afterLoad = readTree(page, recorded);
  return rec;
}

async function measureUnloadedRead(run, state, pages) {
  run.data.unloadedRead = {
    readLight: await readUnloaded(run, pages.readLight, state.pages.readLight, 'readLightNested'),
    readHeavy: await readUnloaded(run, pages.readHeavy, state.pages.readHeavy, 'readHeavyNested')
  };
}

function reportUnloadedRead(results, all) {
  if (all.run2) results.checks.unloadedRead = all.run2.data.unloadedRead;
}

// 4. Page data: what the example does first on each page, plugin data on the page node itself, each call in its
//    own try (keys and the marker from tokens, a write_test write and its read-back), then page.children.
function measurePageNodeData(run, state, pages) {
  var page = pages.pageData;
  var rec = {};
  rec.keys = attemptCall(function () { return page.getSharedPluginDataKeys(TOKENS_NS); });
  rec.get = attemptCall(function () { return page.getSharedPluginData(TOKENS_NS, MARKER_KEY); });
  rec.set = attemptCall(function () { page.setSharedPluginData(NS, WRITE_KEY, run.value); });
  if (!rec.set.threw) run.ids.pageData = page.id;
  rec.readBack = readBack(page, run.value);
  rec.childrenAfter = readTree(page, state.pages.pageData).outcome;
  run.data.pageNodeData = rec;
}

function reportPageNodeData(results, all) {
  if (all.run2) results.checks.pageNodeData = all.run2.data.pageNodeData;
}

// 5. A recorded frame id on an unloaded page, looked up with getNodeByIdAsync(): on Write by id, a write_test write
//    and its read-back; on Read by id, a read of its tokens marker only. Then page.children on that page, to see
//    whether the lookup (or the write) loaded it.
async function byId(run, page, recorded, write, idKey) {
  var rec = { lookup: null, error: null };
  var node = null;
  try {
    node = await figma.getNodeByIdAsync(recorded.nodeIds[0]);
    rec.lookup = node ? 'node' : 'null';
  } catch (e) {
    rec.lookup = 'threw';
    rec.error = errText(e);
  }
  if (write) {
    rec.write = null;
    if (node) {
      var w = attemptCall(function () { node.setSharedPluginData(NS, WRITE_KEY, run.value); });
      rec.write = { threw: w.threw, error: w.error };
      if (!w.threw) run.ids[idKey] = node.id;
    }
    rec.read = node ? readBack(node, run.value) : null;
  } else {
    rec.read = node ? attemptCall(function () { return node.getSharedPluginData(TOKENS_NS, MARKER_KEY); }) : null;
  }
  rec.childrenAfter = readTree(page, recorded).outcome;
  return rec;
}

async function measureById(run, state, pages) {
  run.data.writeById = await byId(run, pages.writeById, state.pages.writeById, true, 'writeById');
  run.data.readById = await byId(run, pages.readById, state.pages.readById, false, null);
}

function reportById(results, all) {
  if (!all.run2) return;
  results.checks.writeById = all.run2.data.writeById;
  results.checks.readById = all.run2.data.readById;
}

// 6. Was it unloaded? Two timed loadAsync() calls on Untouched (heavy, nothing read before), then a read, and one
//    on Home. verdict: 'readFailedOnUnloaded' when a Read page's first read threw, came back empty or partial;
//    else 'readLoadedThePage' when Untouched loaded slowly the first time but Read (heavy) didn't (the bare read
//    loaded it); else 'inconclusive' when neither did (every page looked loaded); else 'mixed'.
async function measureLoadEvidence(run, state, pages) {
  var rec = {};
  rec.untouchedFirst = await timeLoad(pages.untouched);
  rec.untouchedSecond = await timeLoad(pages.untouched);
  rec.untouchedAfter = readTree(pages.untouched, state.pages.untouched);
  rec.homeLoad = await timeLoad(pages.home);
  var reads = run.data.unloadedRead;
  rec.gaps = {
    untouched: gap(rec.untouchedFirst, rec.untouchedSecond),
    readHeavy: gap(reads.readHeavy.firstLoad, reads.readHeavy.secondLoad)
  };
  var failed = ['readLight', 'readHeavy'].some(function (k) {
    return ['threw', 'empty', 'partial'].indexOf(reads[k].firstTouch.outcome) !== -1;
  });
  if (failed) rec.verdict = 'readFailedOnUnloaded';
  else if (rec.gaps.untouched && !rec.gaps.readHeavy) rec.verdict = 'readLoadedThePage';
  else if (!rec.gaps.untouched && !rec.gaps.readHeavy) rec.verdict = 'inconclusive';
  else rec.verdict = 'mixed';
  run.data.loadEvidence = rec;
}

function reportLoadEvidence(results, all) {
  if (all.run2) results.checks.loadEvidence = all.run2.data.loadEvidence;
}

// 7. After figma.loadAllPagesAsync(), as a control: every page against its recorded counts, and whether each
//    write_test write made before loading was kept (null where nothing was written).
async function writesKept(ids, value) {
  var out = { pageData: null, writeById: null, readLightNested: null, readHeavyNested: null };
  for (var k in out) {
    if (!ids[k]) continue;
    try {
      var node = await figma.getNodeByIdAsync(ids[k]);
      out[k] = node ? node.getSharedPluginData(NS, WRITE_KEY) === value : false;
    } catch (e) {
      out[k] = false;
    }
  }
  return out;
}

async function measureAfterLoadAll(run, state, pages) {
  var rec = { error: null };
  var start = Date.now();
  try {
    await figma.loadAllPagesAsync();
  } catch (e) {
    rec.error = errText(e);
  }
  rec.loadAllMs = Date.now() - start;
  rec.pages = {};
  PAGES.forEach(function (def) {
    var r = readTree(pages[def.key], state.pages[def.key]);
    rec.pages[def.key] = { outcome: r.outcome, markers: r.markers };
  });
  rec.writesKept = await writesKept(run.ids, run.value);
  run.data.afterLoadAll = rec;
}

function reportAfterLoadAll(results, all) {
  if (all.run2) results.checks.afterLoadAll = all.run2.data.afterLoadAll;
}

// Sections 2 to 7 in order. Each page's first touch is the one PAGES lists.
async function measure(state, pages, attempt) {
  var run = { attempt: attempt, value: 'attempt-' + attempt, ids: {}, data: {} };
  measureCurrentPage(run, state, pages);
  await measureUnloadedRead(run, state, pages);
  measurePageNodeData(run, state, pages);
  await measureById(run, state, pages);
  await measureLoadEvidence(run, state, pages);
  await measureAfterLoadAll(run, state, pages);
  return run;
}

async function stepMeasure(state, pages, mode) {
  var attempt = state.attempt;
  var run;
  try {
    run = await measure(state, pages, attempt);
  } catch (e) {
    // Recorded so the 15 s wait restarts: a failed attempt may have loaded pages too.
    state.runs.push({ step: 2, mode: mode, attempt: attempt, at: Date.now(), error: errText(e) });
    state.attempt = attempt + 1;
    writeJson(STATE_KEY, state);
    say('step 2 failed (' + errText(e) + '). Close and reopen the file on "' + PREFIX + 'Home", then run it again.');
    return null;
  }
  run.mode = mode;
  run.at = Date.now();
  writeJson(STATE_KEY + '_run2', run);
  state.runs.push({ step: 2, mode: mode, attempt: attempt, at: run.at });
  var verdict = run.data.loadEvidence.verdict;
  if (verdict === 'inconclusive') {
    state.attempt = attempt + 1;
    writeJson(STATE_KEY, state);
    say((attempt >= 2 ? 'still inconclusive after ' + attempt + ' attempts: every page looked loaded. To log what was ' +
      'measured, set FINISH_EARLY = true and run once more. To try again instead, ' : 'inconclusive: every page looked ' +
      'loaded. ') + 'Quit Figma Desktop completely (Cmd+Q), relaunch it, open this file on "' + PREFIX + 'Home" and ' +
      'run this probe again in this runner.');
    return null;
  }
  state.step = 3;
  writeJson(STATE_KEY, state);
  say('step 2 of 4 done (' + verdict + '). Wait until the file has saved, close it, reopen it from Recents on "' +
    PREFIX + 'Home", then run this probe again in this runner.');
  return null;
}

// 8. The walk as written, from figma.root.children, with no loadAsync() or loadAllPagesAsync() before it: what it
//    remapped and whether it threw. Then loadAllPagesAsync() (timed), the markers left on each page (old > 0 means
//    the walk missed some), and, in step 3, whether step 2's write_test writes were kept across the reopen.
//    Step 3 then sets every marker back to OLD for step 4.
async function runExample() {
  // The generic example, exactly as written. Only this wrapper and the catch around the call are the probe's.
  let remapped = 0;
  async function walkNodes(nodes) {
    for (const node of nodes) {
      for (const key of node.getSharedPluginDataKeys("tokens")) {
        if (node.getSharedPluginData("tokens", key) === "color.old") {
          node.setSharedPluginData("tokens", key, "color.new");
          remapped++;
        }
      }
      if ("children" in node) await walkNodes(node.children);
    }
  }
  try {
    await walkNodes(figma.root.children);
  } catch (e) {
    return { remapped: remapped, threw: true, error: errText(e) };
  }
  return { remapped: remapped, threw: false, error: null };
}

// Every node on a probe page, page node first. Only after the pages are loaded.
function eachNode(page, fn) {
  fn(page);
  (function walk(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      fn(nodes[i]);
      if ('children' in nodes[i] && nodes[i].children) walk(nodes[i].children);
    }
  })(page.children);
}

function countMarkers(pages) {
  var out = {};
  PAGES.forEach(function (def) {
    var c = { old: 0, new: 0 };
    eachNode(pages[def.key], function (n) {
      var v = n.getSharedPluginData(TOKENS_NS, MARKER_KEY);
      if (v === OLD) c.old++;
      else if (v === NEW) c.new++;
    });
    out[def.key] = c;
  });
  return out;
}

function resetMarkers(pages) {
  PAGES.forEach(function (def) {
    eachNode(pages[def.key], function (n) {
      if (n.getSharedPluginData(TOKENS_NS, MARKER_KEY) === NEW) n.setSharedPluginData(TOKENS_NS, MARKER_KEY, OLD);
    });
  });
}

async function walkAndCount(state, pages) {
  var rec = await runExample();
  rec.expectedTotal = PAGES.reduce(function (a, def) { return a + state.pages[def.key].markers; }, 0);
  rec.loadAllError = null;
  var start = Date.now();
  try {
    await figma.loadAllPagesAsync();
  } catch (e) {
    rec.loadAllError = errText(e);
  }
  rec.loadAllMs = Date.now() - start;
  rec.left = countMarkers(pages);
  rec.skippedPages = PAGES.filter(function (def) { return rec.left[def.key].old > 0; })
    .map(function (def) { return def.key; });
  return rec;
}

function reportExample(results, all) {
  if (!all.run3) return;
  results.checks.exampleWalk = all.run3.data.exampleWalk;
  results.checks.writesAfterReopen = all.run3.data.writesAfterReopen;
}

// 9. Without "documentAccess" (step 4, the other runner): sections 2 to 7 and the walk again, with the whole
//    document loaded before the plugin runs.
function reportNoDocumentAccess(results, all) {
  if (!all.run4) return;
  var rec = { mode: all.run4.mode };
  for (var k in all.run4.data) rec[k] = all.run4.data[k];
  if (all.run4.fatalError) rec.fatalError = all.run4.fatalError;
  results.checks.noDocumentAccess = rec;
}

function buildResults(state, all) {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
      runs: state.runs,
      attempts: state.attempt,
      finishedEarly: !all.run4
    },
    checks: {},
    scratchCleanupOk: true
  };
  reportCurrentPageControl(results, all);
  reportUnloadedRead(results, all);
  reportPageNodeData(results, all);
  reportById(results, all);
  reportLoadEvidence(results, all);
  reportAfterLoadAll(results, all);
  reportExample(results, all);
  reportNoDocumentAccess(results, all);
  return results;
}

async function stepExample(state, pages, mode) {
  var run2 = readJson(STATE_KEY + '_run2');
  var run = { mode: mode, at: null, data: {} };
  try {
    run.data.exampleWalk = await walkAndCount(state, pages);
    run.data.writesAfterReopen = run2 ? await writesKept(run2.ids, run2.value) : null;
    resetMarkers(pages);
  } catch (e) {
    say('step 3 failed (' + errText(e) + '). Run once with FINISH_EARLY = true to keep step 2, or RESET = true.');
    return null;
  }
  // Step 2 found reads failing on unloaded pages, so a walk that neither threw nor missed a page ran on loaded
  // pages: the file wasn't reopened since the last run (or a runner without "documentAccess" loaded them all).
  var walk = run.data.exampleWalk;
  if (run2 && run2.data.loadEvidence.verdict === 'readFailedOnUnloaded' && !walk.threw && walk.skippedPages.length === 0) {
    say('every page was already loaded, so this walk proves nothing and wasn\'t kept. Wait until the file has saved, ' +
      'close it, reopen it from Recents on "' + PREFIX + 'Home", then run step 3 again.');
    return null;
  }
  run.at = Date.now();
  writeJson(STATE_KEY + '_run3', run);
  state.runs.push({ step: 3, mode: mode, attempt: state.attempt, at: run.at });
  state.step = 4;
  writeJson(STATE_KEY, state);
  say('step 3 of 4 done. Wait until the file has saved, close it, reopen it from Recents on "' + PREFIX +
    'Home", then run this probe in ' + runnerName('none') + '.');
  return null;
}

async function stepNoDocumentAccess(state, pages, mode) {
  var run;
  try {
    run = await measure(state, pages, state.attempt);
    run.data.exampleWalk = await walkAndCount(state, pages);
  } catch (e) {
    run = { data: {}, fatalError: errText(e) };
  }
  run.mode = mode;
  run.at = Date.now();
  writeJson(STATE_KEY + '_run4', run);
  state.runs.push({ step: 4, mode: mode, attempt: state.attempt, at: run.at });
  var results = buildResults(state, { run2: readJson(STATE_KEY + '_run2'), run3: readJson(STATE_KEY + '_run3'), run4: run });
  if (run.fatalError) {
    // Keep the pages and the stored state, so step 4 can run again. This JSON is for diagnosis, not for ingest.
    results.fatalError = run.fatalError;
    results.scratchCleanupOk = false;
    say('step 4 failed (' + run.fatalError + '). The probe pages are kept: close and reopen the file on "' + PREFIX +
      'Home" and run step 4 again. Don\'t ingest this JSON.');
    finishProbe(results);
    return results;
  }
  results.scratchCleanupOk = await cleanup(state);
  say('step 4 of 4 done. Copy the JSON from the console.');
  finishProbe(results);
  return results;
}

// FINISH_EARLY: once step 2 is stored, logs JSON for the runs made so far and cleans up.
async function finishEarly(state) {
  var run2 = readJson(STATE_KEY + '_run2');
  if (!run2) {
    say('FINISH_EARLY needs step 2 to be done first. Nothing was changed.');
    return null;
  }
  var results = buildResults(state, { run2: run2, run3: readJson(STATE_KEY + '_run3'), run4: null });
  results.scratchCleanupOk = await cleanup(state);
  say('finished early. Copy the JSON from the console, and set FINISH_EARLY = false.');
  finishProbe(results);
  return results;
}

async function runProbe() {
  if (figma.editorType !== 'figma') {
    say('run this probe in a Design file.');
    return null;
  }
  var mode = documentAccess();
  if (mode !== 'dynamic-page' && mode !== 'none') {
    say('could not tell whether the manifest has "documentAccess": "dynamic-page" (' + mode + ').');
    return null;
  }
  var state = readJson(STATE_KEY);
  if (RESET) {
    var ok = await cleanup(state);
    say(ok ? 'reset: the probe pages and the stored state are gone. Set RESET = false before the next run.'
      : 'reset hit an error. Check the pages panel for "' + PREFIX + '…" pages.');
    return null;
  }
  if (!state) {
    if (mode !== 'dynamic-page') {
      say('step 1 runs in ' + runnerName('dynamic-page') + '.');
      return null;
    }
    return await stepSetup(mode);
  }
  if (FINISH_EARLY) return await finishEarly(state);
  var want = state.step === 4 ? 'none' : 'dynamic-page';
  if (mode !== want) {
    say('step ' + state.step + ' of 4 runs in ' + runnerName(want) + '. Nothing was changed.' +
      (mode === 'none' ? ' This runner loaded every page, so close the file and reopen it from Recents on "' + PREFIX +
        'Home" before you run it.' : ''));
    return null;
  }
  var missing = PAGES.filter(function (def) { return !probePages(state)[def.key]; })
    .map(function (def) { return PREFIX + def.name; });
  if (missing.length) {
    say('probe page missing: ' + missing.join(', ') + '. Nothing was changed. Run once with RESET = true and start again.');
    return null;
  }
  if (!onHome(state)) {
    say('open "' + PREFIX + 'Home" (it must be the first page) and run this again. Nothing was changed.');
    return null;
  }
  var last = state.runs[state.runs.length - 1];
  var since = last ? Date.now() - last.at : Infinity;
  if (state.step <= 3 && since < MIN_REOPEN_MS) {
    say('step ' + state.step + ' started ' + Math.round(since / 1000) + ' s after the last run, too soon for a save, ' +
      'close and reopen. Nothing was changed. Wait until the file has saved, close it, reopen it from Recents on "' +
      PREFIX + 'Home" and run this again.');
    return null;
  }
  var pages = probePages(state);
  if (state.step === 2) return await stepMeasure(state, pages, mode);
  if (state.step === 3) return await stepExample(state, pages, mode);
  if (state.step === 4) return await stepNoDocumentAccess(state, pages, mode);
  say('unknown step ' + state.step + '. Run once with RESET = true.');
  return null;
}

var PROBE = 'unloaded-page-children';
// Filled from the live run. Timings (ms, loadAllMs, gaps) are left out: they change from run to run. So is the
// noDocumentAccess loadEvidence verdict, which comes only from the timings there.
var EXPECTED = {
  currentPageControl: {
    outcome: 'full',
    length: 3,
    deep: 57,
    markers: 7,
    error: null,
    nestedErrors: []
  },
  unloadedRead: {
    readLight: {
      firstTouch: {
        outcome: 'threw',
        length: null,
        deep: 0,
        markers: 0,
        error: 'in get_children: Cannot access property `children` on a page that has not been explicitly loaded. Remember to call `await page.loadAsync()` or `await figma.loadAllPagesAsync()\' first.',
        nestedErrors: []
      },
      writeBeforeLoad: {
        tried: false,
        threw: false,
        error: null
      },
      firstLoad: {
        error: null
      },
      secondLoad: {
        error: null
      },
      afterLoad: {
        outcome: 'full',
        length: 3,
        deep: 57,
        markers: 7,
        error: null,
        nestedErrors: []
      }
    },
    readHeavy: {
      firstTouch: {
        outcome: 'threw',
        length: null,
        deep: 0,
        markers: 0,
        error: 'in get_children: Cannot access property `children` on a page that has not been explicitly loaded. Remember to call `await page.loadAsync()` or `await figma.loadAllPagesAsync()\' first.',
        nestedErrors: []
      },
      writeBeforeLoad: {
        tried: false,
        threw: false,
        error: null
      },
      firstLoad: {
        error: null
      },
      secondLoad: {
        error: null
      },
      afterLoad: {
        outcome: 'full',
        length: 30,
        deep: 3330,
        markers: 31,
        error: null,
        nestedErrors: []
      }
    }
  },
  pageNodeData: {
    keys: {
      threw: false,
      error: null,
      value: ['color']
    },
    get: {
      threw: false,
      error: null,
      value: 'color.old'
    },
    set: {
      threw: false,
      error: null,
      value: null
    },
    readBack: {
      threw: false,
      error: null,
      matches: true
    },
    childrenAfter: 'threw'
  },
  writeById: {
    lookup: 'node',
    error: null,
    write: {
      threw: false,
      error: null
    },
    read: {
      threw: false,
      error: null,
      matches: true
    },
    childrenAfter: 'full'
  },
  readById: {
    lookup: 'node',
    error: null,
    read: {
      threw: false,
      error: null,
      value: 'color.old'
    },
    childrenAfter: 'full'
  },
  loadEvidence: {
    untouchedFirst: {
      error: null
    },
    untouchedSecond: {
      error: null
    },
    untouchedAfter: {
      outcome: 'full',
      length: 30,
      deep: 3330,
      markers: 31,
      error: null,
      nestedErrors: []
    },
    homeLoad: {
      error: null
    },
    verdict: 'readFailedOnUnloaded'
  },
  afterLoadAll: {
    error: null,
    pages: {
      home: {
        outcome: 'full',
        markers: 7
      },
      readLight: {
        outcome: 'full',
        markers: 7
      },
      readHeavy: {
        outcome: 'full',
        markers: 31
      },
      pageData: {
        outcome: 'full',
        markers: 7
      },
      writeById: {
        outcome: 'full',
        markers: 7
      },
      readById: {
        outcome: 'full',
        markers: 7
      },
      untouched: {
        outcome: 'full',
        markers: 31
      }
    },
    writesKept: {
      pageData: true,
      writeById: true,
      readLightNested: null,
      readHeavyNested: null
    }
  },
  exampleWalk: {
    remapped: 8,
    threw: true,
    error: 'in get_children: Cannot access property `children` on a page that has not been explicitly loaded. Remember to call `await page.loadAsync()` or `await figma.loadAllPagesAsync()\' first.',
    expectedTotal: 97,
    loadAllError: null,
    left: {
      home: {
        old: 0,
        new: 7
      },
      readLight: {
        old: 6,
        new: 1
      },
      readHeavy: {
        old: 31,
        new: 0
      },
      pageData: {
        old: 7,
        new: 0
      },
      writeById: {
        old: 7,
        new: 0
      },
      readById: {
        old: 7,
        new: 0
      },
      untouched: {
        old: 31,
        new: 0
      }
    },
    skippedPages: ['readLight', 'readHeavy', 'pageData', 'writeById', 'readById', 'untouched']
  },
  writesAfterReopen: {
    pageData: true,
    writeById: true,
    readLightNested: null,
    readHeavyNested: null
  },
  noDocumentAccess: {
    mode: 'none',
    currentPageControl: {
      outcome: 'full',
      length: 3,
      deep: 57,
      markers: 7,
      error: null,
      nestedErrors: []
    },
    unloadedRead: {
      readLight: {
        firstTouch: {
          outcome: 'full',
          length: 3,
          deep: 57,
          markers: 7,
          error: null,
          nestedErrors: []
        },
        writeBeforeLoad: {
          tried: true,
          threw: false,
          error: null
        },
        firstLoad: {
          error: null
        },
        secondLoad: {
          error: null
        },
        afterLoad: {
          outcome: 'full',
          length: 3,
          deep: 57,
          markers: 7,
          error: null,
          nestedErrors: []
        }
      },
      readHeavy: {
        firstTouch: {
          outcome: 'full',
          length: 30,
          deep: 3330,
          markers: 31,
          error: null,
          nestedErrors: []
        },
        writeBeforeLoad: {
          tried: true,
          threw: false,
          error: null
        },
        firstLoad: {
          error: null
        },
        secondLoad: {
          error: null
        },
        afterLoad: {
          outcome: 'full',
          length: 30,
          deep: 3330,
          markers: 31,
          error: null,
          nestedErrors: []
        }
      }
    },
    pageNodeData: {
      keys: {
        threw: false,
        error: null,
        value: ['color']
      },
      get: {
        threw: false,
        error: null,
        value: 'color.old'
      },
      set: {
        threw: false,
        error: null,
        value: null
      },
      readBack: {
        threw: false,
        error: null,
        matches: true
      },
      childrenAfter: 'full'
    },
    writeById: {
      lookup: 'node',
      error: null,
      write: {
        threw: false,
        error: null
      },
      read: {
        threw: false,
        error: null,
        matches: true
      },
      childrenAfter: 'full'
    },
    readById: {
      lookup: 'node',
      error: null,
      read: {
        threw: false,
        error: null,
        value: 'color.old'
      },
      childrenAfter: 'full'
    },
    loadEvidence: {
      untouchedFirst: {
        error: null
      },
      untouchedSecond: {
        error: null
      },
      untouchedAfter: {
        outcome: 'full',
        length: 30,
        deep: 3330,
        markers: 31,
        error: null,
        nestedErrors: []
      },
      homeLoad: {
        error: null
      }
    },
    afterLoadAll: {
      error: null,
      pages: {
        home: {
          outcome: 'full',
          markers: 7
        },
        readLight: {
          outcome: 'full',
          markers: 7
        },
        readHeavy: {
          outcome: 'full',
          markers: 31
        },
        pageData: {
          outcome: 'full',
          markers: 7
        },
        writeById: {
          outcome: 'full',
          markers: 7
        },
        readById: {
          outcome: 'full',
          markers: 7
        },
        untouched: {
          outcome: 'full',
          markers: 31
        }
      },
      writesKept: {
        pageData: true,
        writeById: true,
        readLightNested: true,
        readHeavyNested: true
      }
    },
    exampleWalk: {
      remapped: 97,
      threw: false,
      error: null,
      expectedTotal: 97,
      loadAllError: null,
      left: {
        home: {
          old: 0,
          new: 7
        },
        readLight: {
          old: 0,
          new: 7
        },
        readHeavy: {
          old: 0,
          new: 31
        },
        pageData: {
          old: 0,
          new: 7
        },
        writeById: {
          old: 0,
          new: 7
        },
        readById: {
          old: 0,
          new: 7
        },
        untouched: {
          old: 0,
          new: 31
        }
      },
      skippedPages: []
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
