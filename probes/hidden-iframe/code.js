// DEV-PLUGIN-ONLY probe — do NOT run in Scripter or MCP bridges (calls figma.showUI and figma.closePlugin, needs serve.py)
// Figma Plugin Field Notes — Hidden Iframe Probe
// What a hidden iframe, figma.showUI(__html__, { visible: false }), still does after code.js calls
// figma.closePlugin(). After closePlugin() the plugin can't log, so ui.html reports each step to serve.py on
// localhost:8792, stamped with Date.now(), and code.js keeps the time it called closePlugin() in shared plugin
// data on the document root (namespace fn_probe). Keep `python3 probes/hidden-iframe/serve.py` running, add the
// plugin with Plugins → Development → Import plugin from manifest… (probes/hidden-iframe/manifest.json), then in
// one Design file run its five menu commands in order, waiting about 5 s after each of the first four (they
// close themselves):
//   1. Close right after showUI: showUI hidden, then closePlugin() in the same turn.
//   2. Close while the iframe is working: wait for UI_READY and ask the iframe to start work: a timer at 100 ms
//      that calls crypto.getRandomValues, timers at 200 ms and 2 s, and a fetch that serve.py answers after
//      1.5 s. When the iframe says it started, post CLOSING to it and call closePlugin(). The iframe answers
//      CLOSING with AFTER_CLOSING, and posts LATE_200 and LATE_2000 from its timers.
//   3. Safe pattern: wait for UI_READY, send 5 jobs (each answered by a timer set for 300–700 ms), and call
//      closePlugin() only when all 5 results are in, or after 10 s.
//   4. The same with a small visible UI, as a control for how long the iframe's timers take.
//   5. Report: opens a visible UI, reads serve.py's log through it, combines it with the plugin data, shows the
//      JSON with a Copy JSON button, and clears the plugin data. Ingest that JSON.
// In every scenario, code.js records any message it still gets after closePlugin(), in plugin data and through
// its own fetch to serve.py, and the iframe sends a beacon on pagehide. Times are ms from the closePlugin() call,
// by Date.now() in code.js and ui.html (serve.py's clock for its own events); EXPECTED keeps the fields
// summarize() derives, not the times.

var NS = 'fn_probe';
var KEY = 'hidden_iframe';
var SERVER = 'http://localhost:8792';
var JOBS = 5;
var FALLBACK_MS = 10000;
// An iframe event counts as running after close when it happened more than this long after closePlugin().
var AFTER_CLOSE_MS = 100;
// Events that can only happen after closePlugin() (section 2 sends CLOSING and calls closePlugin() as soon as the
// work has started), so they count as running after close at any time, even within AFTER_CLOSE_MS.
var AFTER_CLOSE_ONLY = ['crypto100', 'gotClosing', 'slowFetchDone', 'slowFetchFailed', 'timer200', 'timer2000'];

function errText(e) { return e && e.message ? e.message : String(e); }

function readRecord() {
  try {
    var raw = figma.root.getSharedPluginData(NS, KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function note(scenario, fields) {
  var rec = readRecord();
  var entry = rec[scenario] || {};
  for (var k in fields) entry[k] = fields[k];
  rec[scenario] = entry;
  figma.root.setSharedPluginData(NS, KEY, JSON.stringify(rec));
}

// Starts a scenario's record afresh, so fields from an earlier run of it don't carry over.
function startScenario(scenario, fields) {
  var rec = readRecord();
  rec[scenario] = {};
  figma.root.setSharedPluginData(NS, KEY, JSON.stringify(rec));
  note(scenario, fields);
}

function scenarioHtml(scenario, run) {
  return __html__.replace('__FN_SCENARIO__', scenario).replace('__FN_RUN__', String(run));
}

// A message code.js still got after closePlugin(): stored in plugin data, and reported through fetch, in case
// one of the two no longer works.
function recordLate(scenario, run, msg) {
  var type = msg && msg.type ? String(msg.type) : 'unknown';
  var at = Date.now();
  var stored = true;
  try {
    var rec = readRecord();
    var entry = rec[scenario] || {};
    entry.workerLate = entry.workerLate || [];
    entry.workerLate.push({ type: type, at: at });
    rec[scenario] = entry;
    figma.root.setSharedPluginData(NS, KEY, JSON.stringify(rec));
  } catch (e) {
    stored = errText(e);
  }
  try {
    if (typeof fetch === 'function') {
      var url = SERVER + '/hit?s=' + scenario + '&run=' + run + '&e=worker-' + encodeURIComponent(type) +
        '&n=w' + at + '&t=' + at + '&via=worker' + (stored === true ? '' : '&x=' + encodeURIComponent(stored));
      fetch(url).catch(function () {});
    }
  } catch (_) {}
}

// One scenario's events from the latest run of it: one entry per request number, so a preflight and its
// request count once. EXPECTED keeps the derived fields, which don't depend on which in-flight request won a
// race: whether the iframe's script ran, the iframe events more than AFTER_CLOSE_MS after closePlugin() (and any
// AFTER_CLOSE_ONLY event), whether a pagehide beacon came within AFTER_CLOSE_MS, and the messages code.js got
// after close, from plugin data and from its worker-* requests in the log. `events` (sorted),
// msFromClose (each event's times), `requests` and jobDelaysMs are the raw record.
function summarize(scenario, entry, log) {
  if (!entry || !entry.run) return { ran: false };
  var close = typeof entry.closeCalledAt === 'number' ? entry.closeCalledAt : null;
  var seen = {};
  var events = [];
  var msFromClose = {};
  var methods = {};
  var jobDelaysMs = {};
  log.forEach(function (ev) {
    if (!ev || ev.s !== scenario || String(ev.run) !== String(entry.run)) return;
    var id = ev.e + '#' + (ev.n === null || ev.n === undefined ? 'srv' + ev.server : ev.n);
    var at = typeof ev.t === 'number' && !/^server/.test(ev.e) ? ev.t : ev.server;
    if (!seen[id]) {
      seen[id] = true;
      events.push(ev.e);
      if (close !== null) {
        msFromClose[ev.e] = msFromClose[ev.e] || [];
        msFromClose[ev.e].push(at - close);
      }
      if (ev.e === 'jobResult' && typeof ev.x === 'string' && ev.x.indexOf(':') > 0) {
        var parts = ev.x.split(':');
        jobDelaysMs[parts[0]] = Number(parts[1]);
      }
    }
    methods[ev.e] = methods[ev.e] || [];
    var how = ev.method + (ev.via ? '/' + ev.via : '');
    if (methods[ev.e].indexOf(how) === -1) methods[ev.e].push(how);
  });
  events.sort();
  var later = [];
  events.forEach(function (e) {
    if (/^server|^worker-|^pagehide$/.test(e) || later.indexOf(e) !== -1) return;
    var times = msFromClose[e] || [];
    if (AFTER_CLOSE_ONLY.indexOf(e) !== -1 || times.some(function (ms) { return ms > AFTER_CLOSE_MS; })) later.push(e);
  });
  later.sort();
  var workerGot = (entry.workerLate || []).map(function (m) { return m.type; });
  events.forEach(function (e) {
    if (!/^worker-/.test(e)) return;
    var type = e.slice('worker-'.length);
    if (workerGot.indexOf(type) === -1) workerGot.push(type);
  });
  workerGot.sort();
  var pagehide = msFromClose.pagehide ? msFromClose.pagehide[0] : null;
  var out = {
    ran: true,
    iframeScriptRan: events.indexOf('scriptStart') !== -1,
    iframeEventsAfterClose: later,
    pagehideWithinLimit: pagehide !== null && pagehide >= 0 && pagehide <= AFTER_CLOSE_MS,
    workerGotAfterClose: workerGot,
    events: events,
    msFromClose: msFromClose,
    requests: methods
  };
  ['error', 'jobs', 'received', 'timedOut', 'visible'].forEach(function (k) {
    if (entry[k] !== undefined) out[k] = entry[k];
  });
  if (Object.keys(jobDelaysMs).length) out.jobDelaysMs = jobDelaysMs;
  if (typeof entry.uiReadyAt === 'number' && close !== null) out.uiReadyMsBeforeClose = close - entry.uiReadyAt;
  return out;
}

// The safe pattern, used by sections 3 and 4: wait for UI_READY, send the jobs, and call closePlugin() only after
// every result, or after FALLBACK_MS.
function safePatternRun(S, uiOptions) {
  var run = Date.now();
  var received = {};
  var count = 0;
  var done = false;
  var fallback = null;
  startScenario(S, { run: run, jobs: JOBS, visible: uiOptions.visible !== false });
  figma.showUI(scenarioHtml(S, run), uiOptions);
  var finish = function (timedOut) {
    if (done) return;
    done = true;
    clearTimeout(fallback);
    note(S, { received: count, timedOut: timedOut, closeCalledAt: Date.now() });
    figma.closePlugin();
  };
  fallback = setTimeout(function () { finish(true); }, FALLBACK_MS);
  figma.ui.onmessage = function (msg) {
    if (done) {
      recordLate(S, run, msg);
      return;
    }
    if (msg && msg.type === 'UI_READY') {
      note(S, { uiReadyAt: Date.now() });
      for (var i = 0; i < JOBS; i++) figma.ui.postMessage({ type: 'JOB', id: i });
      return;
    }
    if (msg && msg.type === 'RESULT' && !received[msg.id]) {
      received[msg.id] = true;
      count++;
      if (count === JOBS) finish(false);
    }
  };
}

// 1. showUI hidden, then closePlugin() in the same turn.
function closeAfterShowUI() {
  var S = 'closeAfterShowUI';
  var run = Date.now();
  startScenario(S, { run: run });
  figma.showUI(scenarioHtml(S, run), { visible: false });
  figma.ui.onmessage = function (msg) { recordLate(S, run, msg); };
  note(S, { closeCalledAt: Date.now() });
  figma.closePlugin();
}

function collectCloseAfterShowUI(results, rec, log) {
  results.checks.closeAfterShowUI = summarize('closeAfterShowUI', rec.closeAfterShowUI, log);
}

// 2. closePlugin() as soon as the iframe has started its work.
function closeDuringWork() {
  var S = 'closeDuringWork';
  var run = Date.now();
  var closed = false;
  startScenario(S, { run: run });
  figma.showUI(scenarioHtml(S, run), { visible: false });
  var fallback = setTimeout(function () {
    if (closed) return;
    closed = true;
    note(S, { error: 'no WORK_STARTED within ' + FALLBACK_MS / 1000 + ' s', closeCalledAt: Date.now() });
    figma.closePlugin();
  }, FALLBACK_MS);
  figma.ui.onmessage = function (msg) {
    if (closed) {
      recordLate(S, run, msg);
      return;
    }
    if (msg && msg.type === 'UI_READY') {
      note(S, { uiReadyAt: Date.now() });
      figma.ui.postMessage({ type: 'START_WORK' });
      return;
    }
    if (msg && msg.type === 'WORK_STARTED') {
      clearTimeout(fallback);
      closed = true;
      figma.ui.postMessage({ type: 'CLOSING' });
      note(S, { workStartedAt: Date.now(), closeCalledAt: Date.now() });
      figma.closePlugin();
    }
  };
}

function collectCloseDuringWork(results, rec, log) {
  results.checks.closeDuringWork = summarize('closeDuringWork', rec.closeDuringWork, log);
}

// 3. The safe pattern in a hidden iframe.
function safePattern() { safePatternRun('safePattern', { visible: false }); }

function collectSafePattern(results, rec, log) {
  results.checks.safePattern = summarize('safePattern', rec.safePattern, log);
}

// 4. The control: the same jobs in a small visible UI, to compare how long the iframe's timers take.
function safePatternVisible() { safePatternRun('safePatternVisible', { width: 240, height: 120, themeColors: true }); }

function collectSafePatternVisible(results, rec, log) {
  results.checks.safePatternVisible = summarize('safePatternVisible', rec.safePatternVisible, log);
}

// 5. Read serve.py's log through a visible UI, combine it with the plugin data, and show the JSON.
function report() {
  var results = {
    meta: {
      editorType: typeof figma.editorType === 'string' ? figma.editorType : null,
      apiVersion: typeof figma.apiVersion === 'string' ? figma.apiVersion : null,
      mode: typeof figma.mode === 'string' ? figma.mode : null,
      command: figma.command
    },
    checks: {},
    scratchCleanupOk: true
  };
  var finished = false;
  var build = function (log, error) {
    if (finished) return;
    finished = true;
    var rec = readRecord();
    results.meta.serverLogError = error || null;
    results.meta.serverEventCount = log ? log.length : null;
    [collectCloseAfterShowUI, collectCloseDuringWork, collectSafePattern, collectSafePatternVisible].forEach(function (collect) {
      collect(results, rec, log || []);
    });
    try {
      figma.root.setSharedPluginData(NS, KEY, '');
    } catch (e) {
      results.scratchCleanupOk = false;
    }
    finishProbe(results);
    figma.ui.postMessage({ type: 'SHOW_JSON', results: results });
  };
  figma.showUI(scenarioHtml('report', 0), { width: 560, height: 460, themeColors: true });
  var timer = setTimeout(function () { build(null, 'no LOG from ui.html within ' + FALLBACK_MS / 1000 + ' s'); }, FALLBACK_MS);
  figma.ui.onmessage = function (msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'CLOSE_PLUGIN') {
      figma.closePlugin();
      return;
    }
    if (msg.type === 'UI_READY') {
      figma.ui.postMessage({ type: 'FETCH_LOG' });
      return;
    }
    if (msg.type === 'LOG') {
      clearTimeout(timer);
      build(msg.events, msg.error);
    }
  };
}

var PROBE = 'hidden-iframe';
// Filled from the live run: the fields summarize() derives, without the raw events, times and requests.
var EXPECTED = {
  closeAfterShowUI: {
    ran: true,
    iframeScriptRan: false,
    iframeEventsAfterClose: [],
    pagehideWithinLimit: false,
    workerGotAfterClose: []
  },
  closeDuringWork: {
    ran: true,
    iframeScriptRan: true,
    iframeEventsAfterClose: [],
    pagehideWithinLimit: true,
    workerGotAfterClose: []
  },
  safePattern: {
    ran: true,
    iframeScriptRan: true,
    iframeEventsAfterClose: [],
    pagehideWithinLimit: true,
    workerGotAfterClose: [],
    jobs: 5,
    received: 5,
    timedOut: false,
    visible: false
  },
  safePatternVisible: {
    ran: true,
    iframeScriptRan: true,
    iframeEventsAfterClose: [],
    pagehideWithinLimit: true,
    workerGotAfterClose: [],
    jobs: 5,
    received: 5,
    timedOut: false,
    visible: true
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

var COMMANDS = {
  'close-after-showui': closeAfterShowUI,
  'close-during-work': closeDuringWork,
  'safe-pattern': safePattern,
  'safe-pattern-visible': safePatternVisible,
  report: report
};
if (COMMANDS[figma.command]) {
  COMMANDS[figma.command]();
} else {
  figma.notify('Run one of the probe\'s menu commands.');
  figma.closePlugin();
}
