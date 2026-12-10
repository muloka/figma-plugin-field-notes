// Figma Plugin Field Notes — Slot Limits Probe
// Slot limits that designers work around and that the earlier slot probes (components-and-slots.js,
// slot-types-next-run.js) didn't cover. Each check is one results.checks entry:
//   sublayerLink     linking a layer inside a slot to a TEXT or BOOLEAN property, and moving a linked text layer
//                    into a slot: what the property, the existing instances' text and setProperties() do then
//   bindRefusals     which frames a SLOT property can be bound to: inside a slot, nested, auto layout, holding a
//                    slot, the component itself, outside any component, in an instance
//   slotsAndGrid     GRID layout on a slot, a slot as a cell of a GRID component, and a GRID frame as slot content
//   nestedSlots      an instance that has a slot of its own, put in another component's slot
//   cloneWithSlot    clone() of a variant and of its whole set, when the variants share one slot property
//   restExport       what exportAsync({ format: 'JSON_REST_V1' }) gives for a slot and its children
//   variantSwitch    what an instance's slot shows after a variant switch, for each kind of edit, and after the
//                    main component's default child changes
//   instanceMoves    which layers an instance can move: plain, auto-layout, absolute, and in slots
//   instancesOffPage which instances getInstancesAsync() returns from outside the page tree, step by step as
//                    instances with slots are made, filled and removed
//   cloneIntoSet     the clone entry's safe pattern on a variant with a slot: does copying the references bring it back
//   slotPropertyValue every key componentProperties holds for a SLOT property
//   variantCarry     a recoloured child and a filled slot through a variant switch whose variants differ in width
//   moreMoves        the STRETCH constraint read back, nested layers in a slot, an untouched auto-layout slot's child
//   offPageMore      getInstancesAsync() for a component with no slot, after other kinds of slot edits
//   editKinds        more kinds of edit in an instance's slot (text, visibility, opacity, size, a nested instance's
//                    property, an x write that doesn't move) through a variant switch and main-component changes
//   writeBackFollow  the sublayer entry's text write-back, then a child added to the main slot: which instances get it
//   cloneTypeRead    the type a cloned variant's rebound slot reads in the same run
//   nestedFollow     filling a nested slot through an outer instance, then children added to both main slots
//   offPageRemove    remove() on the parentless frames that held the copies in instancesOffPage and offPageMore
//   slotsBeforeCombine slots made on each component before combineAsVariants(), same and different names: one property or two
// Run it once in a Design file: in the fresh dev-plugin runner (probes/manifest.example.json), in Scripter, or via
// figma_execute under "documentAccess": "dynamic-page". It builds everything under one temporary frame at x -6000,
// removes that frame (and the clones, which land on the page) in finally, and logs JSON. offPageRemove also removes
// the parentless frames that Figma made outside the page.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  var extras = [];
  var offTops = []; // the parentless frames found in instancesOffPage and offPageMore, for offPageRemove

  var errText = function (e) { return e && e.message ? e.message : String(e); };
  // attempt() records rec[name] (the return value, or 'ok'), or rec[name + 'Error'] if fn throws
  var attempt = function (rec, name, fn) {
    try {
      var value = fn();
      rec[name] = value === undefined ? 'ok' : value;
    } catch (e) {
      rec[name + 'Error'] = errText(e);
    }
  };
  var namesOf = function (n) { return n && !n.removed && 'children' in n ? n.children.map(function (c) { return c.name; }) : null; };
  var refsOf = function (n) {
    var refs = n.componentPropertyReferences;
    return refs ? Object.keys(refs).sort() : null;
  };
  var slotPropertyCount = function (owner) {
    var defs = owner.componentPropertyDefinitions;
    return Object.keys(defs).filter(function (k) { return defs[k].type === 'SLOT'; }).length;
  };
  var byName = function (n, name) { return n.findOne(function (d) { return d.name === name; }); };
  var criteriaHas = function (host, node) {
    return host.findAllWithCriteria({ types: ['SLOT'] }).some(function (d) { return d.id === node.id; });
  };
  var makeComp = function (name, w, h) {
    var c = figma.createComponent();
    root.appendChild(c);
    c.name = name;
    c.resize(w || 160, h || 100);
    return c;
  };
  var makeRect = function (name, rgb) {
    var r = figma.createRectangle();
    root.appendChild(r);
    r.name = name;
    r.resize(10, 10);
    if (rgb) r.fills = [{ type: 'SOLID', color: rgb }];
    return r;
  };
  var makeText = function (name, chars) {
    var t = figma.createText();
    root.appendChild(t);
    t.name = name;
    t.characters = chars;
    return t;
  };
  var makeFrame = function (name) {
    var f = figma.createFrame();
    root.appendChild(f);
    f.name = name;
    f.resize(40, 40);
    f.fills = [];
    return f;
  };
  var makeGrid = function (name) {
    var g = makeFrame(name);
    g.layoutMode = 'GRID';
    g.gridRowCount = 2;
    g.gridColumnCount = 2;
    g.appendChild(makeRect(name + ' cell'));
    return g;
  };
  var instanceOf = function (comp) {
    var i = comp.createInstance();
    root.appendChild(i);
    return i;
  };
  var setProp = function (inst, key, value) {
    var o = {};
    o[key] = value;
    inst.setProperties(o);
  };
  var hexOf = function (n) {
    var f = n && !n.removed ? n.fills : null;
    if (!f || f === figma.mixed || !f.length || f[0].type !== 'SOLID') return null;
    var h = function (v) { var s = Math.round(v * 255).toString(16); return s.length === 1 ? '0' + s : s; };
    return '#' + h(f[0].color.r) + h(f[0].color.g) + h(f[0].color.b);
  };
  // The first layer named `name` under `node` in a JSON_REST_V1 export: its type, its children, and its slot and
  // component fields
  var restRead = async function (node, name) {
    try {
      var json = await node.exportAsync({ format: 'JSON_REST_V1' });
      var found = null;
      var walk = function (n) {
        if (found || !n) return;
        if (n !== json.document && n.name === name) { found = n; return; }
        (n.children || []).forEach(walk);
      };
      walk(json.document);
      if (!found) return 'not found';
      return {
        type: found.type,
        children: found.children ? found.children.map(function (c) { return c.type + ' ' + c.name; }) : null,
        componentPropertyReferences: found.componentPropertyReferences || null,
        slotOrComponentFields: Object.keys(found).filter(function (k) { return /slot|component/i.test(k); }).sort()
      };
    } catch (e) {
      return { error: errText(e) };
    }
  };

  try {
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
    root = figma.createFrame();
    root.name = '__field_notes_probe_slot_limits__';
    root.x = -6000;
    root.resize(1600, 1600);

    // 1. A component property on a layer inside a slot, and a linked text layer moved into a slot
    var sublayerLink = {};
    try {
      var lc = makeComp('FN link', 220, 160);
      var titleKey = lc.addComponentProperty('Title', 'TEXT', 'Title default');
      var showKey = lc.addComponentProperty('Show', 'BOOLEAN', true);
      var lSlot = lc.createSlot();
      lSlot.name = 'Body';
      var inner = makeText('Inner', 'Inner default');
      lSlot.appendChild(inner);
      attempt(sublayerLink, 'linkTextInSlot', function () { inner.componentPropertyReferences = { characters: titleKey }; });
      attempt(sublayerLink, 'linkVisibleInSlot', function () { inner.componentPropertyReferences = { visible: showKey }; });
      sublayerLink.innerRefs = refsOf(inner);
      // Two levels down: a text layer in a plain frame in the slot
      var deepFrame = makeFrame('Deep');
      lSlot.appendChild(deepFrame);
      var deepText = makeText('Deep text', 'Deep default');
      deepFrame.appendChild(deepText);
      attempt(sublayerLink, 'linkTextDeepInSlot', function () { deepText.componentPropertyReferences = { characters: titleKey }; });

      // A text layer linked to its own property, outside the slot, then moved into it
      var movedKey = lc.addComponentProperty('Moved text', 'TEXT', 'Moved default');
      var moved = makeText('Moved', 'Moved default');
      lc.appendChild(moved);
      moved.componentPropertyReferences = { characters: movedKey };
      var keptInst = instanceOf(lc);
      setProp(keptInst, movedKey, 'Per instance');
      var editedInst = instanceOf(lc);
      setProp(editedInst, movedKey, 'Edited instance');
      byName(editedInst, 'Body').appendChild(makeRect('Added'));
      sublayerLink.beforeMove = {
        keptText: byName(keptInst, 'Moved').characters,
        editedText: byName(editedInst, 'Moved').characters
      };
      attempt(sublayerLink, 'moveLinkedIntoSlot', function () { lSlot.appendChild(moved); });
      var linkedToMoved = lc.findAll(function (d) {
        var r = d.componentPropertyReferences;
        return !!r && Object.keys(r).some(function (f) { return r[f] === movedKey; });
      });
      sublayerLink.afterMove = {
        movedParent: moved.parent ? moved.parent.name : null,
        movedRefs: refsOf(moved),
        mainText: moved.characters,
        propertyStillDefined: !!lc.componentPropertyDefinitions[movedKey],
        layersLinkedToProperty: linkedToMoved.length
      };
      var readMoved = function (inst) {
        var t = byName(inst, 'Moved');
        var props = inst.componentProperties;
        return {
          found: !!t,
          parent: t && t.parent ? t.parent.name : null,
          text: t ? t.characters : null,
          propertyValue: props[movedKey] ? props[movedKey].value : 'missing'
        };
      };
      sublayerLink.keptInstance = readMoved(keptInst);
      sublayerLink.editedInstance = readMoved(editedInst);
      var freshInst = instanceOf(lc);
      attempt(sublayerLink, 'setPropertyAfterMove', function () { setProp(freshInst, movedKey, 'Set after move'); });
      sublayerLink.freshInstance = readMoved(freshInst);
      attempt(sublayerLink, 'clearLinkInSlot', function () { moved.componentPropertyReferences = {}; });
      sublayerLink.movedRefsAfterClear = refsOf(moved);
      attempt(sublayerLink, 'relinkInSlot', function () { moved.componentPropertyReferences = { characters: movedKey }; });
      attempt(sublayerLink, 'deleteUnusedProperty', function () { lc.deleteComponentProperty(movedKey); });
      sublayerLink.keptInstanceAfterDelete = { text: byName(keptInst, 'Moved') ? byName(keptInst, 'Moved').characters : null };
      // Writing the lost text back by hand, as the workaround does
      var keptMoved = byName(keptInst, 'Moved');
      attempt(sublayerLink, 'writeBackInInstance', function () {
        keptMoved.characters = 'Written back';
        return byName(keptInst, 'Moved').characters;
      });
    } catch (e) {
      sublayerLink.error = errText(e);
    }
    results.checks.sublayerLink = sublayerLink;

    // 2. Which frames a SLOT property can be bound to
    var bindRefusals = {};
    try {
      var bc = makeComp('FN bind', 260, 220);
      var bSlot = bc.createSlot();
      bSlot.name = 'Main';
      var keyFor = function (name) { return bc.addComponentProperty(name, 'SLOT', ''); };
      var tryBind = function (name, node, key) {
        var rec = {};
        if (!node) { bindRefusals[name] = 'not found'; return; }
        try {
          node.componentPropertyReferences = { slotContentId: key };
          rec.bind = 'ok';
        } catch (e) {
          rec.bindError = errText(e);
        }
        try { rec.refs = refsOf(node); } catch (e) { rec.refsError = errText(e); }
        try { rec.criteriaHasIt = criteriaHas(bc, node); } catch (e) { rec.criteriaError = errText(e); }
        bindRefusals[name] = rec;
      };
      var inSlot = makeFrame('In slot');
      bSlot.appendChild(inSlot);
      tryBind('frameInSlot', inSlot, keyFor('In slot'));
      var outer = makeFrame('Outer');
      bc.appendChild(outer);
      var nested = makeFrame('Nested');
      outer.appendChild(nested);
      tryBind('frameNestedInPlainFrame', nested, keyFor('Nested'));
      var auto = makeFrame('Auto');
      bc.appendChild(auto);
      auto.layoutMode = 'VERTICAL';
      auto.appendChild(makeRect('Auto child'));
      tryBind('autoLayoutFrame', auto, keyFor('Auto'));
      var holder = makeFrame('Holder');
      bc.appendChild(holder);
      var held = bc.createSlot();
      held.name = 'Held';
      holder.appendChild(held);
      tryBind('frameHoldingSlot', holder, keyFor('Holder'));
      bindRefusals.heldAfter = { refs: refsOf(held), criteriaHasIt: criteriaHas(bc, held) };
      var other = makeComp('FN bind other', 20, 20);
      var nestedInst = instanceOf(other);
      bc.appendChild(nestedInst);
      tryBind('nestedInstance', nestedInst, keyFor('Nested instance'));
      tryBind('componentItself', bc, keyFor('Itself'));
      tryBind('frameOutsideComponent', makeFrame('Loose'), keyFor('Loose'));
      var plain = makeFrame('Plain');
      bc.appendChild(plain);
      var bInst = instanceOf(bc);
      tryBind('frameInInstance', byName(bInst, 'Plain'), keyFor('Plain'));
      bindRefusals.slotLayers = bc.findAllWithCriteria({ types: ['SLOT'] }).map(function (d) { return d.name; }).sort();
    } catch (e) {
      bindRefusals.error = errText(e);
    }
    results.checks.bindRefusals = bindRefusals;

    // 3. GRID and slots
    var slotsAndGrid = {};
    try {
      var gc = makeComp('FN grid slot', 200, 120);
      var gSlot = gc.createSlot();
      gSlot.name = 'Cell';
      slotsAndGrid.newSlotLayout = gSlot.layoutMode;
      attempt(slotsAndGrid, 'slotLayoutGrid', function () { gSlot.layoutMode = 'GRID'; });
      slotsAndGrid.slotLayoutAfterGrid = gSlot.layoutMode;
      attempt(slotsAndGrid, 'slotLayoutVertical', function () { gSlot.layoutMode = 'VERTICAL'; });
      // A GRID component with a rectangle and a slot as cells
      var gridComp = makeComp('FN grid comp', 240, 120);
      gridComp.layoutMode = 'GRID';
      gridComp.gridRowCount = 1;
      gridComp.gridColumnCount = 2;
      gridComp.appendChild(makeRect('First cell'));
      attempt(slotsAndGrid, 'createSlotInGrid', function () {
        var s = gridComp.createSlot();
        s.name = 'Cell slot';
        return s.parent ? s.parent.name : null;
      });
      var cellSlot = byName(gridComp, 'Cell slot');
      if (cellSlot) {
        slotsAndGrid.cellSlotColumn = cellSlot.gridColumnAnchorIndex;
        attempt(slotsAndGrid, 'widenGrid', function () { gridComp.gridColumnCount = 3; });
        attempt(slotsAndGrid, 'moveSlotCell', function () { cellSlot.setGridChildPosition(0, 2); });
        slotsAndGrid.cellSlotColumnAfterMove = cellSlot.gridColumnAnchorIndex;
        attempt(slotsAndGrid, 'slotCellFill', function () { cellSlot.layoutSizingHorizontal = 'FILL'; });
        var gInst = instanceOf(gridComp);
        var gInstSlot = byName(gInst, 'Cell slot');
        slotsAndGrid.instanceSlot = gInstSlot ? { type: gInstSlot.type, column: gInstSlot.gridColumnAnchorIndex } : 'not found';
        attempt(slotsAndGrid, 'appendToGridCellSlot', function () {
          gInstSlot.appendChild(makeRect('In cell'));
          return namesOf(gInstSlot);
        });
      }
      // A GRID frame as slot content, in the main component and in an instance
      var mainGrid = makeGrid('Grid in main');
      attempt(slotsAndGrid, 'gridIntoMainSlot', function () {
        gSlot.appendChild(mainGrid);
        return mainGrid.layoutMode;
      });
      var gcInst = instanceOf(gc);
      attempt(slotsAndGrid, 'gridIntoInstanceSlot', function () {
        var s = byName(gcInst, 'Cell');
        var g = makeGrid('Grid in instance');
        s.appendChild(g);
        return { children: namesOf(s), layoutMode: g.layoutMode };
      });
    } catch (e) {
      slotsAndGrid.error = errText(e);
    }
    results.checks.slotsAndGrid = slotsAndGrid;

    // 4. An instance with a slot of its own, put in another component's slot
    var nestedSlots = {};
    try {
      var innerComp = makeComp('FN inner', 80, 60);
      var innerSlot = innerComp.createSlot();
      innerSlot.name = 'Inner body';
      innerSlot.appendChild(makeRect('Dot'));
      var outerComp = makeComp('FN outer', 220, 160);
      var outerSlot = outerComp.createSlot();
      outerSlot.name = 'Outer body';
      attempt(nestedSlots, 'innerIntoMainSlot', function () {
        var i = instanceOf(innerComp);
        i.name = 'Inner in main';
        outerSlot.appendChild(i);
        return namesOf(outerSlot);
      });
      var readInner = async function (host, within) {
        var s = byName(within || host, 'Inner body');
        if (!s) return 'not found';
        return {
          type: s.type,
          refs: refsOf(s),
          children: namesOf(s),
          inCriteria: criteriaHas(host, s),
          rest: await restRead(within || host, 'Inner body')
        };
      };
      var slotNames = function (n) { return n.findAllWithCriteria({ types: ['SLOT'] }).map(function (d) { return d.name; }).sort(); };
      nestedSlots.inMain = await readInner(outerComp);
      nestedSlots.slotsInMain = slotNames(outerComp);
      var oInst = instanceOf(outerComp);
      nestedSlots.inheritedInInstance = await readInner(oInst);
      nestedSlots.slotsInInstance = slotNames(oInst);
      var inheritedInner = byName(oInst, 'Inner body');
      attempt(nestedSlots, 'appendToInheritedInnerSlot', function () {
        inheritedInner.appendChild(makeRect('Deep add'));
        return namesOf(inheritedInner);
      });
      var oInst2 = instanceOf(outerComp);
      var placed = instanceOf(innerComp);
      placed.name = 'Placed inner';
      attempt(nestedSlots, 'innerIntoInstanceSlot', function () {
        var s = byName(oInst2, 'Outer body');
        s.appendChild(placed);
        return namesOf(s);
      });
      nestedSlots.placedInInstanceSlot = await readInner(oInst2, placed);
      nestedSlots.slotsInSecondInstance = slotNames(oInst2);
      var placedSlot = byName(placed, 'Inner body');
      attempt(nestedSlots, 'appendToPlacedInnerSlot', function () {
        placedSlot.appendChild(makeRect('Placed add'));
        return namesOf(placedSlot);
      });
      var instancesOfInner = await innerComp.getInstancesAsync();
      nestedSlots.instancesOfInner = instancesOfInner.map(function (i) { return i.name + ' in ' + (i.parent ? i.parent.name : 'none'); }).sort();
      // Which of those are distinct nodes, and where each one is
      var underRoot = {};
      root.findAll(function (d) { return d.type === 'INSTANCE'; }).forEach(function (d) { underRoot[d.id] = true; });
      var seenIds = {};
      instancesOfInner.forEach(function (i) { seenIds[i.id] = (seenIds[i.id] || 0) + 1; });
      nestedSlots.instancesOfInnerIds = {
        returned: instancesOfInner.length,
        distinct: Object.keys(seenIds).length,
        detail: instancesOfInner.map(function (i) {
          var host = i.parent && i.parent.parent ? i.parent.parent.type : 'none';
          return (i.id.charAt(0) === 'I' ? 'sublayer ' : 'node ') + i.name + ' in ' + (i.parent ? i.parent.name : 'none') + ' of a ' + host +
            (i.removed ? ', removed' : '') + (underRoot[i.id] ? '' : ', not under the probe frame') +
            (seenIds[i.id] > 1 ? ', returned ' + seenIds[i.id] + ' times' : '');
        }).sort()
      };
    } catch (e) {
      nestedSlots.error = errText(e);
    }
    results.checks.nestedSlots = nestedSlots;

    // 5. clone() of a variant and of its set, when the variants share one slot property
    var cloneWithSlot = {};
    try {
      var cv1 = makeComp('Size=Small', 120, 60);
      var cv2 = makeComp('Size=Large', 160, 80);
      var cSet = figma.combineAsVariants([cv1, cv2], root);
      cSet.name = 'FN clone set';
      var cs1 = cv1.createSlot();
      cs1.name = 'Body';
      var cs2 = cv2.createSlot();
      cs2.name = 'Body';
      var sharedKey = cs1.componentPropertyReferences.slotContentId;
      var orphanKey = cs2.componentPropertyReferences.slotContentId;
      cs2.componentPropertyReferences = { slotContentId: sharedKey };
      cSet.deleteComponentProperty(orphanKey);
      cs1.appendChild(makeRect('Default'));
      // owner: the node whose componentPropertyDefinitions should hold the slot's property
      var readSlotCopy = async function (variant, owner) {
        var s = byName(variant, 'Body');
        if (!s) return 'not found';
        var refs = s.componentPropertyReferences;
        var defs = owner.componentPropertyDefinitions;
        return {
          type: s.type,
          refs: refsOf(s),
          children: namesOf(s),
          refIsOwnersSlotProperty: !!refs && !!refs.slotContentId && !!defs[refs.slotContentId] && defs[refs.slotContentId].type === 'SLOT',
          inCriteria: criteriaHas(variant, s),
          rest: await restRead(variant, 'Body')
        };
      };
      cloneWithSlot.original = await readSlotCopy(cv1, cSet);
      var vCopy = cv1.clone();
      extras.push(vCopy);
      cloneWithSlot.variantCopy = {
        type: vCopy.type,
        parentType: vCopy.parent ? vCopy.parent.type : null,
        slotProperties: slotPropertyCount(vCopy),
        slot: await readSlotCopy(vCopy, vCopy)
      };
      var copyInst = vCopy.createInstance();
      root.appendChild(copyInst);
      var copyInstSlot = byName(copyInst, 'Body');
      cloneWithSlot.variantCopyInstanceSlot = copyInstSlot ? { type: copyInstSlot.type, children: namesOf(copyInstSlot) } : 'not found';
      var setCopy = cSet.clone();
      extras.push(setCopy);
      cloneWithSlot.setCopy = {
        parentType: setCopy.parent ? setCopy.parent.type : null,
        slotProperties: slotPropertyCount(setCopy),
        variants: []
      };
      for (var ci = 0; ci < setCopy.children.length; ci++) {
        cloneWithSlot.setCopy.variants.push(await readSlotCopy(setCopy.children[ci], setCopy));
      }
      var setCopyKeys = setCopy.children.map(function (v) {
        var s = byName(v, 'Body');
        return s && s.componentPropertyReferences ? s.componentPropertyReferences.slotContentId || null : null;
      });
      cloneWithSlot.setCopy.variantsShareOneProperty = setCopyKeys.length === 2 && !!setCopyKeys[0] && setCopyKeys[0] === setCopyKeys[1];
      cloneWithSlot.setCopy.usesOriginalKey = setCopyKeys[0] === sharedKey;
    } catch (e) {
      cloneWithSlot.error = errText(e);
    }
    results.checks.cloneWithSlot = cloneWithSlot;

    // 6. What a JSON_REST_V1 export gives for a slot and its children
    var restExport = {};
    try {
      var rc = makeComp('FN rest', 200, 120);
      var rSlot = rc.createSlot();
      rSlot.name = 'Body';
      rSlot.appendChild(makeRect('Default'));
      var rKey = rSlot.componentPropertyReferences.slotContentId;
      var untouched = instanceOf(rc);
      var edited = instanceOf(rc);
      byName(edited, 'Body').appendChild(makeRect('Added'));
      restExport.mainComponent = await restRead(rc, 'Body');
      restExport.untouchedInstance = await restRead(untouched, 'Body');
      restExport.editedInstance = await restRead(edited, 'Body');
      var pv = edited.componentProperties[rKey];
      restExport.pluginPropertyValue = pv ? { type: pv.type, value: pv.value } : 'missing';
      var editedJson = await edited.exportAsync({ format: 'JSON_REST_V1' });
      var restProps = editedJson.document.componentProperties || null;
      restExport.restInstanceProperty = restProps && restProps[rKey] ? restProps[rKey] : (restProps ? Object.keys(restProps) : null);
    } catch (e) {
      restExport.error = errText(e);
    }
    results.checks.restExport = restExport;

    // 7. What an instance's slot shows after a variant switch, for each kind of edit
    var variantSwitch = {};
    try {
      var GREY = { r: 0.6, g: 0.6, b: 0.6 };
      var BLUE = { r: 0, g: 0.4, b: 1 };
      var RED = { r: 1, g: 0, b: 0 };
      var GREEN = { r: 0, g: 0.8, b: 0.2 };
      var vRest = makeComp('State=rest', 120, 60);
      var vPressed = makeComp('State=pressed', 120, 60);
      var vSet = figma.combineAsVariants([vRest, vPressed], root);
      vSet.name = 'FN switch set';
      var iconRest = vRest.createSlot();
      iconRest.name = 'Icon';
      var iconPressed = vPressed.createSlot();
      iconPressed.name = 'Icon';
      var iconKey = iconRest.componentPropertyReferences.slotContentId;
      var iconOrphan = iconPressed.componentPropertyReferences.slotContentId;
      iconPressed.componentPropertyReferences = { slotContentId: iconKey };
      vSet.deleteComponentProperty(iconOrphan);
      iconRest.appendChild(makeRect('Glyph', GREY));
      iconPressed.appendChild(makeRect('Glyph', BLUE));
      variantSwitch.slotLayout = iconRest.layoutMode;
      var readIcon = function (inst) {
        var s = byName(inst, 'Icon');
        var g = s ? byName(s, 'Glyph') : null;
        return {
          state: inst.componentProperties.State ? inst.componentProperties.State.value : null,
          children: namesOf(s),
          glyphFill: hexOf(g),
          glyphX: g ? g.x : null
        };
      };
      var edits = {
        untouched: function () {},
        replaced: function (s) { byName(s, 'Glyph').remove(); s.appendChild(makeRect('Swapped', GREY)); },
        glyphRecolored: function (s) { byName(s, 'Glyph').fills = [{ type: 'SOLID', color: RED }]; },
        glyphMoved: function (s) { byName(s, 'Glyph').x = 7; },
        childAdded: function (s) { s.appendChild(makeRect('Extra', GREY)); },
        emptied: function (s) { byName(s, 'Glyph').remove(); }
      };
      var editNames = Object.keys(edits);
      for (var ei = 0; ei < editNames.length; ei++) {
        var rec = {};
        var vi = instanceOf(vRest);
        try { edits[editNames[ei]](byName(vi, 'Icon')); rec.edit = 'ok'; } catch (e) { rec.editError = errText(e); }
        rec.before = readIcon(vi);
        try { vi.setProperties({ State: 'pressed' }); rec.toPressed = 'ok'; } catch (e) { rec.toPressedError = errText(e); }
        rec.pressed = readIcon(vi);
        try { vi.setProperties({ State: 'rest' }); rec.backToRest = 'ok'; } catch (e) { rec.backToRestError = errText(e); }
        rec.restAgain = readIcon(vi);
        variantSwitch[editNames[ei]] = rec;
      }
      // The main component's default child changes after instances exist: which instances follow
      var followers = {};
      for (var fi = 0; fi < editNames.length; fi++) {
        var fInst = instanceOf(vRest);
        try { edits[editNames[fi]](byName(fInst, 'Icon')); } catch (e) { followers[editNames[fi] + 'EditError'] = errText(e); }
        followers[editNames[fi]] = fInst;
      }
      iconRest.findOne(function (d) { return d.name === 'Glyph'; }).fills = [{ type: 'SOLID', color: GREEN }];
      variantSwitch.afterMainRecolor = {};
      for (var fj = 0; fj < editNames.length; fj++) {
        variantSwitch.afterMainRecolor[editNames[fj]] = readIcon(followers[editNames[fj]]);
      }
      // A size change and a new child in the main slot: tells an override on one field from a slot that stopped following
      iconRest.findOne(function (d) { return d.name === 'Glyph'; }).resize(20, 10);
      iconRest.appendChild(makeRect('Badge', GREY));
      variantSwitch.afterMainResizeAndAdd = {};
      for (var fk = 0; fk < editNames.length; fk++) {
        var fSlot = byName(followers[editNames[fk]], 'Icon');
        var fGlyph = fSlot ? byName(fSlot, 'Glyph') : null;
        variantSwitch.afterMainResizeAndAdd[editNames[fk]] = { children: namesOf(fSlot), glyphWidth: fGlyph ? fGlyph.width : null };
      }
    } catch (e) {
      variantSwitch.error = errText(e);
    }
    results.checks.variantSwitch = variantSwitch;

    // 8. Which layers an instance can move
    var instanceMoves = {};
    try {
      var mc = makeComp('FN moves', 260, 220);
      var freeRect = makeRect('Free');
      mc.appendChild(freeRect);
      freeRect.x = 10;
      freeRect.y = 10;
      var stack = makeFrame('Stack');
      mc.appendChild(stack);
      stack.layoutMode = 'VERTICAL';
      stack.appendChild(makeRect('Flow'));
      var pinned = makeRect('Pinned');
      stack.appendChild(pinned);
      pinned.layoutPositioning = 'ABSOLUTE';
      pinned.x = 5;
      pinned.y = 5;
      // A slot with no auto layout, stretched vertically, holding a default child
      var freeSlot = mc.createSlot();
      freeSlot.name = 'Free slot';
      attempt(instanceMoves, 'freeSlotNoLayout', function () { freeSlot.layoutMode = 'NONE'; });
      attempt(instanceMoves, 'freeSlotStretch', function () { freeSlot.constraints = { horizontal: 'MIN', vertical: 'STRETCH' }; });
      freeSlot.appendChild(makeRect('Slot default'));
      // A slot with auto layout, holding an absolutely placed default child
      var stackSlot = mc.createSlot();
      stackSlot.name = 'Stack slot';
      stackSlot.layoutMode = 'VERTICAL';
      stackSlot.appendChild(makeRect('Stack flow'));
      var slotPinned = makeRect('Slot pinned');
      stackSlot.appendChild(slotPinned);
      attempt(instanceMoves, 'slotChildAbsolute', function () { slotPinned.layoutPositioning = 'ABSOLUTE'; });
      instanceMoves.slotLayouts = { free: freeSlot.layoutMode, stack: stackSlot.layoutMode };
      // A slot with no auto layout and its constraints left as created
      var plainSlot = mc.createSlot();
      plainSlot.name = 'Plain slot';
      plainSlot.appendChild(makeRect('Plain default'));
      instanceMoves.plainSlotSetup = { layoutMode: plainSlot.layoutMode, constraints: plainSlot.constraints };
      var mi = instanceOf(mc);
      var tryMove = function (name, node) {
        if (!node) { instanceMoves[name] = 'not found'; return; }
        var rec = {};
        var x0 = node.x;
        try { node.x = x0 + 9; rec.move = 'ok'; } catch (e) { rec.moveError = errText(e); }
        rec.dx = node.x - x0;
        instanceMoves[name] = rec;
      };
      tryMove('plainChild', byName(mi, 'Free'));
      tryMove('autoLayoutChild', byName(mi, 'Flow'));
      tryMove('absoluteChild', byName(mi, 'Pinned'));
      tryMove('freeSlotDefault', byName(mi, 'Slot default'));
      tryMove('stackSlotAbsoluteDefault', byName(mi, 'Slot pinned'));
      var slotAdded = makeRect('Slot added');
      byName(mi, 'Free slot').appendChild(slotAdded);
      tryMove('freeSlotAdded', slotAdded);
      var stackAdded = makeRect('Stack added');
      byName(mi, 'Stack slot').appendChild(stackAdded);
      attempt(instanceMoves, 'stackAddedAbsolute', function () { stackAdded.layoutPositioning = 'ABSOLUTE'; });
      tryMove('stackSlotAddedAbsolute', stackAdded);
      tryMove('plainSlotDefault', byName(mi, 'Plain default'));
      tryMove('stackSlotFlowDefault', byName(mi, 'Stack flow'));
    } catch (e) {
      instanceMoves.error = errText(e);
    }
    results.checks.instanceMoves = instanceMoves;

    // 9. Instances that getInstancesAsync() returns from outside the page tree, step by step
    var instancesOffPage = {};
    try {
      var tInner = makeComp('FN tally inner', 60, 60);
      var tInnerSlot = tInner.createSlot();
      tInnerSlot.name = 'Tally inner body';
      var tOuter = makeComp('FN tally outer', 220, 140);
      var tSlot = tOuter.createSlot();
      tSlot.name = 'Tally body';
      var topOf = function (n) {
        var top = n;
        for (var hops = 0; top.parent && hops < 100; hops++) top = top.parent;
        return top;
      };
      var idKind = function (n) { return n.id.charAt(0) === 'I' ? 'sublayer' : 'node'; };
      var tally = async function (label) {
        var found = await tInner.getInstancesAsync();
        var off = [];
        for (var k = 0; k < found.length; k++) {
          var top = topOf(found[k]);
          if (top.type === 'DOCUMENT') continue;
          offTops.push(top);
          var looked = await figma.getNodeByIdAsync(top.id);
          off.push(idKind(found[k]) + ' ' + found[k].name + ' under a parentless ' + idKind(top) + ' ' + top.type + ' ' + top.name +
            (top.removed ? ', removed' : '') + (looked === top ? ', found by id' : looked ? ', id finds another object' : ', id finds nothing') +
            ', slot refs ' + JSON.stringify(refsOf(top)));
        }
        instancesOffPage[label] = { total: found.length, onPage: found.length - off.length, offPage: off.sort() };
      };
      var first = instanceOf(tInner);
      first.name = 'Tally in main';
      tSlot.appendChild(first);
      await tally('mainSlotOnly');
      var o1 = instanceOf(tOuter);
      await tally('plusUntouchedInstance');
      var o2 = instanceOf(tOuter);
      await tally('plusSecondUntouchedInstance');
      var placedA = instanceOf(tInner);
      placedA.name = 'Placed A';
      byName(o2, 'Tally body').appendChild(placedA);
      await tally('placedInSecondInstance');
      var placedB = instanceOf(tInner);
      placedB.name = 'Placed B';
      byName(o2, 'Tally body').appendChild(placedB);
      await tally('secondPlacedInSecondInstance');
      byName(o1, 'Tally inner body').appendChild(makeRect('Deep add'));
      await tally('innerSlotEditedInFirstInstance');
      o2.remove();
      await tally('secondInstanceRemoved');
      o1.remove();
      await tally('firstInstanceRemoved');
    } catch (e) {
      instancesOffPage.error = errText(e);
    }
    results.checks.instancesOffPage = instancesOffPage;

    // 10. The clone entry's safe pattern on a variant with a slot: move the copy into the set, rename it, then copy
    // each direct child's componentPropertyReferences from the original variant
    var cloneIntoSet = {};
    try {
      var kv1 = makeComp('Size=Small', 120, 60);
      var kv2 = makeComp('Size=Large', 160, 80);
      var kSet = figma.combineAsVariants([kv1, kv2], root);
      kSet.name = 'FN clone into set';
      var ks1 = kv1.createSlot();
      ks1.name = 'Body';
      var ks2 = kv2.createSlot();
      ks2.name = 'Body';
      var kKey = ks1.componentPropertyReferences.slotContentId;
      var kOrphan = ks2.componentPropertyReferences.slotContentId;
      ks2.componentPropertyReferences = { slotContentId: kKey };
      kSet.deleteComponentProperty(kOrphan);
      ks1.appendChild(makeRect('Default'));
      var kCopy = kv1.clone();
      extras.push(kCopy);
      attempt(cloneIntoSet, 'moveIntoSet', function () { kSet.appendChild(kCopy); kCopy.name = 'Size=Medium'; });
      cloneIntoSet.slotPropertiesAfterMove = slotPropertyCount(kSet);
      var kCopyBody = byName(kCopy, 'Body');
      cloneIntoSet.copyBodyBefore = { refs: refsOf(kCopyBody), inCriteria: criteriaHas(kSet, kCopyBody) };
      cloneIntoSet.copyRefs = {};
      for (var kc = 0; kc < kCopy.children.length; kc++) {
        var kChild = kCopy.children[kc];
        var kSource = kv1.findChild(function (n) { return n.name === kChild.name; });
        if (kSource && kSource.componentPropertyReferences) {
          attempt(cloneIntoSet.copyRefs, kChild.name, function () { kChild.componentPropertyReferences = kSource.componentPropertyReferences; });
        }
      }
      cloneIntoSet.copyBodyAfter = {
        refs: refsOf(kCopyBody),
        sameKey: !!kCopyBody.componentPropertyReferences && kCopyBody.componentPropertyReferences.slotContentId === kKey,
        inCriteria: criteriaHas(kSet, kCopyBody),
        children: namesOf(kCopyBody),
        rest: await restRead(kCopy, 'Body')
      };
      cloneIntoSet.slotPropertiesAfterBind = slotPropertyCount(kSet);
      // Matching children by path would also reach the layer inside the slot
      var kDefault = byName(kCopyBody, 'Default');
      attempt(cloneIntoSet, 'refsOnLayerInsideSlot', function () { kDefault.componentPropertyReferences = {}; });
      var kInst = instanceOf(kCopy);
      var kInstBody = byName(kInst, 'Body');
      cloneIntoSet.copyInstance = kInstBody ? { type: kInstBody.type, children: namesOf(kInstBody) } : 'not found';
      var kSwitch = instanceOf(kv1);
      attempt(cloneIntoSet, 'switchToMedium', function () { kSwitch.setProperties({ Size: 'Medium' }); });
      var kSwitchBody = byName(kSwitch, 'Body');
      cloneIntoSet.switchedInstance = kSwitchBody ? { type: kSwitchBody.type, refs: refsOf(kSwitchBody), children: namesOf(kSwitchBody) } : 'not found';
      var kKeep = instanceOf(kv1);
      byName(kKeep, 'Body').appendChild(makeRect('Added'));
      attempt(cloneIntoSet, 'editedSwitchToMedium', function () { kKeep.setProperties({ Size: 'Medium' }); });
      var kKeepBody = byName(kKeep, 'Body');
      cloneIntoSet.editedSwitchedInstance = kKeepBody ? { type: kKeepBody.type, children: namesOf(kKeepBody) } : 'not found';
    } catch (e) {
      cloneIntoSet.error = errText(e);
    }
    results.checks.cloneIntoSet = cloneIntoSet;

    // 11. Every key componentProperties holds for a SLOT property, on an untouched and an edited instance
    var slotPropertyValue = {};
    try {
      var pvc = makeComp('FN slot value', 160, 80);
      var pvSlot = pvc.createSlot();
      pvSlot.name = 'Body';
      var pvKey = pvSlot.componentPropertyReferences.slotContentId;
      var describe = function (inst) {
        var p = inst.componentProperties[pvKey];
        if (!p) return 'missing';
        return {
          keys: Object.keys(p).sort(),
          type: p.type,
          hasValue: 'value' in p,
          valueType: typeof p.value,
          preferredValues: p.preferredValues === undefined ? 'undefined' : p.preferredValues
        };
      };
      var pvUntouched = instanceOf(pvc);
      var pvEdited = instanceOf(pvc);
      byName(pvEdited, 'Body').appendChild(makeRect('Added'));
      slotPropertyValue.untouched = describe(pvUntouched);
      slotPropertyValue.edited = describe(pvEdited);
    } catch (e) {
      slotPropertyValue.error = errText(e);
    }
    results.checks.slotPropertyValue = slotPropertyValue;

    // 12. A recoloured child, and a fill on the slot itself, through a variant switch and a main-component change.
    // The pressed variant's Glyph is wider and has a sibling, so the reads tell a slot that kept rest's content from
    // a fill carried over to pressed's Glyph
    var variantCarry = {};
    try {
      var cGrey = { r: 0.6, g: 0.6, b: 0.6 };
      var cBlue = { r: 0, g: 0.4, b: 1 };
      var cRed = { r: 1, g: 0, b: 0 };
      var wRest = makeComp('State=rest', 120, 60);
      var wPressed = makeComp('State=pressed', 120, 60);
      var wSet = figma.combineAsVariants([wRest, wPressed], root);
      wSet.name = 'FN carry set';
      var wIconRest = wRest.createSlot();
      wIconRest.name = 'Icon';
      var wIconPressed = wPressed.createSlot();
      wIconPressed.name = 'Icon';
      var wKey = wIconRest.componentPropertyReferences.slotContentId;
      var wOrphan = wIconPressed.componentPropertyReferences.slotContentId;
      wIconPressed.componentPropertyReferences = { slotContentId: wKey };
      wSet.deleteComponentProperty(wOrphan);
      wIconRest.appendChild(makeRect('Glyph', cGrey));
      var wWide = makeRect('Glyph', cBlue);
      wWide.resize(14, 10);
      wIconPressed.appendChild(wWide);
      wIconPressed.appendChild(makeRect('Pressed only', cBlue));
      var readW = function (inst) {
        var s = byName(inst, 'Icon');
        var g = s ? byName(s, 'Glyph') : null;
        return {
          state: inst.componentProperties.State ? inst.componentProperties.State.value : null,
          children: namesOf(s),
          glyphFill: hexOf(g),
          glyphWidth: g ? g.width : null,
          slotFill: hexOf(s)
        };
      };
      var wEdits = {
        untouched: function () {},
        glyphRecolored: function (s) { byName(s, 'Glyph').fills = [{ type: 'SOLID', color: cRed }]; },
        slotFilled: function (s) { s.fills = [{ type: 'SOLID', color: cRed }]; }
      };
      var wNames = Object.keys(wEdits);
      var wFollowers = {};
      for (var wi = 0; wi < wNames.length; wi++) {
        var wRec = {};
        var wInst = instanceOf(wRest);
        try { wEdits[wNames[wi]](byName(wInst, 'Icon')); wRec.edit = 'ok'; } catch (e) { wRec.editError = errText(e); }
        wRec.before = readW(wInst);
        try { wInst.setProperties({ State: 'pressed' }); wRec.toPressed = 'ok'; } catch (e) { wRec.toPressedError = errText(e); }
        wRec.pressed = readW(wInst);
        variantCarry[wNames[wi]] = wRec;
        var wFollower = instanceOf(wRest);
        try { wEdits[wNames[wi]](byName(wFollower, 'Icon')); } catch (e) { variantCarry[wNames[wi] + 'FollowerEditError'] = errText(e); }
        wFollowers[wNames[wi]] = wFollower;
      }
      wIconRest.appendChild(makeRect('Badge', cGrey));
      variantCarry.afterMainAdd = {};
      for (var wj = 0; wj < wNames.length; wj++) {
        variantCarry.afterMainAdd[wNames[wj]] = namesOf(byName(wFollowers[wNames[wj]], 'Icon'));
      }
    } catch (e) {
      variantCarry.error = errText(e);
    }
    results.checks.variantCarry = variantCarry;

    // 13. Moves the instanceMoves check didn't cover: the STRETCH constraint read back, layers nested in a frame or
    // an instance inside a slot, and a flow child of an untouched auto-layout slot, and whether that write detaches it
    var moreMoves = {};
    try {
      var nmInner = makeComp('FN moves inner', 40, 40);
      nmInner.appendChild(makeRect('Inner rect'));
      var nm = makeComp('FN more moves', 260, 220);
      var nmFree = nm.createSlot();
      nmFree.name = 'Free slot';
      attempt(moreMoves, 'setStretch', function () { nmFree.constraints = { horizontal: 'MIN', vertical: 'STRETCH' }; });
      moreMoves.freeSlotConstraints = nmFree.constraints;
      var nmHolder = makeFrame('Holder');
      nmFree.appendChild(nmHolder);
      nmHolder.appendChild(makeRect('Nested'));
      var nmInnerInst = instanceOf(nmInner);
      nmFree.appendChild(nmInnerInst);
      var nmStack = nm.createSlot();
      nmStack.name = 'Stack slot';
      nmStack.layoutMode = 'VERTICAL';
      nmStack.appendChild(makeRect('Stack flow'));
      var tryMoveMore = function (name, node) {
        if (!node) { moreMoves[name] = 'not found'; return; }
        var rec = {};
        var x0 = node.x;
        try { node.x = x0 + 9; rec.move = 'ok'; } catch (e) { rec.moveError = errText(e); }
        rec.dx = node.x - x0;
        moreMoves[name] = rec;
      };
      var nmMoved = instanceOf(nm);
      tryMoveMore('nestedInFrame', byName(nmMoved, 'Nested'));
      tryMoveMore('nestedInInstance', byName(nmMoved, 'Inner rect'));
      var nmFlow = instanceOf(nm);
      tryMoveMore('untouchedFlowChild', byName(nmFlow, 'Stack flow'));
      var nmControl = instanceOf(nm);
      nmStack.appendChild(makeRect('Main later'));
      moreMoves.afterMainAdd = {
        flowChildWritten: namesOf(byName(nmFlow, 'Stack slot')),
        control: namesOf(byName(nmControl, 'Stack slot'))
      };
    } catch (e) {
      moreMoves.error = errText(e);
    }
    results.checks.moreMoves = moreMoves;

    // 14. getInstancesAsync() for a component with no slot of its own: after an added child, a removed, recoloured
    // or moved inherited instance, resetSlot(), removing every outer instance, and a 250 ms wait
    var offPageMore = {};
    try {
      var pInner = makeComp('FN plain inner', 40, 40);
      pInner.appendChild(makeRect('Plain rect'));
      var pOuter = makeComp('FN plain outer', 220, 140);
      var pSlot = pOuter.createSlot();
      pSlot.name = 'Plain body';
      var pFirst = instanceOf(pInner);
      pFirst.name = 'Plain in main';
      pSlot.appendChild(pFirst);
      var pTop = function (n) {
        var top = n;
        for (var hops = 0; top.parent && hops < 100; hops++) top = top.parent;
        return top;
      };
      var pTally = async function (label) {
        var found = await pInner.getInstancesAsync();
        var off = [];
        for (var k = 0; k < found.length; k++) {
          var top = pTop(found[k]);
          if (top.type === 'DOCUMENT') continue;
          offTops.push(top);
          off.push(found[k].name + ' under a parentless ' + top.type + ' ' + top.name + (top.removed ? ', removed' : ''));
        }
        offPageMore[label] = { total: found.length, onPage: found.length - off.length, offPage: off.sort() };
      };
      var q = [];
      for (var qi = 0; qi < 5; qi++) q.push(instanceOf(pOuter));
      await pTally('untouched');
      var pAdded = instanceOf(pInner);
      pAdded.name = 'Plain added';
      byName(q[0], 'Plain body').appendChild(pAdded);
      await pTally('childAdded');
      byName(q[1], 'Plain in main').remove();
      await pTally('inheritedRemoved');
      byName(q[2], 'Plain in main').fills = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }];
      await pTally('inheritedRecolored');
      byName(q[3], 'Plain in main').x = 5;
      await pTally('inheritedMoved');
      attempt(offPageMore, 'resetFirst', function () { byName(q[0], 'Plain body').resetSlot(); });
      await pTally('childAddedThenReset');
      for (var qr = 0; qr < q.length; qr++) q[qr].remove();
      await pTally('allOuterRemoved');
      await new Promise(function (resolve) { setTimeout(resolve, 250); });
      await pTally('after250ms');
    } catch (e) {
      offPageMore.error = errText(e);
    }
    results.checks.offPageMore = offPageMore;

    // 15. More kinds of edit inside an instance's slot, through a variant switch and main-component changes inside
    // and outside the slot. The slot has vertical auto layout, so an x write on its child doesn't move it
    var editKinds = {};
    try {
      var eGrey = { r: 0.6, g: 0.6, b: 0.6 };
      var eBlue = { r: 0, g: 0.4, b: 1 };
      var eGreen = { r: 0, g: 0.8, b: 0.2 };
      var chip = makeComp('FN chip', 60, 20);
      var chipKey = chip.addComponentProperty('Chip text', 'TEXT', 'Chip default');
      var chipLabel = makeText('Chip label', 'Chip default');
      chip.appendChild(chipLabel);
      chipLabel.componentPropertyReferences = { characters: chipKey };
      var eRest = makeComp('State=rest', 160, 120);
      var ePressed = makeComp('State=pressed', 160, 120);
      var eSet = figma.combineAsVariants([eRest, ePressed], root);
      eSet.name = 'FN edit kinds set';
      var eIconRest = eRest.createSlot();
      eIconRest.name = 'Icon';
      var eIconPressed = ePressed.createSlot();
      eIconPressed.name = 'Icon';
      var eKey = eIconRest.componentPropertyReferences.slotContentId;
      var eOrphan = eIconPressed.componentPropertyReferences.slotContentId;
      eIconPressed.componentPropertyReferences = { slotContentId: eKey };
      eSet.deleteComponentProperty(eOrphan);
      var fillVariant = function (v, s, glyphColor, glyphWidth, labelText) {
        v.appendChild(makeRect('Backdrop', eGrey));
        s.layoutMode = 'VERTICAL';
        var g = makeRect('Glyph', glyphColor);
        g.resize(glyphWidth, 10);
        s.appendChild(g);
        s.appendChild(makeText('Label', labelText));
        var c = instanceOf(chip);
        c.name = 'Chip';
        s.appendChild(c);
      };
      fillVariant(eRest, eIconRest, eGrey, 10, 'Rest label');
      fillVariant(ePressed, eIconPressed, eBlue, 14, 'Pressed label');
      eIconPressed.appendChild(makeRect('Pressed only', eBlue));
      var readE = function (inst) {
        var s = byName(inst, 'Icon');
        var g = s ? byName(s, 'Glyph') : null;
        var l = s ? byName(s, 'Label') : null;
        var cl = s ? byName(s, 'Chip label') : null;
        return {
          state: inst.componentProperties.State ? inst.componentProperties.State.value : null,
          children: namesOf(s),
          glyphWidth: g ? g.width : null,
          glyphVisible: g ? g.visible : null,
          glyphOpacity: g ? Math.round(g.opacity * 100) / 100 : null,
          labelText: l ? l.characters : null,
          chipText: cl ? cl.characters : null
        };
      };
      var eEdits = {
        untouched: function () {},
        childAdded: function (s) { s.appendChild(makeRect('Extra', eGrey)); },
        textEdited: function (s) { byName(s, 'Label').characters = 'Edited label'; },
        hidden: function (s) { byName(s, 'Glyph').visible = false; },
        opacity: function (s) { byName(s, 'Glyph').opacity = 0.5; },
        resized: function (s) { byName(s, 'Glyph').resize(12, 10); },
        nestedPropSet: function (s) { setProp(byName(s, 'Chip'), chipKey, 'Chip edited'); },
        flowXWrite: function (s) { var g = byName(s, 'Glyph'); var x0 = g.x; g.x = x0 + 9; return { dx: g.x - x0 }; }
      };
      var eNames = Object.keys(eEdits);
      var eFollowers = {};
      for (var en = 0; en < eNames.length; en++) {
        var eRec = {};
        var eInst = instanceOf(eRest);
        try {
          var eOut = eEdits[eNames[en]](byName(eInst, 'Icon'));
          eRec.edit = eOut === undefined ? 'ok' : eOut;
        } catch (e) { eRec.editError = errText(e); }
        eRec.before = readE(eInst);
        try { eInst.setProperties({ State: 'pressed' }); eRec.toPressed = 'ok'; } catch (e) { eRec.toPressedError = errText(e); }
        eRec.pressed = readE(eInst);
        editKinds[eNames[en]] = eRec;
        var eFollower = instanceOf(eRest);
        try { eEdits[eNames[en]](byName(eFollower, 'Icon')); } catch (e) { editKinds[eNames[en] + 'FollowerEditError'] = errText(e); }
        eFollowers[eNames[en]] = eFollower;
      }
      // Main-component changes: a recolour outside the slot, then a new child in the slot
      byName(eRest, 'Backdrop').fills = [{ type: 'SOLID', color: eGreen }];
      eIconRest.appendChild(makeRect('Badge', eGrey));
      editKinds.afterMainChanges = {};
      for (var em = 0; em < eNames.length; em++) {
        var ef = eFollowers[eNames[em]];
        editKinds.afterMainChanges[eNames[em]] = { slotChildren: namesOf(byName(ef, 'Icon')), backdropFill: hexOf(byName(ef, 'Backdrop')) };
      }
    } catch (e) {
      editKinds.error = errText(e);
    }
    results.checks.editKinds = editKinds;

    // 16. The sublayer entry's workaround in its own order: read each instance's text, move the linked layer into the
    // slot, write the text back, delete the property. Then a child added to the main slot: which instances get it
    var writeBackFollow = {};
    try {
      var wb = makeComp('FN write back', 200, 120);
      var wbSlot = wb.createSlot();
      wbSlot.name = 'Body';
      wbSlot.appendChild(makeRect('Default'));
      var wbKey = wb.addComponentProperty('Caption', 'TEXT', 'Caption default');
      var wbText = makeText('Caption', 'Caption default');
      wb.appendChild(wbText);
      wbText.componentPropertyReferences = { characters: wbKey };
      var wbWritten = instanceOf(wb);
      setProp(wbWritten, wbKey, 'Written value');
      var wbSameText = instanceOf(wb); // keeps the default text, so its write-back writes the text it already shows
      var wbNotWritten = instanceOf(wb);
      setProp(wbNotWritten, wbKey, 'Lost value');
      var wbControl = instanceOf(wb);
      var wbSaved = {
        written: byName(wbWritten, 'Caption').characters,
        sameText: byName(wbSameText, 'Caption').characters,
        notWritten: byName(wbNotWritten, 'Caption').characters
      };
      writeBackFollow.saved = wbSaved;
      attempt(writeBackFollow, 'moveIntoSlot', function () { wbSlot.appendChild(wbText); });
      writeBackFollow.shownAfterMove = {
        written: byName(wbWritten, 'Caption') ? byName(wbWritten, 'Caption').characters : null,
        sameText: byName(wbSameText, 'Caption') ? byName(wbSameText, 'Caption').characters : null
      };
      attempt(writeBackFollow, 'writeBack', function () { byName(wbWritten, 'Caption').characters = wbSaved.written; });
      attempt(writeBackFollow, 'writeSameText', function () { byName(wbSameText, 'Caption').characters = wbSaved.sameText; });
      attempt(writeBackFollow, 'deleteProperty', function () { wb.deleteComponentProperty(wbKey); });
      wbSlot.appendChild(makeRect('Main later'));
      var readWb = function (inst) {
        var c = byName(inst, 'Caption');
        return { slotChildren: namesOf(byName(inst, 'Body')), caption: c ? c.characters : null };
      };
      writeBackFollow.after = {
        written: readWb(wbWritten),
        sameText: readWb(wbSameText),
        notWritten: readWb(wbNotWritten),
        control: readWb(wbControl)
      };
    } catch (e) {
      writeBackFollow.error = errText(e);
    }
    results.checks.writeBackFollow = writeBackFollow;

    // 17. The type a cloned variant's slot reads in the same run after the clone entry's safe pattern binds it again:
    // through the object the code held, through getNodeByIdAsync() and through a new search
    var cloneTypeRead = {};
    try {
      var ct1 = makeComp('Size=Small', 120, 60);
      var ct2 = makeComp('Size=Large', 160, 80);
      var ctSet = figma.combineAsVariants([ct1, ct2], root);
      ctSet.name = 'FN clone type read';
      var cs1 = ct1.createSlot();
      cs1.name = 'Body';
      var cs2 = ct2.createSlot();
      cs2.name = 'Body';
      var ctKey = cs1.componentPropertyReferences.slotContentId;
      var ctOrphan = cs2.componentPropertyReferences.slotContentId;
      cs2.componentPropertyReferences = { slotContentId: ctKey };
      ctSet.deleteComponentProperty(ctOrphan);
      cs1.appendChild(makeRect('Default'));
      var ctCopy = ct1.clone();
      extras.push(ctCopy);
      ctSet.appendChild(ctCopy);
      ctCopy.name = 'Size=Medium';
      var ctHeld = byName(ctCopy, 'Body');
      cloneTypeRead.before = { type: ctHeld.type, refs: refsOf(ctHeld) };
      for (var ck = 0; ck < ctCopy.children.length; ck++) {
        var ctChild = ctCopy.children[ck];
        var ctSource = ct1.findChild(function (n) { return n.name === ctChild.name; });
        if (ctSource && ctSource.componentPropertyReferences) ctChild.componentPropertyReferences = ctSource.componentPropertyReferences;
      }
      var ctById = await figma.getNodeByIdAsync(ctHeld.id);
      var ctFound = byName(ctCopy, 'Body');
      cloneTypeRead.after = {
        heldType: ctHeld.type,
        byIdType: ctById ? ctById.type : null,
        byIdSameObject: ctById === ctHeld,
        searchType: ctFound ? ctFound.type : null,
        searchSameObject: ctFound === ctHeld,
        refs: refsOf(ctHeld),
        sameKey: !!ctHeld.componentPropertyReferences && ctHeld.componentPropertyReferences.slotContentId === ctKey,
        inCriteria: criteriaHas(ctSet, ctHeld)
      };
      var ctInstBody = byName(instanceOf(ctCopy), 'Body');
      cloneTypeRead.instanceBodyType = ctInstBody ? ctInstBody.type : null;
    } catch (e) {
      cloneTypeRead.error = errText(e);
    }
    results.checks.cloneTypeRead = cloneTypeRead;

    // 18. A nested slot filled through an outer instance, then a child added to the outer main slot and one to the
    // nested component's main slot: which of them reach the filled instance and an untouched one
    var nestedFollow = {};
    try {
      var nfInner = makeComp('FN follow inner', 80, 60);
      var nfInnerSlot = nfInner.createSlot();
      nfInnerSlot.name = 'Follow inner body';
      nfInnerSlot.appendChild(makeRect('Dot'));
      var nfOuter = makeComp('FN follow outer', 220, 160);
      var nfOuterSlot = nfOuter.createSlot();
      nfOuterSlot.name = 'Follow outer body';
      var nfFirst = instanceOf(nfInner);
      nfFirst.name = 'Follow inner in main';
      nfOuterSlot.appendChild(nfFirst);
      var nfFilled = instanceOf(nfOuter);
      var nfControl = instanceOf(nfOuter);
      attempt(nestedFollow, 'fillNested', function () { byName(nfFilled, 'Follow inner body').appendChild(makeRect('Nested add')); });
      nfOuterSlot.appendChild(makeRect('Outer later'));
      nfInnerSlot.appendChild(makeRect('Inner later'));
      var readNf = function (inst) {
        return { outer: namesOf(byName(inst, 'Follow outer body')), inner: namesOf(byName(inst, 'Follow inner body')) };
      };
      nestedFollow.filled = readNf(nfFilled);
      nestedFollow.control = readNf(nfControl);
    } catch (e) {
      nestedFollow.error = errText(e);
    }
    results.checks.nestedFollow = nestedFollow;

    // 19. remove() on the parentless frames that held the copies in checks 9 and 14, after every outer instance there
    // was removed, and what getInstancesAsync() returns then. It also tidies those frames away
    var offPageRemove = {};
    try {
      var seenTop = {};
      var uniqueTops = offTops.filter(function (t) {
        if (seenTop[t.id]) return false;
        seenTop[t.id] = true;
        return true;
      });
      // Only parentless frames: anything else is left alone and listed
      offPageRemove.skipped = uniqueTops.filter(function (t) { return t.type !== 'FRAME' || t.parent; })
        .map(function (t) { return t.type + ' ' + t.name; }).sort();
      uniqueTops = uniqueTops.filter(function (t) { return t.type === 'FRAME' && !t.parent; });
      offPageRemove.frames = uniqueTops.map(function (t) { return t.type + ' ' + t.name; }).sort();
      var removeResults = [];
      for (var ti = 0; ti < uniqueTops.length; ti++) {
        var tTop = uniqueTops[ti];
        var tRec = tTop.name + ': ';
        try { tTop.remove(); tRec += 'removed'; } catch (e) { tRec += errText(e); }
        var tLook = await figma.getNodeByIdAsync(tTop.id);
        tRec += tLook ? ', id still finds it' : ', id finds nothing';
        removeResults.push(tRec);
      }
      offPageRemove.results = removeResults.sort();
      var countAfter = async function (comp) {
        if (!comp) return 'not made';
        var found = await comp.getInstancesAsync();
        var off = 0;
        var unreadable = 0;
        for (var k = 0; k < found.length; k++) {
          try {
            var top = found[k];
            for (var hops = 0; top.parent && hops < 100; hops++) top = top.parent;
            if (top.type !== 'DOCUMENT') off++;
          } catch (e) {
            unreadable++;
          }
        }
        return { total: found.length, offPage: off, unreadable: unreadable };
      };
      offPageRemove.tallyInnerAfter = await countAfter(tInner);
      offPageRemove.plainInnerAfter = await countAfter(pInner);
    } catch (e) {
      offPageRemove.error = errText(e);
    }
    results.checks.offPageRemove = offPageRemove;

    // 20. Builders often call createSlot() on each component and combine them afterwards. With the same slot name
    // and with different names: does the set get one SLOT property or one per variant, does a variant switch keep an
    // instance's slot content, and does the per-variant entry's fix (point every slot at one key, delete the rest) work
    var slotsBeforeCombine = {};
    var slotDefs = function (owner) {
      var defs = owner.componentPropertyDefinitions;
      return Object.keys(defs).filter(function (k) { return defs[k].type === 'SLOT'; });
    };
    var keyName = function (k) { return k.split('#')[0]; };
    var slotKey = function (slot) { return slot.componentPropertyReferences ? slot.componentPropertyReferences.slotContentId || null : null; };
    var beforeCombineCase = function (smallName, largeName) {
      var rec = {};
      var small = makeComp('Size=Small', 120, 60);
      var large = makeComp('Size=Large', 160, 80);
      var smallSlot = small.createSlot();
      smallSlot.name = smallName;
      smallSlot.appendChild(makeRect('Small default'));
      var largeSlot = large.createSlot();
      largeSlot.name = largeName;
      largeSlot.appendChild(makeRect('Large default'));
      var smallKey = slotDefs(small);
      var largeKey = slotDefs(large);
      rec.before = { small: smallKey.map(keyName), large: largeKey.map(keyName) };
      var set = figma.combineAsVariants([small, large], root);
      set.name = 'FN slots before combine';
      var smallRef = slotKey(smallSlot);
      var largeRef = slotKey(largeSlot);
      rec.afterCombine = {
        setSlotProperties: slotDefs(set).map(keyName).sort(),
        smallKeptItsKey: smallRef === smallKey[0],
        largeKeptItsKey: largeRef === largeKey[0],
        slotsShareAKey: !!smallRef && smallRef === largeRef
      };
      var switchCase = function (label) {
        var sw = {};
        var inst = instanceOf(small);
        try { byName(inst, smallName).appendChild(makeRect('Filler')); sw.fill = 'ok'; } catch (e) { sw.fillError = errText(e); }
        try { inst.setProperties({ Size: 'Large' }); sw.toLarge = 'ok'; } catch (e) { sw.toLargeError = errText(e); }
        // Find the slot by name: a rebound slot can read as FRAME (cloneTypeRead)
        var shown = inst.findOne(function (d) { return d.name === smallName || d.name === largeName; });
        sw.slotShown = shown ? shown.name : null;
        sw.afterSwitch = namesOf(shown);
        rec[label] = sw;
      };
      switchCase('switchBeforeFix');
      // The per-variant entry's fix, after combining; deleting a shared key would delete the only property
      if (rec.afterCombine.slotsShareAKey || !smallRef || !largeRef) {
        rec.fix = 'skipped';
      } else {
        attempt(rec, 'rebindLarge', function () { largeSlot.componentPropertyReferences = { slotContentId: smallRef }; });
        attempt(rec, 'deleteLargeProperty', function () { set.deleteComponentProperty(largeRef); });
        rec.afterFix = {
          setSlotProperties: slotDefs(set).map(keyName).sort(),
          slotsShareAKey: slotKey(largeSlot) === smallRef
        };
        switchCase('switchAfterFix');
      }
      return rec;
    };
    try { slotsBeforeCombine.sameName = beforeCombineCase('Body', 'Body'); } catch (e) { slotsBeforeCombine.sameNameError = errText(e); }
    try { slotsBeforeCombine.differentNames = beforeCombineCase('Body', 'Content'); } catch (e) { slotsBeforeCombine.differentNamesError = errText(e); }
    results.checks.slotsBeforeCombine = slotsBeforeCombine;
  } catch (e) { results.fatalError = errText(e); } finally {
    for (var xi = 0; xi < extras.length; xi++) {
      try { if (extras[xi] && !extras[xi].removed) extras[xi].remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'slot-limits';
var EXPECTED = {
  sublayerLink: {
    linkTextInSlotError: 'in set_componentPropertyReferences: Cannot set component property references on slot sublayer',
    linkVisibleInSlotError: 'in set_componentPropertyReferences: Cannot set component property references on slot sublayer',
    innerRefs: [],
    linkTextDeepInSlotError: 'in set_componentPropertyReferences: Cannot set component property references on slot sublayer',
    beforeMove: {
      keptText: 'Per instance',
      editedText: 'Edited instance'
    },
    moveLinkedIntoSlot: 'ok',
    afterMove: {
      movedParent: 'Body',
      movedRefs: [],
      mainText: 'Moved default',
      propertyStillDefined: true,
      layersLinkedToProperty: 0
    },
    keptInstance: {
      found: true,
      parent: 'Body',
      text: 'Moved default',
      propertyValue: 'Per instance'
    },
    editedInstance: {
      found: false,
      parent: null,
      text: null,
      propertyValue: 'Edited instance'
    },
    setPropertyAfterMove: 'ok',
    freshInstance: {
      found: true,
      parent: 'Body',
      text: 'Moved default',
      propertyValue: 'Set after move'
    },
    clearLinkInSlotError: 'in set_componentPropertyReferences: Cannot set component property references on slot sublayer',
    movedRefsAfterClear: [],
    relinkInSlotError: 'in set_componentPropertyReferences: Cannot set component property references on slot sublayer',
    deleteUnusedProperty: 'ok',
    keptInstanceAfterDelete: {
      text: 'Moved default'
    },
    writeBackInInstance: 'Written back'
  },
  bindRefusals: {
    frameInSlot: {
      bindError: 'in set_componentPropertyReferences: Slot property cannot be applied to this frame node',
      refs: [],
      criteriaHasIt: false
    },
    frameNestedInPlainFrame: {
      bind: 'ok',
      refs: ['slotContentId'],
      criteriaHasIt: true
    },
    autoLayoutFrame: {
      bind: 'ok',
      refs: ['slotContentId'],
      criteriaHasIt: true
    },
    frameHoldingSlot: {
      bindError: 'in set_componentPropertyReferences: Slot property cannot be applied to this frame node',
      refs: [],
      criteriaHasIt: false
    },
    heldAfter: {
      refs: ['slotContentId'],
      criteriaHasIt: true
    },
    nestedInstance: {
      bindError: 'in set_componentPropertyReferences: Slot property cannot be applied to a non-frame node',
      refs: [],
      criteriaHasIt: false
    },
    componentItself: {
      bindError: 'in set_componentPropertyReferences: Slot property cannot be applied to a non-frame node',
      refs: [],
      criteriaHasIt: false
    },
    frameOutsideComponent: {
      bindError: 'in set_componentPropertyReferences: Slot property cannot be applied to this frame node',
      refs: null,
      criteriaHasIt: false
    },
    frameInInstance: {
      bindError: 'in set_componentPropertyReferences: Slot property cannot be applied to this frame node',
      refs: [],
      criteriaHasIt: false
    },
    slotLayers: ['Auto', 'Held', 'Main', 'Nested']
  },
  slotsAndGrid: {
    newSlotLayout: 'NONE',
    slotLayoutGridError: 'in set_layoutMode: GRID layoutMode cannot be applied to Slot frames',
    slotLayoutAfterGrid: 'NONE',
    slotLayoutVertical: 'ok',
    createSlotInGrid: 'FN grid comp',
    cellSlotColumn: 1,
    widenGrid: 'ok',
    moveSlotCell: 'ok',
    cellSlotColumnAfterMove: 2,
    slotCellFill: 'ok',
    instanceSlot: {
      type: 'SLOT',
      column: 2
    },
    appendToGridCellSlot: ['In cell'],
    gridIntoMainSlot: 'GRID',
    gridIntoInstanceSlot: {
      children: ['Grid in main', 'Grid in instance'],
      layoutMode: 'GRID'
    }
  },
  nestedSlots: {
    innerIntoMainSlot: ['Inner in main'],
    inMain: {
      type: 'SLOT',
      refs: ['slotContentId'],
      children: ['Dot'],
      inCriteria: true,
      rest: {
        type: 'SLOT',
        children: ['RECTANGLE Dot'],
        componentPropertyReferences: {
          slotContentId: 'Inner body#<id>'
        },
        slotOrComponentFields: ['componentPropertyReferences']
      }
    },
    slotsInMain: ['Inner body', 'Outer body'],
    inheritedInInstance: {
      type: 'SLOT',
      refs: ['slotContentId'],
      children: ['Dot'],
      inCriteria: true,
      rest: {
        type: 'SLOT',
        children: ['RECTANGLE Dot'],
        componentPropertyReferences: {
          slotContentId: 'Inner body#<id>'
        },
        slotOrComponentFields: ['componentPropertyReferences']
      }
    },
    slotsInInstance: ['Inner body', 'Outer body'],
    appendToInheritedInnerSlot: ['Dot', 'Deep add'],
    innerIntoInstanceSlot: ['Inner in main', 'Placed inner'],
    placedInInstanceSlot: {
      type: 'SLOT',
      refs: ['slotContentId'],
      children: ['Dot'],
      inCriteria: true,
      rest: {
        type: 'SLOT',
        children: ['RECTANGLE Dot'],
        componentPropertyReferences: {
          slotContentId: 'Inner body#<id>'
        },
        slotOrComponentFields: ['componentPropertyReferences']
      }
    },
    slotsInSecondInstance: ['Inner body', 'Inner body', 'Outer body'],
    appendToPlacedInnerSlot: ['Dot', 'Placed add'],
    instancesOfInner: ['Inner in main in Outer body', 'Inner in main in Outer body', 'Inner in main in Outer body', 'Inner in main in Outer body', 'Inner in main in Outer body', 'Placed inner in Outer body', 'Placed inner in Outer body'],
    instancesOfInnerIds: {
      returned: 7,
      distinct: 7,
      detail: ['node Inner in main in Outer body of a COMPONENT', 'node Inner in main in Outer body of a none, not under the probe frame', 'node Inner in main in Outer body of a none, not under the probe frame', 'node Placed inner in Outer body of a INSTANCE', 'node Placed inner in Outer body of a none, not under the probe frame', 'sublayer Inner in main in Outer body of a INSTANCE', 'sublayer Inner in main in Outer body of a INSTANCE']
    }
  },
  cloneWithSlot: {
    original: {
      type: 'SLOT',
      refs: ['slotContentId'],
      children: ['Default'],
      refIsOwnersSlotProperty: true,
      inCriteria: true,
      rest: {
        type: 'SLOT',
        children: ['RECTANGLE Default'],
        componentPropertyReferences: {
          slotContentId: 'Body#<id>'
        },
        slotOrComponentFields: ['componentPropertyReferences']
      }
    },
    variantCopy: {
      type: 'COMPONENT',
      parentType: 'PAGE',
      slotProperties: 0,
      slot: {
        type: 'FRAME',
        refs: [],
        children: ['Default'],
        refIsOwnersSlotProperty: false,
        inCriteria: false,
        rest: {
          type: 'FRAME',
          children: ['RECTANGLE Default'],
          componentPropertyReferences: null,
          slotOrComponentFields: []
        }
      }
    },
    variantCopyInstanceSlot: {
      type: 'FRAME',
      children: ['Default']
    },
    setCopy: {
      parentType: 'PAGE',
      slotProperties: 1,
      variants: [
        {
          type: 'SLOT',
          refs: ['slotContentId'],
          children: ['Default'],
          refIsOwnersSlotProperty: true,
          inCriteria: true,
          rest: {
            type: 'SLOT',
            children: ['RECTANGLE Default'],
            componentPropertyReferences: {
              slotContentId: 'Body#<id>'
            },
            slotOrComponentFields: ['componentPropertyReferences']
          }
        },
        {
          type: 'SLOT',
          refs: ['slotContentId'],
          children: [],
          refIsOwnersSlotProperty: true,
          inCriteria: true,
          rest: {
            type: 'SLOT',
            children: [],
            componentPropertyReferences: {
              slotContentId: 'Body#<id>'
            },
            slotOrComponentFields: ['componentPropertyReferences']
          }
        }
      ],
      variantsShareOneProperty: true,
      usesOriginalKey: true
    }
  },
  restExport: {
    mainComponent: {
      type: 'SLOT',
      children: ['RECTANGLE Default'],
      componentPropertyReferences: {
        slotContentId: 'Body#<id>'
      },
      slotOrComponentFields: ['componentPropertyReferences']
    },
    untouchedInstance: {
      type: 'SLOT',
      children: ['RECTANGLE Default'],
      componentPropertyReferences: {
        slotContentId: 'Body#<id>'
      },
      slotOrComponentFields: ['componentPropertyReferences']
    },
    editedInstance: {
      type: 'SLOT',
      children: ['RECTANGLE Default', 'RECTANGLE Added'],
      componentPropertyReferences: {
        slotContentId: 'Body#<id>'
      },
      slotOrComponentFields: ['componentPropertyReferences']
    },
    pluginPropertyValue: {
      type: 'SLOT'
    },
    restInstanceProperty: {
      type: 'SLOT',
      preferredValues: []
    }
  },
  variantSwitch: {
    slotLayout: 'NONE',
    untouched: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphX: 0
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph'],
        glyphFill: '#0066ff',
        glyphX: 0
      },
      backToRest: 'ok',
      restAgain: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphX: 0
      }
    },
    replaced: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Swapped'],
        glyphFill: null,
        glyphX: null
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Swapped'],
        glyphFill: null,
        glyphX: null
      },
      backToRest: 'ok',
      restAgain: {
        state: 'rest',
        children: ['Swapped'],
        glyphFill: null,
        glyphX: null
      }
    },
    glyphRecolored: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#ff0000',
        glyphX: 0
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph'],
        glyphFill: '#ff0000',
        glyphX: 0
      },
      backToRest: 'ok',
      restAgain: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#ff0000',
        glyphX: 0
      }
    },
    glyphMoved: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphX: 7
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphX: 7
      },
      backToRest: 'ok',
      restAgain: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphX: 7
      }
    },
    childAdded: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Extra'],
        glyphFill: '#999999',
        glyphX: 0
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Extra'],
        glyphFill: '#999999',
        glyphX: 0
      },
      backToRest: 'ok',
      restAgain: {
        state: 'rest',
        children: ['Glyph', 'Extra'],
        glyphFill: '#999999',
        glyphX: 0
      }
    },
    emptied: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: [],
        glyphFill: null,
        glyphX: null
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: [],
        glyphFill: null,
        glyphX: null
      },
      backToRest: 'ok',
      restAgain: {
        state: 'rest',
        children: [],
        glyphFill: null,
        glyphX: null
      }
    },
    afterMainRecolor: {
      untouched: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#00cc33',
        glyphX: 0
      },
      replaced: {
        state: 'rest',
        children: ['Swapped'],
        glyphFill: null,
        glyphX: null
      },
      glyphRecolored: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#ff0000',
        glyphX: 0
      },
      glyphMoved: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphX: 7
      },
      childAdded: {
        state: 'rest',
        children: ['Glyph', 'Extra'],
        glyphFill: '#999999',
        glyphX: 0
      },
      emptied: {
        state: 'rest',
        children: [],
        glyphFill: null,
        glyphX: null
      }
    },
    afterMainResizeAndAdd: {
      untouched: {
        children: ['Glyph', 'Badge'],
        glyphWidth: 20
      },
      replaced: {
        children: ['Swapped'],
        glyphWidth: null
      },
      glyphRecolored: {
        children: ['Glyph'],
        glyphWidth: 10
      },
      glyphMoved: {
        children: ['Glyph'],
        glyphWidth: 10
      },
      childAdded: {
        children: ['Glyph', 'Extra'],
        glyphWidth: 10
      },
      emptied: {
        children: [],
        glyphWidth: null
      }
    }
  },
  instanceMoves: {
    freeSlotNoLayout: 'ok',
    freeSlotStretch: 'ok',
    slotChildAbsolute: 'ok',
    slotLayouts: {
      free: 'NONE',
      stack: 'VERTICAL'
    },
    plainSlotSetup: {
      layoutMode: 'NONE',
      constraints: {
        horizontal: 'MIN',
        vertical: 'MIN'
      }
    },
    plainChild: {
      moveError: 'in set_x: This property cannot be overridden in an instance: relative-transform',
      dx: 0
    },
    autoLayoutChild: {
      moveError: 'in set_x: This property cannot be overridden in an instance: relative-transform',
      dx: 0
    },
    absoluteChild: {
      moveError: 'in set_x: This property cannot be overridden in an instance: relative-transform',
      dx: 0
    },
    freeSlotDefault: {
      move: 'ok',
      dx: 9
    },
    stackSlotAbsoluteDefault: {
      move: 'ok',
      dx: 9
    },
    freeSlotAdded: {
      move: 'ok',
      dx: 9
    },
    stackAddedAbsolute: 'ok',
    stackSlotAddedAbsolute: {
      move: 'ok',
      dx: 9
    },
    plainSlotDefault: {
      move: 'ok',
      dx: 9
    },
    stackSlotFlowDefault: {
      move: 'ok',
      dx: 0
    }
  },
  instancesOffPage: {
    mainSlotOnly: {
      total: 1,
      onPage: 1,
      offPage: []
    },
    plusUntouchedInstance: {
      total: 2,
      onPage: 2,
      offPage: []
    },
    plusSecondUntouchedInstance: {
      total: 3,
      onPage: 3,
      offPage: []
    },
    placedInSecondInstance: {
      total: 6,
      onPage: 4,
      offPage: ['node Placed A under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null']
    },
    secondPlacedInSecondInstance: {
      total: 8,
      onPage: 5,
      offPage: ['node Placed A under a parentless node FRAME Tally body, found by id, slot refs null', 'node Placed B under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null']
    },
    innerSlotEditedInFirstInstance: {
      total: 9,
      onPage: 5,
      offPage: ['node Placed A under a parentless node FRAME Tally body, found by id, slot refs null', 'node Placed B under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null']
    },
    secondInstanceRemoved: {
      total: 6,
      onPage: 2,
      offPage: ['node Placed A under a parentless node FRAME Tally body, found by id, slot refs null', 'node Placed B under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null']
    },
    firstInstanceRemoved: {
      total: 5,
      onPage: 1,
      offPage: ['node Placed A under a parentless node FRAME Tally body, found by id, slot refs null', 'node Placed B under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null', 'node Tally in main under a parentless node FRAME Tally body, found by id, slot refs null']
    }
  },
  cloneIntoSet: {
    moveIntoSet: 'ok',
    slotPropertiesAfterMove: 1,
    copyBodyBefore: {
      refs: [],
      inCriteria: false
    },
    copyRefs: {
      Body: 'ok'
    },
    copyBodyAfter: {
      refs: ['slotContentId'],
      sameKey: true,
      inCriteria: true,
      children: ['Default'],
      rest: {
        type: 'SLOT',
        children: ['RECTANGLE Default'],
        componentPropertyReferences: {
          slotContentId: 'Body#<id>'
        },
        slotOrComponentFields: ['componentPropertyReferences']
      }
    },
    slotPropertiesAfterBind: 1,
    refsOnLayerInsideSlotError: 'in set_componentPropertyReferences: Cannot set component property references on slot sublayer',
    copyInstance: {
      type: 'SLOT',
      children: ['Default']
    },
    switchToMedium: 'ok',
    switchedInstance: {
      type: 'SLOT',
      refs: ['slotContentId'],
      children: ['Default']
    },
    editedSwitchToMedium: 'ok',
    editedSwitchedInstance: {
      type: 'SLOT',
      children: ['Default', 'Added']
    }
  },
  slotPropertyValue: {
    untouched: {
      keys: ['preferredValues', 'type'],
      type: 'SLOT',
      hasValue: false,
      valueType: 'undefined',
      preferredValues: []
    },
    edited: {
      keys: ['preferredValues', 'type'],
      type: 'SLOT',
      hasValue: false,
      valueType: 'undefined',
      preferredValues: []
    }
  },
  variantCarry: {
    untouched: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphWidth: 10,
        slotFill: '#ffffff'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Pressed only'],
        glyphFill: '#0066ff',
        glyphWidth: 14,
        slotFill: '#ffffff'
      }
    },
    glyphRecolored: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#ff0000',
        glyphWidth: 10,
        slotFill: '#ffffff'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph'],
        glyphFill: '#ff0000',
        glyphWidth: 10,
        slotFill: '#ffffff'
      }
    },
    slotFilled: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph'],
        glyphFill: '#999999',
        glyphWidth: 10,
        slotFill: '#ff0000'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Pressed only'],
        glyphFill: '#0066ff',
        glyphWidth: 14,
        slotFill: '#ff0000'
      }
    },
    afterMainAdd: {
      untouched: ['Glyph', 'Badge'],
      glyphRecolored: ['Glyph'],
      slotFilled: ['Glyph', 'Badge']
    }
  },
  moreMoves: {
    setStretch: 'ok',
    freeSlotConstraints: {
      horizontal: 'MIN',
      vertical: 'STRETCH'
    },
    nestedInFrame: {
      move: 'ok',
      dx: 9
    },
    nestedInInstance: {
      moveError: 'in set_x: This property cannot be overridden in an instance: relative-transform',
      dx: 0
    },
    untouchedFlowChild: {
      move: 'ok',
      dx: 0
    },
    afterMainAdd: {
      flowChildWritten: ['Stack flow'],
      control: ['Stack flow', 'Main later']
    }
  },
  offPageMore: {
    untouched: {
      total: 6,
      onPage: 6,
      offPage: []
    },
    childAdded: {
      total: 9,
      onPage: 7,
      offPage: ['Plain added under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body']
    },
    inheritedRemoved: {
      total: 8,
      onPage: 6,
      offPage: ['Plain added under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body']
    },
    inheritedRecolored: {
      total: 9,
      onPage: 6,
      offPage: ['Plain added under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body']
    },
    inheritedMoved: {
      total: 10,
      onPage: 6,
      offPage: ['Plain added under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body']
    },
    resetFirst: 'ok',
    childAddedThenReset: {
      total: 9,
      onPage: 5,
      offPage: ['Plain added under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body']
    },
    allOuterRemoved: {
      total: 5,
      onPage: 1,
      offPage: ['Plain added under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body']
    },
    after250ms: {
      total: 5,
      onPage: 1,
      offPage: ['Plain added under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body', 'Plain in main under a parentless FRAME Plain body']
    }
  },
  editKinds: {
    untouched: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip', 'Pressed only'],
        glyphWidth: 14,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Pressed label',
        chipText: 'Chip default'
      }
    },
    childAdded: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip', 'Extra'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip', 'Extra'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      }
    },
    textEdited: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Edited label',
        chipText: 'Chip default'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Edited label',
        chipText: 'Chip default'
      }
    },
    hidden: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: false,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: false,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      }
    },
    opacity: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 0.5,
        labelText: 'Rest label',
        chipText: 'Chip default'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 0.5,
        labelText: 'Rest label',
        chipText: 'Chip default'
      }
    },
    resized: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 12,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 12,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      }
    },
    nestedPropSet: {
      edit: 'ok',
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip edited'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip edited'
      }
    },
    flowXWrite: {
      edit: {
        dx: 0
      },
      before: {
        state: 'rest',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      },
      toPressed: 'ok',
      pressed: {
        state: 'pressed',
        children: ['Glyph', 'Label', 'Chip'],
        glyphWidth: 10,
        glyphVisible: true,
        glyphOpacity: 1,
        labelText: 'Rest label',
        chipText: 'Chip default'
      }
    },
    afterMainChanges: {
      untouched: {
        slotChildren: ['Glyph', 'Label', 'Chip', 'Badge'],
        backdropFill: '#00cc33'
      },
      childAdded: {
        slotChildren: ['Glyph', 'Label', 'Chip', 'Extra'],
        backdropFill: '#00cc33'
      },
      textEdited: {
        slotChildren: ['Glyph', 'Label', 'Chip'],
        backdropFill: '#00cc33'
      },
      hidden: {
        slotChildren: ['Glyph', 'Label', 'Chip'],
        backdropFill: '#00cc33'
      },
      opacity: {
        slotChildren: ['Glyph', 'Label', 'Chip'],
        backdropFill: '#00cc33'
      },
      resized: {
        slotChildren: ['Glyph', 'Label', 'Chip'],
        backdropFill: '#00cc33'
      },
      nestedPropSet: {
        slotChildren: ['Glyph', 'Label', 'Chip'],
        backdropFill: '#00cc33'
      },
      flowXWrite: {
        slotChildren: ['Glyph', 'Label', 'Chip'],
        backdropFill: '#00cc33'
      }
    }
  },
  writeBackFollow: {
    saved: {
      written: 'Written value',
      sameText: 'Caption default',
      notWritten: 'Lost value'
    },
    moveIntoSlot: 'ok',
    shownAfterMove: {
      written: 'Caption default',
      sameText: 'Caption default'
    },
    writeBack: 'ok',
    writeSameText: 'ok',
    deleteProperty: 'ok',
    after: {
      written: {
        slotChildren: ['Default', 'Caption'],
        caption: 'Written value'
      },
      sameText: {
        slotChildren: ['Default', 'Caption', 'Main later'],
        caption: 'Caption default'
      },
      notWritten: {
        slotChildren: ['Default', 'Caption', 'Main later'],
        caption: 'Caption default'
      },
      control: {
        slotChildren: ['Default', 'Caption', 'Main later'],
        caption: 'Caption default'
      }
    }
  },
  cloneTypeRead: {
    before: {
      type: 'FRAME',
      refs: []
    },
    after: {
      heldType: 'FRAME',
      byIdType: 'FRAME',
      byIdSameObject: true,
      searchType: 'FRAME',
      searchSameObject: true,
      refs: ['slotContentId'],
      sameKey: true,
      inCriteria: true
    },
    instanceBodyType: 'SLOT'
  },
  nestedFollow: {
    fillNested: 'ok',
    filled: {
      outer: ['Follow inner in main'],
      inner: ['Dot', 'Nested add']
    },
    control: {
      outer: ['Follow inner in main', 'Outer later'],
      inner: ['Dot', 'Inner later']
    }
  },
  offPageRemove: {
    skipped: [],
    frames: ['FRAME Plain body', 'FRAME Plain body', 'FRAME Plain body', 'FRAME Tally body', 'FRAME Tally body'],
    results: ['Plain body: in remove: Removing this node is not allowed, id still finds it', 'Plain body: in remove: Removing this node is not allowed, id still finds it', 'Plain body: in remove: Removing this node is not allowed, id still finds it', 'Tally body: in remove: Removing this node is not allowed, id still finds it', 'Tally body: in remove: Removing this node is not allowed, id still finds it'],
    tallyInnerAfter: {
      total: 5,
      offPage: 4,
      unreadable: 0
    },
    plainInnerAfter: {
      total: 5,
      offPage: 4,
      unreadable: 0
    }
  },
  slotsBeforeCombine: {
    sameName: {
      before: {
        small: ['Body'],
        large: ['Body']
      },
      afterCombine: {
        setSlotProperties: ['Body'],
        smallKeptItsKey: false,
        largeKeptItsKey: false,
        slotsShareAKey: true
      },
      switchBeforeFix: {
        fill: 'ok',
        toLarge: 'ok',
        slotShown: 'Body',
        afterSwitch: ['Small default', 'Filler']
      },
      fix: 'skipped'
    },
    differentNames: {
      before: {
        small: ['Body'],
        large: ['Content']
      },
      afterCombine: {
        setSlotProperties: ['Body', 'Content'],
        smallKeptItsKey: false,
        largeKeptItsKey: false,
        slotsShareAKey: false
      },
      switchBeforeFix: {
        fill: 'ok',
        toLarge: 'ok',
        slotShown: 'Content',
        afterSwitch: ['Large default']
      },
      rebindLarge: 'ok',
      deleteLargeProperty: 'ok',
      afterFix: {
        setSlotProperties: ['Body'],
        slotsShareAKey: true
      },
      switchAfterFix: {
        fill: 'ok',
        toLarge: 'ok',
        slotShown: 'Body',
        afterSwitch: ['Small default', 'Filler']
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
