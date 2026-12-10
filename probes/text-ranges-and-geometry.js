// Figma Plugin Field Notes — Rich Text Ranges & TextNode Geometry Probe
// Safe to run in a scratch dev plugin (probes/manifest.example.json), Scripter, or MCP figma_execute.
// Cleans up all created scratch nodes and its text style in `finally` and logs JSON results.

async function runProbe() {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
      mode: typeof figma.mode === 'string' ? figma.mode : null
    },
    checks: {},
    scratchCleanupOk: true
  };

  var root = null;

  try {
    await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });

    root = figma.createFrame();
    root.name = '__field_notes_probe_text_ranges__';
    root.resize(400, 400);
    figma.currentPage.appendChild(root);

    // 1. textAutoResize interactions with resize() and Auto Layout FILL
    var t1 = figma.createText();
    t1.characters = 'Hello world';
    root.appendChild(t1);
    var defaultAutoResize = t1.textAutoResize;
    t1.resize(200, 50);
    var afterResizeFromWidthAndHeight = t1.textAutoResize;

    t1.textAutoResize = 'HEIGHT';
    t1.resize(150, t1.height);
    var afterResizeSameHeightInHeightMode = t1.textAutoResize;

    t1.textAutoResize = 'HEIGHT';
    t1.resize(150, 50);
    var afterResizeFromHeight = t1.textAutoResize;

    var autoFrame = figma.createFrame();
    autoFrame.layoutMode = 'HORIZONTAL';
    autoFrame.resize(200, 100);
    root.appendChild(autoFrame);
    var tFill = figma.createText();
    tFill.characters = 'Auto layout fill text';
    autoFrame.appendChild(tFill);
    var beforeFillAutoResize = tFill.textAutoResize;
    tFill.layoutSizingHorizontal = 'FILL';
    var afterFillAutoResize = tFill.textAutoResize;

    results.checks.textAutoResizeAndResize = {
      defaultAutoResize: defaultAutoResize,
      afterResizeFromWidthAndHeight: afterResizeFromWidthAndHeight,
      afterResizeSameHeightInHeightMode: afterResizeSameHeightInHeightMode,
      afterResizeFromHeight: afterResizeFromHeight,
      beforeFillAutoResize: beforeFillAutoResize,
      afterFillAutoResize: afterFillAutoResize
    };

    // 2. UTF-16 code-unit indexing on setRange* (surrogate pairs, out-of-bounds, equal/reversed range)
    var tUtf = figma.createText();
    tUtf.characters = 'A\uD83D\uDE00B';
    root.appendChild(tUtf);
    var utfCheck = {
      charactersLength: tUtf.characters.length
    };

    try {
      tUtf.setRangeFontSize(1, 2, 24);
      utfCheck.splitSurrogate = {
        threw: false,
        range1To2: tUtf.getRangeFontSize(1, 2),
        range2To3: tUtf.getRangeFontSize(2, 3),
        range1To3: tUtf.getRangeFontSize(1, 3) === figma.mixed ? 'figma.mixed' : tUtf.getRangeFontSize(1, 3)
      };
    } catch (e) {
      utfCheck.splitSurrogate = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(1, 3, 28);
      utfCheck.fullSurrogate = {
        threw: false,
        range1To3: tUtf.getRangeFontSize(1, 3),
        wholeNodeMixed: tUtf.getRangeFontSize(0, 4) === figma.mixed
      };
    } catch (e) {
      utfCheck.fullSurrogate = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(0, 99, 16);
      utfCheck.outOfBounds = { threw: false };
    } catch (e) {
      utfCheck.outOfBounds = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(2, 2, 16);
      utfCheck.equalStartEnd = { threw: false };
    } catch (e) {
      utfCheck.equalStartEnd = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tUtf.setRangeFontSize(3, 1, 16);
      utfCheck.reversedRange = { threw: false };
    } catch (e) {
      utfCheck.reversedRange = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.utf16RangeIndexing = utfCheck;

    // 3. setRangeFills creating figma.mixed fills and getStyledTextSegments() (including empty text)
    var tSeg = figma.createText();
    tSeg.characters = 'Hello World';
    root.appendChild(tSeg);
    tSeg.setRangeFills(0, 5, [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }]);
    tSeg.setRangeFills(6, 11, [{ type: 'SOLID', color: { r: 0, g: 0, b: 1 } }]);
    var segs = tSeg.getStyledTextSegments(['fills']);

    var tEmpty = figma.createText();
    root.appendChild(tEmpty);
    var emptySegsResult = {};
    try {
      var eSegs = tEmpty.getStyledTextSegments(['fills', 'fontName']);
      emptySegsResult = { threw: false, length: eSegs.length };
    } catch (e) {
      emptySegsResult = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    results.checks.mixedFillsAndSegments = {
      fillsIsMixed: tSeg.fills === figma.mixed,
      fillsIsArray: Array.isArray(tSeg.fills),
      segmentCount: segs.length,
      firstSegmentKeys: segs.length > 0 ? Object.keys(segs[0]).sort() : [],
      segmentRanges: segs.map(function (s) { return [s.start, s.end, s.characters]; }),
      emptyTextGetStyledSegments: emptySegsResult
    };

    // 4. setRangeHyperlink() validation (https URL, schemeless URL, javascript:, NODE target, isolated null clear)
    function describeLinkVal(v) {
      return {
        typeofVal: typeof v,
        isNull: v === null,
        isMixed: v === figma.mixed,
        objectTag: Object.prototype.toString.call(v),
        value: v === figma.mixed ? 'figma.mixed' : v
      };
    }

    var tLink = figma.createText();
    tLink.characters = 'Click here';
    root.appendChild(tLink);
    var linkCheck = {};

    linkCheck.untouchedReadBack = describeLinkVal(tLink.getRangeHyperlink(0, 5));

    try {
      tLink.setRangeHyperlink(0, 5, { type: 'URL', value: 'https://figma.com' });
      linkCheck.httpsUrl = { threw: false, readBack: tLink.getRangeHyperlink(0, 5) };
    } catch (e) {
      linkCheck.httpsUrl = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tLink.setRangeHyperlink(0, 5, { type: 'URL', value: 'figma.com' });
      linkCheck.schemelessUrl = { threw: false, readBack: tLink.getRangeHyperlink(0, 5) };
    } catch (e) {
      linkCheck.schemelessUrl = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      tLink.setRangeHyperlink(0, 5, { type: 'URL', value: 'javascript:alert(1)' });
      linkCheck.javascriptUrl = { threw: false, readBack: tLink.getRangeHyperlink(0, 5) };
    } catch (e) {
      linkCheck.javascriptUrl = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var tInvalidNode = figma.createText();
    tInvalidNode.characters = 'Click here';
    root.appendChild(tInvalidNode);
    try {
      tInvalidNode.setRangeHyperlink(0, 5, { type: 'NODE', value: 'invalid-id' });
      linkCheck.invalidNodeTarget = {
        threw: false,
        readBack: describeLinkVal(tInvalidNode.getRangeHyperlink(0, 5)),
        segments: tInvalidNode.getStyledTextSegments(['hyperlink']).map(function (s) {
          return { start: s.start, end: s.end, hyperlink: s.hyperlink };
        })
      };
    } catch (e) {
      linkCheck.invalidNodeTarget = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var tValidNode = figma.createText();
    tValidNode.characters = 'Click here';
    root.appendChild(tValidNode);
    try {
      tValidNode.setRangeHyperlink(0, 5, { type: 'NODE', value: root.id });
      var nodeLink = tValidNode.getRangeHyperlink(0, 5);
      linkCheck.validNodeTarget = {
        threw: false,
        readBackType: nodeLink ? nodeLink.type : null,
        matchesRootId: !!(nodeLink && nodeLink.value === root.id)
      };
    } catch (e) {
      linkCheck.validNodeTarget = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    // Isolated fresh text node: set only a URL link, then clear with null, and verify via both APIs
    var tClear = figma.createText();
    tClear.characters = 'Click here';
    root.appendChild(tClear);
    try {
      tClear.setRangeHyperlink(0, 5, { type: 'URL', value: 'https://figma.com' });
      var segBefore = tClear.getStyledTextSegments(['hyperlink']).map(function (s) {
        return { start: s.start, end: s.end, hyperlink: s.hyperlink };
      });
      tClear.setRangeHyperlink(0, 5, null);
      var afterClear = tClear.getRangeHyperlink(0, 5);
      var segAfter = tClear.getStyledTextSegments(['hyperlink']).map(function (s) {
        return { start: s.start, end: s.end, hyperlink: s.hyperlink };
      });
      linkCheck.clearUrlWithNull = {
        threw: false,
        segmentsBefore: segBefore,
        readBackAfter: describeLinkVal(afterClear),
        segmentsAfter: segAfter
      };
    } catch (e) {
      linkCheck.clearUrlWithNull = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.hyperlinkValidation = linkCheck;

    // 5. Range setters and an applied text style: which setters detach it, from the range or the whole node, with new or same values
    var styleDetach = { cases: {} };
    var sdStyle = null;
    try {
      await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });
      sdStyle = figma.createTextStyle();
      sdStyle.name = '__field_notes_probe_text_style__';
      sdStyle.fontName = { family: 'Inter', style: 'Regular' };
      sdStyle.fontSize = 14;
      sdStyle.lineHeight = { unit: 'PIXELS', value: 20 };
      sdStyle.paragraphSpacing = 0;
      // Lines: 'Heading' 0-7, 'First item' 8-18 (the range each setter touches), 'Second item' 19-30
      var sdBody = 'Heading\nFirst item\nSecond item';
      var styleRef = function (v) {
        if (v === figma.mixed) return 'mixed';
        if (v === sdStyle.id) return 'style';
        return v;
      };
      var styleState = function (t) {
        return {
          node: styleRef(t.textStyleId),
          firstLine: styleRef(t.getRangeTextStyleId(0, 7)),
          touchedLine: styleRef(t.getRangeTextStyleId(8, 18)),
          lastLine: styleRef(t.getRangeTextStyleId(19, 30))
        };
      };
      var styledText = async function (parent) {
        var t = figma.createText();
        parent.appendChild(t);
        t.characters = sdBody;
        await t.setTextStyleIdAsync(sdStyle.id);
        return t;
      };
      var setterCases = [
        ['fontNameNew', function (t) { t.setRangeFontName(8, 18, { family: 'Inter', style: 'Bold' }); }],
        ['fontNameSame', function (t) { t.setRangeFontName(8, 18, { family: 'Inter', style: 'Regular' }); }],
        ['fontSizeNew', function (t) { t.setRangeFontSize(8, 18, 18); }],
        ['fontSizeSame', function (t) { t.setRangeFontSize(8, 18, 14); }],
        ['lineHeightNew', function (t) { t.setRangeLineHeight(8, 18, { unit: 'PIXELS', value: 28 }); }],
        ['lineHeightSame', function (t) { t.setRangeLineHeight(8, 18, { unit: 'PIXELS', value: 20 }); }],
        ['paragraphSpacingNew', function (t) { t.setRangeParagraphSpacing(8, 18, 8); }],
        ['paragraphSpacingSame', function (t) { t.setRangeParagraphSpacing(8, 18, 0); }],
        ['listOptionsUnordered', function (t) { t.setRangeListOptions(8, 18, { type: 'UNORDERED' }); }],
        ['listOptionsNone', function (t) { t.setRangeListOptions(8, 18, { type: 'NONE' }); }],
        ['indentationNew', function (t) { t.setRangeIndentation(8, 18, 1); }],
        ['indentationSame', function (t) { t.setRangeIndentation(8, 18, 0); }],
        ['hyperlinkUrl', function (t) { t.setRangeHyperlink(8, 18, { type: 'URL', value: 'https://example.com' }); }],
        ['fillsNew', function (t) { t.setRangeFills(8, 18, [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 } }]); }],
        ['insertCharactersAtEnd', function (t) { t.insertCharacters(t.characters.length, '\nThird item', 'BEFORE'); }]
      ];
      var baseline = await styledText(root);
      styleDetach.baseline = styleState(baseline);
      for (var sc = 0; sc < setterCases.length; sc++) {
        var target = await styledText(root);
        var caseRec = {};
        try {
          setterCases[sc][1](target);
          caseRec.threw = false;
        } catch (e) {
          caseRec.threw = true;
          caseRec.error = e && e.message ? e.message : String(e);
        }
        caseRec.after = styleState(target);
        styleDetach.cases[setterCases[sc][0]] = caseRec;
      }
      var emptyStyleTarget = await styledText(root);
      try {
        await emptyStyleTarget.setRangeTextStyleIdAsync(8, 18, '');
        styleDetach.cases.rangeTextStyleIdEmpty = { threw: false, after: styleState(emptyStyleTarget) };
      } catch (e) {
        styleDetach.cases.rangeTextStyleIdEmpty = { threw: true, error: e && e.message ? e.message : String(e), after: styleState(emptyStyleTarget) };
      }

      // The field report's setup: a text layer inside an instance, bound to a TEXT component property
      var sdComp = figma.createComponent();
      root.appendChild(sdComp);
      sdComp.resize(240, 80);
      var sdCompText = await styledText(sdComp);
      var sdKey = sdComp.addComponentProperty('Body', 'TEXT', sdBody);
      sdCompText.componentPropertyReferences = { characters: sdKey };
      var instanceCases = [
        ['instanceFontNameNew', function (t) { t.setRangeFontName(8, 18, { family: 'Inter', style: 'Bold' }); }],
        ['instanceListOptionsUnordered', function (t) { t.setRangeListOptions(8, 18, { type: 'UNORDERED' }); }],
        ['instanceHyperlinkUrl', function (t) { t.setRangeHyperlink(8, 18, { type: 'URL', value: 'https://example.com' }); }]
      ];
      for (var ic = 0; ic < instanceCases.length; ic++) {
        var sdInst = sdComp.createInstance();
        root.appendChild(sdInst);
        var instText = sdInst.children[0];
        var instRec = { before: styleState(instText) };
        try {
          instanceCases[ic][1](instText);
          instRec.threw = false;
        } catch (e) {
          instRec.threw = true;
          instRec.error = e && e.message ? e.message : String(e);
        }
        instRec.after = styleState(instText);
        instRec.mainComponentText = styleState(sdCompText);
        styleDetach.cases[instanceCases[ic][0]] = instRec;
      }
    } catch (e) {
      styleDetach.error = e && e.message ? e.message : String(e);
    }
    results.checks.rangeSetterTextStyle = styleDetach;

    // 6. Can a segment's fontName be figma.mixed? Inter Regular and Inter Bold, both loaded above. Each case
    //    records node.fontName and, for each segment, its range and fontName ('mixed', 'missing' when the key is
    //    absent, or family/style), then calls loadFontAsync() on every segment fontName that is an object.
    //    - threeRuns: 'Regular Bold Regular', the middle word Bold.
    //    - withFontSize: the same text with fontSize 20 from 3 to 11, so fontSize changes inside both fonts' runs;
    //      asked for ['fontName', 'fontSize'].
    //    - fontSizeOnly: the same text and sizes, asked for ['fontSize'] only.
    //    - alternating: 'abcdefghij' with every other character Bold.
    //    - singleFont: one font, so node.fontName isn't mixed.
    //    - emptyText: a text node with no characters.
    var segFonts = {};
    var fontLabel = function (f) {
      if (f === figma.mixed) return 'mixed';
      if (f === undefined) return 'missing';
      if (!f || typeof f.family !== 'string') return String(f);
      return f.family + '/' + f.style;
    };
    var REGULAR = { family: 'Inter', style: 'Regular' };
    var BOLD = { family: 'Inter', style: 'Bold' };
    var segmentCase = async function (name, setup, fields) {
      var rec = {};
      try {
        var t = figma.createText();
        root.appendChild(t);
        t.fontName = REGULAR;
        setup(t);
        rec.nodeFontName = fontLabel(t.fontName);
        var segsF = t.getStyledTextSegments(fields);
        rec.fields = fields.slice();
        rec.segments = segsF.map(function (s) {
          return [s.start, s.end, Object.prototype.hasOwnProperty.call(s, 'fontName') ? fontLabel(s.fontName) : 'missing'];
        });
        rec.anyMixed = segsF.some(function (s) { return s.fontName === figma.mixed; });
        var loads = { ok: 0, skipped: 0, errors: [] };
        for (var si = 0; si < segsF.length; si++) {
          var f = segsF[si].fontName;
          if (!f || f === figma.mixed) { loads.skipped++; continue; }
          try {
            await figma.loadFontAsync(f);
            loads.ok++;
          } catch (e) {
            loads.errors.push(e && e.message ? e.message : String(e));
          }
        }
        rec.loads = loads;
      } catch (e) {
        rec.error = e && e.message ? e.message : String(e);
      }
      segFonts[name] = rec;
    };
    var threeRuns = function (t) {
      t.characters = 'Regular Bold Regular';
      t.setRangeFontName(8, 12, BOLD);
    };
    await segmentCase('threeRuns', threeRuns, ['fontName']);
    await segmentCase('withFontSize', function (t) {
      threeRuns(t);
      t.setRangeFontSize(3, 11, 20);
    }, ['fontName', 'fontSize']);
    await segmentCase('fontSizeOnly', function (t) {
      threeRuns(t);
      t.setRangeFontSize(3, 11, 20);
    }, ['fontSize']);
    await segmentCase('alternating', function (t) {
      t.characters = 'abcdefghij';
      for (var ai = 1; ai < 10; ai += 2) t.setRangeFontName(ai, ai + 1, BOLD);
    }, ['fontName']);
    await segmentCase('singleFont', function (t) {
      t.characters = 'One font only';
    }, ['fontName']);
    await segmentCase('emptyText', function () {}, ['fontName']);
    results.checks.segmentFontNames = segFonts;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    if (sdStyle) {
      try { sdStyle.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'text-ranges-and-geometry';
var EXPECTED = {
  textAutoResizeAndResize: {
    defaultAutoResize: 'WIDTH_AND_HEIGHT',
    afterResizeFromWidthAndHeight: 'NONE',
    afterResizeSameHeightInHeightMode: 'HEIGHT',
    afterResizeFromHeight: 'NONE',
    beforeFillAutoResize: 'WIDTH_AND_HEIGHT',
    afterFillAutoResize: 'HEIGHT'
  },
  utf16RangeIndexing: {
    charactersLength: 4,
    splitSurrogate: { threw: false, range1To2: 24, range2To3: 24, range1To3: 24 },
    fullSurrogate: { threw: false, range1To3: 28, wholeNodeMixed: true },
    outOfBounds: {
      threw: true,
      error: "in setRangeFontSize: Range outside of available characters. 'start' must be less than node.characters.length and 'end' must be less than or equal to node.characters.length"
    },
    equalStartEnd: {
      threw: true,
      error: "in setRangeFontSize: Empty range selected. 'end' must be greater than 'start'"
    },
    reversedRange: {
      threw: true,
      error: "in setRangeFontSize: Empty range selected. 'end' must be greater than 'start'"
    }
  },
  mixedFillsAndSegments: {
    fillsIsMixed: true,
    fillsIsArray: false,
    segmentCount: 3,
    firstSegmentKeys: ['characters', 'end', 'fills', 'start'],
    segmentRanges: [[0, 5, 'Hello'], [5, 6, ' '], [6, 11, 'World']],
    emptyTextGetStyledSegments: { threw: false, length: 0 }
  },
  hyperlinkValidation: {
    untouchedReadBack: { typeofVal: 'number', isNull: false, isMixed: false, objectTag: '[object Number]', value: 1 },
    httpsUrl: { threw: false, readBack: { type: 'URL', value: 'https://figma.com' } },
    schemelessUrl: { threw: true, error: 'in setRangeHyperlink: Unsupported or invalid hyperlink url' },
    javascriptUrl: { threw: true, error: 'in setRangeHyperlink: Unsupported or invalid hyperlink url' },
    invalidNodeTarget: {
      threw: false,
      readBack: { typeofVal: 'number', isNull: false, isMixed: false, objectTag: '[object Number]', value: 1 },
      segments: [{ start: 0, end: 10, hyperlink: null }]
    },
    validNodeTarget: { threw: false, readBackType: 'NODE', matchesRootId: true },
    clearUrlWithNull: {
      threw: false,
      segmentsBefore: [
        { start: 0, end: 5, hyperlink: { type: 'URL', value: 'https://figma.com' } },
        { start: 5, end: 10, hyperlink: null }
      ],
      readBackAfter: { typeofVal: 'number', isNull: false, isMixed: false, objectTag: '[object Number]', value: 1 },
      segmentsAfter: [{ start: 0, end: 10, hyperlink: null }]
    }
  },
  rangeSetterTextStyle: {
    cases: {
      fontNameNew: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      fontNameSame: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      fontSizeNew: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      fontSizeSame: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      lineHeightNew: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      lineHeightSame: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      paragraphSpacingNew: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      paragraphSpacingSame: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      listOptionsUnordered: {
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      listOptionsNone: {
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      indentationNew: {
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      indentationSame: {
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      hyperlinkUrl: {
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      fillsNew: {
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      insertCharactersAtEnd: {
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      rangeTextStyleIdEmpty: {
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        }
      },
      instanceFontNameNew: {
        before: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        },
        threw: false,
        after: {
          node: 'mixed',
          firstLine: 'style',
          touchedLine: '',
          lastLine: 'style'
        },
        mainComponentText: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      instanceListOptionsUnordered: {
        before: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        },
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        },
        mainComponentText: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      },
      instanceHyperlinkUrl: {
        before: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        },
        threw: false,
        after: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        },
        mainComponentText: {
          node: 'style',
          firstLine: 'style',
          touchedLine: 'style',
          lastLine: 'style'
        }
      }
    },
    baseline: {
      node: 'style',
      firstLine: 'style',
      touchedLine: 'style',
      lastLine: 'style'
    }
  },
  segmentFontNames: {
    threeRuns: {
      nodeFontName: 'mixed',
      fields: ['fontName'],
      segments: [[0, 8, 'Inter/Regular'], [8, 12, 'Inter/Bold'], [12, 20, 'Inter/Regular']],
      anyMixed: false,
      loads: {
        ok: 3,
        skipped: 0,
        errors: []
      }
    },
    withFontSize: {
      nodeFontName: 'mixed',
      fields: ['fontName', 'fontSize'],
      segments: [[0, 3, 'Inter/Regular'], [3, 8, 'Inter/Regular'], [8, 11, 'Inter/Bold'], [11, 12, 'Inter/Bold'], [12, 20, 'Inter/Regular']],
      anyMixed: false,
      loads: {
        ok: 5,
        skipped: 0,
        errors: []
      }
    },
    fontSizeOnly: {
      nodeFontName: 'mixed',
      fields: ['fontSize'],
      segments: [[0, 3, 'missing'], [3, 11, 'missing'], [11, 20, 'missing']],
      anyMixed: false,
      loads: {
        ok: 0,
        skipped: 3,
        errors: []
      }
    },
    alternating: {
      nodeFontName: 'mixed',
      fields: ['fontName'],
      segments: [[0, 1, 'Inter/Regular'], [1, 2, 'Inter/Bold'], [2, 3, 'Inter/Regular'], [3, 4, 'Inter/Bold'], [4, 5, 'Inter/Regular'], [5, 6, 'Inter/Bold'], [6, 7, 'Inter/Regular'], [7, 8, 'Inter/Bold'], [8, 9, 'Inter/Regular'], [9, 10, 'Inter/Bold']],
      anyMixed: false,
      loads: {
        ok: 10,
        skipped: 0,
        errors: []
      }
    },
    singleFont: {
      nodeFontName: 'Inter/Regular',
      fields: ['fontName'],
      segments: [[0, 13, 'Inter/Regular']],
      anyMixed: false,
      loads: {
        ok: 1,
        skipped: 0,
        errors: []
      }
    },
    emptyText: {
      nodeFontName: 'Inter/Regular',
      fields: ['fontName'],
      segments: [],
      anyMixed: false,
      loads: {
        ok: 0,
        skipped: 0,
        errors: []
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
