// Figma Plugin Field Notes — Variables & Tokens Probe
// Run in a scratch dev plugin, Scripter, or via figma_execute.
// Creates a temporary frame, two variable collections and an effect style, and removes them in finally.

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
