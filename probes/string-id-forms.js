// Figma Plugin Field Notes — String ID Forms Probe
// Do the deprecated string-ID forms of four variable methods throw under "documentAccess": "dynamic-page", and do
// they work without it? Each method's current form takes the object. @figma/plugin-typings 1.143.0 keeps an older
// overload that takes the object's id instead, marked deprecated with "This function will throw an exception if
// the plugin manifest contains "documentAccess": "dynamic-page"":
//   - figma.variables.createVariable(name, collectionId, resolvedType)
//   - node.setBoundVariable(field, variableId)
//   - node.setExplicitVariableModeForCollection(collectionId, modeId)
//   - node.clearExplicitVariableModeForCollection(collectionId)
// TextStyle.setBoundVariable has no such overload (its typings say "passing a variable ID is not supported"), and
// is tried the same way. Each call is tried with the object (the control), with the object's real id, and with an
// id that matches nothing, each on fresh nodes, recording whether it threw, its message, and the state before
// and after. It takes two runs in one Design file, in either order:
//   - in the fresh dev-plugin runner (probes/manifest.example.json, "documentAccess": "dynamic-page");
//   - in a copy of that runner whose manifest.json has no "documentAccess", with its own name and id.
// The probe tells the two apart by whether figma.getNodeById() throws. The two runners are different plugins, so
// the first run keeps its results in shared plugin data on the document root (namespace fn_probe); the run that
// completes the pair logs JSON for both and clears it. Each run removes the nodes, style and collection it made.

var NS = 'fn_probe';
var KEY = 'string_id_forms';
var NAME = '__fn_string_id__';
var UNKNOWN_COLLECTION_ID = 'VariableCollectionId:0:0';
var UNKNOWN_VARIABLE_ID = 'VariableID:0:0';
var ACCESS_MODES = ['dynamic-page', 'none'];

function say(text) {
  figma.notify('Field Notes probe: ' + text, { timeout: 15000 });
  console.log('[field-notes probe] ' + PROBE + ': ' + text);
}

function errText(e) { return e && e.message ? e.message : String(e); }

function round(n) { return typeof n === 'number' ? Math.round(n * 1000) / 1000 : n; }

// 'dynamic-page' when figma.getNodeById() throws for that reason, 'none' when it works.
function documentAccess() {
  try {
    figma.getNodeById(figma.root.id);
    return 'none';
  } catch (e) {
    return /dynamic-page/.test(errText(e)) ? 'dynamic-page' : 'unknown: ' + errText(e);
  }
}

function readStored() {
  try {
    var raw = figma.root.getSharedPluginData(NS, KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

// Calls fn once. Records whether it threw (with the message), what it returned, and anything written to the
// plugin's own console during the call, in case a deprecation warning goes there.
async function attempt(fn) {
  var out = { threw: false };
  var logged = [];
  var saved = {};
  var levels = ['log', 'info', 'warn', 'error'];
  try {
    levels.forEach(function (k) {
      saved[k] = console[k];
      console[k] = function () {
        logged.push(k + ': ' + Array.prototype.slice.call(arguments).map(String).join(' '));
        return saved[k].apply(console, arguments);
      };
    });
  } catch (e) {
    out.consoleNotWrapped = errText(e);
  }
  var value;
  try {
    value = fn();
  } catch (e) {
    out.threw = true;
    out.error = errText(e);
  }
  try {
    levels.forEach(function (k) { if (saved[k]) console[k] = saved[k]; });
  } catch (_) {}
  if (!out.threw) {
    out.returned = value === undefined ? 'undefined' : value === null ? 'null'
      : value && typeof value.then === 'function' ? 'promise' : typeof value;
    if (out.returned === 'promise') {
      try { await value; } catch (e) { out.rejected = errText(e); }
    }
  }
  if (logged.length) out.logged = logged;
  return out;
}

async function setup(s) {
  // Fills in s step by step, so cleanup() can remove whatever was made before a throw.
  s.collection = figma.variables.createVariableCollection(NAME);
  s.one = s.collection.modes[0].modeId;
  s.collection.renameMode(s.one, 'One');
  s.two = s.collection.addMode('Two');
  s.opacity = figma.variables.createVariable('opacity', s.collection, 'FLOAT');
  s.opacity.setValueForMode(s.one, 0.5);
  s.opacity.setValueForMode(s.two, 0.25);
  s.size = figma.variables.createVariable('size', s.collection, 'FLOAT');
  s.size.setValueForMode(s.one, 20);
  s.size.setValueForMode(s.two, 24);
  s.container = figma.createFrame();
  s.container.name = NAME;
  s.container.x = -4000;
  s.container.y = -4000;
  s.container.resize(600, 100);
  figma.currentPage.appendChild(s.container);
  s.count = 0;
  return s;
}

function newFrame(s, label) {
  var f = figma.createFrame();
  s.container.appendChild(f);
  f.name = NAME + ' · ' + label;
  f.resize(20, 20);
  f.x = (s.count++ % 20) * 30;
  return f;
}

// The frame's opacity binding, its opacity, and its explicit mode for the collection, by name.
function nodeState(s, node) {
  var out = {};
  try {
    var bv = node.boundVariables || {};
    var al = Array.isArray(bv.opacity) ? bv.opacity[0] : bv.opacity;
    out.opacityBinding = al ? (al.id === s.opacity.id ? 'opacity variable' : 'other') : null;
  } catch (e) {
    out.opacityBinding = 'threw: ' + errText(e);
  }
  try { out.opacity = round(node.opacity); } catch (e) { out.opacity = 'threw: ' + errText(e); }
  try {
    var modes = node.explicitVariableModes || {};
    var m = modes[s.collection.id];
    out.explicitMode = m === undefined ? null : m === s.one ? 'One' : m === s.two ? 'Two' : 'other';
    out.explicitModeCount = Object.keys(modes).length;
  } catch (e) {
    out.explicitMode = 'threw: ' + errText(e);
  }
  return out;
}

async function variableNames(s) {
  var all = await figma.variables.getLocalVariablesAsync();
  return all.filter(function (v) { return v.variableCollectionId === s.collection.id; })
    .map(function (v) { return v.name; }).sort();
}

function styleState(s, style) {
  var out = {};
  try {
    var bv = style.boundVariables || {};
    var al = Array.isArray(bv.fontSize) ? bv.fontSize[0] : bv.fontSize;
    out.fontSizeBinding = al ? (al.id === s.size.id ? 'size variable' : 'other') : null;
  } catch (e) {
    out.fontSizeBinding = 'threw: ' + errText(e);
  }
  try { out.fontSize = round(style.fontSize); } catch (e) { out.fontSize = 'threw: ' + errText(e); }
  return out;
}

function merge(rec, from) { for (var k in from) rec[k] = from[k]; return rec; }

// One call on a fresh frame: prepare it, read its state, make the call, read its state again.
async function nodeCase(s, label, prepare, call) {
  var node = newFrame(s, label);
  var rec = {};
  try {
    prepare(node);
  } catch (e) {
    rec.setupError = errText(e);
    return rec;
  }
  rec.before = nodeState(s, node);
  merge(rec, await attempt(function () { return call(node); }));
  rec.after = nodeState(s, node);
  return rec;
}

async function createCase(s, name, collectionArg) {
  var rec = {};
  var before = await variableNames(s);
  var made = null;
  merge(rec, await attempt(function () {
    made = figma.variables.createVariable(name, collectionArg, 'FLOAT');
    return made;
  }));
  var after = await variableNames(s);
  rec.added = after.filter(function (n) { return before.indexOf(n) === -1; });
  if (made) {
    try {
      rec.created = { inCollection: made.variableCollectionId === s.collection.id, resolvedType: made.resolvedType };
    } catch (e) {
      rec.created = 'threw: ' + errText(e);
    }
  }
  return rec;
}

async function styleCase(s, label, arg) {
  var rec = {};
  var style;
  try {
    style = figma.createTextStyle();
    s.styles.push(style);
    style.name = NAME + ' · ' + label;
    await figma.loadFontAsync(style.fontName);
  } catch (e) {
    rec.setupError = errText(e);
    return rec;
  }
  rec.before = styleState(s, style);
  merge(rec, await attempt(function () { return style.setBoundVariable('fontSize', arg); }));
  rec.after = styleState(s, style);
  return rec;
}

function bindOpacity(s) { return function (n) { n.setBoundVariable('opacity', s.opacity); }; }

function bindAndSetTwo(s) {
  return function (n) {
    n.setBoundVariable('opacity', s.opacity);
    n.setExplicitVariableModeForCollection(s.collection, s.two);
  };
}

function cleanup(s) {
  var ok = true;
  if (!s) return ok;
  try { if (s.container) s.container.remove(); } catch (e) { ok = false; }
  s.styles.forEach(function (st) { try { st.remove(); } catch (e) { ok = false; } });
  try { if (s.collection) s.collection.remove(); } catch (e) { ok = false; }
  return ok;
}

// 1. The cases, run once under each manifest. The collection __fn_string_id__ has modes One and Two, a FLOAT
//    variable `opacity` (0.5, 0.25) and a FLOAT variable `size` (20, 24). Each node case is a fresh 20×20 frame.
//    - createVariable: the collection (control), its id, and an id that matches nothing. Records the variables
//      added to the collection.
//    - setBoundVariable('opacity', …) on an unbound frame: the variable (control), its id, an unknown id; and
//      null on a frame bound to it, which fits both forms.
//    - setExplicitVariableModeForCollection(…, Two) on a frame bound to `opacity`: the collection (control), its
//      id, its id held in a local variable first, and an unknown id. Mode Two shows as opacity 0.0025 (0.25%).
//    - clearExplicitVariableModeForCollection(…) on a frame bound to `opacity` in mode Two: the collection
//      (control), its id, and an unknown id.
//    - TextStyle.setBoundVariable('fontSize', …) on a new text style: the variable (control) and its id.
async function runCases(s) {
  var rec = {};
  rec.createVariable = {
    object: await createCase(s, 'objectForm', s.collection),
    stringId: await createCase(s, 'stringIdForm', s.collection.id),
    unknownId: await createCase(s, 'unknownIdForm', UNKNOWN_COLLECTION_ID)
  };
  var none = function () {};
  rec.setBoundVariable = {
    object: await nodeCase(s, 'bind object', none, function (n) { return n.setBoundVariable('opacity', s.opacity); }),
    stringId: await nodeCase(s, 'bind id', none, function (n) { return n.setBoundVariable('opacity', s.opacity.id); }),
    unknownId: await nodeCase(s, 'bind unknown id', none, function (n) { return n.setBoundVariable('opacity', UNKNOWN_VARIABLE_ID); }),
    nullOnBound: await nodeCase(s, 'bind null', bindOpacity(s), function (n) { return n.setBoundVariable('opacity', null); })
  };
  var heldId = s.collection.id;
  rec.setExplicitVariableModeForCollection = {
    object: await nodeCase(s, 'set mode object', bindOpacity(s), function (n) { return n.setExplicitVariableModeForCollection(s.collection, s.two); }),
    stringId: await nodeCase(s, 'set mode id', bindOpacity(s), function (n) { return n.setExplicitVariableModeForCollection(s.collection.id, s.two); }),
    heldId: await nodeCase(s, 'set mode held id', bindOpacity(s), function (n) { return n.setExplicitVariableModeForCollection(heldId, s.two); }),
    unknownId: await nodeCase(s, 'set mode unknown id', bindOpacity(s), function (n) { return n.setExplicitVariableModeForCollection(UNKNOWN_COLLECTION_ID, s.two); })
  };
  rec.clearExplicitVariableModeForCollection = {
    object: await nodeCase(s, 'clear mode object', bindAndSetTwo(s), function (n) { return n.clearExplicitVariableModeForCollection(s.collection); }),
    stringId: await nodeCase(s, 'clear mode id', bindAndSetTwo(s), function (n) { return n.clearExplicitVariableModeForCollection(s.collection.id); }),
    unknownId: await nodeCase(s, 'clear mode unknown id', bindAndSetTwo(s), function (n) { return n.clearExplicitVariableModeForCollection(UNKNOWN_COLLECTION_ID); })
  };
  rec.textStyleSetBoundVariable = {
    object: await styleCase(s, 'style object', s.size),
    stringId: await styleCase(s, 'style id', s.size.id)
  };
  return rec;
}

function collect(results, stored) {
  results.checks.stringFormsDynamicPage = stored['dynamic-page'] ? stored['dynamic-page'].cases : null;
  results.checks.stringFormsNoDocumentAccess = stored.none ? stored.none.cases : null;
}

async function runProbe() {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
      runs: null
    },
    checks: {},
    scratchCleanupOk: true
  };
  if (figma.editorType !== 'figma') {
    say('run this probe in a Design file.');
    return null;
  }
  var access = documentAccess();
  if (ACCESS_MODES.indexOf(access) === -1) {
    say('could not tell whether the manifest has "documentAccess": "dynamic-page" (' + access + ').');
    return null;
  }
  var s = { styles: [] };
  var cases;
  try {
    await setup(s);
    cases = await runCases(s);
  } catch (e) {
    cases = { error: errText(e) };
  }
  var cleanupOk = cleanup(s);

  var stored = readStored();
  stored[access] = { cases: cases, scratchCleanupOk: cleanupOk, at: Date.now() };
  var other = access === 'dynamic-page' ? 'none' : 'dynamic-page';
  if (!stored[other]) {
    figma.root.setSharedPluginData(NS, KEY, JSON.stringify(stored));
    say('the run ' + (access === 'none' ? 'without "documentAccess"' : 'under "dynamic-page"') +
      ' is done. Now run this probe in the runner ' + (other === 'none' ? 'without "documentAccess"' : 'with "dynamic-page"') +
      ', in this same file.');
    return null;
  }
  figma.root.setSharedPluginData(NS, KEY, '');
  results.meta.runs = ACCESS_MODES.slice().sort(function (a, b) { return stored[a].at - stored[b].at; });
  collect(results, stored);
  results.scratchCleanupOk = stored['dynamic-page'].scratchCleanupOk === true && stored.none.scratchCleanupOk === true;
  say('both runs are done. Copy the JSON from the console.');
  finishProbe(results);
  return results;
}

var PROBE = 'string-id-forms';
// Filled from the live run.
var EXPECTED = {
  stringFormsDynamicPage: {
    createVariable: {
      object: {
        threw: false,
        returned: 'object',
        added: ['objectForm'],
        created: {
          inCollection: true,
          resolvedType: 'FLOAT'
        }
      },
      stringId: {
        threw: true,
        error: 'in createVariable: Cannot call createVariable with a collection id in incremental mode. Please pass the collection node instead.',
        added: []
      },
      unknownId: {
        threw: true,
        error: 'in createVariable: Cannot call createVariable with a collection id in incremental mode. Please pass the collection node instead.',
        added: []
      }
    },
    setBoundVariable: {
      object: {
        before: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      stringId: {
        before: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: true,
        error: 'in setBoundVariable: Cannot call setBoundVariable with a variable id. Please pass a variable object instead.',
        after: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      unknownId: {
        before: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: true,
        error: 'in setBoundVariable: Cannot call setBoundVariable with a variable id. Please pass a variable object instead.',
        after: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      nullOnBound: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: null,
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      }
    },
    setExplicitVariableModeForCollection: {
      object: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        }
      },
      stringId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: true,
        error: 'in setExplicitVariableModeForCollection: Cannot call setExplicitVariableModeForCollection with a collection id in incremental mode. Please pass the collection node instead.',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      heldId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: true,
        error: 'in setExplicitVariableModeForCollection: Cannot call setExplicitVariableModeForCollection with a collection id in incremental mode. Please pass the collection node instead.',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      unknownId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: true,
        error: 'in setExplicitVariableModeForCollection: Cannot call setExplicitVariableModeForCollection with a collection id in incremental mode. Please pass the collection node instead.',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      }
    },
    clearExplicitVariableModeForCollection: {
      object: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      stringId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        },
        threw: true,
        error: 'in clearExplicitVariableModeForCollection: Cannot call clearExplicitVariableModeForCollection with a collection id in incremental mode. Please pass the collection node instead.',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        }
      },
      unknownId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        },
        threw: true,
        error: 'in clearExplicitVariableModeForCollection: Cannot call clearExplicitVariableModeForCollection with a collection id in incremental mode. Please pass the collection node instead.',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        }
      }
    },
    textStyleSetBoundVariable: {
      object: {
        before: {
          fontSizeBinding: null,
          fontSize: 12
        },
        threw: false,
        returned: 'undefined',
        after: {
          fontSizeBinding: 'size variable',
          fontSize: 20
        }
      },
      stringId: {
        before: {
          fontSizeBinding: null,
          fontSize: 12
        },
        threw: true,
        error: 'in setBoundVariable: Expected node, got string',
        after: {
          fontSizeBinding: null,
          fontSize: 12
        }
      }
    }
  },
  stringFormsNoDocumentAccess: {
    createVariable: {
      object: {
        threw: false,
        returned: 'object',
        added: ['objectForm'],
        created: {
          inCollection: true,
          resolvedType: 'FLOAT'
        }
      },
      stringId: {
        threw: false,
        returned: 'object',
        added: ['stringIdForm'],
        created: {
          inCollection: true,
          resolvedType: 'FLOAT'
        }
      },
      unknownId: {
        threw: true,
        error: 'in createVariable: variable collection not found',
        added: []
      }
    },
    setBoundVariable: {
      object: {
        before: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      stringId: {
        before: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      unknownId: {
        before: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: true,
        error: 'in setBoundVariable: could not find variable with given id',
        after: {
          opacityBinding: null,
          opacity: 1,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      nullOnBound: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: null,
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      }
    },
    setExplicitVariableModeForCollection: {
      object: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        }
      },
      stringId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        }
      },
      heldId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        }
      },
      unknownId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        },
        threw: true,
        error: 'in setExplicitVariableModeForCollection: Could not find variable collection with variableCollectionId: \'VariableCollectionId:0:0\'',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      }
    },
    clearExplicitVariableModeForCollection: {
      object: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      stringId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        },
        threw: false,
        returned: 'undefined',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.005,
          explicitMode: null,
          explicitModeCount: 0
        }
      },
      unknownId: {
        before: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        },
        threw: true,
        error: 'in clearExplicitVariableModeForCollection: Could not find variable collection with variableCollectionId: \'VariableCollectionId:0:0\'',
        after: {
          opacityBinding: 'opacity variable',
          opacity: 0.002,
          explicitMode: 'Two',
          explicitModeCount: 1
        }
      }
    },
    textStyleSetBoundVariable: {
      object: {
        before: {
          fontSizeBinding: null,
          fontSize: 12
        },
        threw: false,
        returned: 'undefined',
        after: {
          fontSizeBinding: 'size variable',
          fontSize: 20
        }
      },
      stringId: {
        before: {
          fontSizeBinding: null,
          fontSize: 12
        },
        threw: true,
        error: 'in setBoundVariable: Expected node, got string',
        after: {
          fontSizeBinding: null,
          fontSize: 12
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
