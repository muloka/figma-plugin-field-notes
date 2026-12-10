// Figma Plugin Field Notes — Variables & Tokens Probe
// Run in a scratch dev plugin, Scripter, or via figma_execute.
// Creates a temporary frame, its variable collections and an effect style, and removes them in finally.

async function runProbe() {
  var results = {
    meta: { editorType: figma.editorType || null },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;
  var col = null;
  try {
    // 1. Editor-type check before calling local variables API
    if (figma.editorType !== 'figma' || !figma.variables) {
      results.checks.variablesApiAvailable = false;
      finishProbe(results);
      return results;
    }
    results.checks.variablesApiAvailable = true;

    col = figma.variables.createVariableCollection('__field_notes_vars_probe__');
    var modeId = col.defaultModeId;
    var colorVar = figma.variables.createVariable('brand', col, 'COLOR');
    colorVar.setValueForMode(modeId, { r: 0.1, g: 0.4, b: 0.9, a: 1 });
    var floatVar = figma.variables.createVariable('spacing', col, 'FLOAT');
    floatVar.setValueForMode(modeId, 16);
    var stringVar = figma.variables.createVariable('label', col, 'STRING');
    var aliasVar = figma.variables.createVariable('primary', col, 'COLOR');

    // 2. setValueForMode with VARIABLE_ALIAS object vs bare variable ID string
    var aliasCheck = {};
    try {
      aliasVar.setValueForMode(modeId, { type: 'VARIABLE_ALIAS', id: colorVar.id });
      aliasCheck.aliasObjectOk = true;
      aliasCheck.aliasObjectStored = aliasVar.valuesByMode[modeId];
    } catch (e) {
      aliasCheck.aliasObjectOk = false;
      aliasCheck.aliasObjectError = e && e.message ? e.message : String(e);
    }
    try {
      aliasVar.setValueForMode(modeId, colorVar.id);
      aliasCheck.bareStringOnColorThrew = false;
    } catch (e) {
      aliasCheck.bareStringOnColorThrew = true;
      aliasCheck.bareStringOnColorError = e && e.message ? e.message : String(e);
    }
    stringVar.setValueForMode(modeId, colorVar.id);
    aliasCheck.bareStringOnStringStored = stringVar.valuesByMode[modeId];
    results.checks.variableAlias = aliasCheck;

    // 3. node.setBoundVariable('fills', colorVar) vs setBoundVariableForPaint + boundVariables shapes
    root = figma.createFrame();
    root.name = '__field_notes_probe_vars__';
    var rect = figma.createRectangle();
    root.appendChild(rect);
    rect.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];

    try {
      rect.setBoundVariable('fills', colorVar);
      results.checks.directSetBoundVariableFills = { threw: false };
    } catch (e) {
      results.checks.directSetBoundVariableFills = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var fillsCopy = rect.fills.slice();
      fillsCopy[0] = figma.variables.setBoundVariableForPaint(fillsCopy[0], 'color', colorVar);
      rect.fills = fillsCopy;
      rect.setBoundVariable('width', floatVar);
      results.checks.setBoundVariableForPaint = {
        ok: true,
        boundWidthShape: rect.boundVariables.width,
        boundFillsShape: rect.boundVariables.fills,
        resolvedAlias: aliasVar.resolveForConsumer(rect)
      };
    } catch (e) {
      results.checks.setBoundVariableForPaint = { ok: false, error: e && e.message ? e.message : String(e) };
    }

    // 4. Plan mode ceiling probe (try adding modes until error or safety cap of 12)
    var addedModes = 1;
    var modeLimitError = null;
    for (var i = 2; i <= 12; i++) {
      try {
        col.addMode('Mode ' + i);
        addedModes = i;
      } catch (e) {
        modeLimitError = e && e.message ? e.message : String(e);
        break;
      }
    }
    results.checks.modeLimit = {
      modesReached: addedModes,
      hitLimit: modeLimitError !== null,
      error: modeLimitError
    };

    // 5. setBoundVariableForEffect: does binding a field drop spread? Drop and inner shadows, read back from a node and an effect style
    var effectBinding = { cases: {} };
    var fxCol = null;
    var fxStyle = null;
    try {
      fxCol = figma.variables.createVariableCollection('__field_notes_fx_probe__');
      var fxModeId = fxCol.defaultModeId;
      var fxColor = figma.variables.createVariable('shadow-color', fxCol, 'COLOR');
      fxColor.setValueForMode(fxModeId, { r: 0, g: 0.5, b: 0, a: 0.8 });
      var fxFloat = figma.variables.createVariable('shadow-size', fxCol, 'FLOAT');
      fxFloat.setValueForMode(fxModeId, 12);
      fxStyle = figma.createEffectStyle();
      fxStyle.name = '__field_notes_fx_probe__';
      var fxNode = figma.createRectangle();
      root.appendChild(fxNode);
      var makeShadow = function (type) {
        var e = { type: type, color: { r: 1, g: 0, b: 0, a: 0.5 }, offset: { x: 2, y: 3 }, radius: 8, spread: 4, visible: true, blendMode: 'NORMAL' };
        if (type === 'DROP_SHADOW') e.showShadowBehindNode = false;
        return e;
      };
      var pickEffect = function (e) {
        if (!e) return null;
        return {
          type: e.type,
          color: e.color,
          offset: e.offset,
          radius: e.radius,
          spread: e.spread,
          hasSpreadKey: Object.prototype.hasOwnProperty.call(e, 'spread'),
          showShadowBehindNode: e.showShadowBehindNode,
          boundVariables: e.boundVariables || null
        };
      };
      var effectCases = [
        ['dropShadowColor', 'DROP_SHADOW', 'color', fxColor],
        ['innerShadowColor', 'INNER_SHADOW', 'color', fxColor],
        ['dropShadowRadius', 'DROP_SHADOW', 'radius', fxFloat],
        ['dropShadowSpread', 'DROP_SHADOW', 'spread', fxFloat]
      ];
      for (var ec = 0; ec < effectCases.length; ec++) {
        var effectInput = makeShadow(effectCases[ec][1]);
        var effectRec = { field: effectCases[ec][2] };
        try {
          var boundEffect = figma.variables.setBoundVariableForEffect(effectInput, effectCases[ec][2], effectCases[ec][3]);
          effectRec.returned = pickEffect(boundEffect);
          effectRec.inputSpreadAfterCall = effectInput.spread;
          fxNode.effects = [boundEffect];
          effectRec.nodeRead = pickEffect(fxNode.effects[0]);
          fxStyle.effects = [boundEffect];
          effectRec.styleRead = pickEffect(fxStyle.effects[0]);
        } catch (e) {
          effectRec.error = e && e.message ? e.message : String(e);
        }
        effectBinding.cases[effectCases[ec][0]] = effectRec;
      }
      // The field workaround: write spread back onto the returned effect after binding color
      try {
        var rebound = figma.variables.setBoundVariableForEffect(makeShadow('DROP_SHADOW'), 'color', fxColor);
        var withSpread = {};
        for (var rk in rebound) withSpread[rk] = rebound[rk];
        withSpread.spread = 4;
        fxNode.effects = [withSpread];
        effectBinding.spreadWrittenBackAfterBinding = { nodeRead: pickEffect(fxNode.effects[0]) };
      } catch (e) {
        effectBinding.spreadWrittenBackAfterBinding = { error: e && e.message ? e.message : String(e) };
      }
      // The fuller field workaround on an inner shadow: write the resolved colour and spread back after binding color
      try {
        var innerBound = figma.variables.setBoundVariableForEffect(makeShadow('INNER_SHADOW'), 'color', fxColor);
        var innerFixed = {};
        for (var ik in innerBound) innerFixed[ik] = innerBound[ik];
        innerFixed.spread = 4;
        innerFixed.color = fxColor.resolveForConsumer(fxNode).value;
        fxNode.effects = [innerFixed];
        effectBinding.innerShadowColorAndSpreadWrittenBack = { nodeRead: pickEffect(fxNode.effects[0]) };
      } catch (e) {
        effectBinding.innerShadowColorAndSpreadWrittenBack = { error: e && e.message ? e.message : String(e) };
      }
      // Binding the effect the node already holds, rather than a fresh object
      try {
        fxNode.effects = [makeShadow('DROP_SHADOW')];
        var fromNode = figma.variables.setBoundVariableForEffect(fxNode.effects[0], 'color', fxColor);
        effectBinding.boundFromNodeEffect = { nodeBefore: pickEffect(fxNode.effects[0]), returned: pickEffect(fromNode) };
      } catch (e) {
        effectBinding.boundFromNodeEffect = { error: e && e.message ? e.message : String(e) };
      }
      effectBinding.colorVariableResolved = fxColor.resolveForConsumer(fxNode).value;
    } catch (e) {
      effectBinding.error = e && e.message ? e.message : String(e);
    }
    results.checks.effectBindingSpread = effectBinding;

    // 6. cornerRadius bindings: the aggregate field vs the four corners, nodes without independent corners, and scopes
    var cornerBinding = {};
    try {
      if (!fxCol) throw new Error('section 5 did not create its collection');
      var crModeId = fxCol.defaultModeId;
      var radiusAll = figma.variables.createVariable('radius-all-scopes', fxCol, 'FLOAT');
      radiusAll.setValueForMode(crModeId, 8);
      var radiusNone = figma.variables.createVariable('radius-no-scopes', fxCol, 'FLOAT');
      radiusNone.setValueForMode(crModeId, 12);
      try { radiusNone.scopes = []; } catch (e) { cornerBinding.emptyScopesError = e && e.message ? e.message : String(e); }
      var radiusGap = figma.variables.createVariable('radius-gap-scope', fxCol, 'FLOAT');
      radiusGap.setValueForMode(crModeId, 6);
      try { radiusGap.scopes = ['GAP']; } catch (e) { cornerBinding.gapScopeError = e && e.message ? e.message : String(e); }
      cornerBinding.scopesAsStored = { allScopes: radiusAll.scopes, empty: radiusNone.scopes, gapOnly: radiusGap.scopes };
      var cornerFields = ['cornerRadius', 'topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'];
      var cornerState = function (node) {
        var out = { values: {}, bound: {} };
        var bv = node.boundVariables || {};
        for (var cf = 0; cf < cornerFields.length; cf++) {
          var f = cornerFields[cf];
          if (f in node) out.values[f] = node[f] === figma.mixed ? 'mixed' : node[f];
          if (bv[f]) out.bound[f] = bv[f].id === radiusAll.id ? 'radius-all-scopes' : bv[f].id === radiusNone.id ? 'radius-no-scopes' : bv[f].id === radiusGap.id ? 'radius-gap-scope' : bv[f].id;
        }
        return out;
      };
      var bindRadius = function (node, field, variable) {
        var rec = {};
        try {
          node.setBoundVariable(field, variable);
          rec.threw = false;
        } catch (e) {
          rec.threw = true;
          rec.error = e && e.message ? e.message : String(e);
        }
        rec.after = cornerState(node);
        return rec;
      };
      var newFrame = function () { var f = figma.createFrame(); f.resize(40, 40); root.appendChild(f); return f; };

      var aggFrame = newFrame();
      cornerBinding.frameAggregate = bindRadius(aggFrame, 'cornerRadius', radiusAll);
      cornerBinding.frameAggregateUnbound = bindRadius(aggFrame, 'cornerRadius', null);

      var perCornerFrame = newFrame();
      ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'].forEach(function (f) { perCornerFrame.setBoundVariable(f, radiusAll); });
      cornerBinding.framePerCorner = { after: cornerState(perCornerFrame) };
      cornerBinding.framePerCornerUnboundViaAggregate = bindRadius(perCornerFrame, 'cornerRadius', null);
      var unbindEach = {};
      try {
        ['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'].forEach(function (f) { perCornerFrame.setBoundVariable(f, null); });
        unbindEach.threw = false;
      } catch (e) {
        unbindEach.threw = true;
        unbindEach.error = e && e.message ? e.message : String(e);
      }
      unbindEach.after = cornerState(perCornerFrame);
      cornerBinding.framePerCornerUnboundEachCorner = unbindEach;

      var oneCornerFrame = newFrame();
      oneCornerFrame.setBoundVariable('topLeftRadius', radiusAll);
      cornerBinding.frameOneCorner = { after: cornerState(oneCornerFrame) };

      var rectNode = figma.createRectangle();
      root.appendChild(rectNode);
      cornerBinding.rectangleAggregate = bindRadius(rectNode, 'cornerRadius', radiusAll);

      var polygonNode = figma.createPolygon();
      root.appendChild(polygonNode);
      cornerBinding.polygonAggregate = bindRadius(polygonNode, 'cornerRadius', radiusAll);

      cornerBinding.emptyScopesAggregate = bindRadius(newFrame(), 'cornerRadius', radiusNone);
      cornerBinding.emptyScopesOneCorner = bindRadius(newFrame(), 'topLeftRadius', radiusNone);
      cornerBinding.gapScopeAggregate = bindRadius(newFrame(), 'cornerRadius', radiusGap);
    } catch (e) {
      cornerBinding.error = e && e.message ? e.message : String(e);
    }
    results.checks.cornerRadiusBinding = cornerBinding;

    // 7. Clearing a text binding made per range: setBoundVariable(field, null) vs setRangeBoundVariable(..., null)
    var rangeUnbind = {};
    try {
      if (!fxCol) throw new Error('section 5 did not create its collection');
      await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
      var sizeVar = figma.variables.createVariable('font-size', fxCol, 'FLOAT');
      sizeVar.setValueForMode(fxCol.defaultModeId, 20);
      var describeAlias = function (v) {
        if (v === figma.mixed) return 'mixed';
        if (v === null || v === undefined) return v === null ? null : 'undefined';
        if (Array.isArray(v)) return v.map(describeAlias);
        return v.id === sizeVar.id ? 'font-size' : v.id;
      };
      var textState = function (t) {
        var len = t.characters.length;
        var bv = t.boundVariables || {};
        return {
          nodeBoundFontSize: bv.fontSize === undefined ? 'absent' : describeAlias(bv.fontSize),
          rangeBoundWhole: describeAlias(t.getRangeBoundVariable(0, len, 'fontSize')),
          rangeBoundFirstWord: describeAlias(t.getRangeBoundVariable(0, 5, 'fontSize')),
          fontSize: t.fontSize === figma.mixed ? 'mixed' : t.fontSize
        };
      };
      var tryStep = function (t, fn) {
        var rec = {};
        try { fn(); rec.threw = false; } catch (e) { rec.threw = true; rec.error = e && e.message ? e.message : String(e); }
        rec.state = textState(t);
        return rec;
      };
      var newText = function () { var t = figma.createText(); root.appendChild(t); t.characters = 'Hello world'; return t; };

      var wholeRange = newText();
      rangeUnbind.boundWholeRange = tryStep(wholeRange, function () { wholeRange.setRangeBoundVariable(0, wholeRange.characters.length, 'fontSize', sizeVar); });
      rangeUnbind.wholeRangeThenNodeNull = tryStep(wholeRange, function () { wholeRange.setBoundVariable('fontSize', null); });
      // Runs after the binding above is already gone, so it shows only that the call is harmless on unbound text.
      rangeUnbind.wholeRangeThenRangeNull = tryStep(wholeRange, function () { wholeRange.setRangeBoundVariable(0, wholeRange.characters.length, 'fontSize', null); });

      var partRange = newText();
      rangeUnbind.boundFirstWord = tryStep(partRange, function () { partRange.setRangeBoundVariable(0, 5, 'fontSize', sizeVar); });
      rangeUnbind.firstWordThenNodeNull = tryStep(partRange, function () { partRange.setBoundVariable('fontSize', null); });
      rangeUnbind.firstWordThenRangeNull = tryStep(partRange, function () { partRange.setRangeBoundVariable(0, 5, 'fontSize', null); });

      var partRange2 = newText();
      partRange2.setRangeBoundVariable(0, 5, 'fontSize', sizeVar);
      rangeUnbind.firstWordSegments = partRange2.getStyledTextSegments(['boundVariables']).map(function (seg) {
        return { start: seg.start, end: seg.end, fontSize: seg.boundVariables && seg.boundVariables.fontSize ? describeAlias(seg.boundVariables.fontSize) : null };
      });
      rangeUnbind.firstWordThenWholeRangeNull = tryStep(partRange2, function () { partRange2.setRangeBoundVariable(0, partRange2.characters.length, 'fontSize', null); });

      var wholeNode = newText();
      rangeUnbind.boundWithSetBoundVariable = tryStep(wholeNode, function () { wholeNode.setBoundVariable('fontSize', sizeVar); });
      rangeUnbind.nodeBindingThenNodeNull = tryStep(wholeNode, function () { wholeNode.setBoundVariable('fontSize', null); });
    } catch (e) {
      rangeUnbind.error = e && e.message ? e.message : String(e);
    }
    results.checks.textRangeBindingClear = rangeUnbind;

    // 8. A new variable's modes before a value is set, per type: valuesByMode, resolveForConsumer, and a mode added later
    var unsetModes = {};
    var extraCols = [];
    var errText = function (e) { return e && e.message ? e.message : String(e); };
    // valuesByMode keyed by mode name; a key that isn't one of the collection's modes is listed by count, since ids change per run
    var valuesByName = function (v, c) {
      var names = {};
      c.modes.forEach(function (m) { names[m.modeId] = m.name; });
      var out = {};
      var strays = 0;
      var vbm = v.valuesByMode;
      for (var k in vbm) {
        if (Object.prototype.hasOwnProperty.call(names, k)) out[names[k]] = vbm[k];
        else out['(not a mode of the collection) ' + (++strays)] = vbm[k];
      }
      return out;
    };
    var resolvedIn = function (v, node) {
      try { return v.resolveForConsumer(node).value; } catch (e) { return { error: errText(e) }; }
    };
    try {
      if (!root) throw new Error('section 3 did not create its frame');
      var umCol = figma.variables.createVariableCollection('__field_notes_unset_modes__');
      extraCols.push(umCol);
      var umLight = umCol.defaultModeId;
      umCol.renameMode(umLight, 'Light');
      var umDark = umCol.addMode('Dark');
      var modeFrame = function (modeId) {
        var f = figma.createFrame();
        root.appendChild(f);
        f.setExplicitVariableModeForCollection(umCol, modeId);
        return f;
      };
      var umLightFrame = modeFrame(umLight);
      var umDarkFrame = modeFrame(umDark);
      var umSamples = [['FLOAT', 7], ['COLOR', { r: 0.25, g: 0.5, b: 0.75, a: 1 }], ['STRING', 'set'], ['BOOLEAN', true]];
      var umVars = {};
      for (var us = 0; us < umSamples.length; us++) {
        var umType = umSamples[us][0];
        var umVar = figma.variables.createVariable('unset/' + umType.toLowerCase(), umCol, umType);
        umVars[umType] = umVar;
        var umRec = {
          fresh: valuesByName(umVar, umCol),
          freshResolved: { Light: resolvedIn(umVar, umLightFrame), Dark: resolvedIn(umVar, umDarkFrame) }
        };
        umVar.setValueForMode(umLight, umSamples[us][1]);
        umRec.afterSettingLight = valuesByName(umVar, umCol);
        umRec.darkResolvedAfterSettingLight = resolvedIn(umVar, umDarkFrame);
        unsetModes[umType] = umRec;
      }
      var neverSet = figma.variables.createVariable('unset/never-set', umCol, 'FLOAT');
      var bothSet = figma.variables.createVariable('unset/both-set', umCol, 'FLOAT');
      bothSet.setValueForMode(umLight, 7);
      bothSet.setValueForMode(umDark, 9);
      // The other types with Light and Dark set, Dark to a value that isn't the type's default, so a copy of the last mode shows
      var bothSetOthers = [['COLOR', { r: 0.25, g: 0.5, b: 0.75, a: 1 }, { r: 0.75, g: 0.25, b: 0.5, a: 1 }], ['STRING', 'light', 'dark'], ['BOOLEAN', false, true]];
      var bothSetVars = {};
      for (var bo = 0; bo < bothSetOthers.length; bo++) {
        var boVar = figma.variables.createVariable('unset/both-set-' + bothSetOthers[bo][0].toLowerCase(), umCol, bothSetOthers[bo][0]);
        boVar.setValueForMode(umLight, bothSetOthers[bo][1]);
        boVar.setValueForMode(umDark, bothSetOthers[bo][2]);
        bothSetVars[bothSetOthers[bo][0]] = boVar;
      }
      var umLate = umCol.addMode('Late');
      var umLateFrame = modeFrame(umLate);
      var afterAdd = {};
      for (var ut in umVars) {
        afterAdd[ut] = { values: valuesByName(umVars[ut], umCol), lateResolved: resolvedIn(umVars[ut], umLateFrame) };
      }
      afterAdd.neverSetFloat = { values: valuesByName(neverSet, umCol), lateResolved: resolvedIn(neverSet, umLateFrame) };
      afterAdd.lightAndDarkSetFloat = { values: valuesByName(bothSet, umCol), lateResolved: resolvedIn(bothSet, umLateFrame) };
      afterAdd.lightAndDarkSetByType = {};
      for (var bt in bothSetVars) {
        afterAdd.lightAndDarkSetByType[bt] = { values: valuesByName(bothSetVars[bt], umCol), lateResolved: resolvedIn(bothSetVars[bt], umLateFrame) };
      }
      unsetModes.modeAddedAfterTheVariables = afterAdd;
      // Which mode a new mode copies: five distinct values, so the default, the first other mode, the last, the lowest and the highest all differ
      var srcCol = figma.variables.createVariableCollection('__field_notes_add_mode_source__');
      extraCols.push(srcCol);
      srcCol.renameMode(srcCol.defaultModeId, 'Light');
      var srcVar = figma.variables.createVariable('unset/five-modes', srcCol, 'FLOAT');
      var srcValues = [['Light', 7], ['Dark', 9], ['Dim', 3], ['Dusk', 11], ['Dawn', 5]];
      for (var sv = 0; sv < srcValues.length; sv++) {
        var svMode = sv === 0 ? srcCol.defaultModeId : srcCol.addMode(srcValues[sv][0]);
        srcVar.setValueForMode(svMode, srcValues[sv][1]);
      }
      srcCol.addMode('Late');
      unsetModes.modeAddedToFiveModes = valuesByName(srcVar, srcCol);
    } catch (e) {
      unsetModes.error = errText(e);
    }
    results.checks.unsetModeValues = unsetModes;

    // 9. setValueForMode with a mode id the variable's collection doesn't have: another collection's, a removed one, made-up ones
    var foreignMode = {};
    var fmB = null;
    try {
      var fmA = figma.variables.createVariableCollection('__field_notes_mode_ids_a__');
      extraCols.push(fmA);
      fmA.renameMode(fmA.defaultModeId, 'A only');
      fmB = figma.variables.createVariableCollection('__field_notes_mode_ids_b__');
      extraCols.push(fmB);
      var fmLight = fmB.defaultModeId;
      fmB.renameMode(fmLight, 'Light');
      fmB.addMode('Dark');
      var fmGone = fmB.addMode('Gone');
      var fmFloat = figma.variables.createVariable('mode-ids/float', fmB, 'FLOAT');
      var setStep = function (v, modeId, value) {
        var rec = {};
        try { v.setValueForMode(modeId, value); rec.threw = false; } catch (e) { rec.threw = true; rec.error = errText(e); }
        rec.after = valuesByName(v, fmB);
        rec.modeKeyCount = Object.keys(v.valuesByMode).length;
        return rec;
      };
      foreignMode.ownMode = setStep(fmFloat, fmLight, 3);
      foreignMode.otherCollectionMode = setStep(fmFloat, fmA.defaultModeId, 4);
      foreignMode.idThatExistsNowhere = setStep(fmFloat, '999:9', 5);
      foreignMode.notAnId = setStep(fmFloat, 'not-a-mode', 6);
      foreignMode.goneBeforeRemoval = setStep(fmFloat, fmGone, 8);
      fmB.removeMode(fmGone);
      foreignMode.afterRemoveMode = { values: valuesByName(fmFloat, fmB), modeKeyCount: Object.keys(fmFloat.valuesByMode).length };
      foreignMode.removedMode = setStep(fmFloat, fmGone, 10);
      var fmOthers = [['COLOR', { r: 0.25, g: 0.5, b: 0.75, a: 1 }], ['STRING', 'set'], ['BOOLEAN', true]];
      foreignMode.otherCollectionModeByType = {};
      for (var fo = 0; fo < fmOthers.length; fo++) {
        var fmVar = figma.variables.createVariable('mode-ids/' + fmOthers[fo][0].toLowerCase(), fmB, fmOthers[fo][0]);
        foreignMode.otherCollectionModeByType[fmOthers[fo][0]] = setStep(fmVar, fmA.defaultModeId, fmOthers[fo][1]);
      }
    } catch (e) {
      foreignMode.error = errText(e);
    }
    results.checks.foreignModeId = foreignMode;

    // 10. A parent collection's mode id vs an extension's on one variable (extend() is Enterprise-only; other plans record its refusal)
    var extendedCheck = { extendOk: false };
    try {
      if (!fmB) throw new Error('section 9 did not create its collection');
      var fmExt = fmB.extend('__field_notes_mode_ids_ext__');
      extraCols.push(fmExt);
      extendedCheck.extendOk = true;
      var parentModeIds = fmB.modes.map(function (m) { return m.modeId; });
      extendedCheck.modes = fmExt.modes.map(function (m) { return { name: m.name, sameIdAsParent: parentModeIds.indexOf(m.modeId) >= 0 }; });
      var extVar = figma.variables.createVariable('mode-ids/extended', fmB, 'FLOAT');
      extVar.setValueForMode(fmB.defaultModeId, 1);
      var extStep = async function (modeId, value) {
        var rec = {};
        try { extVar.setValueForMode(modeId, value); rec.threw = false; } catch (e) { rec.threw = true; rec.error = errText(e); }
        rec.parentValues = valuesByName(extVar, fmB);
        try {
          var extValues = await extVar.valuesByModeForCollectionAsync(fmExt);
          rec.extensionValues = {};
          fmExt.modes.forEach(function (m) { rec.extensionValues[m.name] = extValues[m.modeId]; });
        } catch (e) { rec.extensionValuesError = errText(e); }
        return rec;
      };
      extendedCheck.parentModeId = await extStep(fmB.defaultModeId, 2);
      extendedCheck.extensionModeId = await extStep(fmExt.modes[0].modeId, 3);
    } catch (e) {
      extendedCheck.error = errText(e);
    }
    results.checks.extendedCollectionModeId = extendedCheck;

    // 11. Variable.scopes: which single scopes each type accepts, and what an assignment with a scope that doesn't fit does
    var scopeCheck = {};
    try {
      var scCol = figma.variables.createVariableCollection('__field_notes_scopes__');
      extraCols.push(scCol);
      var allScopes = ['ALL_SCOPES', 'TEXT_CONTENT', 'CORNER_RADIUS', 'WIDTH_HEIGHT', 'GAP', 'ALL_FILLS', 'FRAME_FILL', 'SHAPE_FILL',
        'TEXT_FILL', 'STROKE_COLOR', 'STROKE_FLOAT', 'EFFECT_FLOAT', 'EFFECT_COLOR', 'OPACITY', 'COLOR_OPACITY', 'FONT_FAMILY',
        'FONT_STYLE', 'FONT_WEIGHT', 'FONT_SIZE', 'LINE_HEIGHT', 'LETTER_SPACING', 'PARAGRAPH_SPACING', 'PARAGRAPH_INDENT'];
      var scTypes = ['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'];
      var scCount = 0;
      var freshVar = function (type) { scCount++; return figma.variables.createVariable('scopes/' + type.toLowerCase() + '-' + scCount, scCol, type); };
      var assignScopes = function (v, scopes) {
        var rec = { before: v.scopes.slice() };
        try { v.scopes = scopes; rec.threw = false; } catch (e) { rec.threw = true; rec.error = errText(e); }
        rec.after = v.scopes.slice();
        return rec;
      };
      var accepted = {};
      var storedOtherwise = [];
      var refusalMessages = [];
      var refusalsLeftScopes = true;
      scopeCheck.freshScopes = {};
      scTypes.forEach(function (t) {
        scopeCheck.freshScopes[t] = freshVar(t).scopes.slice();
        accepted[t] = [];
        allScopes.forEach(function (s) {
          var r = assignScopes(freshVar(t), [s]);
          if (r.threw) {
            if (refusalMessages.indexOf(r.error) < 0) refusalMessages.push(r.error);
            if (JSON.stringify(r.after) !== JSON.stringify(r.before)) refusalsLeftScopes = false;
          } else {
            accepted[t].push(s);
            if (JSON.stringify(r.after) !== JSON.stringify([s])) storedOtherwise.push({ type: t, scope: s, after: r.after });
          }
        });
      });
      scopeCheck.singleScopeAccepted = accepted;
      scopeCheck.singleScopeStoredOtherwise = storedOtherwise;
      scopeCheck.refusalError = refusalMessages.length ? refusalMessages[0] : null;
      scopeCheck.refusalErrorCount = refusalMessages.length;
      scopeCheck.refusalsLeftScopesUnchanged = refusalsLeftScopes;
      scopeCheck.reported = {
        colorFontSize: assignScopes(freshVar('COLOR'), ['FONT_SIZE']),
        floatAllFills: assignScopes(freshVar('FLOAT'), ['ALL_FILLS']),
        stringCornerRadius: assignScopes(freshVar('STRING'), ['CORNER_RADIUS'])
      };
      scopeCheck.mixedFitFirst = assignScopes(freshVar('COLOR'), ['ALL_FILLS', 'FONT_SIZE']);
      scopeCheck.mixedFitLast = assignScopes(freshVar('COLOR'), ['FONT_SIZE', 'ALL_FILLS']);
      var narrowed = freshVar('COLOR');
      scopeCheck.narrowing = assignScopes(narrowed, ['STROKE_COLOR']);
      scopeCheck.mixedAfterNarrowing = assignScopes(narrowed, ['ALL_FILLS', 'FONT_SIZE']);
      scopeCheck.allScopesWithAnother = assignScopes(freshVar('COLOR'), ['ALL_SCOPES', 'ALL_FILLS']);
      scopeCheck.allFillsWithFrameFill = assignScopes(freshVar('COLOR'), ['ALL_FILLS', 'FRAME_FILL']);
      scopeCheck.duplicate = assignScopes(freshVar('COLOR'), ['ALL_FILLS', 'ALL_FILLS']);
      scopeCheck.unknownScope = assignScopes(freshVar('COLOR'), ['NOT_A_SCOPE']);
      scopeCheck.notAnArray = assignScopes(freshVar('COLOR'), 'ALL_FILLS');
      scopeCheck.empty = {};
      scTypes.forEach(function (t) { scopeCheck.empty[t] = assignScopes(freshVar(t), []); });
      scopeCheck.twoThatFit = assignScopes(freshVar('COLOR'), ['FRAME_FILL', 'STROKE_COLOR']);
      scopeCheck.twoThatFitReversed = assignScopes(freshVar('COLOR'), ['STROKE_COLOR', 'FRAME_FILL']);
      scopeCheck.threeFillScopes = assignScopes(freshVar('COLOR'), ['FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL']);
      // TRANSFORM isn't in @figma/plugin-typings 1.143.0, but the runtime's validation message lists it
      scopeCheck.transformScope = {};
      scTypes.forEach(function (t) { scopeCheck.transformScope[t] = assignScopes(freshVar(t), ['TRANSFORM']); });
    } catch (e) {
      scopeCheck.error = errText(e);
    }
    results.checks.scopeAssignment = scopeCheck;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (col) {
      try { col.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (fxStyle) {
      try { fxStyle.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (fxCol) {
      try { fxCol.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (extraCols) {
      for (var xc = extraCols.length - 1; xc >= 0; xc--) {
        try { extraCols[xc].remove(); } catch (e) { results.scratchCleanupOk = false; }
      }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'variables-and-tokens';
var EXPECTED = {
  variablesApiAvailable: true,
  variableAlias: {
    aliasObjectOk: true,
    aliasObjectStored: { type: 'VARIABLE_ALIAS', id: 'VariableID:<id>' },
    bareStringOnColorThrew: true,
    bareStringOnColorError: 'in setValueForMode: Mismatched variable resolved type for mode <id>',
    bareStringOnStringStored: 'VariableID:<id>'
  },
  directSetBoundVariableFills: {
    threw: true,
    error: 'in setBoundVariable: fills and strokes variable bindings must be set on paints directly'
  },
  setBoundVariableForPaint: {
    ok: true,
    boundWidthShape: { type: 'VARIABLE_ALIAS', id: 'VariableID:<id>' },
    boundFillsShape: [{ type: 'VARIABLE_ALIAS', id: 'VariableID:<id>' }]
  },
  effectBindingSpread: {
    cases: {
      dropShadowColor: {
        field: 'color',
        returned: {
          type: 'DROP_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            color: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        inputSpreadAfterCall: 4,
        nodeRead: {
          type: 'DROP_SHADOW',
          color: {
            r: 0,
            g: 0.5,
            b: 0,
            a: 0.800000011920929
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            color: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        styleRead: {
          type: 'DROP_SHADOW',
          color: {
            r: 0,
            g: 0.5,
            b: 0,
            a: 0.800000011920929
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            color: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        }
      },
      innerShadowColor: {
        field: 'color',
        returned: {
          type: 'INNER_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          boundVariables: {
            color: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        inputSpreadAfterCall: 4,
        nodeRead: {
          type: 'INNER_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          boundVariables: {
            color: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        styleRead: {
          type: 'INNER_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          boundVariables: {
            color: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        }
      },
      dropShadowRadius: {
        field: 'radius',
        returned: {
          type: 'DROP_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            radius: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        inputSpreadAfterCall: 4,
        nodeRead: {
          type: 'DROP_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 12,
          spread: 0,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            radius: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        styleRead: {
          type: 'DROP_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 12,
          spread: 0,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            radius: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        }
      },
      dropShadowSpread: {
        field: 'spread',
        returned: {
          type: 'DROP_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 0,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            spread: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        inputSpreadAfterCall: 4,
        nodeRead: {
          type: 'DROP_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 12,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            spread: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        },
        styleRead: {
          type: 'DROP_SHADOW',
          color: {
            r: 1,
            g: 0,
            b: 0,
            a: 0.5
          },
          offset: {
            x: 2,
            y: 3
          },
          radius: 8,
          spread: 12,
          hasSpreadKey: true,
          showShadowBehindNode: false,
          boundVariables: {
            spread: {
              type: 'VARIABLE_ALIAS',
              id: 'VariableID:<id>'
            }
          }
        }
      }
    },
    spreadWrittenBackAfterBinding: {
      nodeRead: {
        type: 'DROP_SHADOW',
        color: {
          r: 0,
          g: 0.5,
          b: 0,
          a: 0.800000011920929
        },
        offset: {
          x: 2,
          y: 3
        },
        radius: 8,
        spread: 4,
        hasSpreadKey: true,
        showShadowBehindNode: false,
        boundVariables: {
          color: {
            type: 'VARIABLE_ALIAS',
            id: 'VariableID:<id>'
          }
        }
      }
    },
    innerShadowColorAndSpreadWrittenBack: {
      nodeRead: {
        type: 'INNER_SHADOW',
        color: {
          r: 0,
          g: 0.5,
          b: 0,
          a: 0.800000011920929
        },
        offset: {
          x: 2,
          y: 3
        },
        radius: 8,
        spread: 4,
        hasSpreadKey: true,
        boundVariables: {
          color: {
            type: 'VARIABLE_ALIAS',
            id: 'VariableID:<id>'
          }
        }
      }
    },
    boundFromNodeEffect: {
      nodeBefore: {
        type: 'DROP_SHADOW',
        color: {
          r: 1,
          g: 0,
          b: 0,
          a: 0.5
        },
        offset: {
          x: 2,
          y: 3
        },
        radius: 8,
        spread: 4,
        hasSpreadKey: true,
        showShadowBehindNode: false,
        boundVariables: {}
      },
      returned: {
        type: 'DROP_SHADOW',
        color: {
          r: 1,
          g: 0,
          b: 0,
          a: 0.5
        },
        offset: {
          x: 2,
          y: 3
        },
        radius: 8,
        spread: 0,
        hasSpreadKey: true,
        showShadowBehindNode: false,
        boundVariables: {
          color: {
            type: 'VARIABLE_ALIAS',
            id: 'VariableID:<id>'
          }
        }
      }
    },
    colorVariableResolved: {
      r: 0,
      g: 0.5,
      b: 0,
      a: 0.800000011920929
    }
  },
  cornerRadiusBinding: {
    scopesAsStored: {
      allScopes: ['ALL_SCOPES'],
      empty: [],
      gapOnly: ['GAP']
    },
    frameAggregate: {
      threw: false,
      after: {
        values: {
          cornerRadius: 8,
          topLeftRadius: 8,
          topRightRadius: 8,
          bottomLeftRadius: 8,
          bottomRightRadius: 8
        },
        bound: {
          topLeftRadius: 'radius-all-scopes',
          topRightRadius: 'radius-all-scopes',
          bottomLeftRadius: 'radius-all-scopes',
          bottomRightRadius: 'radius-all-scopes'
        }
      }
    },
    frameAggregateUnbound: {
      threw: false,
      after: {
        values: {
          cornerRadius: 8,
          topLeftRadius: 8,
          topRightRadius: 8,
          bottomLeftRadius: 8,
          bottomRightRadius: 8
        },
        bound: {
          topLeftRadius: 'radius-all-scopes',
          topRightRadius: 'radius-all-scopes',
          bottomLeftRadius: 'radius-all-scopes',
          bottomRightRadius: 'radius-all-scopes'
        }
      }
    },
    framePerCorner: {
      after: {
        values: {
          cornerRadius: 8,
          topLeftRadius: 8,
          topRightRadius: 8,
          bottomLeftRadius: 8,
          bottomRightRadius: 8
        },
        bound: {
          topLeftRadius: 'radius-all-scopes',
          topRightRadius: 'radius-all-scopes',
          bottomLeftRadius: 'radius-all-scopes',
          bottomRightRadius: 'radius-all-scopes'
        }
      }
    },
    framePerCornerUnboundViaAggregate: {
      threw: false,
      after: {
        values: {
          cornerRadius: 8,
          topLeftRadius: 8,
          topRightRadius: 8,
          bottomLeftRadius: 8,
          bottomRightRadius: 8
        },
        bound: {
          topLeftRadius: 'radius-all-scopes',
          topRightRadius: 'radius-all-scopes',
          bottomLeftRadius: 'radius-all-scopes',
          bottomRightRadius: 'radius-all-scopes'
        }
      }
    },
    framePerCornerUnboundEachCorner: {
      threw: false,
      after: {
        values: {
          cornerRadius: 8,
          topLeftRadius: 8,
          topRightRadius: 8,
          bottomLeftRadius: 8,
          bottomRightRadius: 8
        },
        bound: {}
      }
    },
    frameOneCorner: {
      after: {
        values: {
          cornerRadius: 'mixed',
          topLeftRadius: 8,
          topRightRadius: 0,
          bottomLeftRadius: 0,
          bottomRightRadius: 0
        },
        bound: {
          topLeftRadius: 'radius-all-scopes'
        }
      }
    },
    rectangleAggregate: {
      threw: false,
      after: {
        values: {
          cornerRadius: 8,
          topLeftRadius: 8,
          topRightRadius: 8,
          bottomLeftRadius: 8,
          bottomRightRadius: 8
        },
        bound: {
          topLeftRadius: 'radius-all-scopes',
          topRightRadius: 'radius-all-scopes',
          bottomLeftRadius: 'radius-all-scopes',
          bottomRightRadius: 'radius-all-scopes'
        }
      }
    },
    polygonAggregate: {
      threw: false,
      after: {
        values: {
          cornerRadius: 8
        },
        bound: {
          cornerRadius: 'radius-all-scopes'
        }
      }
    },
    emptyScopesAggregate: {
      threw: false,
      after: {
        values: {
          cornerRadius: 12,
          topLeftRadius: 12,
          topRightRadius: 12,
          bottomLeftRadius: 12,
          bottomRightRadius: 12
        },
        bound: {
          topLeftRadius: 'radius-no-scopes',
          topRightRadius: 'radius-no-scopes',
          bottomLeftRadius: 'radius-no-scopes',
          bottomRightRadius: 'radius-no-scopes'
        }
      }
    },
    emptyScopesOneCorner: {
      threw: false,
      after: {
        values: {
          cornerRadius: 'mixed',
          topLeftRadius: 12,
          topRightRadius: 0,
          bottomLeftRadius: 0,
          bottomRightRadius: 0
        },
        bound: {
          topLeftRadius: 'radius-no-scopes'
        }
      }
    },
    gapScopeAggregate: {
      threw: false,
      after: {
        values: {
          cornerRadius: 6,
          topLeftRadius: 6,
          topRightRadius: 6,
          bottomLeftRadius: 6,
          bottomRightRadius: 6
        },
        bound: {
          topLeftRadius: 'radius-gap-scope',
          topRightRadius: 'radius-gap-scope',
          bottomLeftRadius: 'radius-gap-scope',
          bottomRightRadius: 'radius-gap-scope'
        }
      }
    }
  },
  textRangeBindingClear: {
    boundWholeRange: {
      threw: false,
      state: {
        nodeBoundFontSize: ['font-size'],
        rangeBoundWhole: 'font-size',
        rangeBoundFirstWord: 'font-size',
        fontSize: 20
      }
    },
    wholeRangeThenNodeNull: {
      threw: false,
      state: {
        nodeBoundFontSize: 'absent',
        rangeBoundWhole: null,
        rangeBoundFirstWord: null,
        fontSize: 20
      }
    },
    wholeRangeThenRangeNull: {
      threw: false,
      state: {
        nodeBoundFontSize: 'absent',
        rangeBoundWhole: null,
        rangeBoundFirstWord: null,
        fontSize: 20
      }
    },
    boundFirstWord: {
      threw: false,
      state: {
        nodeBoundFontSize: ['font-size'],
        rangeBoundWhole: 'mixed',
        rangeBoundFirstWord: 'font-size',
        fontSize: 'mixed'
      }
    },
    firstWordThenNodeNull: {
      threw: false,
      state: {
        nodeBoundFontSize: ['font-size'],
        rangeBoundWhole: 'mixed',
        rangeBoundFirstWord: 'font-size',
        fontSize: 'mixed'
      }
    },
    firstWordThenRangeNull: {
      threw: false,
      state: {
        nodeBoundFontSize: 'absent',
        rangeBoundWhole: null,
        rangeBoundFirstWord: null,
        fontSize: 'mixed'
      }
    },
    firstWordSegments: [
      {
        start: 0,
        end: 5,
        fontSize: 'font-size'
      },
      {
        start: 5,
        end: 11,
        fontSize: null
      }
    ],
    firstWordThenWholeRangeNull: {
      threw: false,
      state: {
        nodeBoundFontSize: 'absent',
        rangeBoundWhole: null,
        rangeBoundFirstWord: null,
        fontSize: 'mixed'
      }
    },
    boundWithSetBoundVariable: {
      threw: false,
      state: {
        nodeBoundFontSize: ['font-size'],
        rangeBoundWhole: 'font-size',
        rangeBoundFirstWord: 'font-size',
        fontSize: 20
      }
    },
    nodeBindingThenNodeNull: {
      threw: false,
      state: {
        nodeBoundFontSize: 'absent',
        rangeBoundWhole: null,
        rangeBoundFirstWord: null,
        fontSize: 20
      }
    }
  },
  unsetModeValues: {
    FLOAT: {
      fresh: {
        Light: 0,
        Dark: 0
      },
      freshResolved: {
        Light: 0,
        Dark: 0
      },
      afterSettingLight: {
        Light: 7,
        Dark: 0
      },
      darkResolvedAfterSettingLight: 0
    },
    COLOR: {
      fresh: {
        Light: {
          r: 1,
          g: 1,
          b: 1,
          a: 1
        },
        Dark: {
          r: 1,
          g: 1,
          b: 1,
          a: 1
        }
      },
      freshResolved: {
        Light: {
          r: 1,
          g: 1,
          b: 1,
          a: 1
        },
        Dark: {
          r: 1,
          g: 1,
          b: 1,
          a: 1
        }
      },
      afterSettingLight: {
        Light: {
          r: 0.25,
          g: 0.5,
          b: 0.75,
          a: 1
        },
        Dark: {
          r: 1,
          g: 1,
          b: 1,
          a: 1
        }
      },
      darkResolvedAfterSettingLight: {
        r: 1,
        g: 1,
        b: 1,
        a: 1
      }
    },
    STRING: {
      fresh: {
        Light: 'String value',
        Dark: 'String value'
      },
      freshResolved: {
        Light: 'String value',
        Dark: 'String value'
      },
      afterSettingLight: {
        Light: 'set',
        Dark: 'String value'
      },
      darkResolvedAfterSettingLight: 'String value'
    },
    BOOLEAN: {
      fresh: {
        Light: false,
        Dark: false
      },
      freshResolved: {
        Light: false,
        Dark: false
      },
      afterSettingLight: {
        Light: true,
        Dark: false
      },
      darkResolvedAfterSettingLight: false
    },
    modeAddedAfterTheVariables: {
      FLOAT: {
        values: {
          Light: 7,
          Dark: 0,
          Late: 0
        },
        lateResolved: 0
      },
      COLOR: {
        values: {
          Light: {
            r: 0.25,
            g: 0.5,
            b: 0.75,
            a: 1
          },
          Dark: {
            r: 1,
            g: 1,
            b: 1,
            a: 1
          },
          Late: {
            r: 1,
            g: 1,
            b: 1,
            a: 1
          }
        },
        lateResolved: {
          r: 1,
          g: 1,
          b: 1,
          a: 1
        }
      },
      STRING: {
        values: {
          Light: 'set',
          Dark: 'String value',
          Late: 'String value'
        },
        lateResolved: 'String value'
      },
      BOOLEAN: {
        values: {
          Light: true,
          Dark: false,
          Late: false
        },
        lateResolved: false
      },
      neverSetFloat: {
        values: {
          Light: 0,
          Dark: 0,
          Late: 0
        },
        lateResolved: 0
      },
      lightAndDarkSetFloat: {
        values: {
          Light: 7,
          Dark: 9,
          Late: 9
        },
        lateResolved: 9
      },
      lightAndDarkSetByType: {
        COLOR: {
          values: {
            Light: {
              r: 0.25,
              g: 0.5,
              b: 0.75,
              a: 1
            },
            Dark: {
              r: 0.75,
              g: 0.25,
              b: 0.5,
              a: 1
            },
            Late: {
              r: 0.75,
              g: 0.25,
              b: 0.5,
              a: 1
            }
          },
          lateResolved: {
            r: 0.75,
            g: 0.25,
            b: 0.5,
            a: 1
          }
        },
        STRING: {
          values: {
            Light: 'light',
            Dark: 'dark',
            Late: 'dark'
          },
          lateResolved: 'dark'
        },
        BOOLEAN: {
          values: {
            Light: false,
            Dark: true,
            Late: true
          },
          lateResolved: true
        }
      }
    },
    modeAddedToFiveModes: {
      Light: 7,
      Dark: 9,
      Dim: 3,
      Dusk: 11,
      Dawn: 5,
      Late: 5
    }
  },
  foreignModeId: {
    ownMode: {
      threw: false,
      after: {
        Light: 3,
        Dark: 0,
        Gone: 0
      },
      modeKeyCount: 3
    },
    otherCollectionMode: {
      threw: true,
      error: 'in setValueForMode: mode with id <id> not defined for variable',
      after: {
        Light: 3,
        Dark: 0,
        Gone: 0
      },
      modeKeyCount: 3
    },
    idThatExistsNowhere: {
      threw: true,
      error: 'in setValueForMode: mode with id <id> not defined for variable',
      after: {
        Light: 3,
        Dark: 0,
        Gone: 0
      },
      modeKeyCount: 3
    },
    notAnId: {
      threw: true,
      error: 'in setValueForMode: Invalid mode id not-a-mode',
      after: {
        Light: 3,
        Dark: 0,
        Gone: 0
      },
      modeKeyCount: 3
    },
    goneBeforeRemoval: {
      threw: false,
      after: {
        Light: 3,
        Dark: 0,
        Gone: 8
      },
      modeKeyCount: 3
    },
    afterRemoveMode: {
      values: {
        Light: 3,
        Dark: 0
      },
      modeKeyCount: 2
    },
    removedMode: {
      threw: true,
      error: 'in setValueForMode: mode with id <id> not defined for variable',
      after: {
        Light: 3,
        Dark: 0
      },
      modeKeyCount: 2
    },
    otherCollectionModeByType: {
      COLOR: {
        threw: true,
        error: 'in setValueForMode: mode with id <id> not defined for variable',
        after: {
          Light: {
            r: 1,
            g: 1,
            b: 1,
            a: 1
          },
          Dark: {
            r: 1,
            g: 1,
            b: 1,
            a: 1
          }
        },
        modeKeyCount: 2
      },
      STRING: {
        threw: true,
        error: 'in setValueForMode: mode with id <id> not defined for variable',
        after: {
          Light: 'String value',
          Dark: 'String value'
        },
        modeKeyCount: 2
      },
      BOOLEAN: {
        threw: true,
        error: 'in setValueForMode: mode with id <id> not defined for variable',
        after: {
          Light: false,
          Dark: false
        },
        modeKeyCount: 2
      }
    }
  },
  scopeAssignment: {
    freshScopes: {
      COLOR: ['ALL_SCOPES'],
      FLOAT: ['ALL_SCOPES'],
      STRING: ['ALL_SCOPES'],
      BOOLEAN: ['ALL_SCOPES']
    },
    singleScopeAccepted: {
      COLOR: ['ALL_SCOPES', 'ALL_FILLS', 'FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL', 'STROKE_COLOR', 'EFFECT_COLOR'],
      FLOAT: [
        'ALL_SCOPES',
        'TEXT_CONTENT',
        'CORNER_RADIUS',
        'WIDTH_HEIGHT',
        'GAP',
        'STROKE_FLOAT',
        'EFFECT_FLOAT',
        'OPACITY',
        'COLOR_OPACITY',
        'FONT_WEIGHT',
        'FONT_SIZE',
        'LINE_HEIGHT',
        'LETTER_SPACING',
        'PARAGRAPH_SPACING',
        'PARAGRAPH_INDENT'
      ],
      STRING: ['ALL_SCOPES', 'TEXT_CONTENT', 'FONT_FAMILY', 'FONT_STYLE'],
      BOOLEAN: ['ALL_SCOPES']
    },
    singleScopeStoredOtherwise: [],
    refusalError: 'in set_scopes: Invalid scope for this variable type',
    refusalErrorCount: 1,
    refusalsLeftScopesUnchanged: true,
    reported: {
      colorFontSize: {
        before: ['ALL_SCOPES'],
        threw: true,
        error: 'in set_scopes: Invalid scope for this variable type',
        after: ['ALL_SCOPES']
      },
      floatAllFills: {
        before: ['ALL_SCOPES'],
        threw: true,
        error: 'in set_scopes: Invalid scope for this variable type',
        after: ['ALL_SCOPES']
      },
      stringCornerRadius: {
        before: ['ALL_SCOPES'],
        threw: true,
        error: 'in set_scopes: Invalid scope for this variable type',
        after: ['ALL_SCOPES']
      }
    },
    mixedFitFirst: {
      before: ['ALL_SCOPES'],
      threw: true,
      error: 'in set_scopes: Invalid scope for this variable type',
      after: ['ALL_SCOPES']
    },
    mixedFitLast: {
      before: ['ALL_SCOPES'],
      threw: true,
      error: 'in set_scopes: Invalid scope for this variable type',
      after: ['ALL_SCOPES']
    },
    narrowing: {
      before: ['ALL_SCOPES'],
      threw: false,
      after: ['STROKE_COLOR']
    },
    mixedAfterNarrowing: {
      before: ['STROKE_COLOR'],
      threw: true,
      error: 'in set_scopes: Invalid scope for this variable type',
      after: ['STROKE_COLOR']
    },
    allScopesWithAnother: {
      before: ['ALL_SCOPES'],
      threw: true,
      error: 'in set_scopes: If ALL_SCOPES is set, other scopes cannot be set',
      after: ['ALL_SCOPES']
    },
    allFillsWithFrameFill: {
      before: ['ALL_SCOPES'],
      threw: true,
      error: 'in set_scopes: If ALL_FILLS is set, other fill scopes cannot be set',
      after: ['ALL_SCOPES']
    },
    duplicate: {
      before: ['ALL_SCOPES'],
      threw: true,
      error: 'in set_scopes: Duplicate scopes',
      after: ['ALL_SCOPES']
    },
    unknownScope: {
      before: ['ALL_SCOPES'],
      threw: true,
      error: 'in set_scopes: Property "scopes" failed validation: Invalid option: expected one of "ALL_SCOPES"|"TEXT_CONTENT"|"CORNER_RADIUS"|"WIDTH_HEIGHT"|"GAP"|"ALL_FILLS"|"FRAME_FILL"|"SHAPE_FILL"|"TEXT_FILL"|"STROKE_FLOAT"|"EFFECT_FLOAT"|"EFFECT_COLOR"|"OPACITY"|"FONT_STYLE"|"FONT_FAMILY"|"FONT_SIZE"|"LINE_HEIGHT"|"LETTER_SPACING"|"PARAGRAPH_SPACING"|"PARAGRAPH_INDENT"|"TRANSFORM"|"COLOR_OPACITY"|"STROKE_COLOR"|"FONT_WEIGHT" at index 0',
      after: ['ALL_SCOPES']
    },
    notAnArray: {
      before: ['ALL_SCOPES'],
      threw: true,
      error: 'in set_scopes: Property "scopes" failed validation: Expected array, received string',
      after: ['ALL_SCOPES']
    },
    empty: {
      COLOR: {
        before: ['ALL_SCOPES'],
        threw: false,
        after: []
      },
      FLOAT: {
        before: ['ALL_SCOPES'],
        threw: false,
        after: []
      },
      STRING: {
        before: ['ALL_SCOPES'],
        threw: false,
        after: []
      },
      BOOLEAN: {
        before: ['ALL_SCOPES'],
        threw: true,
        error: 'in set_scopes: Invalid scope for this variable type',
        after: ['ALL_SCOPES']
      }
    },
    twoThatFit: {
      before: ['ALL_SCOPES'],
      threw: false,
      after: ['FRAME_FILL', 'STROKE_COLOR']
    },
    twoThatFitReversed: {
      before: ['ALL_SCOPES'],
      threw: false,
      after: ['FRAME_FILL', 'STROKE_COLOR']
    },
    threeFillScopes: {
      before: ['ALL_SCOPES'],
      threw: false,
      after: ['FRAME_FILL', 'SHAPE_FILL', 'TEXT_FILL']
    },
    transformScope: {
      COLOR: {
        before: ['ALL_SCOPES'],
        threw: true,
        error: 'in set_scopes: Invalid scope for this variable type',
        after: ['ALL_SCOPES']
      },
      FLOAT: {
        before: ['ALL_SCOPES'],
        threw: false,
        after: ['TRANSFORM']
      },
      STRING: {
        before: ['ALL_SCOPES'],
        threw: true,
        error: 'in set_scopes: Invalid scope for this variable type',
        after: ['ALL_SCOPES']
      },
      BOOLEAN: {
        before: ['ALL_SCOPES'],
        threw: true,
        error: 'in set_scopes: Invalid scope for this variable type',
        after: ['ALL_SCOPES']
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
