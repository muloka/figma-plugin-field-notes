// DEV-PLUGIN-ONLY probe — import probes/multi-editor/manifest.json once, then run in Design, FigJam, Slides, and Dev Mode
// Figma Plugin Field Notes — Multi-Editor Capability & Throw Matrix Probe
// Stamps meta.probe as "multi-editor-<editorType>" so each editor saves its own probes/results/ file.
// Cleans up all created nodes, styles, variable collections, and the page's probe plugin/relaunch data in `finally`, logs JSON, then calls figma.closePlugin().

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

  var createdNodes = [];
  var createdStyles = [];
  var createdCollections = [];

  try {
    // 1. Editor identity, mode, and typeof feature-detection surface
    var codegenTypeof;
    try {
      codegenTypeof = { threw: false, type: typeof figma.codegen };
    } catch (e) {
      codegenTypeof = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.editorSurface = {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      mode: typeof figma.mode === 'string' ? figma.mode : null,
      typeofApis: {
        createRectangle: typeof figma.createRectangle,
        createComponent: typeof figma.createComponent,
        createPaintStyle: typeof figma.createPaintStyle,
        createSticky: typeof figma.createSticky,
        createConnector: typeof figma.createConnector,
        createShapeWithText: typeof figma.createShapeWithText,
        createTable: typeof figma.createTable,
        createCodeBlock: typeof figma.createCodeBlock,
        createSlide: typeof figma.createSlide,
        getSlideGrid: typeof figma.getSlideGrid,
        variables: typeof figma.variables
      },
      codegenGetter: codegenTypeof
    };

    // 2. Design canvas, component, and style creation APIs
    var designCheck = {};
    try {
      var rect = figma.createRectangle();
      createdNodes.push(rect);
      designCheck.createRectangle = { threw: false, type: rect.type };
    } catch (e) {
      designCheck.createRectangle = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var comp = figma.createComponent();
      createdNodes.push(comp);
      designCheck.createComponent = { threw: false, type: comp.type };
    } catch (e) {
      designCheck.createComponent = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var style = figma.createPaintStyle();
      createdStyles.push(style);
      designCheck.createPaintStyle = { threw: false, type: style.type };
    } catch (e) {
      designCheck.createPaintStyle = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.designApis = designCheck;

    // 3. Local Variables API read vs create across editors
    var varsCheck = {};
    try {
      var localVars = await figma.variables.getLocalVariablesAsync();
      varsCheck.getLocalVariablesAsync = {
        threw: false,
        isArray: Array.isArray(localVars)
      };
    } catch (e) {
      varsCheck.getLocalVariablesAsync = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var col = figma.variables.createVariableCollection('__fn_probe_multi_editor__');
      createdCollections.push(col);
      varsCheck.createVariableCollection = { threw: false };
    } catch (e) {
      varsCheck.createVariableCollection = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.variablesApis = varsCheck;

    // 4. FigJam-only creators and default text sublayer font loading
    var figjamCheck = {};
    // Connector label writes, run before any font is loaded in this plugin run (the sticky check
    // below loads Inter Medium): bare characters write, load-only, then load + assign fontName.
    if (typeof figma.createConnector === 'function') {
      var labelCheck = {};
      try {
        var bareConn = figma.createConnector();
        createdNodes.push(bareConn);
        bareConn.text.characters = 'probe label';
        labelCheck.charactersWithNoFontLoaded = { threw: false, characters: bareConn.text.characters };
      } catch (e) {
        labelCheck.charactersWithNoFontLoaded = { threw: true, error: e && e.message ? e.message : String(e) };
      }

      // Font readers that don't go through the fontName getter
      var readLabelFonts = function (textSub) {
        var out = {};
        try {
          var rf = textSub.getRangeFontName(0, textSub.characters.length);
          out.rangeFontName = rf === figma.mixed ? 'mixed' : { family: rf.family, style: rf.style };
        } catch (re) {
          out.rangeFontNameError = re && re.message ? re.message : String(re);
        }
        try {
          out.segments = textSub.getStyledTextSegments(['fontName']).map(function (sg) {
            return { start: sg.start, end: sg.end, fontName: { family: sg.fontName.family, style: sg.fontName.style } };
          });
        } catch (se) {
          out.segmentsError = se && se.message ? se.message : String(se);
        }
        return out;
      };

      // A different font, still before Inter Medium is loaded: does the hidden default need loading too?
      try {
        var otherFont = { family: 'Inter', style: 'Regular' };
        await figma.loadFontAsync(otherFont);
        var otherConn = figma.createConnector();
        createdNodes.push(otherConn);
        otherConn.text.fontName = otherFont;
        otherConn.text.characters = 'probe label';
        var otherReadBack = otherConn.text.fontName;
        labelCheck.assignOtherFontThenCharacters = {
          threw: false,
          characters: otherConn.text.characters,
          fontName: otherReadBack === figma.mixed ? 'mixed' : { family: otherReadBack.family, style: otherReadBack.style },
          fontsFromText: readLabelFonts(otherConn.text)
        };
        // Write again while Inter Medium is still not loaded: this throws only if the label's font really is Inter Medium
        try {
          otherConn.text.characters = 'probe label again';
          labelCheck.rewriteBeforeMediumLoaded = { threw: false, characters: otherConn.text.characters };
        } catch (we) {
          labelCheck.rewriteBeforeMediumLoaded = { threw: true, error: we && we.message ? we.message : String(we) };
        }
      } catch (e) {
        labelCheck.assignOtherFontThenCharacters = { threw: true, error: e && e.message ? e.message : String(e) };
      }

      var labelFont = { family: 'Inter', style: 'Medium' };
      try {
        await figma.loadFontAsync(labelFont);
        var loadOnlyConn = figma.createConnector();
        createdNodes.push(loadOnlyConn);
        loadOnlyConn.text.characters = 'probe label';
        var loadOnlyFont = loadOnlyConn.text.fontName;
        labelCheck.charactersAfterLoadOnly = {
          threw: false,
          characters: loadOnlyConn.text.characters,
          fontName: loadOnlyFont === figma.mixed ? 'mixed' : { family: loadOnlyFont.family, style: loadOnlyFont.style }
        };
      } catch (e) {
        labelCheck.charactersAfterLoadOnly = { threw: true, error: e && e.message ? e.message : String(e) };
      }

      try {
        var assignedConn = figma.createConnector();
        createdNodes.push(assignedConn);
        assignedConn.text.fontName = labelFont;
        assignedConn.text.characters = 'probe label';
        var assignedFont = assignedConn.text.fontName;
        labelCheck.assignFontThenCharacters = {
          threw: false,
          characters: assignedConn.text.characters,
          fontName: assignedFont === figma.mixed ? 'mixed' : { family: assignedFont.family, style: assignedFont.style }
        };
      } catch (e) {
        labelCheck.assignFontThenCharacters = { threw: true, error: e && e.message ? e.message : String(e) };
      }

      // Restyle an existing label: write it in Inter Medium first, then assign Inter Regular (both loaded by now)
      try {
        var restyleConn = figma.createConnector();
        createdNodes.push(restyleConn);
        restyleConn.text.characters = 'probe label';
        restyleConn.text.fontName = { family: 'Inter', style: 'Regular' };
        var restyleFont = restyleConn.text.fontName;
        labelCheck.restyleAfterWrite = {
          threw: false,
          fontName: restyleFont === figma.mixed ? 'mixed' : { family: restyleFont.family, style: restyleFont.style },
          fontsFromText: readLabelFonts(restyleConn.text)
        };
      } catch (e) {
        labelCheck.restyleAfterWrite = { threw: true, error: e && e.message ? e.message : String(e) };
      }
      figjamCheck.connectorLabel = labelCheck;
    }

    try {
      var sticky = figma.createSticky();
      createdNodes.push(sticky);
      var stickyFont = sticky.text ? sticky.text.fontName : null;
      var stickyFontLoad = { threw: false };
      if (stickyFont && stickyFont !== figma.mixed) {
        try {
          await figma.loadFontAsync(stickyFont);
        } catch (fe) {
          stickyFontLoad = { threw: true, error: fe && fe.message ? fe.message : String(fe) };
        }
      }
      figjamCheck.createSticky = {
        threw: false,
        defaultFont: stickyFont && stickyFont !== figma.mixed ? { family: stickyFont.family, style: stickyFont.style } : null,
        loadDefaultFont: stickyFontLoad
      };
    } catch (e) {
      figjamCheck.createSticky = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var conn = figma.createConnector();
      createdNodes.push(conn);
      var connFont = conn.text ? conn.text.fontName : null;
      var connFontLoad = { threw: false };
      if (connFont && connFont !== figma.mixed) {
        try {
          await figma.loadFontAsync(connFont);
        } catch (fe) {
          connFontLoad = { threw: true, error: fe && fe.message ? fe.message : String(fe) };
        }
      }
      figjamCheck.createConnector = {
        threw: false,
        defaultFont: connFont && connFont !== figma.mixed ? { family: connFont.family, style: connFont.style } : null,
        loadDefaultFont: connFontLoad
      };
    } catch (e) {
      figjamCheck.createConnector = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var shape = figma.createShapeWithText();
      createdNodes.push(shape);
      var shapeFont = shape.text ? shape.text.fontName : null;
      var shapeFontLoad = { threw: false };
      if (shapeFont && shapeFont !== figma.mixed) {
        try {
          await figma.loadFontAsync(shapeFont);
        } catch (fe) {
          shapeFontLoad = { threw: true, error: fe && fe.message ? fe.message : String(fe) };
        }
      }
      figjamCheck.createShapeWithText = {
        threw: false,
        defaultFont: shapeFont && shapeFont !== figma.mixed ? { family: shapeFont.family, style: shapeFont.style } : null,
        loadDefaultFont: shapeFontLoad
      };
    } catch (e) {
      figjamCheck.createShapeWithText = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.figjamApis = figjamCheck;

    // 5. Slides-only APIs (getSlideGrid, createSlide)
    var slidesCheck = {};
    try {
      var grid = figma.getSlideGrid();
      slidesCheck.getSlideGrid = {
        threw: false,
        isArray: Array.isArray(grid)
      };
    } catch (e) {
      slidesCheck.getSlideGrid = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var slide = figma.createSlide();
      createdNodes.push(slide);
      slidesCheck.createSlide = { threw: false, type: slide.type };
    } catch (e) {
      slidesCheck.createSlide = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.slidesApis = slidesCheck;

    // 6. Read-only inspection and codegen surface
    var inspectCheck = {};
    try {
      inspectCheck.currentPageType = figma.currentPage ? figma.currentPage.type : null;
      inspectCheck.childrenIsArray = !!(figma.currentPage && Array.isArray(figma.currentPage.children));
    } catch (e) {
      inspectCheck.readPageError = e && e.message ? e.message : String(e);
    }
    try {
      inspectCheck.codegenOn = { threw: false, type: figma.codegen ? typeof figma.codegen.on : 'undefined' };
    } catch (e) {
      inspectCheck.codegenOn = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.inspectAndCodegen = inspectCheck;

    // 7. Plugin data and relaunch data writes on the current page (exists in every editor, Dev Mode included)
    var page = figma.currentPage;
    var pageWrites = {};
    var pageDataWritten = false;
    try {
      page.setPluginData('fn_probe_key', 'v1');
      pageDataWritten = true;
      pageWrites.setPluginData = { threw: false, readBack: page.getPluginData('fn_probe_key') };
    } catch (e) {
      pageWrites.setPluginData = { threw: true, error: e && e.message ? e.message : String(e) };
    } finally {
      if (pageDataWritten) {
        try { page.setPluginData('fn_probe_key', ''); } catch (ce) { results.scratchCleanupOk = false; }
      }
    }
    var relaunchWritten = false;
    try {
      page.setRelaunchData({ fn_probe_relaunch: 'Field Notes probe' });
      relaunchWritten = true;
      pageWrites.setRelaunchData = { threw: false, readBack: page.getRelaunchData() };
    } catch (e) {
      pageWrites.setRelaunchData = { threw: true, error: e && e.message ? e.message : String(e) };
    } finally {
      if (relaunchWritten) {
        try { page.setRelaunchData({}); } catch (ce) { results.scratchCleanupOk = false; }
      }
    }
    results.checks.pluginDataWrites = pageWrites;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    for (var i = createdCollections.length - 1; i >= 0; i--) {
      try { createdCollections[i].remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    for (var j = createdStyles.length - 1; j >= 0; j--) {
      try { createdStyles[j].remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
    for (var k = createdNodes.length - 1; k >= 0; k--) {
      try {
        if (createdNodes[k] && !createdNodes[k].removed) createdNodes[k].remove();
      } catch (e) {
        results.scratchCleanupOk = false;
      }
    }
  }

  finishProbe(results);
  figma.closePlugin();
  return results;
}

var EDITOR_TYPE = typeof figma.editorType === 'string' ? figma.editorType : 'unknown';
var PROBE = 'multi-editor-' + EDITOR_TYPE;
var EXPECTED_BY_EDITOR = {
  figma: {
    editorSurface: {
      editorType: 'figma',
      mode: 'default',
      typeofApis: {
        createRectangle: 'function',
        createComponent: 'function',
        createPaintStyle: 'function',
        createSticky: 'undefined',
        createConnector: 'undefined',
        createShapeWithText: 'undefined',
        createTable: 'undefined',
        createCodeBlock: 'undefined',
        createSlide: 'undefined',
        getSlideGrid: 'undefined',
        variables: 'object'
      },
      codegenGetter: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    designApis: {
      createRectangle: {
        threw: false,
        type: 'RECTANGLE'
      },
      createComponent: {
        threw: false,
        type: 'COMPONENT'
      },
      createPaintStyle: {
        threw: false,
        type: 'PAINT'
      }
    },
    variablesApis: {
      getLocalVariablesAsync: {
        threw: false,
        isArray: true
      },
      createVariableCollection: {
        threw: false
      }
    },
    figjamApis: {
      createSticky: {
        threw: true,
        error: 'not a function'
      },
      createConnector: {
        threw: true,
        error: 'not a function'
      },
      createShapeWithText: {
        threw: true,
        error: 'not a function'
      }
    },
    slidesApis: {
      getSlideGrid: {
        threw: true,
        error: 'not a function'
      },
      createSlide: {
        threw: true,
        error: 'not a function'
      }
    },
    inspectAndCodegen: {
      currentPageType: 'PAGE',
      childrenIsArray: true,
      codegenOn: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    pluginDataWrites: {
      setPluginData: {
        threw: false,
        readBack: 'v1'
      },
      setRelaunchData: {
        threw: false,
        readBack: {
          fn_probe_relaunch: 'Field Notes probe'
        }
      }
    }
  },
  figjam: {
    editorSurface: {
      editorType: 'figjam',
      mode: 'default',
      typeofApis: {
        createRectangle: 'function',
        createComponent: 'undefined',
        createPaintStyle: 'undefined',
        createSticky: 'function',
        createConnector: 'function',
        createShapeWithText: 'function',
        createTable: 'function',
        createCodeBlock: 'function',
        createSlide: 'undefined',
        getSlideGrid: 'undefined',
        variables: 'undefined'
      },
      codegenGetter: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    designApis: {
      createRectangle: {
        threw: false,
        type: 'RECTANGLE'
      },
      createComponent: {
        threw: true,
        error: 'not a function'
      },
      createPaintStyle: {
        threw: true,
        error: 'not a function'
      }
    },
    variablesApis: {
      getLocalVariablesAsync: {
        threw: true,
        error: 'cannot read property \'getLocalVariablesAsync\' of undefined'
      },
      createVariableCollection: {
        threw: true,
        error: 'cannot read property \'createVariableCollection\' of undefined'
      }
    },
    figjamApis: {
      connectorLabel: {
        charactersWithNoFontLoaded: {
          threw: true,
          error: 'in set_characters: Cannot write to node with unloaded font "Inter Medium". Please call figma.loadFontAsync({ family: "Inter", style: "Medium" }) and await the returned promise first.'
        },
        assignOtherFontThenCharacters: {
          threw: false,
          characters: 'probe label',
          fontName: {
            family: 'Inter',
            style: 'Medium'
          },
          fontsFromText: {
            rangeFontName: { family: 'Inter', style: 'Medium' },
            segments: [{ start: 0, end: 11, fontName: { family: 'Inter', style: 'Medium' } }]
          }
        },
        rewriteBeforeMediumLoaded: {
          threw: false,
          characters: 'probe label again'
        },
        charactersAfterLoadOnly: {
          threw: false,
          characters: 'probe label',
          fontName: {
            family: 'Inter',
            style: 'Medium'
          }
        },
        assignFontThenCharacters: {
          threw: false,
          characters: 'probe label',
          fontName: {
            family: 'Inter',
            style: 'Medium'
          }
        },
        restyleAfterWrite: {
          threw: false,
          fontName: { family: 'Inter', style: 'Regular' },
          fontsFromText: {
            rangeFontName: { family: 'Inter', style: 'Regular' },
            segments: [{ start: 0, end: 11, fontName: { family: 'Inter', style: 'Regular' } }]
          }
        }
      },
      createSticky: {
        threw: false,
        defaultFont: {
          family: 'Inter',
          style: 'Medium'
        },
        loadDefaultFont: {
          threw: false
        }
      },
      createConnector: {
        threw: false,
        defaultFont: {
          family: '',
          style: ''
        },
        loadDefaultFont: {
          threw: true,
          error: 'Cannot load font family "": family is not available. Pass a specific style with figma.loadFontAsync({ family: "", style: "Regular" }).'
        }
      },
      createShapeWithText: {
        threw: false,
        defaultFont: {
          family: 'Inter',
          style: 'Medium'
        },
        loadDefaultFont: {
          threw: false
        }
      }
    },
    slidesApis: {
      getSlideGrid: {
        threw: true,
        error: 'not a function'
      },
      createSlide: {
        threw: true,
        error: 'not a function'
      }
    },
    inspectAndCodegen: {
      currentPageType: 'PAGE',
      childrenIsArray: true,
      codegenOn: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    pluginDataWrites: {
      setPluginData: {
        threw: false,
        readBack: 'v1'
      },
      setRelaunchData: {
        threw: false,
        readBack: {
          fn_probe_relaunch: 'Field Notes probe'
        }
      }
    }
  },
  slides: {
    editorSurface: {
      editorType: 'slides',
      mode: 'default',
      typeofApis: {
        createRectangle: 'function',
        createComponent: 'undefined',
        createPaintStyle: 'function',
        createSticky: 'undefined',
        createConnector: 'undefined',
        createShapeWithText: 'undefined',
        createTable: 'undefined',
        createCodeBlock: 'undefined',
        createSlide: 'function',
        getSlideGrid: 'function',
        variables: 'object'
      },
      codegenGetter: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    designApis: {
      createRectangle: {
        threw: false,
        type: 'RECTANGLE'
      },
      createComponent: {
        threw: true,
        error: 'not a function'
      },
      createPaintStyle: {
        threw: false,
        type: 'PAINT'
      }
    },
    variablesApis: {
      getLocalVariablesAsync: {
        threw: false,
        isArray: true
      },
      createVariableCollection: {
        threw: false
      }
    },
    figjamApis: {
      createSticky: {
        threw: true,
        error: 'not a function'
      },
      createConnector: {
        threw: true,
        error: 'not a function'
      },
      createShapeWithText: {
        threw: true,
        error: 'not a function'
      }
    },
    slidesApis: {
      getSlideGrid: {
        threw: false,
        isArray: true
      },
      createSlide: {
        threw: false,
        type: 'SLIDE'
      }
    },
    inspectAndCodegen: {
      currentPageType: 'PAGE',
      childrenIsArray: true,
      codegenOn: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    pluginDataWrites: {
      setPluginData: {
        threw: false,
        readBack: 'v1'
      },
      setRelaunchData: {
        threw: false,
        readBack: {
          fn_probe_relaunch: 'Field Notes probe'
        }
      }
    }
  },
  dev: {
    editorSurface: {
      editorType: 'dev',
      mode: 'inspect',
      typeofApis: {
        createRectangle: 'function',
        createComponent: 'function',
        createPaintStyle: 'function',
        createSticky: 'undefined',
        createConnector: 'undefined',
        createShapeWithText: 'undefined',
        createTable: 'undefined',
        createCodeBlock: 'undefined',
        createSlide: 'undefined',
        getSlideGrid: 'undefined',
        variables: 'object'
      },
      codegenGetter: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    designApis: {
      createRectangle: {
        threw: true,
        error: 'in createRectangle: Can\'t call "createRectangle" in read-only mode'
      },
      createComponent: {
        threw: true,
        error: 'in createComponent: Can\'t call "createComponent" in read-only mode'
      },
      createPaintStyle: {
        threw: true,
        error: 'in createPaintStyle: Can\'t call "createPaintStyle" in read-only mode'
      }
    },
    variablesApis: {
      getLocalVariablesAsync: {
        threw: false,
        isArray: true
      },
      createVariableCollection: {
        threw: true,
        error: 'in createVariableCollection: Can\'t call "createVariableCollection" in read-only mode'
      }
    },
    figjamApis: {
      createSticky: {
        threw: true,
        error: 'not a function'
      },
      createConnector: {
        threw: true,
        error: 'not a function'
      },
      createShapeWithText: {
        threw: true,
        error: 'not a function'
      }
    },
    slidesApis: {
      getSlideGrid: {
        threw: true,
        error: 'not a function'
      },
      createSlide: {
        threw: true,
        error: 'not a function'
      }
    },
    inspectAndCodegen: {
      currentPageType: 'PAGE',
      childrenIsArray: true,
      codegenOn: {
        threw: true,
        error: 'in get_codegen: "codegen" capability is not specified in manifest.json. Add the following to your manifest.json: "capabilities": ["codegen"]. See https://www.figma.com/plugin-docs/manifest/#cpabilities for more details.'
      }
    },
    pluginDataWrites: {
      setPluginData: {
        threw: false,
        readBack: 'v1'
      },
      setRelaunchData: {
        threw: false,
        readBack: {
          fn_probe_relaunch: 'Field Notes probe'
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
