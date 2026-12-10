// Figma Plugin Field Notes — Images & exportAsync Probe
// Safe to run in a scratch dev plugin (probes/manifest.example.json), Scripter, or MCP figma_execute.
// Generates minimal valid PNGs in pure JS (offline), cleans up all scratch nodes in `finally`, and logs JSON.

function makeSolidPng(width, height) {
  function u32be(v) {
    return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  }
  function crc32(bytes) {
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (var b = 0; b < 8; b++) {
        crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function adler32(bytes) {
    var a = 1;
    var b = 0;
    for (var i = 0; i < bytes.length; i++) {
      a = (a + bytes[i]) % 65521;
      b = (b + a) % 65521;
    }
    return ((b << 16) | a) >>> 0;
  }
  function chunk(typeStr, data) {
    var body = [
      typeStr.charCodeAt(0),
      typeStr.charCodeAt(1),
      typeStr.charCodeAt(2),
      typeStr.charCodeAt(3)
    ];
    for (var i = 0; i < data.length; i++) body.push(data[i]);
    var out = u32be(data.length);
    for (var j = 0; j < body.length; j++) out.push(body[j]);
    var c = u32be(crc32(body));
    for (var k = 0; k < 4; k++) out.push(c[k]);
    return out;
  }

  // Raw scanlines: 1 filter byte (0) + 3 bytes (RGB) per pixel per row
  var raw = [];
  for (var y = 0; y < height; y++) {
    raw.push(0);
    for (var x = 0; x < width; x++) {
      raw.push(255, 0, 0);
    }
  }

  // Uncompressed zlib stream (stored deflate blocks of <= 65535 bytes)
  var zlib = [0x78, 0x01];
  var pos = 0;
  while (pos < raw.length || pos === 0) {
    var len = Math.min(65535, raw.length - pos);
    var isFinal = pos + len >= raw.length ? 1 : 0;
    var nlen = (~len) & 0xffff;
    zlib.push(isFinal, len & 255, (len >>> 8) & 255, nlen & 255, (nlen >>> 8) & 255);
    for (var i = 0; i < len; i++) zlib.push(raw[pos + i]);
    pos += len;
    if (pos >= raw.length) break;
  }
  var adler = u32be(adler32(raw));
  for (var a = 0; a < 4; a++) zlib.push(adler[a]);

  var ihdr = u32be(width).concat(u32be(height)).concat([8, 2, 0, 0, 0]);
  var sig = [137, 80, 78, 71, 13, 10, 26, 10];
  var bytes = sig.concat(chunk('IHDR', ihdr)).concat(chunk('IDAT', zlib)).concat(chunk('IEND', []));
  return new Uint8Array(bytes);
}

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
    root.name = '__field_notes_probe_images__';
    root.resize(100, 100);
    figma.currentPage.appendChild(root);

    // 1. figma.createImage(bytes), getSizeAsync(), getBytesAsync(), and invalid bytes
    var createImgCheck = {};
    try {
      figma.createImage(new Uint8Array(0));
      createImgCheck.emptyBytes = { threw: false };
    } catch (e) {
      createImgCheck.emptyBytes = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      figma.createImage(new Uint8Array([1, 2, 3, 4]));
      createImgCheck.garbageBytes = { threw: false };
    } catch (e) {
      createImgCheck.garbageBytes = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var png1 = makeSolidPng(1, 1);
      var img1 = figma.createImage(png1);
      var size1 = await img1.getSizeAsync();
      var roundBytes = await img1.getBytesAsync();
      createImgCheck.valid1x1 = {
        threw: false,
        hashType: typeof img1.hash,
        hashLength: typeof img1.hash === 'string' ? img1.hash.length : null,
        size: size1,
        bytesIsUint8Array: roundBytes instanceof Uint8Array,
        bytesNonEmpty: roundBytes instanceof Uint8Array && roundBytes.byteLength > 0
      };
    } catch (e) {
      createImgCheck.valid1x1 = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.createImageApi = createImgCheck;

    // 2. Image maximum dimension limit (4096 px vs 4097 px)
    var dimCheck = {};
    try {
      var img4096 = figma.createImage(makeSolidPng(4096, 1));
      var size4096 = await img4096.getSizeAsync();
      dimCheck.width4096 = { threw: false, size: size4096 };
    } catch (e) {
      dimCheck.width4096 = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      var img4097 = figma.createImage(makeSolidPng(4097, 1));
      var size4097 = await img4097.getSizeAsync();
      dimCheck.width4097 = { threw: false, size: size4097 };
    } catch (e) {
      dimCheck.width4097 = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.imageDimensionLimit = dimCheck;

    // 3. exportAsync return shapes across formats (PNG, JPG, SVG, SVG_STRING, PDF, JSON_REST_V1)
    var rect = figma.createRectangle();
    rect.resize(20, 20);
    rect.fills = [{ type: 'SOLID', color: { r: 0.2, g: 0.5, b: 0.9 } }];
    root.appendChild(rect);

    var fmtCheck = {};
    try {
      var outPng = await rect.exportAsync({ format: 'PNG' });
      fmtCheck.PNG = {
        threw: false,
        isUint8Array: outPng instanceof Uint8Array,
        hasPngSignature: outPng instanceof Uint8Array && outPng[0] === 137 && outPng[1] === 80 && outPng[2] === 78 && outPng[3] === 71
      };
    } catch (e) {
      fmtCheck.PNG = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      var outJpg = await rect.exportAsync({ format: 'JPG' });
      fmtCheck.JPG = {
        threw: false,
        isUint8Array: outJpg instanceof Uint8Array,
        hasJpegSignature: outJpg instanceof Uint8Array && outJpg[0] === 0xff && outJpg[1] === 0xd8
      };
    } catch (e) {
      fmtCheck.JPG = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      var outSvg = await rect.exportAsync({ format: 'SVG' });
      fmtCheck.SVG = {
        threw: false,
        isUint8Array: outSvg instanceof Uint8Array,
        nonEmpty: outSvg instanceof Uint8Array && outSvg.byteLength > 0
      };
    } catch (e) {
      fmtCheck.SVG = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      var outSvgStr = await rect.exportAsync({ format: 'SVG_STRING' });
      fmtCheck.SVG_STRING = {
        threw: false,
        typeofResult: typeof outSvgStr,
        startsWithSvg: typeof outSvgStr === 'string' && outSvgStr.indexOf('<svg') === 0
      };
    } catch (e) {
      fmtCheck.SVG_STRING = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      var outPdf = await rect.exportAsync({ format: 'PDF' });
      fmtCheck.PDF = {
        threw: false,
        isUint8Array: outPdf instanceof Uint8Array,
        hasPdfHeader: outPdf instanceof Uint8Array && outPdf[0] === 37 && outPdf[1] === 80 && outPdf[2] === 68 && outPdf[3] === 70
      };
    } catch (e) {
      fmtCheck.PDF = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    try {
      var outJson = await rect.exportAsync({ format: 'JSON_REST_V1' });
      fmtCheck.JSON_REST_V1 = {
        threw: false,
        typeofResult: typeof outJson,
        hasDocumentKey: !!(outJson && typeof outJson === 'object' && 'document' in outJson)
      };
    } catch (e) {
      fmtCheck.JSON_REST_V1 = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.exportFormats = fmtCheck;

    // 4. exportAsync edge cases (hidden node, empty transparent frame, invalid scale)
    var edgeCheck = {};
    var hiddenRect = figma.createRectangle();
    hiddenRect.resize(20, 20);
    hiddenRect.visible = false;
    root.appendChild(hiddenRect);
    try {
      var hiddenBytes = await hiddenRect.exportAsync({ format: 'PNG' });
      edgeCheck.hiddenNodePng = {
        threw: false,
        isUint8Array: hiddenBytes instanceof Uint8Array,
        byteLength: hiddenBytes instanceof Uint8Array ? hiddenBytes.byteLength : null
      };
    } catch (e) {
      edgeCheck.hiddenNodePng = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    var emptyFrame = figma.createFrame();
    emptyFrame.resize(20, 20);
    emptyFrame.fills = [];
    root.appendChild(emptyFrame);
    try {
      var emptyBytes = await emptyFrame.exportAsync({ format: 'PNG' });
      edgeCheck.emptyFramePng = {
        threw: false,
        isUint8Array: emptyBytes instanceof Uint8Array,
        nonEmpty: emptyBytes instanceof Uint8Array && emptyBytes.byteLength > 0
      };
    } catch (e) {
      edgeCheck.emptyFramePng = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      await rect.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: 0 } });
      edgeCheck.scaleZero = { threw: false };
    } catch (e) {
      edgeCheck.scaleZero = { threw: true, error: e && e.message ? e.message : String(e) };
    }

    try {
      await rect.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: -1 } });
      edgeCheck.scaleNegative = { threw: false };
    } catch (e) {
      edgeCheck.scaleNegative = { threw: true, error: e && e.message ? e.message : String(e) };
    }
    results.checks.exportEdgeCases = edgeCheck;
  } catch (e) { results.fatalError = e && e.message ? e.message : String(e); } finally {
    if (root && !root.removed) {
      try { root.remove(); } catch (e) { results.scratchCleanupOk = false; }
    }
  }

  finishProbe(results);
  return results;
}

var PROBE = 'images-and-export';
var EXPECTED = {
  createImageApi: {
    emptyBytes: { threw: true, error: 'in createImage: Image type is unsupported' },
    garbageBytes: { threw: true, error: 'in createImage: Image type is unsupported' },
    valid1x1: {
      threw: false,
      hashType: 'string',
      hashLength: 40,
      size: { width: 1, height: 1 },
      bytesIsUint8Array: true,
      bytesNonEmpty: true
    }
  },
  imageDimensionLimit: {
    width4096: { threw: false, size: { width: 4096, height: 1 } },
    width4097: { threw: true, error: 'in createImage: Image is too large' }
  },
  exportFormats: {
    PNG: { threw: false, isUint8Array: true, hasPngSignature: true },
    JPG: { threw: false, isUint8Array: true, hasJpegSignature: true },
    SVG: { threw: false, isUint8Array: true, nonEmpty: true },
    SVG_STRING: { threw: false, typeofResult: 'string', startsWithSvg: true },
    PDF: { threw: false, isUint8Array: true, hasPdfHeader: true },
    JSON_REST_V1: { threw: false, typeofResult: 'object', hasDocumentKey: true }
  },
  exportEdgeCases: {
    hiddenNodePng: { threw: false, isUint8Array: true },
    emptyFramePng: { threw: false, isUint8Array: true, nonEmpty: true },
    scaleZero: { threw: false },
    scaleNegative: { threw: false }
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
