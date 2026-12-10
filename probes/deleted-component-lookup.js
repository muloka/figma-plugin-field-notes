// Figma Plugin Field Notes — Deleted Component Lookup Probe
// What figma.getNodeByIdAsync() and instance.getMainComponentAsync() return for a main component that
// was deleted, with and without instances, by remove() and by hand. Run it in the fresh dev-plugin runner
// (probes/manifest.example.json) in a Design file. It takes two runs and keeps its state in
// figma.clientStorage between them:
//   1. Creates a page named "Field notes deleted-component page" and a frame on the current page, deletes a
//      plain frame and three components with remove(), then selects a component named "Field notes: delete
//      me by hand" and waits up to 60 s for you to press Delete (delete only it, not the instance beside it).
//      Then it deletes more components whose instances sit at a page's top level: with remove() on the
//      component, or by removing a section or plain frame that holds it (see DELETE_CASES). No JSON.
//   2. Looks the same ids up again in a fresh run, searches the pages for nodes with the instances' names,
//      removes one more section made in step 1, logs JSON for both runs, and removes everything it made.

var STATE_KEY = 'fn_probe_deleted_component_state';
var PAGE_NAME = 'Field notes deleted-component page';
var FRAME_NAME = 'Field notes deleted-component probe';
var BY_HAND_NAME = 'Field notes: delete me by hand';

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function errorText(e) { return e && e.message ? e.message : String(e); }

// What a lookup returned: null, or the node's type, removed flag, parent, and the page its parent chain reaches.
function describeNode(node, expectedId) {
  if (node === null) return { found: false };
  if (node === undefined) return { found: 'undefined' };
  var rec = { found: true, idMatches: node.id === expectedId };
  try { rec.type = node.type; } catch (e) { rec.typeError = errorText(e); }
  try { rec.removed = node.removed; } catch (e) { rec.removedError = errorText(e); }
  try { rec.name = node.name; } catch (e) { rec.nameError = errorText(e); }
  try {
    rec.parentType = node.parent ? node.parent.type : null;
    var p = node.parent;
    var hops = 0;
    while (p && p.type !== 'PAGE' && p.type !== 'DOCUMENT' && hops < 50) { p = p.parent; hops++; }
    rec.reachesPage = !!p && p.type === 'PAGE';
  } catch (e) {
    rec.parentError = errorText(e);
  }
  return rec;
}

// describeNode() for an object that may be a removed node, whose reads can throw.
function describeHeld(node, expectedId) {
  try { return describeNode(node, expectedId); } catch (e) { return { describeError: errorText(e) }; }
}

function listedOn(page, id) {
  return !!page && page.children.some(function (c) { return c.id === id; });
}

// Nodes on the page with this name, other than the node with skipId
function othersNamed(page, name, skipId, place) {
  if (!page) return 'page not found';
  return page.findAll(function (n) { return n.name === name && n.id !== skipId; }).map(function (n) {
    var rec = { type: n.type, parentType: n.parent ? n.parent.type : null };
    if (place) rec.samePlace = n.x === place.x && n.y === place.y && n.width === place.width && n.height === place.height;
    rec.childTypes = 'children' in n ? n.children.map(function (c) { return c.type; }) : null;
    rec.grandchildTypes = 'children' in n ? n.children.map(function (c) {
      return 'children' in c ? c.children.map(function (g) { return g.type; }) : null;
    }) : null;
    return rec;
  });
}

// Components deleted with their instances outside them. holder: what holds the component (null: the probe
// frame). removeHolder: false removes only the component. otherPage: the instance goes on the probe's other page.
// instances: how many. quiet: read nothing but the held instance's `removed` until after the 250 ms yield.
// inStep2: built in step 1, removed in step 2's fresh run.
var DELETE_CASES = [
  { key: 'removeComponent', holder: null, slot: false },
  { key: 'removeComponentWithSlot', holder: null, slot: true },
  { key: 'removeComponentInSection', holder: 'SECTION', slot: false, removeHolder: false },
  { key: 'removeSection', holder: 'SECTION', slot: false },
  { key: 'removeSectionWithSlot', holder: 'SECTION', slot: true },
  { key: 'removeParentFrame', holder: 'FRAME', slot: false },
  { key: 'removeParentFrameWithSlot', holder: 'FRAME', slot: true },
  { key: 'removeSectionInstanceOtherPage', holder: 'SECTION', slot: false, otherPage: true },
  { key: 'removeSectionTwoInstances', holder: 'SECTION', slot: false, instances: 2 },
  { key: 'removeSectionQuiet', holder: 'SECTION', slot: false, quiet: true },
  { key: 'removeSectionInLaterRun', holder: 'SECTION', slot: false, inStep2: true }
];

// Makes a case's holder, component and instances, filling in cs (already stored for cleanup) as it goes
function buildCase(dc, c, cs, homePage, otherPage, frame) {
  var made = { holder: null, comp: null, insts: [] };
  if (dc.holder === 'SECTION') {
    made.holder = figma.createSection();
    made.holder.resizeWithoutConstraints(200, 120);
  } else if (dc.holder === 'FRAME') {
    made.holder = figma.createFrame();
    made.holder.resize(200, 120);
  }
  if (made.holder) {
    homePage.appendChild(made.holder);
    made.holder.name = 'Field notes holder: ' + dc.key;
    made.holder.x = 1000 + c * 300;
    made.holder.y = 0;
    cs.holderId = made.holder.id;
  }
  made.comp = newComponent(made.holder || frame, 'Field notes component: ' + dc.key);
  cs.componentId = made.comp.id;
  if (dc.slot) {
    var slot = made.comp.createSlot();
    slot.name = 'Content';
    slot.appendChild(figma.createRectangle());
  }
  for (var i = 0; i < (dc.instances || 1); i++) {
    var inst = made.comp.createInstance();
    var instPage = dc.otherPage ? otherPage : homePage;
    instPage.appendChild(inst);
    inst.name = 'Field notes instance: ' + dc.key + (i ? ' ' + (i + 1) : '');
    inst.x = 1000 + c * 300 + i * 100;
    inst.y = 200;
    cs.instances.push({
      id: inst.id,
      name: inst.name,
      pageId: instPage.id,
      place: { x: inst.x, y: inst.y, width: inst.width, height: inst.height },
      childTypes: inst.children.map(function (k) { return k.type; })
    });
    made.insts.push(inst);
  }
  return made;
}

// Deletes the case's component and records, for each held instance, when `removed` flips and what the page
// lists in its place
async function deleteAndWatch(dc, cs, made, pageOf) {
  var rec = { instances: cs.instances.map(function (ci) { return { childTypes: ci.childTypes }; }) };
  var removedOf = function (k) { try { return made.insts[k].removed; } catch (e) { return { error: errorText(e) }; } };
  var each = function (fn) { for (var k = 0; k < made.insts.length; k++) fn(k, rec.instances[k], cs.instances[k], pageOf(cs.instances[k].pageId)); };
  if (made.holder && dc.removeHolder !== false) made.holder.remove(); else made.comp.remove();
  // Before any await
  each(function (k, r, ci, pg) {
    if (dc.quiet) { r.sameTurn = { removed: removedOf(k) }; return; }
    // type, removed, name and parent back to back; then removed again; then the page; then removed once more
    r.sameTurn = describeHeld(made.insts[k], ci.id);
    r.sameTurn.removedAfterDescribe = removedOf(k);
    r.sameTurn.listedOnPage = listedOn(pg, ci.id);
    r.sameTurn.othersNamed = othersNamed(pg, ci.name, ci.id, ci.place);
    r.sameTurn.removedAfterPageReads = removedOf(k);
  });
  await Promise.resolve();
  each(function (k, r, ci, pg) { r.afterMicrotask = dc.quiet ? { removed: removedOf(k) } : { removed: removedOf(k), listedOnPage: listedOn(pg, ci.id) }; });
  await wait(0);
  each(function (k, r, ci, pg) { r.afterTimeout0 = dc.quiet ? { removed: removedOf(k) } : { removed: removedOf(k), listedOnPage: listedOn(pg, ci.id) }; });
  if (!dc.quiet) {
    for (var k = 0; k < made.insts.length; k++) {
      rec.instances[k].lookup = await lookUp(cs.instances[k].id);
      rec.instances[k].removedAfterLookup = removedOf(k);
    }
  }
  await wait(250);
  for (var j = 0; j < made.insts.length; j++) {
    var ci = cs.instances[j];
    var pg = pageOf(ci.pageId);
    var r = rec.instances[j];
    r.afterYield = describeHeld(made.insts[j], ci.id);
    r.afterYield.listedOnPage = listedOn(pg, ci.id);
    r.afterYieldLookup = await lookUp(ci.id);
    r.afterYieldMainComponent = await mainOf(made.insts[j], cs.componentId);
    r.afterYieldOthersNamed = othersNamed(pg, ci.name, ci.id, ci.place);
  }
  rec.afterYieldComponentLookup = await lookUp(cs.componentId);
  return rec;
}

async function lookUp(id) {
  try {
    return describeNode(await figma.getNodeByIdAsync(id), id);
  } catch (e) {
    return { threw: true, error: errorText(e) };
  }
}

async function mainOf(instance, expectedId) {
  if (!instance) return { instanceFound: false };
  try {
    return describeNode(await instance.getMainComponentAsync(), expectedId);
  } catch (e) {
    return { threw: true, error: errorText(e) };
  }
}

function newComponent(parent, name) {
  var c = figma.createComponent();
  parent.appendChild(c);
  c.name = name;
  c.resize(60, 40);
  c.fills = [{ type: 'SOLID', color: { r: 0.9, g: 0.3, b: 0.3 } }];
  return c;
}

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null, step: null },
    checks: {},
    scratchCleanupOk: true
  };
  if (figma.editorType !== 'figma') {
    say('run this probe in a Design file.');
    return null;
  }
  var state = await figma.clientStorage.getAsync(STATE_KEY);

  if (!state) {
    // 1. Step 1: delete components with remove() and by hand, and look them up in the same run
    var page = figma.createPage();
    page.name = PAGE_NAME;
    var frame = figma.createFrame();
    frame.name = FRAME_NAME;
    frame.resize(600, 200);
    figma.currentPage.appendChild(frame);
    var sameRun = {};
    var ids = {};

    var plainFrame = figma.createFrame();
    frame.appendChild(plainFrame);
    ids.plainFrame = { component: plainFrame.id };
    plainFrame.remove();
    sameRun.removePlainFrameControl = { lookup: await lookUp(ids.plainFrame.component), objectRemoved: plainFrame.removed };

    var lone = newComponent(frame, 'no instances');
    ids.noInstances = { component: lone.id };
    lone.remove();
    sameRun.removeNoInstances = { lookup: await lookUp(ids.noInstances.component), objectRemoved: lone.removed };

    var withLocal = newComponent(frame, 'instance on this page');
    var localInst = withLocal.createInstance();
    frame.appendChild(localInst);
    ids.instanceSamePage = { component: withLocal.id, instance: localInst.id };
    withLocal.remove();
    sameRun.removeInstanceSamePage = {
      lookup: await lookUp(ids.instanceSamePage.component),
      objectRemoved: withLocal.removed,
      mainComponent: await mainOf(localInst, ids.instanceSamePage.component)
    };

    var withRemote = newComponent(frame, 'instance on another page');
    var remoteInst = withRemote.createInstance();
    page.appendChild(remoteInst);
    ids.instanceOtherPage = { component: withRemote.id, instance: remoteInst.id };
    withRemote.remove();
    sameRun.removeInstanceOtherPage = {
      lookup: await lookUp(ids.instanceOtherPage.component),
      objectRemoved: withRemote.removed,
      mainComponent: await mainOf(remoteInst, ids.instanceOtherPage.component)
    };

    var byHand = newComponent(frame, BY_HAND_NAME);
    var byHandInst = byHand.createInstance();
    frame.appendChild(byHandInst);
    byHandInst.x = 300;
    ids.byHand = { component: byHand.id, instance: byHandInst.id };
    figma.currentPage.selection = [byHand];
    figma.viewport.scrollAndZoomIntoView([byHand, byHandInst]);
    say('press Delete now to delete only the selected component "' + BY_HAND_NAME + '", not the instance beside it (waiting up to 60 s).');
    // A deleted component keeps removed === false (see step 1's remove() cases), so watch for its parent going null.
    var waitStart = Date.now();
    while (byHand.parent !== null && Date.now() - waitStart < 60000) await wait(250);
    var deletedByHand = byHand.parent === null;
    sameRun.deleteByHandInstanceSamePage = {
      deletedByHand: deletedByHand,
      msUntilDeleted: deletedByHand ? Date.now() - waitStart : null,
      objectRemoved: byHand.removed,
      instanceStillInFile: describeNode(await figma.getNodeByIdAsync(ids.byHand.instance), ids.byHand.instance),
      lookup: await lookUp(ids.byHand.component),
      mainComponent: await mainOf(byHandInst, ids.byHand.component)
    };

    // Components deleted with instances outside them (DELETE_CASES), except the one step 2 removes
    var homePage = figma.currentPage;
    var pagesById = {};
    pagesById[homePage.id] = homePage;
    pagesById[page.id] = page;
    var pageOf = function (id) { return pagesById[id] || null; };
    var instanceSameRun = {};
    var instanceCases = [];
    for (var c = 0; c < DELETE_CASES.length; c++) {
      var dc = DELETE_CASES[c];
      var cs = { key: dc.key, instances: [] };
      instanceCases.push(cs);
      try {
        var made = buildCase(dc, c, cs, homePage, page, frame);
        if (dc.inStep2) continue;
        instanceSameRun[dc.key] = await deleteAndWatch(dc, cs, made, pageOf);
      } catch (e) {
        instanceSameRun[dc.key] = { error: errorText(e) };
      }
    }

    await figma.clientStorage.setAsync(STATE_KEY, {
      pageId: page.id,
      homePageId: homePage.id,
      frameId: frame.id,
      ids: ids,
      sameRun: sameRun,
      instanceSameRun: instanceSameRun,
      instanceCases: instanceCases,
      step1EndedAt: Date.now()
    });
    say(deletedByHand ? 'step 1 of 2 done. Run this plugin again.' : 'no delete seen in 60 s; step 1 of 2 done anyway. Run this plugin again.');
    return null;
  }

  // 2. Step 2, a fresh run: the same lookups again, then clean up
  results.meta.step = 2;
  results.meta.secondsSinceStep1 = Math.round((Date.now() - state.step1EndedAt) / 1000);
  var nextRun = {};
  try {
    var names = ['plainFrame', 'noInstances', 'instanceSamePage', 'instanceOtherPage', 'byHand'];
    for (var i = 0; i < names.length; i++) {
      var entry = state.ids[names[i]];
      nextRun[names[i]] = { lookup: await lookUp(entry.component) };
    }
    var probePage = await figma.getNodeByIdAsync(state.pageId);
    if (probePage) await probePage.loadAsync();
    for (var j = 2; j < names.length; j++) {
      var ent = state.ids[names[j]];
      var inst = await figma.getNodeByIdAsync(ent.instance);
      nextRun[names[j]].mainComponent = await mainOf(inst, ent.component);
    }
  } catch (e) {
    results.fatalError = errorText(e);
  }
  results.checks.sameRunLookups = state.sameRun;
  results.checks.nextRunLookups = nextRun;

  // 3. Instances of deleted components: step 1's cases, the same ids and names in this run, and one more case removed now
  var instanceNextRun = {};
  var laterRun = {};
  var homePage2 = null;
  try {
    homePage2 = await figma.getNodeByIdAsync(state.homePageId);
    if (homePage2) await homePage2.loadAsync();
  } catch (e) {
    instanceNextRun.pageError = errorText(e);
  }
  var pageOf2 = function (id) { return id === state.pageId ? probePage : id === state.homePageId ? homePage2 : null; };
  var cases = state.instanceCases || [];
  for (var k = 0; k < cases.length; k++) {
    var cs = cases[k];
    var dc = DELETE_CASES.filter(function (d) { return d.key === cs.key; })[0];
    try {
      if (dc && dc.inStep2) {
        // Built in step 1 and removed now, in a run that never held its nodes before
        var made = { holder: await figma.getNodeByIdAsync(cs.holderId), comp: await figma.getNodeByIdAsync(cs.componentId), insts: [] };
        for (var m = 0; m < cs.instances.length; m++) made.insts.push(await figma.getNodeByIdAsync(cs.instances[m].id));
        laterRun[cs.key] = {
          beforeRemove: { holderType: made.holder ? made.holder.type : null, instanceTypes: made.insts.map(function (n) { return n ? n.type : null; }) },
          watched: made.holder && made.insts.every(function (n) { return !!n; }) ? await deleteAndWatch(dc, cs, made, pageOf2) : 'missing nodes'
        };
        continue;
      }
      var rec = { instances: [] };
      for (var i = 0; i < cs.instances.length; i++) {
        var ci = cs.instances[i];
        var held = await figma.getNodeByIdAsync(ci.id);
        rec.instances.push({
          lookup: describeNode(held, ci.id),
          listedOnPage: listedOn(pageOf2(ci.pageId), ci.id),
          mainComponent: await mainOf(held, cs.componentId),
          othersNamed: othersNamed(pageOf2(ci.pageId), ci.name, ci.id, ci.place)
        });
      }
      rec.componentLookup = await lookUp(cs.componentId);
      instanceNextRun[cs.key] = rec;
    } catch (e) {
      (dc && dc.inStep2 ? laterRun : instanceNextRun)[cs.key] = { error: errorText(e) };
    }
  }
  try {
    instanceNextRun.byHand = {
      lookup: await lookUp(state.ids.byHand.instance),
      othersNamed: othersNamed(homePage2, BY_HAND_NAME, state.ids.byHand.instance, null)
    };
  } catch (e) {
    instanceNextRun.byHand = { error: errorText(e) };
  }
  results.checks.instanceAfterDeleteSameRun = state.instanceSameRun || null;
  results.checks.instanceAfterDeleteNextRun = instanceNextRun;
  results.checks.instanceAfterDeleteInLaterRun = laterRun;

  // Remove the instances and replacement frames first, then the holders (removing a holder first would turn
  // an instance of a component inside it into a new frame), then sweep both prefixes once more
  var sweep = function (prefixes) {
    [homePage2, probePage].forEach(function (pg) {
      if (!pg) return;
      try {
        pg.findAll(function (n) { return prefixes.some(function (p) { return n.name.indexOf(p) === 0; }); }).forEach(function (n) {
          try { if (!n.removed) n.remove(); } catch (e) { results.scratchCleanupOk = false; }
        });
      } catch (e) {
        results.scratchCleanupOk = false;
      }
    });
  };
  sweep(['Field notes instance: ']);
  sweep(['Field notes holder: ']);
  sweep(['Field notes instance: ', 'Field notes holder: ']);
  try {
    var oldFrame = await figma.getNodeByIdAsync(state.frameId);
    if (oldFrame) oldFrame.remove();
    var oldPage = await figma.getNodeByIdAsync(state.pageId);
    if (oldPage) oldPage.remove();
  } catch (e) {
    results.scratchCleanupOk = false;
  }
  await figma.clientStorage.deleteAsync(STATE_KEY);
  say('step 2 of 2 done. Copy the JSON from the console.');
  finishProbe(results);
  return results;
}

var PROBE = 'deleted-component-lookup';
var EXPECTED = {
  sameRunLookups: {
    removePlainFrameControl: {
      lookup: {
        found: false
      },
      objectRemoved: true
    },
    removeNoInstances: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'no instances',
        parentType: null,
        reachesPage: false
      },
      objectRemoved: false
    },
    removeInstanceSamePage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      },
      objectRemoved: false,
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      }
    },
    removeInstanceOtherPage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      },
      objectRemoved: false,
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      }
    },
    deleteByHandInstanceSamePage: {
      deletedByHand: true,
      objectRemoved: false,
      instanceStillInFile: {
        found: true,
        idMatches: true,
        type: 'INSTANCE',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: 'FRAME',
        reachesPage: true
      },
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: null,
        reachesPage: false
      },
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: null,
        reachesPage: false
      }
    }
  },
  nextRunLookups: {
    plainFrame: {
      lookup: {
        found: false
      }
    },
    noInstances: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'no instances',
        parentType: null,
        reachesPage: false
      }
    },
    instanceSamePage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      },
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on this page',
        parentType: null,
        reachesPage: false
      }
    },
    instanceOtherPage: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      },
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'instance on another page',
        parentType: null,
        reachesPage: false
      }
    },
    byHand: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: null,
        reachesPage: false
      },
      mainComponent: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: null,
        reachesPage: false
      }
    }
  },
  instanceAfterDeleteSameRun: {
    removeComponent: {
      instances: [
        {
          childTypes: [],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponent',
            parentType: 'PAGE',
            reachesPage: true,
            removedAfterDescribe: false,
            listedOnPage: true,
            othersNamed: [],
            removedAfterPageReads: false
          },
          afterMicrotask: {
            removed: false,
            listedOnPage: true
          },
          afterTimeout0: {
            removed: false,
            listedOnPage: true
          },
          lookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponent',
            parentType: 'PAGE',
            reachesPage: true
          },
          removedAfterLookup: false,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponent',
            parentType: 'PAGE',
            reachesPage: true,
            listedOnPage: true
          },
          afterYieldLookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponent',
            parentType: 'PAGE',
            reachesPage: true
          },
          afterYieldMainComponent: {
            found: true,
            idMatches: true,
            type: 'COMPONENT',
            removed: false,
            name: 'Field notes component: removeComponent',
            parentType: null,
            reachesPage: false
          },
          afterYieldOthersNamed: []
        }
      ],
      afterYieldComponentLookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes component: removeComponent',
        parentType: null,
        reachesPage: false
      }
    },
    removeComponentWithSlot: {
      instances: [
        {
          childTypes: ['SLOT'],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentWithSlot',
            parentType: 'PAGE',
            reachesPage: true,
            removedAfterDescribe: false,
            listedOnPage: true,
            othersNamed: [],
            removedAfterPageReads: false
          },
          afterMicrotask: {
            removed: false,
            listedOnPage: true
          },
          afterTimeout0: {
            removed: false,
            listedOnPage: true
          },
          lookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentWithSlot',
            parentType: 'PAGE',
            reachesPage: true
          },
          removedAfterLookup: false,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentWithSlot',
            parentType: 'PAGE',
            reachesPage: true,
            listedOnPage: true
          },
          afterYieldLookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentWithSlot',
            parentType: 'PAGE',
            reachesPage: true
          },
          afterYieldMainComponent: {
            found: true,
            idMatches: true,
            type: 'COMPONENT',
            removed: false,
            name: 'Field notes component: removeComponentWithSlot',
            parentType: null,
            reachesPage: false
          },
          afterYieldOthersNamed: []
        }
      ],
      afterYieldComponentLookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes component: removeComponentWithSlot',
        parentType: null,
        reachesPage: false
      }
    },
    removeComponentInSection: {
      instances: [
        {
          childTypes: [],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentInSection',
            parentType: 'PAGE',
            reachesPage: true,
            removedAfterDescribe: false,
            listedOnPage: true,
            othersNamed: [],
            removedAfterPageReads: false
          },
          afterMicrotask: {
            removed: false,
            listedOnPage: true
          },
          afterTimeout0: {
            removed: false,
            listedOnPage: true
          },
          lookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentInSection',
            parentType: 'PAGE',
            reachesPage: true
          },
          removedAfterLookup: false,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentInSection',
            parentType: 'PAGE',
            reachesPage: true,
            listedOnPage: true
          },
          afterYieldLookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentInSection',
            parentType: 'PAGE',
            reachesPage: true
          },
          afterYieldMainComponent: {
            found: true,
            idMatches: true,
            type: 'COMPONENT',
            removed: false,
            name: 'Field notes component: removeComponentInSection',
            parentType: null,
            reachesPage: false
          },
          afterYieldOthersNamed: []
        }
      ],
      afterYieldComponentLookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes component: removeComponentInSection',
        parentType: null,
        reachesPage: false
      }
    },
    removeSection: {
      instances: [
        {
          childTypes: [],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            removedAfterDescribe: true,
            listedOnPage: false,
            othersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: [],
                grandchildTypes: []
              }
            ],
            removedAfterPageReads: true
          },
          afterMicrotask: {
            removed: true,
            listedOnPage: false
          },
          afterTimeout0: {
            removed: true,
            listedOnPage: false
          },
          lookup: {
            found: false
          },
          removedAfterLookup: true,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      afterYieldComponentLookup: {
        found: false
      }
    },
    removeSectionWithSlot: {
      instances: [
        {
          childTypes: ['SLOT'],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            removedAfterDescribe: true,
            listedOnPage: false,
            othersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: ['FRAME'],
                grandchildTypes: [
                  ['RECTANGLE']
                ]
              }
            ],
            removedAfterPageReads: true
          },
          afterMicrotask: {
            removed: true,
            listedOnPage: false
          },
          afterTimeout0: {
            removed: true,
            listedOnPage: false
          },
          lookup: {
            found: false
          },
          removedAfterLookup: true,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: ['FRAME'],
              grandchildTypes: [
                ['RECTANGLE']
              ]
            }
          ]
        }
      ],
      afterYieldComponentLookup: {
        found: false
      }
    },
    removeParentFrame: {
      instances: [
        {
          childTypes: [],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            removedAfterDescribe: true,
            listedOnPage: false,
            othersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: [],
                grandchildTypes: []
              }
            ],
            removedAfterPageReads: true
          },
          afterMicrotask: {
            removed: true,
            listedOnPage: false
          },
          afterTimeout0: {
            removed: true,
            listedOnPage: false
          },
          lookup: {
            found: false
          },
          removedAfterLookup: true,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      afterYieldComponentLookup: {
        found: false
      }
    },
    removeParentFrameWithSlot: {
      instances: [
        {
          childTypes: ['SLOT'],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            removedAfterDescribe: true,
            listedOnPage: false,
            othersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: ['FRAME'],
                grandchildTypes: [
                  ['RECTANGLE']
                ]
              }
            ],
            removedAfterPageReads: true
          },
          afterMicrotask: {
            removed: true,
            listedOnPage: false
          },
          afterTimeout0: {
            removed: true,
            listedOnPage: false
          },
          lookup: {
            found: false
          },
          removedAfterLookup: true,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: ['FRAME'],
              grandchildTypes: [
                ['RECTANGLE']
              ]
            }
          ]
        }
      ],
      afterYieldComponentLookup: {
        found: false
      }
    },
    removeSectionInstanceOtherPage: {
      instances: [
        {
          childTypes: [],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            removedAfterDescribe: true,
            listedOnPage: false,
            othersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: [],
                grandchildTypes: []
              }
            ],
            removedAfterPageReads: true
          },
          afterMicrotask: {
            removed: true,
            listedOnPage: false
          },
          afterTimeout0: {
            removed: true,
            listedOnPage: false
          },
          lookup: {
            found: false
          },
          removedAfterLookup: true,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      afterYieldComponentLookup: {
        found: false
      }
    },
    removeSectionTwoInstances: {
      instances: [
        {
          childTypes: [],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            removedAfterDescribe: true,
            listedOnPage: false,
            othersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: [],
                grandchildTypes: []
              }
            ],
            removedAfterPageReads: true
          },
          afterMicrotask: {
            removed: true,
            listedOnPage: false
          },
          afterTimeout0: {
            removed: true,
            listedOnPage: false
          },
          lookup: {
            found: false
          },
          removedAfterLookup: true,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        },
        {
          childTypes: [],
          sameTurn: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            removedAfterDescribe: true,
            listedOnPage: false,
            othersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: [],
                grandchildTypes: []
              }
            ],
            removedAfterPageReads: true
          },
          afterMicrotask: {
            removed: true,
            listedOnPage: false
          },
          afterTimeout0: {
            removed: true,
            listedOnPage: false
          },
          lookup: {
            found: false
          },
          removedAfterLookup: true,
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      afterYieldComponentLookup: {
        found: false
      }
    },
    removeSectionQuiet: {
      instances: [
        {
          childTypes: [],
          sameTurn: {
            removed: false
          },
          afterMicrotask: {
            removed: true
          },
          afterTimeout0: {
            removed: true
          },
          afterYield: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: true,
            nameError: 'in get_name: The node with id "<id>" does not exist',
            parentError: 'in get_parent: The node with id "<id>" does not exist',
            listedOnPage: false
          },
          afterYieldLookup: {
            found: false
          },
          afterYieldMainComponent: {
            threw: true,
            error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
          },
          afterYieldOthersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      afterYieldComponentLookup: {
        found: false
      }
    }
  },
  instanceAfterDeleteNextRun: {
    removeComponent: {
      instances: [
        {
          lookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponent',
            parentType: 'PAGE',
            reachesPage: true
          },
          listedOnPage: true,
          mainComponent: {
            found: true,
            idMatches: true,
            type: 'COMPONENT',
            removed: false,
            name: 'Field notes component: removeComponent',
            parentType: null,
            reachesPage: false
          },
          othersNamed: []
        }
      ],
      componentLookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes component: removeComponent',
        parentType: null,
        reachesPage: false
      }
    },
    removeComponentWithSlot: {
      instances: [
        {
          lookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentWithSlot',
            parentType: 'PAGE',
            reachesPage: true
          },
          listedOnPage: true,
          mainComponent: {
            found: true,
            idMatches: true,
            type: 'COMPONENT',
            removed: false,
            name: 'Field notes component: removeComponentWithSlot',
            parentType: null,
            reachesPage: false
          },
          othersNamed: []
        }
      ],
      componentLookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes component: removeComponentWithSlot',
        parentType: null,
        reachesPage: false
      }
    },
    removeComponentInSection: {
      instances: [
        {
          lookup: {
            found: true,
            idMatches: true,
            type: 'INSTANCE',
            removed: false,
            name: 'Field notes instance: removeComponentInSection',
            parentType: 'PAGE',
            reachesPage: true
          },
          listedOnPage: true,
          mainComponent: {
            found: true,
            idMatches: true,
            type: 'COMPONENT',
            removed: false,
            name: 'Field notes component: removeComponentInSection',
            parentType: null,
            reachesPage: false
          },
          othersNamed: []
        }
      ],
      componentLookup: {
        found: true,
        idMatches: true,
        type: 'COMPONENT',
        removed: false,
        name: 'Field notes component: removeComponentInSection',
        parentType: null,
        reachesPage: false
      }
    },
    removeSection: {
      instances: [
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      componentLookup: {
        found: false
      }
    },
    removeSectionWithSlot: {
      instances: [
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: ['FRAME'],
              grandchildTypes: [
                ['RECTANGLE']
              ]
            }
          ]
        }
      ],
      componentLookup: {
        found: false
      }
    },
    removeParentFrame: {
      instances: [
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      componentLookup: {
        found: false
      }
    },
    removeParentFrameWithSlot: {
      instances: [
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: ['FRAME'],
              grandchildTypes: [
                ['RECTANGLE']
              ]
            }
          ]
        }
      ],
      componentLookup: {
        found: false
      }
    },
    removeSectionInstanceOtherPage: {
      instances: [
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      componentLookup: {
        found: false
      }
    },
    removeSectionTwoInstances: {
      instances: [
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        },
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      componentLookup: {
        found: false
      }
    },
    removeSectionQuiet: {
      instances: [
        {
          lookup: {
            found: false
          },
          listedOnPage: false,
          mainComponent: {
            instanceFound: false
          },
          othersNamed: [
            {
              type: 'FRAME',
              parentType: 'PAGE',
              samePlace: true,
              childTypes: [],
              grandchildTypes: []
            }
          ]
        }
      ],
      componentLookup: {
        found: false
      }
    },
    byHand: {
      lookup: {
        found: true,
        idMatches: true,
        type: 'INSTANCE',
        removed: false,
        name: 'Field notes: delete me by hand',
        parentType: 'FRAME',
        reachesPage: true
      },
      othersNamed: []
    }
  },
  instanceAfterDeleteInLaterRun: {
    removeSectionInLaterRun: {
      beforeRemove: {
        holderType: 'SECTION',
        instanceTypes: ['INSTANCE']
      },
      watched: {
        instances: [
          {
            childTypes: [],
            sameTurn: {
              found: true,
              idMatches: true,
              type: 'INSTANCE',
              removed: false,
              nameError: 'in get_name: The node with id "<id>" does not exist',
              parentError: 'in get_parent: The node with id "<id>" does not exist',
              removedAfterDescribe: true,
              listedOnPage: false,
              othersNamed: [
                {
                  type: 'FRAME',
                  parentType: 'PAGE',
                  samePlace: true,
                  childTypes: [],
                  grandchildTypes: []
                }
              ],
              removedAfterPageReads: true
            },
            afterMicrotask: {
              removed: true,
              listedOnPage: false
            },
            afterTimeout0: {
              removed: true,
              listedOnPage: false
            },
            lookup: {
              found: false
            },
            removedAfterLookup: true,
            afterYield: {
              found: true,
              idMatches: true,
              type: 'INSTANCE',
              removed: true,
              nameError: 'in get_name: The node with id "<id>" does not exist',
              parentError: 'in get_parent: The node with id "<id>" does not exist',
              listedOnPage: false
            },
            afterYieldLookup: {
              found: false
            },
            afterYieldMainComponent: {
              threw: true,
              error: 'in getMainComponentAsync: The node with id "<id>" does not exist'
            },
            afterYieldOthersNamed: [
              {
                type: 'FRAME',
                parentType: 'PAGE',
                samePlace: true,
                childTypes: [],
                grandchildTypes: []
              }
            ]
          }
        ],
        afterYieldComponentLookup: {
          found: false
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
