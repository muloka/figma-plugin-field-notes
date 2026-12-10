// Figma Plugin Field Notes — Components, Properties, Slots & Annotations Probe
// Run in a scratch dev plugin, Scripter, or via figma_execute.
// Creates one temporary frame, cleans up in finally, and logs JSON results.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  try {
    root = figma.createFrame();
    root.name = '__field_notes_probe_components__';

    // 1. Suffixed property keys (TEXT/BOOLEAN) vs unsuffixed VARIANT keys + setProperties
    var c1 = figma.createComponent();
    root.appendChild(c1);
    c1.name = 'Size=sm';
    c1.resize(80, 32);
    var c2 = figma.createComponent();
    root.appendChild(c2);
    c2.name = 'Size=lg';
    c2.resize(120, 44);

    var set = figma.combineAsVariants([c1, c2], root);
    set.name = '__fn_button_set__';
    var textKey = set.addComponentProperty('Label', 'TEXT', 'Click');
    var boolKey = set.addComponentProperty('Disabled', 'BOOLEAN', false);
    var defs = set.componentPropertyDefinitions;
    var inst = c1.createInstance();
    root.appendChild(inst);

    var unsuffixedErr = null;
    try {
      inst.setProperties({ Label: 'Updated' });
    } catch (e) {
      unsuffixedErr = e && e.message ? e.message : String(e);
    }
    var suffixedOk = false;
    try {
      var p = {};
      p[textKey] = 'Updated';
      p['Size'] = 'lg';
      inst.setProperties(p);
      suffixedOk = true;
    } catch (e) {
      suffixedOk = String(e);
    }
    results.checks.propertyKeys = {
      definitionKeys: Object.keys(defs),
      returnedTextKey: textKey,
      returnedBoolKey: boolKey,
      unsuffixedTextError: unsuffixedErr,
      suffixedTextAndUnsuffixedVariantOk: suffixedOk
    };

    // 2. componentPropertyDefinitions on variant COMPONENT inside COMPONENT_SET
    try {
      var variantDefs = c1.componentPropertyDefinitions;
      results.checks.variantPropertyDefs = { threw: false, keys: Object.keys(variantDefs) };
    } catch (e) {
      results.checks.variantPropertyDefs = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // 3. addComponentProperty with empty string default (VARIANT vs TEXT)
    var emptyDefault = {};
    try {
      set.addComponentProperty('Tone', 'VARIANT', '');
      emptyDefault.variantThrew = false;
    } catch (e) {
      emptyDefault.variantThrew = true;
      emptyDefault.variantError = e && e.message ? e.message : String(e);
    }
    try {
      set.addComponentProperty('EmptyText', 'TEXT', '');
      emptyDefault.textThrew = false;
    } catch (e) {
      emptyDefault.textThrew = true;
      emptyDefault.textError = e && e.message ? e.message : String(e);
    }
    results.checks.emptyDefaults = emptyDefault;

    // 4. combineAsVariants on non-"Prop=Value" names and names containing stray "=" / ","
    var plainA = figma.createComponent();
    root.appendChild(plainA);
    plainA.name = 'Primary';
    var plainB = figma.createComponent();
    root.appendChild(plainB);
    plainB.name = 'Secondary';
    var derivedSet = figma.combineAsVariants([plainA, plainB], root);

    var commaA = figma.createComponent();
    root.appendChild(commaA);
    commaA.name = 'Size=a,b';
    var commaB = figma.createComponent();
    root.appendChild(commaB);
    commaB.name = 'Size=c';
    var commaSet = figma.combineAsVariants([commaA, commaB], root);
    var commaCheck = { childNames: [commaA.name, commaB.name] };
    try {
      commaCheck.derivedAxes = Object.keys(commaSet.componentPropertyDefinitions);
      commaCheck.threw = false;
    } catch (e) {
      commaCheck.threw = true;
      commaCheck.error = e && e.message ? e.message : String(e);
    }

    results.checks.combineAsVariantsParsing = {
      plainDerivedDefs: derivedSet.componentPropertyDefinitions,
      plainChildNames: [plainA.name, plainB.name],
      commaSet: commaCheck
    };

    // 5. Figma Slots (SlotNode)
    var slotInfo = {
      createSlotOnSetType: typeof set.createSlot,
      createSlotOnVariantType: typeof c1.createSlot
    };
    if (typeof c1.createSlot === 'function') {
      var slot = c1.createSlot();
      slot.name = 'Content';
      slot.resize(60, 20);
      var slotInst = c1.createInstance();
      root.appendChild(slotInst);
      var slotDefKey = null;
      var updatedDefs = set.componentPropertyDefinitions;
      for (var k in updatedDefs) {
        if (updatedDefs[k].type === 'SLOT') slotDefKey = k;
      }
      slotInfo.slotPropertyKey = slotDefKey;
      if (slotDefKey) {
        try {
          var sp = {};
          sp[slotDefKey] = 'invalid';
          slotInst.setProperties(sp);
          slotInfo.setPropertiesOnSlotThrew = false;
        } catch (e) {
          slotInfo.setPropertiesOnSlotThrew = true;
          slotInfo.setPropertiesOnSlotError = e && e.message ? e.message : String(e);
        }
      }
      var instSlot = slotInst.findOne(function(n) { return n.type === 'SLOT'; });
      if (instSlot) {
        var chip = figma.createRectangle();
        root.appendChild(chip);
        chip.x = 99;
        chip.y = 77;
        var cloned = chip.clone();
        instSlot.appendChild(cloned);
        slotInfo.clonePosInNoneLayoutSlot = { x: cloned.x, y: cloned.y, slotLayoutMode: instSlot.layoutMode };
      }
    }
    results.checks.slots = slotInfo;

    // 6. Annotations read/write asymmetry + clean round-trip
    var annNode = figma.createFrame();
    root.appendChild(annNode);
    if ('annotations' in annNode) {
      try {
        annNode.annotations = [{ labelMarkdown: '**Bold note**' }];
        var readBack = annNode.annotations;
        var writeBothErr = null;
        try {
          annNode.annotations = readBack;
        } catch (e) {
          writeBothErr = e && e.message ? e.message : String(e);
        }
        var cleanRoundTripOk = false;
        var cleanRoundTripErr = null;
        try {
          var cleaned = readBack.map(function(a) {
            var out = {};
            if (a.labelMarkdown !== undefined) out.labelMarkdown = a.labelMarkdown;
            else if (a.label !== undefined) out.label = a.label;
            if (a.categoryId !== undefined) out.categoryId = a.categoryId;
            if (a.properties !== undefined) out.properties = a.properties;
            return out;
          });
          annNode.annotations = cleaned;
          cleanRoundTripOk = true;
        } catch (e) {
          cleanRoundTripErr = e && e.message ? e.message : String(e);
        }
        results.checks.annotations = {
          supported: true,
          readBackKeys: readBack && readBack[0] ? Object.keys(readBack[0]) : [],
          roundTripBothError: writeBothErr,
          cleanRoundTripOk: cleanRoundTripOk,
          cleanRoundTripError: cleanRoundTripErr
        };
      } catch (e) {
        results.checks.annotations = { supported: true, writeError: e && e.message ? e.message : String(e) };
      }
    } else {
      results.checks.annotations = { supported: false };
    }

    // 7. clone() on a variant: where the clone lands, its children's componentPropertyReferences, and whether its instances follow the properties
    var variantClone = {};
    try {
      await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
      var swapIcon = figma.createComponent();
      root.appendChild(swapIcon);
      swapIcon.name = '__fn_icon__';
      swapIcon.resize(16, 16);
      var makeVariant = function (name) {
        var v = figma.createComponent();
        root.appendChild(v);
        v.name = name;
        v.resize(120, 40);
        var label = figma.createText();
        label.name = 'label';
        label.characters = 'Label';
        v.appendChild(label);
        var badge = figma.createFrame();
        badge.name = 'badge';
        badge.resize(8, 8);
        v.appendChild(badge);
        var iconInst = swapIcon.createInstance();
        iconInst.name = 'icon';
        v.appendChild(iconInst);
        return v;
      };
      var vDefault = makeVariant('State=default');
      var vHover = makeVariant('State=hover');
      var cloneSet = figma.combineAsVariants([vDefault, vHover], root);
      cloneSet.name = '__fn_clone_set__';
      var labelKey = cloneSet.addComponentProperty('Label', 'TEXT', 'Label');
      var badgeKey = cloneSet.addComponentProperty('Badge', 'BOOLEAN', true);
      var iconKey = cloneSet.addComponentProperty('Icon', 'INSTANCE_SWAP', swapIcon.id);
      [vDefault, vHover].forEach(function (v) {
        v.findChild(function (n) { return n.name === 'label'; }).componentPropertyReferences = { characters: labelKey };
        v.findChild(function (n) { return n.name === 'badge'; }).componentPropertyReferences = { visible: badgeKey };
        v.findChild(function (n) { return n.name === 'icon'; }).componentPropertyReferences = { mainComponent: iconKey };
      });
      var refsOf = function (v) {
        var out = {};
        v.children.forEach(function (c) { out[c.name] = c.componentPropertyReferences; });
        return out;
      };
      var placeOf = function (n) {
        return { parentType: n.parent ? n.parent.type : null, inOriginalSet: !!n.parent && n.parent.id === cloneSet.id, indexInParent: n.parent ? n.parent.children.indexOf(n) : null };
      };
      var followsProperties = async function (variant) {
        var inst = variant.createInstance();
        root.appendChild(inst);
        var props = {};
        props[labelKey] = 'Changed';
        props[badgeKey] = false;
        var rec = {};
        try {
          inst.setProperties(props);
          rec.threw = false;
        } catch (e) {
          rec.threw = true;
          rec.error = e && e.message ? e.message : String(e);
        }
        var instLabel = inst.findChild(function (n) { return n.name === 'label'; });
        var instBadge = inst.findChild(function (n) { return n.name === 'badge'; });
        rec.labelCharacters = instLabel ? instLabel.characters : null;
        rec.badgeVisible = instBadge ? instBadge.visible : null;
        rec.instanceProperties = Object.keys(inst.componentProperties || {}).sort();
        return rec;
      };

      variantClone.originalRefs = refsOf(vDefault);
      var variantCopy = vDefault.clone();
      variantClone.cloneName = variantCopy.name;
      variantClone.clonePlacement = placeOf(variantCopy);
      variantClone.cloneRefs = refsOf(variantCopy);
      variantClone.setVariantCountAfterClone = cloneSet.children.length;
      if (!variantCopy.parent || variantCopy.parent.id !== cloneSet.id) {
        cloneSet.appendChild(variantCopy);
        variantClone.cloneRefsAfterAppendToSet = refsOf(variantCopy);
      }
      variantCopy.name = 'State=pressed';
      variantClone.cloneRefsAfterRename = refsOf(variantCopy);
      variantClone.definitionKeysAfterClone = Object.keys(cloneSet.componentPropertyDefinitions);
      variantClone.originalInstanceFollows = await followsProperties(vDefault);
      variantClone.cloneInstanceFollows = await followsProperties(variantCopy);
      // The field fix: copy each child's references from the matching child of the source variant
      try {
        variantCopy.children.forEach(function (c) {
          var source = vDefault.findChild(function (n) { return n.name === c.name; });
          if (source && source.componentPropertyReferences) c.componentPropertyReferences = source.componentPropertyReferences;
        });
        variantClone.cloneRefsAfterRelink = refsOf(variantCopy);
        variantClone.relinkedCloneInstanceFollows = await followsProperties(variantCopy);
      } catch (e) {
        variantClone.relinkError = e && e.message ? e.message : String(e);
      }
    } catch (e) {
      variantClone.error = e && e.message ? e.message : String(e);
    }
    results.checks.variantClone = variantClone;

    // 8. Component docs: description, descriptionMarkdown and documentationLinks (what round-trips, what's refused)
    var componentDocs = {};
    var tryWrite = function (fn) {
      try {
        fn();
        return { threw: false };
      } catch (e) {
        return { threw: true, error: e && e.message ? e.message : String(e) };
      }
    };
    try {
      var docComp = figma.createComponent();
      root.appendChild(docComp);
      docComp.name = '__fn_doc_component__';

      var links = {};
      links.none = tryWrite(function () { docComp.documentationLinks = []; });
      links.one = tryWrite(function () { docComp.documentationLinks = [{ uri: 'https://example.com/one' }]; });
      links.oneReadBack = docComp.documentationLinks;
      links.two = tryWrite(function () { docComp.documentationLinks = [{ uri: 'https://example.com/one' }, { uri: 'https://example.com/two' }]; });
      links.afterTwoReadBack = docComp.documentationLinks;
      componentDocs.documentationLinks = links;

      var markdownIn = {
        bold: '**Bold** text',
        bullets: '- one\n- two',
        inlineCode: 'Use `token` here',
        loneAsterisk: 'a * b',
        twoAsterisks: 'a * b * c',
        nestedFourSpaces: '- parent\n    - child',
        nestedTwoSpaces: '- parent\n  - child',
        link: 'See [Docs](https://example.com/docs)',
        intrawordAsterisks: 'file*name and other*thing',
        tightEmphasis: 'a *b* c'
      };
      var markdownOut = {};
      Object.keys(markdownIn).forEach(function (name) {
        var rec = tryWrite(function () { docComp.descriptionMarkdown = markdownIn[name]; });
        if (!rec.threw) {
          rec.markdown = docComp.descriptionMarkdown;
          rec.description = docComp.description;
          rec.roundTrips = rec.markdown === markdownIn[name];
        }
        markdownOut[name] = rec;
      });
      componentDocs.descriptionMarkdown = markdownOut;

      var plainWrite = tryWrite(function () { docComp.description = 'Plain *text* and [a link](https://example.com)'; });
      plainWrite.description = docComp.description;
      plainWrite.markdown = docComp.descriptionMarkdown;
      componentDocs.plainDescription = plainWrite;

      componentDocs.refused = {
        descriptionNull: tryWrite(function () { docComp.description = null; }),
        descriptionUndefined: tryWrite(function () { docComp.description = undefined; }),
        markdownNull: tryWrite(function () { docComp.descriptionMarkdown = null; }),
        markdownUndefined: tryWrite(function () { docComp.descriptionMarkdown = undefined; })
      };

      var clearWrite = tryWrite(function () { docComp.descriptionMarkdown = ''; });
      clearWrite.description = docComp.description;
      clearWrite.markdown = docComp.descriptionMarkdown;
      componentDocs.clearWithEmptyString = clearWrite;

      // A variant whose description was cleared: does the API fall back to the set's description?
      var docA = figma.createComponent();
      root.appendChild(docA);
      docA.name = 'Doc=a';
      var docB = figma.createComponent();
      root.appendChild(docB);
      docB.name = 'Doc=b';
      var docSet = figma.combineAsVariants([docA, docB], root);
      docSet.description = 'Set description';
      docA.description = 'Variant description';
      docA.description = '';
      var docInst = docA.createInstance();
      root.appendChild(docInst);
      var docMain = await docInst.getMainComponentAsync();
      componentDocs.clearedVariant = {
        variantDescription: docA.description,
        setDescription: docSet.description,
        instanceMainDescription: docMain ? docMain.description : null,
        instanceMainParentDescription: docMain && docMain.parent ? docMain.parent.description : null
      };
      componentDocs.linksOnVariant = tryWrite(function () { docA.documentationLinks = [{ uri: 'https://example.com/variant' }]; });
      componentDocs.linksOnSet = tryWrite(function () { docSet.documentationLinks = [{ uri: 'https://example.com/set' }]; });
      componentDocs.linksReadBack = { variant: docA.documentationLinks, set: docSet.documentationLinks };
    } catch (e) {
      componentDocs.error = e && e.message ? e.message : String(e);
    }
    results.checks.componentDocs = componentDocs;

    // 9. defaultVariant: the top-left variant on the canvas, or the first in layer order?
    var defaultVariant = {};
    try {
      var makeKind = function (name) {
        var v = figma.createComponent();
        root.appendChild(v);
        v.name = name;
        v.resize(40, 40);
        return v;
      };
      var kindA = makeKind('Kind=a');
      var kindB = makeKind('Kind=b');
      var kindC = makeKind('Kind=c');
      var kindSet = figma.combineAsVariants([kindA, kindB, kindC], root);
      kindSet.name = '__fn_default_variant_set__';
      var placeKind = function (v, x, y) {
        v.x = x;
        v.y = y;
      };
      var kindSnapshot = function () {
        return {
          defaultVariant: kindSet.defaultVariant ? kindSet.defaultVariant.name : null,
          layerOrder: kindSet.children.map(function (c) { return c.name; }),
          positions: kindSet.children.map(function (c) { return c.name + ' @ ' + c.x + ',' + c.y; })
        };
      };
      defaultVariant.setLayoutMode = kindSet.layoutMode;
      defaultVariant.afterCombine = kindSnapshot();
      // b is top-left, a is children[0], c is the last child (the top row of the layers panel)
      placeKind(kindA, 200, 200);
      placeKind(kindB, 0, 0);
      placeKind(kindC, 100, 100);
      defaultVariant.middleChildTopLeft = kindSnapshot();
      // b is higher but further right; c is lower but further left
      placeKind(kindA, 200, 200);
      placeKind(kindB, 100, 0);
      placeKind(kindC, 0, 50);
      defaultVariant.higherVsLefter = kindSnapshot();
      // One row: b leftmost, then a, then c
      placeKind(kindB, 0, 0);
      placeKind(kindA, 100, 0);
      placeKind(kindC, 200, 0);
      defaultVariant.sameRow = kindSnapshot();
      // Same positions, layers reordered so c is children[0]
      kindSet.insertChild(0, kindC);
      defaultVariant.sameRowAfterLayerReorder = kindSnapshot();
      // c is only 10 px lower than b, so their rows overlap, but further left
      placeKind(kindA, 200, 200);
      placeKind(kindB, 100, 0);
      placeKind(kindC, 0, 10);
      defaultVariant.slightlyLowerButLefter = kindSnapshot();
      // All three on the same spot, with c now children[0]
      placeKind(kindA, 0, 0);
      placeKind(kindB, 0, 0);
      placeKind(kindC, 0, 0);
      defaultVariant.tiedAfterReorder = kindSnapshot();
    } catch (e) {
      defaultVariant.error = e && e.message ? e.message : String(e);
    }
    results.checks.defaultVariant = defaultVariant;

    // Shared helpers for checks 10-15 (Slots, continued)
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
    var slotKeysOf = function (owner) {
      var defs = owner.componentPropertyDefinitions;
      return Object.keys(defs).filter(function (k) { return defs[k].type === 'SLOT'; }).sort();
    };
    var slotRefKey = function (n) {
      var refs = n && n.componentPropertyReferences;
      if (!refs) return null;
      var fields = Object.keys(refs);
      return fields.length ? refs[fields[0]] : null;
    };
    var namesOf = function (n) { return n && !n.removed ? n.children.map(function (c) { return c.name; }) : null; };
    var refFieldsOf = function (n) {
      var refs = n.componentPropertyReferences;
      return refs ? Object.keys(refs).sort() : null;
    };
    var layersOf = function (n) {
      return n.findAll(function () { return true; }).map(function (d) { return d.type + ' ' + d.name + ' in ' + (d.parent ? d.parent.type : 'none'); });
    };
    var slotIn = function (n, name) {
      return n.findOne(function (d) { return d.type === 'SLOT' && (!name || d.name === name); });
    };
    var makeComp = function (name, w, h) {
      var c = figma.createComponent();
      root.appendChild(c);
      c.name = name;
      c.resize(w || 120, h || 60);
      return c;
    };
    var makeRect = function (name) {
      var r = figma.createRectangle();
      root.appendChild(r);
      r.name = name;
      r.resize(10, 10);
      return r;
    };

    // 10. createSlot() on two variants of one set: one property each or one shared? Relinking, and switching variants with content in the slot
    var slotPerVariant = {};
    try {
      var pvSmall = makeComp('Size=Small', 100, 40);
      var pvLarge = makeComp('Size=Large', 160, 60);
      var pvSet = figma.combineAsVariants([pvSmall, pvLarge], root);
      pvSet.name = '__fn_slot_per_variant__';
      var pvSlotSmall = pvSmall.createSlot();
      pvSlotSmall.name = 'Content';
      var pvSlotLarge = pvLarge.createSlot();
      pvSlotLarge.name = 'Content';
      var smallKey = slotRefKey(pvSlotSmall);
      var largeKey = slotRefKey(pvSlotLarge);
      slotPerVariant.afterCreateSlotOnBoth = {
        slotKeys: slotKeysOf(pvSet),
        smallRefs: pvSlotSmall.componentPropertyReferences,
        largeRefs: pvSlotLarge.componentPropertyReferences,
        sameKey: smallKey === largeKey
      };
      // Fill an instance's slot, then switch it to the other variant
      var switchToLarge = function () {
        var rec = {};
        var inst = pvSmall.createInstance();
        root.appendChild(inst);
        var instSlot = slotIn(inst);
        var filler = makeRect('Filler');
        instSlot.appendChild(filler);
        rec.before = { slotName: instSlot.name, children: namesOf(instSlot) };
        attempt(rec, 'setProperties', function () { inst.setProperties({ Size: 'Large' }); });
        var after = slotIn(inst);
        rec.after = {
          slotName: after ? after.name : null,
          children: namesOf(after),
          refKeyIsSmalls: slotRefKey(after) === smallKey,
          oldSlotRemoved: instSlot.removed,
          fillerRemoved: filler.removed
        };
        return rec;
      };
      slotPerVariant.switchWithSeparateProperties = switchToLarge();
      // Renaming one variant's slot renames only its own property
      pvSlotLarge.name = 'Main';
      slotPerVariant.afterRenamingLargeSlot = { slotKeys: slotKeysOf(pvSet), smallName: pvSlotSmall.name, largeName: pvSlotLarge.name };
      // The field fix: point the second slot at the first slot's property, then delete the orphan
      var largeRefs = pvSlotLarge.componentPropertyReferences || {};
      var relinked = {};
      Object.keys(largeRefs).forEach(function (f) { relinked[f] = smallKey; });
      attempt(slotPerVariant, 'relink', function () { pvSlotLarge.componentPropertyReferences = relinked; });
      slotPerVariant.afterRelink = {
        slotKeys: slotKeysOf(pvSet),
        largeRefKeyIsSmalls: slotRefKey(pvSlotLarge) === smallKey,
        largeName: pvSlotLarge.name
      };
      // largeKey was read before the rename above
      attempt(slotPerVariant, 'deleteWithKeyFromBeforeRename', function () { pvSet.deleteComponentProperty(largeKey); });
      var orphanKey = slotKeysOf(pvSet).filter(function (k) { return k !== smallKey; })[0] || null;
      slotPerVariant.orphanKeyIsRenamedLarge = !!orphanKey && orphanKey.split('#')[1] === largeKey.split('#')[1];
      if (orphanKey) {
        attempt(slotPerVariant, 'deleteOrphan', function () { pvSet.deleteComponentProperty(orphanKey); });
      }
      slotPerVariant.afterDeleteOrphan = { slotKeys: slotKeysOf(pvSet), largeRefKeyIsSmalls: slotRefKey(pvSlotLarge) === smallKey };
      // Renaming the first slot after the relink
      pvSlotSmall.name = 'Shared';
      slotPerVariant.afterRenamingSmallSlot = { slotKeys: slotKeysOf(pvSet), smallName: pvSlotSmall.name, largeName: pvSlotLarge.name };
      smallKey = slotRefKey(pvSlotSmall);
      slotPerVariant.switchWithSharedProperty = switchToLarge();
      // A name that's already taken, on a component set
      var slotLayersOnSet = pvSet.findAll(function (n) { return n.type === 'SLOT'; }).length;
      attempt(slotPerVariant, 'addSlotPropertyWithTakenNameOnSet', function () { return pvSet.addComponentProperty('Shared', 'SLOT', ''); });
      slotPerVariant.takenNameOnSet = {
        newKeyDiffers: slotPerVariant.addSlotPropertyWithTakenNameOnSet !== smallKey,
        slotKeyCount: slotKeysOf(pvSet).length,
        slotLayersAdded: pvSet.findAll(function (n) { return n.type === 'SLOT'; }).length - slotLayersOnSet
      };
    } catch (e) {
      slotPerVariant.error = errText(e);
    }
    results.checks.slotPerVariant = slotPerVariant;

    // 11. createSlot() on a standalone COMPONENT, and renaming a slot layer vs renaming its property
    var slotRename = {};
    try {
      var solo = makeComp('__fn_slot_solo__', 120, 60);
      slotRename.createSlotType = typeof solo.createSlot;
      var soloSlot = solo.createSlot();
      slotRename.atCreate = {
        type: soloSlot.type,
        name: soloSlot.name,
        parentIsComponent: !!soloSlot.parent && soloSlot.parent.id === solo.id,
        layoutMode: soloSlot.layoutMode,
        refFields: Object.keys(soloSlot.componentPropertyReferences || {}),
        slotKeys: slotKeysOf(solo)
      };
      var keyAtCreate = slotRefKey(soloSlot);
      soloSlot.name = 'Body';
      var keyAfterLayerRename = slotRefKey(soloSlot);
      slotRename.afterLayerRename = {
        slotKeys: slotKeysOf(solo),
        refKey: keyAfterLayerRename,
        oldKeyStillDefined: Object.prototype.hasOwnProperty.call(solo.componentPropertyDefinitions, keyAtCreate),
        sameIdSuffix: !!keyAtCreate && !!keyAfterLayerRename && keyAtCreate.split('#')[1] === keyAfterLayerRename.split('#')[1]
      };
      attempt(slotRename, 'editPropertyName', function () { return solo.editComponentProperty(keyAfterLayerRename, { name: 'Footer' }); });
      slotRename.afterPropertyRename = { slotKeys: slotKeysOf(solo), layerName: soloSlot.name, refKey: slotRefKey(soloSlot) };
      var soloInst = solo.createInstance();
      root.appendChild(soloInst);
      var soloInstSlot = slotIn(soloInst);
      slotRename.instanceSlot = soloInstSlot ? { name: soloInstSlot.name, refKey: slotRefKey(soloInstSlot) } : null;
      // An instance's slot layer: rename it and read the main component's property
      if (soloInstSlot) {
        attempt(slotRename, 'renameInstanceSlot', function () { soloInstSlot.name = 'Renamed'; return soloInstSlot.name; });
        slotRename.afterInstanceSlotRename = { slotKeys: slotKeysOf(solo), mainLayerName: soloSlot.name };
      }
    } catch (e) {
      slotRename.error = errText(e);
    }
    results.checks.slotRename = slotRename;

    // 12. Instance slot content: removing inherited children, resetSlot(), removeOverrides(), and later edits to the main slot
    var slotReset = {};
    try {
      var rsComp = makeComp('__fn_slot_reset__', 160, 80);
      var rsSlot = rsComp.createSlot();
      rsSlot.name = 'Content';
      rsSlot.appendChild(makeRect('Default'));
      rsComp.appendChild(makeRect('Plain'));
      var rsInst = rsComp.createInstance();
      root.appendChild(rsInst);
      var rsInstSlot = slotIn(rsInst);
      var inheritedDefault = rsInstSlot.findChild(function (n) { return n.name === 'Default'; });
      slotReset.start = {
        children: namesOf(rsInstSlot),
        inheritedIdIsInstanceSublayer: !!inheritedDefault && /^I/.test(inheritedDefault.id)
      };
      var extra = figma.createEllipse();
      root.appendChild(extra);
      extra.name = 'Extra';
      rsInstSlot.appendChild(extra);
      slotReset.afterAppend = namesOf(rsInstSlot);
      attempt(slotReset, 'removeInheritedInSlot', function () { inheritedDefault.remove(); });
      slotReset.afterRemoveInherited = namesOf(rsInstSlot);
      var plainInInst = rsInst.findChild(function (n) { return n.name === 'Plain'; });
      attempt(slotReset, 'removeInheritedOutsideSlot', function () { plainInInst.remove(); });
      attempt(slotReset, 'resetSlot', function () { rsInstSlot.resetSlot(); });
      slotReset.afterResetSlot = { children: namesOf(slotIn(rsInst)), sameSlotId: !rsInstSlot.removed && slotIn(rsInst).id === rsInstSlot.id, extraRemoved: extra.removed };
      // removeOverrides() on the instance: does it also reset the slot? And how does instance.overrides list slot content?
      var extra2 = makeRect('Extra2');
      slotIn(rsInst).appendChild(extra2);
      var rsSlotId = slotIn(rsInst).id;
      slotReset.overridesWithSlotContent = rsInst.overrides.map(function (o) {
        return { onSlot: o.id === rsSlotId, onInstance: o.id === rsInst.id, fields: o.overriddenFields.slice().sort() };
      });
      attempt(slotReset, 'removeOverrides', function () { rsInst.removeOverrides(); });
      slotReset.afterRemoveOverrides = { children: namesOf(slotIn(rsInst)), extra2Removed: extra2.removed };
      // Later edits to the main slot. Four instances first: untouched, one with an added child reset in the same turn,
      // one with an added child reset only after yielding, and one whose inherited child was removed
      var pause = function () { return new Promise(function (resolve) { setTimeout(resolve, 250); }); };
      var readChildren = function (slot) {
        return slot.children.map(function (c) {
          var rec = {};
          try { rec.id = c.id; } catch (e) { rec.idError = errText(e); }
          try { rec.type = c.type; } catch (e) { rec.typeError = errText(e); }
          try { rec.removed = c.removed; } catch (e) { rec.removedError = errText(e); }
          try { rec.name = c.name; } catch (e) { rec.nameError = errText(e); }
          return rec;
        });
      };
      var safeNames = function (slot) {
        try { return namesOf(slot); } catch (e) { return { error: errText(e) }; }
      };
      var idsOf = function (slot) {
        return slot.children.map(function (c) { try { return c.id; } catch (e) { return null; } });
      };
      var rsFresh = rsComp.createInstance();
      root.appendChild(rsFresh);
      var rsAddNow = rsComp.createInstance();
      root.appendChild(rsAddNow);
      var rsAddLater = rsComp.createInstance();
      root.appendChild(rsAddLater);
      var rsRemoved = rsComp.createInstance();
      root.appendChild(rsRemoved);
      var ownNow = makeRect('Own');
      var ownNowCreatedId = ownNow.id;
      slotIn(rsAddNow).appendChild(ownNow);
      var ownLater = makeRect('Own');
      var ownLaterCreatedId = ownLater.id;
      slotIn(rsAddLater).appendChild(ownLater);
      // A listed id that is the node's own id, or an instance-path id ending in the id it was created with
      var listsNode = function (ids, currentId, createdId) {
        return ids.some(function (id) { return id === currentId || (typeof id === 'string' && id.slice(-(createdId.length + 1)) === ';' + createdId); });
      };
      slotIn(rsRemoved).findChild(function (n) { return n.name === 'Default'; }).remove();
      var ownNowId = ownNow.id;
      var addNowDefaultId = slotIn(rsAddNow).findChild(function (n) { return n.name === 'Default'; }).id;
      slotReset.beforeMainSlotGainsChild = {
        ownParentType: ownNow.parent ? ownNow.parent.type : null,
        ownIdChangedByAppend: ownNowId !== ownNowCreatedId,
        addedChild: namesOf(slotIn(rsAddNow)),
        removedChild: namesOf(slotIn(rsRemoved))
      };
      rsSlot.appendChild(makeRect('Later'));
      slotReset.sameTurn = {
        untouched: namesOf(slotIn(rsFresh)),
        addedChild: namesOf(slotIn(rsAddNow)),
        removedChild: namesOf(slotIn(rsRemoved))
      };
      // resetSlot() in the same turn as the main slot's edit
      attempt(slotReset, 'resetSameTurn', function () { slotIn(rsAddNow).resetSlot(); });
      try {
        var nowIds = idsOf(slotIn(rsAddNow));
        slotReset.afterSameTurnReset = {
          children: readChildren(slotIn(rsAddNow)),
          ownRemoved: ownNow.removed,
          ownStillListed: listsNode(nowIds, ownNowId, ownNowCreatedId),
          defaultListed: nowIds.indexOf(addNowDefaultId) >= 0
        };
        var removedHit = await figma.getNodeByIdAsync(ownNowId);
        slotReset.afterSameTurnReset.ownFoundById = !!removedHit;
        var found = rsAddNow.findAll(function () { return true; });
        slotReset.afterSameTurnReset.findAllReturnsRemoved = found.some(function (n) { return n.removed; });
      } catch (e) {
        slotReset.afterSameTurnResetError = errText(e);
      }
      await pause();
      slotReset.afterYield = {
        untouched: namesOf(slotIn(rsFresh)),
        addedChildNotYetReset: safeNames(slotIn(rsAddLater)),
        removedChild: namesOf(slotIn(rsRemoved)),
        addedChildResetInSameTurn: readChildren(slotIn(rsAddNow))
      };
      // resetSlot() after yielding
      var ownLaterId = ownLater.id;
      var addLaterDefault = slotIn(rsAddLater).findChild(function (n) { return n.name === 'Default'; });
      var addLaterDefaultId = addLaterDefault ? addLaterDefault.id : null;
      attempt(slotReset, 'resetAfterYield', function () { slotIn(rsAddLater).resetSlot(); });
      try {
        var laterIds = idsOf(slotIn(rsAddLater));
        slotReset.afterResetAfterYield = {
          children: readChildren(slotIn(rsAddLater)),
          ownRemoved: ownLater.removed,
          ownStillListed: listsNode(laterIds, ownLaterId, ownLaterCreatedId),
          defaultListed: addLaterDefaultId !== null && laterIds.indexOf(addLaterDefaultId) >= 0
        };
      } catch (e) {
        slotReset.afterResetAfterYieldError = errText(e);
      }
      attempt(slotReset, 'resetRemovedChildSlot', function () { slotIn(rsRemoved).resetSlot(); });
      slotReset.removedChildAfterReset = safeNames(slotIn(rsRemoved));
      await pause();
      slotReset.afterSecondYield = {
        addedChildResetInSameTurn: readChildren(slotIn(rsAddNow)),
        addedChildResetAfterYield: readChildren(slotIn(rsAddLater))
      };
      // resetSlot() on the main component's own slot
      attempt(slotReset, 'resetSlotOnMain', function () { rsSlot.resetSlot(); });
      slotReset.mainSlotAfterResetSlot = namesOf(rsSlot);
    } catch (e) {
      slotReset.error = errText(e);
    }
    results.checks.slotReset = slotReset;

    // 13. What a slot accepts: another slot, a move into a plain frame, a main component, and an instance of the slot's own component
    var slotNesting = {};
    try {
      var nsComp = makeComp('__fn_slot_nesting__', 200, 100);
      var outer = nsComp.createSlot();
      outer.name = 'Outer';
      var inner = nsComp.createSlot();
      inner.name = 'Inner';
      slotNesting.innerParentAtCreate = inner.parent ? inner.parent.type : null;
      slotNesting.innerRefFieldsAtCreate = refFieldsOf(inner);
      attempt(slotNesting, 'slotIntoSlot', function () { outer.appendChild(inner); return inner.parent.type; });
      slotNesting.afterSlotIntoSlot = { slotKeys: slotKeysOf(nsComp), innerType: inner.type, innerRefFields: refFieldsOf(inner) };
      var nsInst = nsComp.createInstance();
      root.appendChild(nsInst);
      var nsInstInner = slotIn(nsInst, 'Inner');
      slotNesting.instanceInner = nsInstInner ? { parentType: nsInstInner.parent.type, refKeyMatches: slotRefKey(nsInstInner) === slotRefKey(inner) } : null;
      slotNesting.instanceLayersWithSlotInSlot = layersOf(nsInst);
      var holder = figma.createFrame();
      root.appendChild(holder);
      holder.name = 'Holder';
      nsComp.appendChild(holder);
      attempt(slotNesting, 'slotIntoPlainFrame', function () { holder.appendChild(inner); return inner.parent.type; });
      slotNesting.afterSlotIntoPlainFrame = { slotKeys: slotKeysOf(nsComp), innerType: inner.type, innerRefFields: refFieldsOf(inner) };
      var nsInst2 = nsComp.createInstance();
      root.appendChild(nsInst2);
      slotNesting.instanceLayersWithSlotInFrame = layersOf(nsInst2);
      // A slot that's still linked, moved straight into a plain frame
      var moveComp = makeComp('__fn_slot_frame_move__', 200, 100);
      var direct = moveComp.createSlot();
      direct.name = 'Direct';
      var directKey = slotRefKey(direct);
      var wrapper = figma.createFrame();
      root.appendChild(wrapper);
      wrapper.name = 'Wrapper';
      moveComp.appendChild(wrapper);
      attempt(slotNesting, 'linkedSlotIntoPlainFrame', function () { wrapper.appendChild(direct); return direct.parent.type; });
      var moveInst = moveComp.createInstance();
      root.appendChild(moveInst);
      slotNesting.afterLinkedSlotIntoPlainFrame = {
        type: direct.type,
        refFields: refFieldsOf(direct),
        refKeyKept: slotRefKey(direct) === directKey,
        slotKeys: slotKeysOf(moveComp),
        instanceLayers: layersOf(moveInst)
      };

      var hostComp = makeComp('__fn_slot_host__', 200, 100);
      var hostSlot = hostComp.createSlot();
      hostSlot.name = 'Content';
      var hostInst = hostComp.createInstance();
      root.appendChild(hostInst);
      var hostInstSlot = slotIn(hostInst);
      var guestForInstance = makeComp('__fn_guest_a__', 20, 20);
      attempt(slotNesting, 'mainComponentIntoInstanceSlot', function () { hostInstSlot.appendChild(guestForInstance); return guestForInstance.parent.type; });
      var guestInstance = guestForInstance.createInstance();
      root.appendChild(guestInstance);
      attempt(slotNesting, 'instanceIntoInstanceSlot', function () { hostInstSlot.appendChild(guestInstance); return guestInstance.parent.type; });
      var otherForMain = guestForInstance.createInstance();
      root.appendChild(otherForMain);
      attempt(slotNesting, 'otherInstanceIntoMainSlot', function () { hostSlot.appendChild(otherForMain); return otherForMain.parent.type; });
      var ownInstanceForInstance = hostComp.createInstance();
      root.appendChild(ownInstanceForInstance);
      attempt(slotNesting, 'ownInstanceIntoInstanceSlot', function () { hostInstSlot.appendChild(ownInstanceForInstance); return ownInstanceForInstance.parent.type; });
      var ownInstance = hostComp.createInstance();
      root.appendChild(ownInstance);
      attempt(slotNesting, 'ownInstanceIntoMainSlot', function () { hostSlot.appendChild(ownInstance); return ownInstance.parent.type; });
      var guestForMain = makeComp('__fn_guest_b__', 20, 20);
      attempt(slotNesting, 'mainComponentIntoMainSlot', function () { hostSlot.appendChild(guestForMain); return guestForMain.parent.type; });
      slotNesting.hostSlotChildrenTypes = hostSlot.children.map(function (c) { return c.type; });
    } catch (e) {
      slotNesting.error = errText(e);
    }
    results.checks.slotNesting = slotNesting;

    // 14. SLOT property definitions: their fields, duplicate names, description, slotSettings and limitViolations, preferred values, deleting a slot's property
    var slotDefinition = {};
    try {
      var dfComp = makeComp('__fn_slot_defs__', 200, 100);
      var dfSlot = dfComp.createSlot();
      dfSlot.name = 'Content';
      var dfKey = slotRefKey(dfSlot);
      var readDef = function () { return dfComp.componentPropertyDefinitions[dfKey]; };
      var describe = function (def) {
        return {
          fields: Object.keys(def).sort(),
          description: def.description === undefined ? 'undefined' : def.description,
          defaultValue: def.defaultValue === undefined ? 'undefined' : def.defaultValue,
          slotSettings: def.slotSettings === undefined ? 'undefined' : def.slotSettings,
          preferredValues: def.preferredValues === undefined ? 'undefined' : def.preferredValues
        };
      };
      slotDefinition.atCreate = describe(readDef());
      slotDefinition.slotNodeFields = {
        limitViolations: dfSlot.limitViolations,
        slotSettings: typeof dfSlot.slotSettings,
        minChildren: typeof dfSlot.minChildren,
        maxChildren: typeof dfSlot.maxChildren
      };
      // A name that's already taken
      attempt(slotDefinition, 'addSlotPropertyWithTakenName', function () { return dfComp.addComponentProperty('Content', 'SLOT', ''); });
      slotDefinition.takenNameKeyDiffers = slotDefinition.addSlotPropertyWithTakenName !== dfKey;
      slotDefinition.slotKeyCountAfterAddSlotProperty = slotKeysOf(dfComp).length;
      slotDefinition.slotLayersAfterAddSlotProperty = dfComp.findAll(function (n) { return n.type === 'SLOT'; }).length;
      // description
      attempt(slotDefinition, 'editDescription', function () { return dfComp.editComponentProperty(dfKey, { description: 'Main content' }); });
      slotDefinition.afterDescription = describe(readDef());
      // slotSettings, and the limitViolations they cause
      attempt(slotDefinition, 'editSlotSettings', function () { return dfComp.editComponentProperty(dfKey, { slotSettings: { minChildren: 1, maxChildren: 2 } }); });
      slotDefinition.afterSlotSettings = describe(readDef());
      var dfInst = dfComp.createInstance();
      root.appendChild(dfInst);
      var dfInstSlot = slotIn(dfInst);
      slotDefinition.limitsWhenEmpty = { main: dfSlot.limitViolations, instance: dfInstSlot.limitViolations };
      dfInstSlot.appendChild(makeRect('One'));
      dfInstSlot.appendChild(makeRect('Two'));
      dfInstSlot.appendChild(makeRect('Three'));
      slotDefinition.limitsWithThreeInInstance = { main: dfSlot.limitViolations, instance: dfInstSlot.limitViolations };
      attempt(slotDefinition, 'appendBeyondMax', function () { dfInstSlot.appendChild(makeRect('Four')); return dfInstSlot.children.length; });
      // preferred values, with allowPreferredValuesOnly
      var preferred = makeComp('__fn_preferred__', 20, 20);
      var notPreferred = makeComp('__fn_not_preferred__', 20, 20);
      attempt(slotDefinition, 'editPreferredValues', function () {
        return dfComp.editComponentProperty(dfKey, {
          preferredValues: [{ type: 'COMPONENT', key: preferred.key }],
          slotSettings: { minChildren: null, maxChildren: null, allowPreferredValuesOnly: true }
        });
      });
      var afterPref = readDef();
      slotDefinition.afterPreferredValues = {
        fields: Object.keys(afterPref).sort(),
        preferred: (afterPref.preferredValues || []).map(function (p) { return { type: p.type, keyMatches: p.key === preferred.key }; }),
        slotSettings: afterPref.slotSettings === undefined ? 'undefined' : afterPref.slotSettings
      };
      var dfInst2 = dfComp.createInstance();
      root.appendChild(dfInst2);
      var dfInst2Slot = slotIn(dfInst2);
      var prefInst = preferred.createInstance();
      root.appendChild(prefInst);
      attempt(slotDefinition, 'appendPreferred', function () { dfInst2Slot.appendChild(prefInst); return prefInst.parent.type; });
      slotDefinition.limitsWithPreferredOnly = dfInst2Slot.limitViolations;
      var notPrefInst = notPreferred.createInstance();
      root.appendChild(notPrefInst);
      attempt(slotDefinition, 'appendNotPreferred', function () { dfInst2Slot.appendChild(notPrefInst); return notPrefInst.parent.type; });
      slotDefinition.limitsWithNotPreferred = dfInst2Slot.limitViolations;
      // A plain rectangle alone, in another instance's slot
      var dfInst3 = dfComp.createInstance();
      root.appendChild(dfInst3);
      var dfInst3Slot = slotIn(dfInst3);
      attempt(slotDefinition, 'appendPlainRectangle', function () { dfInst3Slot.appendChild(makeRect('Loose')); return dfInst3Slot.children.length; });
      slotDefinition.limitsWithOnlyRectangle = dfInst3Slot.limitViolations;

      // Deleting the property a slot still uses
      var delComp = makeComp('__fn_slot_delete__', 120, 60);
      var delSlot = delComp.createSlot();
      delSlot.name = 'Gone';
      delSlot.appendChild(makeRect('Kept'));
      var delKey = slotRefKey(delSlot);
      var delInst = delComp.createInstance();
      root.appendChild(delInst);
      attempt(slotDefinition, 'deleteUsedSlotProperty', function () { delComp.deleteComponentProperty(delKey); });
      var gone = delComp.findOne(function (n) { return n.name === 'Gone'; });
      slotDefinition.afterDeleteUsedProperty = {
        slotKeys: slotKeysOf(delComp),
        heldNodeRemoved: delSlot.removed,
        layerByName: gone ? { type: gone.type, children: namesOf(gone), refFields: refFieldsOf(gone) } : null,
        existingInstanceLayers: delInst.findAll(function () { return true; }).map(function (d) { return d.type + ' ' + d.name; })
      };
    } catch (e) {
      slotDefinition.error = errText(e);
    }
    results.checks.slotDefinition = slotDefinition;

    // 15. Reading id, type and name on every layer of an instance whose slot holds instances of other components
    var slotInstanceReads = {};
    try {
      var leaf = makeComp('__fn_slot_leaf__', 40, 20);
      leaf.appendChild(makeRect('LeafRect'));
      var wrap = makeComp('__fn_slot_wrap__', 60, 30);
      var wrapLeaf = leaf.createInstance();
      root.appendChild(wrapLeaf);
      wrapLeaf.name = 'WrapLeaf';
      wrap.appendChild(wrapLeaf);
      var readsComp = makeComp('__fn_slot_reads__', 200, 100);
      var readsSlot = readsComp.createSlot();
      readsSlot.name = 'Content';
      var defaultWrap = wrap.createInstance();
      root.appendChild(defaultWrap);
      defaultWrap.name = 'DefaultWrap';
      readsSlot.appendChild(defaultWrap);
      var readsInst = readsComp.createInstance();
      root.appendChild(readsInst);
      // Walk children by hand so a failing read names its layer; then findAll() and getNodeByIdAsync() as plugins use them
      var readAll = async function (top) {
        var rec = { visited: 0, insideSlot: 0, instancesInsideSlot: 0, failures: [] };
        var slotIds = [];
        var fail = function (path, field, e) { if (rec.failures.length < 10) rec.failures.push({ path: path, field: field, error: errText(e) }); };
        var walk = function (n, path, inSlot) {
          rec.visited++;
          var t = null;
          try { n.id; } catch (e) { fail(path, 'id', e); }
          try { t = n.type; } catch (e) { fail(path, 'type', e); }
          try { n.name; } catch (e) { fail(path, 'name', e); }
          if (inSlot) {
            rec.insideSlot++;
            if (t === 'INSTANCE') rec.instancesInsideSlot++;
            try { slotIds.push(n.id); } catch (e) { /* recorded above */ }
          }
          var kids = null;
          try { kids = 'children' in n ? n.children : null; } catch (e) { fail(path, 'children', e); }
          if (kids) kids.forEach(function (c, i) { walk(c, path + '/' + i, inSlot || t === 'SLOT'); });
        };
        walk(top, 'instance', false);
        try {
          top.findAll(function () { return true; }).forEach(function (n) { return n.name + n.type + n.id; });
          rec.findAllReadsThrew = false;
        } catch (e) {
          rec.findAllReadsThrew = true;
          rec.findAllReadsError = errText(e);
        }
        var lookups = { found: 0, missing: 0, failures: [] };
        for (var i = 0; i < slotIds.length; i++) {
          try {
            var hit = await figma.getNodeByIdAsync(slotIds[i]);
            if (hit) {
              hit.name;
              lookups.found++;
            } else {
              lookups.missing++;
            }
          } catch (e) {
            if (lookups.failures.length < 5) lookups.failures.push(errText(e));
          }
        }
        rec.lookupsById = lookups;
        return rec;
      };
      slotInstanceReads.fresh = await readAll(readsInst);
      var addedWrap = wrap.createInstance();
      root.appendChild(addedWrap);
      addedWrap.name = 'AddedWrap';
      attempt(slotInstanceReads, 'appendInstanceToInstanceSlot', function () { slotIn(readsInst).appendChild(addedWrap); return addedWrap.parent.type; });
      slotInstanceReads.afterAppend = await readAll(readsInst);
      attempt(slotInstanceReads, 'resetSlot', function () { slotIn(readsInst).resetSlot(); });
      slotInstanceReads.afterResetSlot = await readAll(readsInst);
      slotInstanceReads.addedWrapRemovedByReset = addedWrap.removed;
    } catch (e) {
      slotInstanceReads.error = errText(e);
    }
    results.checks.slotInstanceReads = slotInstanceReads;

    // 16. A plain FRAME bound to a SLOT property from addComponentProperty(): its type in the main component and in instances, finding it, and what the instance side supports
    var frameAsSlot = {};
    try {
      // Two ways to look for slots: by criteria, and with a .type test
      var slotSearch = function (n, target) {
        var byCriteria = n.findAllWithCriteria({ types: ['SLOT'] });
        var byTypeTest = n.findAll(function (d) { return d.type === 'SLOT'; });
        var rec = { byCriteria: byCriteria.length, byTypeTest: byTypeTest.length };
        if (target) {
          var hit = byCriteria.filter(function (d) { return d.id === target.id; })[0];
          rec.criteriaReturnsTarget = !!hit;
          rec.typeOfReturnedTarget = hit ? hit.type : null;
        }
        return rec;
      };
      // The type Figma itself reports for the first layer named `name` under `node`, from a REST-style JSON export
      var restTypeOf = async function (node, name) {
        try {
          var json = await node.exportAsync({ format: 'JSON_REST_V1' });
          var found = null;
          var walk = function (n) {
            if (found || !n) return;
            if (n !== json.document && n.name === name) { found = n; return; }
            (n.children || []).forEach(walk);
          };
          walk(json.document);
          return found ? found.type : 'not found';
        } catch (e) {
          return { error: errText(e) };
        }
      };
      var faComp = makeComp('__fn_frame_as_slot__', 200, 100);
      var area = figma.createFrame();
      root.appendChild(area);
      area.name = 'Area';
      area.resize(120, 60);
      faComp.appendChild(area);
      var inside = makeRect('Inside');
      area.appendChild(inside);
      var faKey = null;
      attempt(frameAsSlot, 'addSlotProperty', function () { faKey = faComp.addComponentProperty('Area', 'SLOT', ''); return faKey; });
      attempt(frameAsSlot, 'bindFrame', function () {
        var refs = {};
        var old = area.componentPropertyReferences || {};
        Object.keys(old).forEach(function (f) { refs[f] = old[f]; });
        refs.slotContentId = faKey;
        area.componentPropertyReferences = refs;
      });
      frameAsSlot.mainLayer = {
        type: area.type,
        refFields: refFieldsOf(area),
        refKeyIsProperty: slotRefKey(area) === faKey,
        typeofResetSlot: typeof area.resetSlot,
        search: slotSearch(faComp, area),
        layersLinkedToASlotProperty: faComp.findAll(function (n) {
          var r = n.componentPropertyReferences;
          return !!r && !!r.slotContentId;
        }).length
      };
      var faInst = faComp.createInstance();
      root.appendChild(faInst);
      var faInstArea = faInst.findChild(function (n) { return n.name === 'Area'; });
      frameAsSlot.instanceLayer = faInstArea ? {
        type: faInstArea.type,
        refKeyIsProperty: slotRefKey(faInstArea) === faKey,
        children: namesOf(faInstArea),
        typeofResetSlot: typeof faInstArea.resetSlot,
        search: slotSearch(faInst, faInstArea)
      } : null;
      frameAsSlot.mainLayerTypeAfterInstance = area.type;
      await new Promise(function (resolve) { setTimeout(resolve, 250); });
      frameAsSlot.mainLayerAfterYield = { type: area.type, typeofResetSlot: typeof area.resetSlot, search: slotSearch(faComp, area) };
      // Is that FRAME the node object the plugin already held? A lookup by id, a clone (new node objects) and a REST export
      var lookedUp = await figma.getNodeByIdAsync(area.id);
      var faClone = faComp.clone();
      root.appendChild(faClone);
      var cloneArea = faClone.findChild(function (n) { return n.name === 'Area'; });
      frameAsSlot.mainLayerCrossChecks = {
        lookupIsHeldObject: lookedUp === area,
        lookupType: lookedUp ? lookedUp.type : null,
        cloneLayerType: cloneArea ? cloneArea.type : null,
        cloneTypeofResetSlot: cloneArea ? typeof cloneArea.resetSlot : null,
        restType: await restTypeOf(faComp, 'Area'),
        instanceRestType: await restTypeOf(faInst, 'Area')
      };
      if (faInstArea) {
        attempt(frameAsSlot, 'appendToInstanceSlot', function () { faInstArea.appendChild(makeRect('Added')); return namesOf(faInstArea); });
        attempt(frameAsSlot, 'resetInstanceSlot', function () { faInstArea.resetSlot(); return namesOf(faInstArea); });
        attempt(frameAsSlot, 'removeInheritedInInstanceSlot', function () {
          faInstArea.findChild(function (n) { return n.name === 'Inside'; }).remove();
          return namesOf(faInstArea);
        });
        attempt(frameAsSlot, 'resetAfterRemove', function () { faInstArea.resetSlot(); return namesOf(faInstArea); });
        attempt(frameAsSlot, 'editSlotSettings', function () { return faComp.editComponentProperty(faKey, { slotSettings: { maxChildren: 1 } }); });
        attempt(frameAsSlot, 'appendSecondChild', function () { faInstArea.appendChild(makeRect('Second')); return namesOf(faInstArea); });
        frameAsSlot.limitsWithTwoChildren = { instance: faInstArea.limitViolations, main: area.limitViolations === undefined ? 'undefined' : area.limitViolations };
      }
      // Binding something other than a plain frame
      var faRect = makeRect('NotAFrame');
      faComp.appendChild(faRect);
      attempt(frameAsSlot, 'bindRectangle', function () { faRect.componentPropertyReferences = { slotContentId: faKey }; return refFieldsOf(faRect); });
      var gridFrame = figma.createFrame();
      root.appendChild(gridFrame);
      gridFrame.name = 'Grid';
      faComp.appendChild(gridFrame);
      attempt(frameAsSlot, 'setGridLayout', function () { gridFrame.layoutMode = 'GRID'; return gridFrame.layoutMode; });
      attempt(frameAsSlot, 'bindGridFrame', function () { gridFrame.componentPropertyReferences = { slotContentId: faKey }; return refFieldsOf(gridFrame); });
      // Unbinding: back to a plain frame in instances?
      attempt(frameAsSlot, 'unbindFrame', function () { area.componentPropertyReferences = {}; return refFieldsOf(area); });
      var faInst2 = faComp.createInstance();
      root.appendChild(faInst2);
      var faInst2Area = faInst2.findChild(function (n) { return n.name === 'Area'; });
      frameAsSlot.afterUnbind = { mainType: area.type, instanceType: faInst2Area ? faInst2Area.type : null, slotKeys: slotKeysOf(faComp) };
      // The instance made before unbinding, whose slot was given children: its held layer, and the layer found again
      var faInstAreaAgain = faInst.findChild(function (n) { return n.name === 'Area'; });
      frameAsSlot.existingInstanceAfterUnbind = {
        heldLayerRemoved: faInstArea ? faInstArea.removed : null,
        foundAgainType: faInstAreaAgain ? faInstAreaAgain.type : null,
        foundAgainIsHeldObject: faInstAreaAgain === faInstArea,
        foundAgainChildren: faInstAreaAgain ? namesOf(faInstAreaAgain) : null,
        restType: await restTypeOf(faInst, 'Area'),
        newInstanceRestType: await restTypeOf(faInst2, 'Area')
      };

      // On variants, with the property on the set
      var makeAreaVariant = function (name) {
        var v = makeComp(name, 160, 80);
        var f = figma.createFrame();
        root.appendChild(f);
        f.name = 'Area';
        v.appendChild(f);
        return v;
      };
      var fvA = makeAreaVariant('Kind=A');
      var fvB = makeAreaVariant('Kind=B');
      var fvSet = figma.combineAsVariants([fvA, fvB], root);
      fvSet.name = '__fn_frame_as_slot_set__';
      var fvKey = null;
      attempt(frameAsSlot, 'addSlotPropertyOnSet', function () { fvKey = fvSet.addComponentProperty('Area', 'SLOT', ''); return fvKey; });
      attempt(frameAsSlot, 'bindVariantFrames', function () {
        [fvA, fvB].forEach(function (v) { v.findChild(function (n) { return n.name === 'Area'; }).componentPropertyReferences = { slotContentId: fvKey }; });
      });
      var fvInst = fvA.createInstance();
      root.appendChild(fvInst);
      var fvInstArea = fvInst.findChild(function (n) { return n.name === 'Area'; });
      frameAsSlot.variantInstance = {
        mainTypes: [fvA, fvB].map(function (v) {
          var a = v.findChild(function (n) { return n.name === 'Area'; });
          return a ? a.type : null;
        }),
        setSearch: slotSearch(fvSet),
        instanceType: fvInstArea ? fvInstArea.type : null
      };
      if (fvInstArea && fvInstArea.type === 'SLOT') {
        var carried = makeRect('Carried');
        attempt(frameAsSlot, 'appendCarried', function () { fvInstArea.appendChild(carried); return namesOf(fvInstArea); });
        attempt(frameAsSlot, 'switchVariant', function () { fvInst.setProperties({ Kind: 'B' }); });
        var fvAfter = fvInst.findChild(function (n) { return n.name === 'Area'; });
        var carriedAfter = fvAfter && fvAfter.children ? fvAfter.children.filter(function (n) { return n.name === 'Carried'; })[0] : null;
        frameAsSlot.afterSwitch = {
          type: fvAfter ? fvAfter.type : null,
          children: namesOf(fvAfter),
          heldSlotRemoved: fvInstArea.removed,
          heldCarriedRemoved: carried.removed,
          carriedIsHeldObject: carriedAfter === carried
        };
      }
    } catch (e) {
      frameAsSlot.error = errText(e);
    }
    results.checks.frameAsSlot = frameAsSlot;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'components-and-slots';
var EXPECTED = {
  propertyKeys: {
    definitionKeys: ['Label#<id>', 'Disabled#<id>', 'Size'],
    returnedTextKey: 'Label#<id>',
    returnedBoolKey: 'Disabled#<id>',
    unsuffixedTextError: "in setProperties: Could not find a component property with name: 'Label'",
    suffixedTextAndUnsuffixedVariantOk: true
  },
  variantPropertyDefs: {
    threw: true,
    error: 'in get_componentPropertyDefinitions: Can only get component property definitions of a component set or non-variant component'
  },
  emptyDefaults: {
    variantThrew: true,
    variantError: 'in addComponentProperty: Component property default value cannot be empty',
    textThrew: false
  },
  combineAsVariantsParsing: {
    plainChildNames: ['Property 1=Primary', 'Property 1=Secondary'],
    commaSet: {
      childNames: ['Property 1=Size=a,b', 'Size=c'],
      threw: true,
      error: 'in get_componentPropertyDefinitions: Component set has existing errors'
    }
  },
  slots: {
    createSlotOnSetType: 'undefined',
    createSlotOnVariantType: 'function',
    slotPropertyKey: 'Content#<id>',
    setPropertiesOnSlotThrew: true,
    setPropertiesOnSlotError: 'in setProperties: Slot component property values cannot be edited',
    clonePosInNoneLayoutSlot: { x: 99, y: 77, slotLayoutMode: 'NONE' }
  },
  annotations: {
    supported: true,
    readBackKeys: ['label', 'labelMarkdown'],
    roundTripBothError: 'in set_annotations: Property "annotations" failed validation: Only one of label or labelMarkdown should be given. at index 0',
    cleanRoundTripOk: true,
    cleanRoundTripError: null
  },
  variantClone: {
    originalRefs: {
      label: {
        characters: 'Label#<id>'
      },
      badge: {
        visible: 'Badge#<id>'
      },
      icon: {
        mainComponent: 'Icon#<id>'
      }
    },
    cloneName: 'State=default',
    clonePlacement: {
      parentType: 'PAGE',
      inOriginalSet: false
    },
    cloneRefs: {
      label: {},
      badge: {},
      icon: {}
    },
    setVariantCountAfterClone: 2,
    cloneRefsAfterAppendToSet: {
      label: {},
      badge: {},
      icon: {}
    },
    cloneRefsAfterRename: {
      label: {},
      badge: {},
      icon: {}
    },
    definitionKeysAfterClone: ['Label#<id>', 'Badge#<id>', 'Icon#<id>', 'State'],
    originalInstanceFollows: {
      threw: false,
      labelCharacters: 'Changed',
      badgeVisible: false,
      instanceProperties: ['Badge#<id>', 'Icon#<id>', 'Label#<id>', 'State']
    },
    cloneInstanceFollows: {
      threw: false,
      labelCharacters: 'Label',
      badgeVisible: true,
      instanceProperties: ['Badge#<id>', 'Icon#<id>', 'Label#<id>', 'State']
    },
    cloneRefsAfterRelink: {
      label: {
        characters: 'Label#<id>'
      },
      badge: {
        visible: 'Badge#<id>'
      },
      icon: {
        mainComponent: 'Icon#<id>'
      }
    },
    relinkedCloneInstanceFollows: {
      threw: false,
      labelCharacters: 'Changed',
      badgeVisible: false,
      instanceProperties: ['Badge#<id>', 'Icon#<id>', 'Label#<id>', 'State']
    }
  },
  componentDocs: {
    documentationLinks: {
      none: {
        threw: false
      },
      one: {
        threw: false
      },
      oneReadBack: [
        {
          uri: 'https://example.com/one'
        }
      ],
      two: {
        threw: true,
        error: 'in set_documentationLinks: Documentation links API takes a list of size 0 or 1'
      },
      afterTwoReadBack: [
        {
          uri: 'https://example.com/one'
        }
      ]
    },
    descriptionMarkdown: {
      bold: {
        threw: false,
        markdown: '**Bold** text',
        description: 'Bold text',
        roundTrips: true
      },
      bullets: {
        threw: false,
        markdown: '- one\n- two',
        description: 'one\ntwo',
        roundTrips: true
      },
      inlineCode: {
        threw: false,
        markdown: 'Use `token` here',
        description: 'Use token here',
        roundTrips: true
      },
      loneAsterisk: {
        threw: false,
        markdown: 'a \\* b',
        description: 'a * b',
        roundTrips: false
      },
      twoAsterisks: {
        threw: false,
        markdown: 'a \\* b \\* c',
        description: 'a * b * c',
        roundTrips: false
      },
      nestedFourSpaces: {
        threw: false,
        markdown: '- parent\n    - child',
        description: 'parent\nchild',
        roundTrips: true
      },
      nestedTwoSpaces: {
        threw: false,
        markdown: '- parent\n- child',
        description: 'parent\nchild',
        roundTrips: false
      },
      link: {
        threw: false,
        markdown: 'See [Docs](https://example.com/docs)',
        description: 'See Docs',
        roundTrips: true
      },
      intrawordAsterisks: {
        threw: false,
        markdown: 'file*name and other*thing',
        description: 'filename and otherthing',
        roundTrips: true
      },
      tightEmphasis: {
        threw: false,
        markdown: 'a *b* c',
        description: 'a b c',
        roundTrips: true
      }
    },
    plainDescription: {
      threw: false,
      description: 'Plain *text* and [a link](https://example.com)',
      markdown: 'Plain \\*text\\* and [a link](https://example.com)'
    },
    refused: {
      descriptionNull: {
        threw: true,
        error: 'in set_description: Property "description" failed validation: Expected string, received null'
      },
      descriptionUndefined: {
        threw: true,
        error: 'in set_description: Property "description" failed validation: Required value missing'
      },
      markdownNull: {
        threw: true,
        error: 'in set_descriptionMarkdown: Property "description" failed validation: Expected string, received null'
      },
      markdownUndefined: {
        threw: true,
        error: 'in set_descriptionMarkdown: Property "description" failed validation: Required value missing'
      }
    },
    clearWithEmptyString: {
      threw: false,
      description: '',
      markdown: ''
    },
    clearedVariant: {
      variantDescription: '',
      setDescription: 'Set description',
      instanceMainDescription: '',
      instanceMainParentDescription: 'Set description'
    },
    linksOnVariant: {
      threw: false
    },
    linksOnSet: {
      threw: false
    },
    linksReadBack: {
      variant: [
        {
          uri: 'https://example.com/variant'
        }
      ],
      set: [
        {
          uri: 'https://example.com/set'
        }
      ]
    }
  },
  defaultVariant: {
    setLayoutMode: 'NONE',
    afterCombine: {
      defaultVariant: 'Kind=a',
      layerOrder: ['Kind=a', 'Kind=b', 'Kind=c'],
      positions: ['Kind=a @ 0,0', 'Kind=b @ 0,0', 'Kind=c @ 0,0']
    },
    middleChildTopLeft: {
      defaultVariant: 'Kind=b',
      layerOrder: ['Kind=a', 'Kind=b', 'Kind=c'],
      positions: ['Kind=a @ 200,200', 'Kind=b @ 0,0', 'Kind=c @ 100,100']
    },
    higherVsLefter: {
      defaultVariant: 'Kind=b',
      layerOrder: ['Kind=a', 'Kind=b', 'Kind=c'],
      positions: ['Kind=a @ 200,200', 'Kind=b @ 100,0', 'Kind=c @ 0,50']
    },
    sameRow: {
      defaultVariant: 'Kind=b',
      layerOrder: ['Kind=a', 'Kind=b', 'Kind=c'],
      positions: ['Kind=a @ 100,0', 'Kind=b @ 0,0', 'Kind=c @ 200,0']
    },
    sameRowAfterLayerReorder: {
      defaultVariant: 'Kind=b',
      layerOrder: ['Kind=c', 'Kind=a', 'Kind=b'],
      positions: ['Kind=c @ 200,0', 'Kind=a @ 100,0', 'Kind=b @ 0,0']
    },
    slightlyLowerButLefter: {
      defaultVariant: 'Kind=c',
      layerOrder: ['Kind=c', 'Kind=a', 'Kind=b'],
      positions: ['Kind=c @ 0,10', 'Kind=a @ 200,200', 'Kind=b @ 100,0']
    },
    tiedAfterReorder: {
      defaultVariant: 'Kind=a',
      layerOrder: ['Kind=c', 'Kind=a', 'Kind=b'],
      positions: ['Kind=c @ 0,0', 'Kind=a @ 0,0', 'Kind=b @ 0,0']
    }
  },
  slotPerVariant: {
    afterCreateSlotOnBoth: {
      slotKeys: ['Content#<id>', 'Content#<id>'],
      smallRefs: {
        slotContentId: 'Content#<id>'
      },
      largeRefs: {
        slotContentId: 'Content#<id>'
      },
      sameKey: false
    },
    switchWithSeparateProperties: {
      before: {
        slotName: 'Content',
        children: ['Filler']
      },
      setProperties: 'ok',
      after: {
        slotName: 'Content',
        children: [],
        refKeyIsSmalls: false,
        oldSlotRemoved: false,
        fillerRemoved: true
      }
    },
    afterRenamingLargeSlot: {
      slotKeys: ['Content#<id>', 'Main#<id>'],
      smallName: 'Content',
      largeName: 'Main'
    },
    relink: 'ok',
    afterRelink: {
      slotKeys: ['Content#<id>', 'Main#<id>'],
      largeRefKeyIsSmalls: true,
      largeName: 'Content'
    },
    deleteWithKeyFromBeforeRenameError: 'in deleteComponentProperty: Could not find a component property with name: \'Content#<id>\'',
    orphanKeyIsRenamedLarge: true,
    deleteOrphan: 'ok',
    afterDeleteOrphan: {
      slotKeys: ['Content#<id>'],
      largeRefKeyIsSmalls: true
    },
    afterRenamingSmallSlot: {
      slotKeys: ['Shared#<id>'],
      smallName: 'Shared',
      largeName: 'Shared'
    },
    switchWithSharedProperty: {
      before: {
        slotName: 'Shared',
        children: ['Filler']
      },
      setProperties: 'ok',
      after: {
        slotName: 'Shared',
        children: ['Filler'],
        refKeyIsSmalls: true,
        oldSlotRemoved: true,
        fillerRemoved: true
      }
    },
    addSlotPropertyWithTakenNameOnSet: 'Shared#<id>',
    takenNameOnSet: {
      newKeyDiffers: true,
      slotKeyCount: 2,
      slotLayersAdded: 0
    }
  },
  slotRename: {
    createSlotType: 'function',
    atCreate: {
      type: 'SLOT',
      name: 'Slot',
      parentIsComponent: true,
      layoutMode: 'NONE',
      refFields: ['slotContentId'],
      slotKeys: ['Slot#<id>']
    },
    afterLayerRename: {
      slotKeys: ['Body#<id>'],
      refKey: 'Body#<id>',
      oldKeyStillDefined: false,
      sameIdSuffix: true
    },
    editPropertyName: 'Footer#<id>',
    afterPropertyRename: {
      slotKeys: ['Footer#<id>'],
      layerName: 'Footer',
      refKey: 'Footer#<id>'
    },
    instanceSlot: {
      name: 'Footer',
      refKey: 'Footer#<id>'
    },
    renameInstanceSlot: 'Renamed',
    afterInstanceSlotRename: {
      slotKeys: ['Footer#<id>'],
      mainLayerName: 'Footer'
    }
  },
  slotReset: {
    start: {
      children: ['Default'],
      inheritedIdIsInstanceSublayer: true
    },
    afterAppend: ['Default', 'Extra'],
    removeInheritedInSlot: 'ok',
    afterRemoveInherited: ['Extra'],
    removeInheritedOutsideSlotError: 'in remove: Removing this node is not allowed',
    resetSlot: 'ok',
    afterResetSlot: {
      children: ['Default'],
      sameSlotId: true,
      extraRemoved: true
    },
    overridesWithSlotContent: [],
    removeOverrides: 'ok',
    afterRemoveOverrides: {
      children: ['Default', 'Extra2'],
      extra2Removed: false
    },
    beforeMainSlotGainsChild: {
      ownParentType: 'SLOT',
      ownIdChangedByAppend: false,
      addedChild: ['Default', 'Own'],
      removedChild: []
    },
    sameTurn: {
      untouched: ['Default', 'Later'],
      addedChild: ['Default', 'Own'],
      removedChild: []
    },
    resetSameTurn: 'ok',
    afterSameTurnReset: {
      children: [
        {
          id: 'I<id>;<id>;<id>',
          type: 'RECTANGLE',
          removed: true,
          nameError: 'in get_name: The node (instance sublayer or table cell) with id "I<id>;<id>;<id>" does not exist'
        },
        {
          id: 'I<id>;<id>',
          type: 'RECTANGLE',
          removed: false,
          name: 'Later'
        }
      ],
      ownRemoved: true,
      ownStillListed: false,
      defaultListed: true,
      ownFoundById: false,
      findAllReturnsRemoved: true
    },
    afterYield: {
      untouched: ['Default', 'Later'],
      addedChildNotYetReset: ['Default', 'Own'],
      removedChild: [],
      addedChildResetInSameTurn: [
        {
          id: 'I<id>;<id>;<id>',
          type: 'RECTANGLE',
          removed: true,
          nameError: 'in get_name: The node (instance sublayer or table cell) with id "I<id>;<id>;<id>" does not exist'
        },
        {
          id: 'I<id>;<id>',
          type: 'RECTANGLE',
          removed: false,
          name: 'Later'
        }
      ]
    },
    resetAfterYield: 'ok',
    afterResetAfterYield: {
      children: [
        {
          id: 'I<id>;<id>;<id>',
          type: 'RECTANGLE',
          removed: true,
          nameError: 'in get_name: The node (instance sublayer or table cell) with id "I<id>;<id>;<id>" does not exist'
        },
        {
          id: 'I<id>;<id>',
          type: 'RECTANGLE',
          removed: false,
          name: 'Later'
        }
      ],
      ownRemoved: true,
      ownStillListed: false,
      defaultListed: true
    },
    resetRemovedChildSlot: 'ok',
    removedChildAfterReset: ['Default', 'Later'],
    afterSecondYield: {
      addedChildResetInSameTurn: [
        {
          id: 'I<id>;<id>;<id>',
          type: 'RECTANGLE',
          removed: true,
          nameError: 'in get_name: The node (instance sublayer or table cell) with id "I<id>;<id>;<id>" does not exist'
        },
        {
          id: 'I<id>;<id>',
          type: 'RECTANGLE',
          removed: false,
          name: 'Later'
        }
      ],
      addedChildResetAfterYield: [
        {
          id: 'I<id>;<id>;<id>',
          type: 'RECTANGLE',
          removed: true,
          nameError: 'in get_name: The node (instance sublayer or table cell) with id "I<id>;<id>;<id>" does not exist'
        },
        {
          id: 'I<id>;<id>',
          type: 'RECTANGLE',
          removed: false,
          name: 'Later'
        }
      ]
    },
    resetSlotOnMain: 'ok',
    mainSlotAfterResetSlot: ['Default', 'Later']
  },
  slotNesting: {
    innerParentAtCreate: 'COMPONENT',
    innerRefFieldsAtCreate: ['slotContentId'],
    slotIntoSlot: 'SLOT',
    afterSlotIntoSlot: {
      slotKeys: ['Inner#<id>', 'Outer#<id>'],
      innerType: 'SLOT',
      innerRefFields: []
    },
    instanceInner: null,
    instanceLayersWithSlotInSlot: ['SLOT Outer in INSTANCE', 'FRAME Inner in SLOT'],
    slotIntoPlainFrame: 'FRAME',
    afterSlotIntoPlainFrame: {
      slotKeys: ['Inner#<id>', 'Outer#<id>'],
      innerType: 'SLOT',
      innerRefFields: []
    },
    instanceLayersWithSlotInFrame: ['SLOT Outer in INSTANCE', 'FRAME Holder in INSTANCE', 'FRAME Inner in FRAME'],
    linkedSlotIntoPlainFrame: 'FRAME',
    afterLinkedSlotIntoPlainFrame: {
      type: 'SLOT',
      refFields: ['slotContentId'],
      refKeyKept: true,
      slotKeys: ['Direct#<id>'],
      instanceLayers: ['FRAME Wrapper in INSTANCE', 'SLOT Direct in FRAME']
    },
    mainComponentIntoInstanceSlotError: 'in appendChild: Cannot move node. Node is not allowed SLOT node',
    instanceIntoInstanceSlot: 'SLOT',
    otherInstanceIntoMainSlot: 'SLOT',
    ownInstanceIntoInstanceSlot: 'SLOT',
    ownInstanceIntoMainSlotError: 'in appendChild: Cannot move node. Node is not allowed SLOT node',
    mainComponentIntoMainSlotError: 'in appendChild: Cannot move node. Node is not allowed SLOT node',
    hostSlotChildrenTypes: ['INSTANCE']
  },
  slotDefinition: {
    atCreate: {
      fields: ['description', 'preferredValues', 'type'],
      description: null,
      defaultValue: 'undefined',
      slotSettings: 'undefined',
      preferredValues: []
    },
    slotNodeFields: {
      limitViolations: [],
      slotSettings: 'undefined',
      minChildren: 'undefined',
      maxChildren: 'undefined'
    },
    addSlotPropertyWithTakenName: 'Content#<id>',
    takenNameKeyDiffers: true,
    slotKeyCountAfterAddSlotProperty: 2,
    slotLayersAfterAddSlotProperty: 1,
    editDescription: 'Content#<id>',
    afterDescription: {
      fields: ['description', 'preferredValues', 'type'],
      description: 'Main content',
      defaultValue: 'undefined',
      slotSettings: 'undefined',
      preferredValues: []
    },
    editSlotSettings: 'Content#<id>',
    afterSlotSettings: {
      fields: ['description', 'preferredValues', 'slotSettings', 'type'],
      description: 'Main content',
      defaultValue: 'undefined',
      slotSettings: {
        stretchChildOnInsert: false,
        displayEmptyByDefault: false,
        minChildren: 1,
        maxChildren: 2,
        allowPreferredValuesOnly: false
      },
      preferredValues: []
    },
    limitsWhenEmpty: {
      main: [],
      instance: ['BELOW_MIN']
    },
    limitsWithThreeInInstance: {
      main: [],
      instance: ['ABOVE_MAX']
    },
    appendBeyondMax: 4,
    editPreferredValues: 'Content#<id>',
    afterPreferredValues: {
      fields: ['description', 'preferredValues', 'slotSettings', 'type'],
      preferred: [
        {
          type: 'COMPONENT',
          keyMatches: true
        }
      ],
      slotSettings: {
        stretchChildOnInsert: false,
        displayEmptyByDefault: false,
        minChildren: null,
        maxChildren: null,
        allowPreferredValuesOnly: true
      }
    },
    appendPreferred: 'SLOT',
    limitsWithPreferredOnly: [],
    appendNotPreferred: 'SLOT',
    limitsWithNotPreferred: ['HAS_NON_PREFERRED'],
    appendPlainRectangle: 1,
    limitsWithOnlyRectangle: ['HAS_NON_PREFERRED'],
    deleteUsedSlotProperty: 'ok',
    afterDeleteUsedProperty: {
      slotKeys: [],
      heldNodeRemoved: false,
      layerByName: {
        type: 'SLOT',
        children: ['Kept'],
        refFields: []
      },
      existingInstanceLayers: ['FRAME Gone', 'RECTANGLE Kept']
    }
  },
  slotInstanceReads: {
    fresh: {
      visited: 5,
      insideSlot: 3,
      instancesInsideSlot: 2,
      failures: [],
      findAllReadsThrew: false,
      lookupsById: {
        found: 3,
        missing: 0,
        failures: []
      }
    },
    appendInstanceToInstanceSlot: 'SLOT',
    afterAppend: {
      visited: 8,
      insideSlot: 6,
      instancesInsideSlot: 4,
      failures: [],
      findAllReadsThrew: false,
      lookupsById: {
        found: 6,
        missing: 0,
        failures: []
      }
    },
    resetSlot: 'ok',
    afterResetSlot: {
      visited: 5,
      insideSlot: 3,
      instancesInsideSlot: 2,
      failures: [],
      findAllReadsThrew: false,
      lookupsById: {
        found: 3,
        missing: 0,
        failures: []
      }
    },
    addedWrapRemovedByReset: true
  },
  frameAsSlot: {
    addSlotProperty: 'Area#<id>',
    bindFrame: 'ok',
    mainLayer: {
      type: 'FRAME',
      refFields: ['slotContentId'],
      refKeyIsProperty: true,
      typeofResetSlot: 'undefined',
      search: {
        byCriteria: 1,
        byTypeTest: 0,
        criteriaReturnsTarget: true,
        typeOfReturnedTarget: 'FRAME'
      },
      layersLinkedToASlotProperty: 1
    },
    instanceLayer: {
      type: 'SLOT',
      refKeyIsProperty: true,
      children: ['Inside'],
      typeofResetSlot: 'function',
      search: {
        byCriteria: 1,
        byTypeTest: 1,
        criteriaReturnsTarget: true,
        typeOfReturnedTarget: 'SLOT'
      }
    },
    mainLayerTypeAfterInstance: 'FRAME',
    mainLayerAfterYield: {
      type: 'FRAME',
      typeofResetSlot: 'undefined',
      search: {
        byCriteria: 1,
        byTypeTest: 0,
        criteriaReturnsTarget: true,
        typeOfReturnedTarget: 'FRAME'
      }
    },
    mainLayerCrossChecks: {
      lookupIsHeldObject: true,
      lookupType: 'FRAME',
      cloneLayerType: 'SLOT',
      cloneTypeofResetSlot: 'function',
      restType: 'SLOT',
      instanceRestType: 'SLOT'
    },
    appendToInstanceSlot: ['Inside', 'Added'],
    resetInstanceSlot: ['Inside'],
    removeInheritedInInstanceSlot: [],
    resetAfterRemove: ['Inside'],
    editSlotSettings: 'Area#<id>',
    appendSecondChild: ['Inside', 'Second'],
    limitsWithTwoChildren: {
      instance: ['ABOVE_MAX'],
      main: 'undefined'
    },
    bindRectangleError: 'in set_componentPropertyReferences: Slot property cannot be applied to a non-frame node',
    setGridLayout: 'GRID',
    bindGridFrameError: 'in set_componentPropertyReferences: Slot property cannot be applied to frame nodes with "GRID" layoutMode',
    unbindFrame: [],
    afterUnbind: {
      mainType: 'FRAME',
      instanceType: 'FRAME',
      slotKeys: ['Area#<id>']
    },
    existingInstanceAfterUnbind: {
      heldLayerRemoved: false,
      foundAgainType: 'FRAME',
      foundAgainIsHeldObject: false,
      foundAgainChildren: ['Inside'],
      restType: 'FRAME',
      newInstanceRestType: 'FRAME'
    },
    addSlotPropertyOnSet: 'Area#<id>',
    bindVariantFrames: 'ok',
    variantInstance: {
      mainTypes: ['FRAME', 'FRAME'],
      setSearch: {
        byCriteria: 2,
        byTypeTest: 0
      },
      instanceType: 'SLOT'
    },
    appendCarried: ['Carried'],
    switchVariant: 'ok',
    afterSwitch: {
      type: 'SLOT',
      children: ['Carried'],
      heldSlotRemoved: true,
      heldCarriedRemoved: true,
      carriedIsHeldObject: false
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
