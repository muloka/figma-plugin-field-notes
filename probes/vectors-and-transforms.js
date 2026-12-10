// Figma Plugin Field Notes — Vectors, Booleans & Transforms Probe
// Safe to run in a scratch dev plugin (probes/manifest.example.json), Scripter, or MCP figma_execute.
// Cleans up all created scratch nodes in `finally` and logs JSON results.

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
    root = figma.createFrame();
    root.name = '__field_notes_probe_vectors__';
    root.resize(400, 400);
    figma.currentPage.appendChild(root);

    // 1. vectorPaths SVG command restrictions (M/L/Q/C/Z vs lowercase, H, V, A arcs, spacing, windingRule)
    var vec = figma.createVector();
    root.appendChild(vec);
    var vpCheck = {};

    var pathCases = [
      ['validMLZ', 'M 0 0 L 10 0 L 10 10 Z'],
      ['validQ', 'M 0 0 Q 5 10 10 0'],
      ['validC', 'M 0 0 C 3 10 7 10 10 0'],
      ['compactNoSpace', 'M0 0 L10 0 L10 10 Z'],
      ['lowercaseM', 'm 0 0 L 10 0 Z'],
      ['lowercaseL', 'M 0 0 l 10 0 Z'],
      ['lowercaseZ', 'M 0 0 L 10 0 z'],
      ['cmdH', 'M 0 0 H 10'],
      ['cmdV', 'M 0 0 V 10'],
      ['cmdA', 'M 0 0 A 5 5 0 0 1 10 0']
    ];
    for (var pi = 0; pi < pathCases.length; pi++) {
      var pKey = pathCases[pi][0];
      var pData = pathCases[pi][1];
      try {
        vec.vectorPaths = [{ windingRule: 'NONZERO', data: pData }];
        vpCheck[pKey] = { threw: false };
      } catch (e) {
        vpCheck[pKey] = { threw: true, error: e && e.message ? e.message : String(e) };
      }
    }

    try {
      vec.vectorPaths = [{ data: 'M 0 0 L 10 0 L 10 10 Z' }];
      vpCheck.missingWindingRule = { threw: false };
    } catch (e) {
      vpCheck.missingWindingRule = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.vectorPathSyntax = vpCheck;

    // 2. rotation top-left pivot, sign direction, and relativeTransform immutability
    var rotRect = figma.createRectangle();
    rotRect.resize(100, 40);
    rotRect.x = 100;
    rotRect.y = 100;
    root.appendChild(rotRect);
    var beforeBox = rotRect.absoluteBoundingBox;
    var rootBox = root.absoluteBoundingBox;
    rotRect.rotation = 90;
    var afterBox = rotRect.absoluteBoundingBox;

    var mutateTransformThrew = false;
    var mutateTransformError = null;
    try {
      rotRect.relativeTransform[0][0] = 0;
    } catch (e) {
      mutateTransformThrew = true;
      mutateTransformError = e && e.message ? e.message : String(e);
    }

    results.checks.rotationAndTransform = {
      xAfterRotate90: Math.round(rotRect.x),
      yAfterRotate90: Math.round(rotRect.y),
      rotationReadBack: Math.round(rotRect.rotation),
      relBoxBefore: beforeBox && rootBox ? {
        x: Math.round(beforeBox.x - rootBox.x),
        y: Math.round(beforeBox.y - rootBox.y),
        width: Math.round(beforeBox.width),
        height: Math.round(beforeBox.height)
      } : null,
      relBoxAfter90: afterBox && rootBox ? {
        x: Math.round(afterBox.x - rootBox.x),
        y: Math.round(afterBox.y - rootBox.y),
        width: Math.round(afterBox.width),
        height: Math.round(afterBox.height)
      } : null,
      mutateTransformThrew: mutateTransformThrew,
      mutateTransformError: mutateTransformError
    };

    // 3. figma.group(), figma.union(), and figma.flatten() node lifecycle and coordinates
    var gbfCheck = {};
    try {
      figma.group([], root);
      gbfCheck.emptyGroup = { threw: false };
    } catch (e) {
      gbfCheck.emptyGroup = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var g1 = figma.createRectangle();
    g1.resize(20, 20);
    g1.x = 50;
    g1.y = 60;
    var g2 = figma.createRectangle();
    g2.resize(20, 20);
    g2.x = 90;
    g2.y = 100;
    root.appendChild(g1);
    root.appendChild(g2);
    var grp = figma.group([g1, g2], root);
    gbfCheck.groupCoords = {
      groupX: grp.x,
      groupY: grp.y,
      child1X: g1.x,
      child1Y: g1.y
    };
    g1.remove();
    g2.remove();
    gbfCheck.groupAutoRemovedWhenEmptied = grp.removed;

    var u1 = figma.createRectangle();
    u1.resize(30, 30);
    u1.x = 10;
    u1.y = 10;
    var u2 = figma.createRectangle();
    u2.resize(30, 30);
    u2.x = 25;
    u2.y = 10;
    root.appendChild(u1);
    root.appendChild(u2);
    var unionNode = figma.union([u1, u2], root);
    gbfCheck.unionKeepsInputsAsChildren = {
      u1Removed: u1.removed,
      u2Removed: u2.removed,
      unionChildCount: unionNode.children.length
    };

    var f1 = figma.createRectangle();
    f1.resize(30, 30);
    var f2 = figma.createRectangle();
    f2.resize(30, 30);
    f2.x = 15;
    root.appendChild(f1);
    root.appendChild(f2);
    var flatNode = figma.flatten([f1, f2], root);
    gbfCheck.flattenConsumesInputs = {
      f1Removed: f1.removed,
      f2Removed: f2.removed,
      flatType: flatNode.type,
      flatRemoved: flatNode.removed
    };
    results.checks.groupBooleanFlatten = gbfCheck;

    // 4. resize() vs resizeWithoutConstraints() vs rescale() (with per-step snapshots)
    function snapRect(r) {
      return {
        width: Math.round(r.width),
        height: Math.round(r.height),
        strokeWeight: r.strokeWeight,
        cornerRadius: r.cornerRadius,
        transform: r.relativeTransform.map(function (row) {
          return row.map(function (v) { return Math.round(v * 1000) / 1000; });
        })
      };
    }

    var rBox = figma.createFrame();
    rBox.resize(100, 100);
    root.appendChild(rBox);
    var rChild = figma.createRectangle();
    rChild.x = 10;
    rChild.y = 10;
    rChild.resize(80, 80);
    rChild.constraints = { horizontal: 'STRETCH', vertical: 'STRETCH' };
    rBox.appendChild(rChild);

    rBox.resize(200, 200);
    var childWidthAfterResize = Math.round(rChild.width);
    rBox.resizeWithoutConstraints(100, 100);
    var childWidthAfterResizeNoConstraints = Math.round(rChild.width);

    var sRect = figma.createRectangle();
    sRect.x = 10;
    sRect.y = 20;
    sRect.resize(50, 25);
    sRect.strokeWeight = 2;
    sRect.cornerRadius = 4;
    root.appendChild(sRect);

    sRect.rescale(2);
    var afterRescale2 = snapRect(sRect);

    var rescaleZero = {};
    try {
      sRect.rescale(0);
      rescaleZero = { threw: false, snapshot: snapRect(sRect) };
    } catch (e) {
      rescaleZero = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var rescaleNeg = {};
    try {
      sRect.rescale(-1);
      rescaleNeg = { threw: false, snapshot: snapRect(sRect) };
    } catch (e) {
      rescaleNeg = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    results.checks.resizeVsRescale = {
      childWidthAfterResize: childWidthAfterResize,
      childWidthAfterResizeNoConstraints: childWidthAfterResizeNoConstraints,
      afterRescale2: afterRescale2,
      rescaleZero: rescaleZero,
      rescaleNeg: rescaleNeg
    };
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'vectors-and-transforms';
var EXPECTED = {
  vectorPathSyntax: {
    validMLZ: { threw: false },
    validQ: { threw: false },
    validC: { threw: false },
    compactNoSpace: { threw: false },
    lowercaseM: { threw: true, error: 'in set_vectorPaths: Failed to convert path. Invalid command at m' },
    lowercaseL: { threw: true, error: 'in set_vectorPaths: Failed to convert path. Invalid command at l' },
    lowercaseZ: { threw: true, error: 'in set_vectorPaths: Failed to convert path. Invalid command at z' },
    cmdH: { threw: true, error: 'in set_vectorPaths: Failed to convert path. Invalid command at H' },
    cmdV: { threw: true, error: 'in set_vectorPaths: Failed to convert path. Invalid command at V' },
    cmdA: { threw: true, error: 'in set_vectorPaths: Failed to convert path. Invalid command at A' },
    missingWindingRule: { threw: true }
  },
  rotationAndTransform: {
    xAfterRotate90: 100,
    yAfterRotate90: 100,
    rotationReadBack: 90,
    relBoxBefore: { x: 100, y: 100, width: 100, height: 40 },
    relBoxAfter90: { x: 100, y: 0, width: 40, height: 100 },
    mutateTransformThrew: true,
    mutateTransformError: "'0' is read-only"
  },
  groupBooleanFlatten: {
    emptyGroup: { threw: true, error: 'in group: First argument to group() must be an array of at least one node' },
    groupCoords: { groupX: 50, groupY: 60, child1X: 50, child1Y: 60 },
    groupAutoRemovedWhenEmptied: true,
    unionKeepsInputsAsChildren: { u1Removed: false, u2Removed: false, unionChildCount: 2 },
    flattenConsumesInputs: { f1Removed: true, f2Removed: true, flatType: 'VECTOR', flatRemoved: false }
  },
  resizeVsRescale: {
    childWidthAfterResize: 180,
    childWidthAfterResizeNoConstraints: 180,
    afterRescale2: {
      width: 100,
      height: 50,
      strokeWeight: 4,
      cornerRadius: 8,
      transform: [[1, 0, 10], [0, 1, 20]]
    },
    rescaleZero: {
      threw: false,
      snapshot: {
        width: 100,
        height: 50,
        strokeWeight: 4,
        cornerRadius: 8,
        transform: [[1, 0, 10], [0, 1, 20]]
      }
    },
    rescaleNeg: {
      threw: false,
      snapshot: {
        width: 100,
        height: 50,
        strokeWeight: 4,
        cornerRadius: 8,
        transform: [[-1, 0, 10], [0, -1, 20]]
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
