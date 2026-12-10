// DEV-PLUGIN-ONLY probe — import probes/variables-by-editor/manifest.json once, then run it in each editor its manifest lists (Slides)
// Figma Plugin Field Notes — Variables by Editor Probe
// Repeats variables-and-tokens.js §8 (unsetModeValues), §9 (foreignModeId) and §11 (scopeAssignment) in another
// editor, with the same check keys and shapes, so the results compare with the Design run. A slide stands in for
// the Design probe's frames as the node with an explicit mode. Stamps meta.probe as "variables-by-editor-<editorType>",
// removes its collections and slides in `finally`, logs JSON, then calls figma.closePlugin().

async function runProbe() {
  var results = {
    meta: { editorType: typeof figma.editorType === 'string' ? figma.editorType : null },
    checks: {},
    scratchCleanupOk: true
  };

  var createdCollections = [];
  var createdNodes = [];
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
    // 1. Whether this editor has local variables at all
    results.checks.variablesAvailable = !!figma.variables && typeof figma.variables.createVariableCollection === 'function';
    if (!results.checks.variablesAvailable) {
      finishProbe(results);
      figma.closePlugin();
      return results;
    }

    // 2. A new variable's modes before a value is set, per type, and what a mode added later copies (variables-and-tokens.js §8)
    var unsetModes = {};
    try {
      var umCol = figma.variables.createVariableCollection('__field_notes_unset_modes__');
      createdCollections.push(umCol);
      var umLight = umCol.defaultModeId;
      umCol.renameMode(umLight, 'Light');
      var umDark = umCol.addMode('Dark');
      var modeNode = function (modeId) {
        var s = figma.createSlide();
        createdNodes.push(s);
        s.setExplicitVariableModeForCollection(umCol, modeId);
        return s;
      };
      var umLightNode = modeNode(umLight);
      var umDarkNode = modeNode(umDark);
      var umSamples = [['FLOAT', 7], ['COLOR', { r: 0.25, g: 0.5, b: 0.75, a: 1 }], ['STRING', 'set'], ['BOOLEAN', true]];
      var umVars = {};
      for (var us = 0; us < umSamples.length; us++) {
        var umType = umSamples[us][0];
        var umVar = figma.variables.createVariable('unset/' + umType.toLowerCase(), umCol, umType);
        umVars[umType] = umVar;
        var umRec = {
          fresh: valuesByName(umVar, umCol),
          freshResolved: { Light: resolvedIn(umVar, umLightNode), Dark: resolvedIn(umVar, umDarkNode) }
        };
        umVar.setValueForMode(umLight, umSamples[us][1]);
        umRec.afterSettingLight = valuesByName(umVar, umCol);
        umRec.darkResolvedAfterSettingLight = resolvedIn(umVar, umDarkNode);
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
      var umLateNode = modeNode(umLate);
      var afterAdd = {};
      for (var ut in umVars) {
        afterAdd[ut] = { values: valuesByName(umVars[ut], umCol), lateResolved: resolvedIn(umVars[ut], umLateNode) };
      }
      afterAdd.neverSetFloat = { values: valuesByName(neverSet, umCol), lateResolved: resolvedIn(neverSet, umLateNode) };
      afterAdd.lightAndDarkSetFloat = { values: valuesByName(bothSet, umCol), lateResolved: resolvedIn(bothSet, umLateNode) };
      afterAdd.lightAndDarkSetByType = {};
      for (var bt in bothSetVars) {
        afterAdd.lightAndDarkSetByType[bt] = { values: valuesByName(bothSetVars[bt], umCol), lateResolved: resolvedIn(bothSetVars[bt], umLateNode) };
      }
      unsetModes.modeAddedAfterTheVariables = afterAdd;
      // Which mode a new mode copies: five distinct values, so the default, the first other mode, the last, the lowest and the highest all differ
      var srcCol = figma.variables.createVariableCollection('__field_notes_add_mode_source__');
      createdCollections.push(srcCol);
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

    // 3. setValueForMode with a mode id the variable's collection doesn't have (variables-and-tokens.js §9)
    var foreignMode = {};
    try {
      var fmA = figma.variables.createVariableCollection('__field_notes_mode_ids_a__');
      createdCollections.push(fmA);
      fmA.renameMode(fmA.defaultModeId, 'A only');
      var fmB = figma.variables.createVariableCollection('__field_notes_mode_ids_b__');
      createdCollections.push(fmB);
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

    // 4. Variable.scopes: which single scopes each type accepts, and what an assignment with a scope that doesn't fit does (variables-and-tokens.js §11)
    var scopeCheck = {};
    try {
      var scCol = figma.variables.createVariableCollection('__field_notes_scopes__');
      createdCollections.push(scCol);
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
  } catch (e) { results.fatalError = errText(e); } finally {
    for (var n = createdNodes.length - 1; n >= 0; n--) {
      try { if (!createdNodes[n].removed) createdNodes[n].remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    for (var c = createdCollections.length - 1; c >= 0; c--) {
      try { createdCollections[c].remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  figma.closePlugin();
  return results;
}

var EDITOR_TYPE = typeof figma.editorType === 'string' ? figma.editorType : 'unknown';
var PROBE = 'variables-by-editor-' + EDITOR_TYPE;
var EXPECTED_BY_EDITOR = {
  slides: {
    variablesAvailable: true,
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
  }
};
var EXPECTED = EXPECTED_BY_EDITOR[EDITOR_TYPE] || {};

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
