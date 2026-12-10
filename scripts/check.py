#!/usr/bin/env python3
"""Zero-dependency integrity checker for figma-plugin-field-notes."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.lint_rules import import_scanner_re, validate_rules_file  # noqa: E402

# Figma's raw-text import loader regex; the single copy lives in rules/lint-rules.json
IMPORT_SCANNER_RE = import_scanner_re()

SELF_CHECK_START_RE = re.compile(r"^// Self-check block:.*$", re.MULTILINE)
SELF_CHECK_END_RE = re.compile(r"^// End self-check block\s*$", re.MULTILINE)
PROBE_DECL_RE = re.compile(r"^var\s+(?:PROBE|EXPECTED)\s*=", re.MULTILINE)
NUMBERED_CHECK_RE = re.compile(r"^//\s*\d+\.\s+\S")
CHECK_ASSIGN_RE = re.compile(
    r"\b(?:results\.)?checks(?:\.([A-Za-z0-9_]+)|\[['\"]([A-Za-z0-9_]+)['\"]\])\s*=(?!=)"
)
PLAN_TIER_NO_EXPECTATION: set[tuple[str, str]] = {
    ("variables-and-tokens", "modeLimit"),
    ("variables-and-tokens", "extendedCollectionModeId"),
}
LIVE_PROBED_RE = re.compile(r"^- \*\*Live-probed:\*\* \d{4}-\d{2}-\d{2}\b")
LIVE_PROBED_STAMP_RE = re.compile(
    r"^- \*\*Live-probed:\*\* (\d{4}-\d{2}-\d{2})\s*·\s*Figma Desktop ([^\s(·]+)"
)
LIVE_PROBED_PREFIX_RE = re.compile(r"^- \*\*Live-probed:?\*\*:?")
FIELD_OBSERVED_RE = re.compile(r"^- \*\*Field-observed:\*\* \d{4}-\d{2}(-\d{2})?\b")
FIELD_OBSERVED_PREFIX_RE = re.compile(r"^- \*\*Field-observed:?\*\*:?")
PENDING_PROBE_RE = re.compile(r"^- \*\*Pending live probe:?\*\*:?")
VERIFIED_LEGACY_RE = re.compile(r"^- \*\*Verified:?\*\*:?")
PROBE_BULLET_RE = re.compile(r"^- \*\*Probe:\*\*")
# '- **APIs:** `figma.a.b`, `Type.member`, `Type`' or '- **APIs:** none' (format in README.md)
APIS_PREFIX_RE = re.compile(r"^\s*- \*\*APIs:?\*\*:?")
APIS_BULLET_RE = re.compile(r"^- \*\*APIs:\*\* (\S.*)$")
API_ITEM_RE = re.compile(r"^`([^`]+)`$")
API_NAME_RE = re.compile(
    r"^(?:figma(?:\.[A-Za-z_$][A-Za-z0-9_$]*)+"
    r"|[A-Z][A-Za-z0-9_]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)?)$"
)
PROBE_FILE_ANCHOR_RE = re.compile(r"\(\.\./probes/([^)#\s]+\.(?:js|html))#L(\d+)\)")
PROBE_ANY_LINK_RE = re.compile(r"\(\.\./probes/[^)\s]+\)")
PROBE_BOUND_LINK_RE = re.compile(
    r"\[[^\]]+\]\(\.\./probes/([^)#\s]+\.(?:js|html))#L(\d+)\)\s*\(([^)]+)\)"
)
ANY_PROBE_ANCHOR_RE = re.compile(r"\(\.\./probes/([^)#\s]+)#L(\d+)\)")
BACKTICK_IDENT_RE = re.compile(r"`([A-Za-z0-9_]+)`")
SOURCE_PROBE_SEG_RE = re.compile(r"^([A-Za-z0-9_./-]+\.(?:js|html))\s+(.+)$")
TABLE_SEP_RE = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Figma Desktop version as shown in the About dialog, e.g. 126.12.8 (digits and dots only).
VERSION_RE = re.compile(r"^\d+(?:\.\d+)+$")

_NODE_REPLAY_SCRIPT = r"""
const fs = require('fs');
const vm = require('vm');

const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
const ctx = vm.createContext({
  console: { log() {}, warn() {}, error() {} },
  figma: {
    editorType: payload.meta && typeof payload.meta.editorType === 'string' ? payload.meta.editorType : undefined,
  },
  JSON,
  Object,
  Array,
  String,
  Number,
  Boolean,
  RegExp,
  Math,
  Date,
  Error,
});

vm.runInContext(payload.code, ctx, { filename: payload.label });

if (typeof ctx.EXPECTED === 'undefined') {
  process.stdout.write(JSON.stringify({ skipped: 'no-expected' }));
  process.exit(0);
}
if (typeof ctx.selfCheck !== 'function') {
  process.stdout.write(JSON.stringify({ error: 'EXPECTED is defined but selfCheck function is missing' }));
  process.exit(0);
}

const rawChecks = {};
const inputChecks = payload.checks || {};
for (const key of Object.keys(inputChecks)) {
  const entry = inputChecks[key];
  if (
    entry &&
    typeof entry === 'object' &&
    !Array.isArray(entry) &&
    Object.prototype.hasOwnProperty.call(entry, 'actual') &&
    Object.prototype.hasOwnProperty.call(entry, 'drift')
  ) {
    const wasMissing =
      entry.actual === null &&
      Array.isArray(entry.mismatches) &&
      entry.mismatches.some(
        (m) => m && m.expected === 'present' && m.actual === 'missing'
      );
    if (!wasMissing) {
      rawChecks[key] = entry.actual;
    }
  } else {
    rawChecks[key] = entry;
  }
}

const replayResults = { meta: {}, checks: rawChecks };
ctx.selfCheck(replayResults, ctx.EXPECTED);
process.stdout.write(
  JSON.stringify({
    summary: replayResults.summary,
    checks: replayResults.checks,
    expectedKeys: Object.keys(ctx.EXPECTED),
  })
);
"""


class _InlineScriptParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.scripts: list[str] = []
        self._capturing = False
        self._chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "script":
            attr_names = {k.lower() for k, _ in attrs}
            if "src" not in attr_names:
                self._capturing = True
                self._chunks = []

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._capturing:
            self.scripts.append("".join(self._chunks))
            self._capturing = False
            self._chunks = []

    def handle_data(self, data: str) -> None:
        if self._capturing:
            self._chunks.append(data)


def extract_html_scripts(html_text: str) -> list[str]:
    """Return contents of all inline (non-src) <script> tags in html_text."""
    parser = _InlineScriptParser()
    parser.feed(html_text)
    parser.close()
    return parser.scripts


def probe_stem_for_rel(probe_rel: str) -> str:
    """Map a relative path under probes/ (e.g. 'ui-iframe/ui.html') to its results stem."""
    if "/" in probe_rel:
        return probe_rel.split("/", 1)[0]
    return Path(probe_rel).stem


def per_editor_editor_types(pdir: Path) -> list[str] | None:
    """Return the manifest editorType list of a per-editor probe dir, or None if pdir isn't one.

    A per-editor probe is a dev-plugin dir whose code.js defines EXPECTED_BY_EDITOR; it is run
    once per editor and saves one results file per editor, named '<dir>-<editorType>.json'.
    The required editors come from its manifest.json (an empty list means the manifest is
    missing or lists no editors), never from whichever results files happen to exist.
    """
    code_path = pdir / "code.js"
    if not code_path.is_file() or "EXPECTED_BY_EDITOR" not in code_path.read_text(encoding="utf-8"):
        return None
    try:
        manifest = json.loads((pdir / "manifest.json").read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return []
    editor_types = manifest.get("editorType") if isinstance(manifest, dict) else None
    if not isinstance(editor_types, list):
        return []
    return [e for e in editor_types if isinstance(e, str) and e]


def per_editor_stems(root: Path) -> dict[str, tuple[str, str]]:
    """Map every required per-editor results stem to (probe dir name, editorType)."""
    stems: dict[str, tuple[str, str]] = {}
    probes_dir = root / "probes"
    if not probes_dir.is_dir():
        return stems
    for pdir in sorted(probes_dir.iterdir()):
        if not pdir.is_dir() or pdir.name == "results":
            continue
        for editor in per_editor_editor_types(pdir) or []:
            stems[f"{pdir.name}-{editor}"] = (pdir.name, editor)
    return stems


def editor_type_problem(
    stem: str, meta: Any, per_editor: dict[str, tuple[str, str]]
) -> str | None:
    """Say why output.meta.editorType doesn't fit the probe behind `stem`, or return None.

    A per-editor stem must carry its own editor. Any other probe is a Design-editor probe, so a
    run that reports a different editor (e.g. the runner opened in a FigJam file) is rejected;
    probes that don't report an editor at all are left alone.
    """
    meta_editor = meta.get("editorType") if isinstance(meta, dict) else None
    variant = per_editor.get(stem)
    if variant is not None:
        if meta_editor != variant[1]:
            return f"output.meta.editorType ({meta_editor!r}) does not match the file's editor {variant[1]!r}"
        return None
    if isinstance(meta_editor, str) and meta_editor != "figma":
        return (
            f"output.meta.editorType is {meta_editor!r}, but {stem} is a Design-editor probe "
            "(run it in a Design file)"
        )
    return None


def probe_js_for_stem(root: Path, stem: str) -> Path | None:
    """Locate the probe JS file containing EXPECTED and selfCheck for a results stem."""
    top = root / "probes" / f"{stem}.js"
    if top.is_file():
        return top
    nested = root / "probes" / stem / "code.js"
    if nested.is_file():
        return nested
    variant = per_editor_stems(root).get(stem)
    if variant is not None:
        return root / "probes" / variant[0] / "code.js"
    return None


def result_stems_for_probe_rel(root: Path, probe_rel: str) -> list[str]:
    """Return the results stem(s) a probe path's checks are recorded under.

    A per-editor probe maps to one stem per editor listed in its manifest; any other probe maps
    to a single stem.
    """
    stem = probe_stem_for_rel(probe_rel)
    if "/" in probe_rel:
        editors = per_editor_editor_types(root / "probes" / stem)
        if editors:
            return [f"{stem}-{e}" for e in editors]
    return [stem]


def extract_probe_section_checks(lines: list[str], anchor_line: int) -> set[str]:
    """Return check keys assigned between anchor_line and the next numbered section."""
    keys: set[str] = set()
    for idx in range(anchor_line, len(lines)):
        line = lines[idx]
        stripped = line.strip()
        if (
            NUMBERED_CHECK_RE.match(stripped)
            or SELF_CHECK_START_RE.match(line)
            or PROBE_DECL_RE.match(line)
            or stripped.lower().startswith("</script>")
        ):
            break
        code_part = line.split("//", 1)[0]
        for m in CHECK_ASSIGN_RE.finditer(code_part):
            key = m.group(1) or m.group(2)
            if key:
                keys.add(key)
    return keys


def extract_all_probe_checks(text: str) -> set[str]:
    """Return all check keys assigned anywhere in a probe file."""
    keys: set[str] = set()
    for line in text.splitlines():
        code_part = line.split("//", 1)[0]
        for m in CHECK_ASSIGN_RE.finditer(code_part):
            key = m.group(1) or m.group(2)
            if key:
                keys.add(key)
    return keys


def parse_probe_bullet_bindings(bullet_line: str) -> list[tuple[str, int, list[str]]]:
    """Parse '[...](../probes/<rel>#L<line>) (`k1`, `k2`)' bindings from a Probe bullet."""
    bindings: list[tuple[str, int, list[str]]] = []
    for m in PROBE_BOUND_LINK_RE.finditer(bullet_line):
        probe_rel = m.group(1)
        anchor_line = int(m.group(2))
        keys_blob = m.group(3).strip()
        # Require the parenthesized list to consist solely of comma-separated `ident` items.
        parts = [p.strip() for p in keys_blob.split(",")]
        keys: list[str] = []
        valid = bool(parts)
        for part in parts:
            km = BACKTICK_IDENT_RE.fullmatch(part)
            if not km:
                valid = False
                break
            keys.append(km.group(1))
        if valid and keys:
            bindings.append((probe_rel, anchor_line, keys))
    return bindings


def _extract_replay_snippet(text: str) -> str | None:
    end_m = SELF_CHECK_END_RE.search(text)
    if not end_m:
        return None
    starts: list[int] = []
    for m in (
        re.search(r"^var\s+EDITOR_TYPE\s*=", text, re.MULTILINE),
        PROBE_DECL_RE.search(text),
        SELF_CHECK_START_RE.search(text),
    ):
        if m and m.start() < end_m.start():
            starts.append(m.start())
    if not starts:
        return None
    return text[min(starts) : end_m.end()]


def replay_probe_results(
    probe_js_path: Path,
    results_data: dict[str, Any],
    node_bin: str | None = None,
) -> dict[str, Any]:
    """Replay a probe's EXPECTED + selfCheck against committed output.checks via Node."""
    if node_bin is None:
        node_bin = shutil.which("node")
    if not node_bin:
        return {"error": "node not found on PATH"}

    text = probe_js_path.read_text(encoding="utf-8")
    snippet = _extract_replay_snippet(text)
    if snippet is None:
        return {"skipped": "no-self-check-block"}

    output = results_data.get("output")
    checks = output.get("checks") if isinstance(output, dict) else None
    if not isinstance(checks, dict):
        return {"skipped": "no-checks"}

    proc = subprocess.run(
        [node_bin, "-e", _NODE_REPLAY_SCRIPT],
        input=json.dumps(
            {
                "code": snippet,
                "label": probe_js_path.name,
                "meta": output.get("meta") if isinstance(output, dict) else {},
                "checks": checks,
            }
        ),
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip().splitlines()
        msg = detail[0] if detail else f"exit code {proc.returncode}"
        return {"error": f"node replay failed: {msg}"}
    try:
        return json.loads(proc.stdout)
    except Exception as exc:  # noqa: BLE001
        return {"error": f"invalid node replay JSON: {exc}"}


def _validate_js_with_node(node_bin: str, code: str, label: str) -> str | None:
    cmd = [
        node_bin,
        "-e",
        (
            "const vm=require('vm'),fs=require('fs');"
            "new vm.Script(fs.readFileSync(0,'utf8'),{filename:process.argv[1]});"
        ),
        label,
    ]
    proc = subprocess.run(
        cmd,
        input=code,
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip().splitlines()
        msg = detail[0] if detail else f"exit code {proc.returncode}"
        return f"{label}: node vm.Script failed: {msg}"
    return None


def _extract_self_check_block(text: str) -> str | None:
    start_m = SELF_CHECK_START_RE.search(text)
    end_m = SELF_CHECK_END_RE.search(text)
    if not start_m or not end_m or end_m.start() <= start_m.start():
        return None
    return text[start_m.start() : end_m.end()].strip()


def _load_results_map(root: Path) -> dict[str, dict[str, Any]]:
    results_dir = root / "probes" / "results"
    loaded: dict[str, dict[str, Any]] = {}
    if not results_dir.is_dir():
        return loaded
    for res_path in sorted(results_dir.glob("*.json")):
        try:
            data = json.loads(res_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            continue
        if isinstance(data, dict):
            loaded[res_path.stem] = data
    return loaded


def _format_drift_detail(replay: dict[str, Any], check_names: list[str]) -> str:
    checks = replay.get("checks") or {}
    parts: list[str] = []
    for name in check_names:
        entry = checks.get(name) or {}
        mismatches = entry.get("mismatches") or []
        if mismatches and isinstance(mismatches[0], dict):
            m0 = mismatches[0]
            parts.append(
                f"{name} ({m0.get('path')}: expected {m0.get('expected')!r}, got {m0.get('actual')!r})"
            )
        else:
            parts.append(name)
    return ", ".join(parts)


def _check_results(
    root: Path,
    expected_stems: list[str],
    node_bin: str | None = None,
    allow_pending: bool = False,
    per_editor: dict[str, tuple[str, str]] | None = None,
) -> list[str]:
    errors: list[str] = []
    results_dir = root / "probes" / "results"
    if not results_dir.exists():
        return errors

    if not allow_pending:
        for stem in expected_stems:
            expected_file = results_dir / f"{stem}.json"
            if not expected_file.is_file():
                errors.append(f"probes/results/{stem}.json: missing committed probe results file")

    for res_path in sorted(results_dir.glob("*.json")):
        rel = res_path.relative_to(root).as_posix()
        try:
            data = json.loads(res_path.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{rel}: invalid JSON ({exc})")
            continue

        if not isinstance(data, dict):
            errors.append(f"{rel}: top-level JSON must be an object")
            continue

        if res_path.stem not in expected_stems:
            errors.append(
                f"{rel}: no probe produces this results file (expected probes/{res_path.stem}.js, "
                f"probes/{res_path.stem}/code.js, or a per-editor stem '<dir>-<editorType>' listed "
                "in a per-editor probe's manifest.json)"
            )

        version = data.get("figmaDesktopVersion")
        if not isinstance(version, str) or not VERSION_RE.match(version):
            errors.append(
                f"{rel}: figmaDesktopVersion must be digits and dots like '126.12.8' (got {version!r})"
            )

        run_date = data.get("runDate")
        if not isinstance(run_date, str) or not DATE_RE.match(run_date):
            errors.append(f"{rel}: runDate must match YYYY-MM-DD")

        host = data.get("host")
        if not isinstance(host, str) or not host.strip():
            errors.append(f"{rel}: missing or invalid host")

        output = data.get("output")
        if not isinstance(output, dict):
            errors.append(f"{rel}: missing or invalid output object")
            continue

        meta = output.get("meta")
        probe_name = meta.get("probe") if isinstance(meta, dict) else None
        if probe_name != res_path.stem:
            errors.append(
                f"{rel}: output.meta.probe ({probe_name!r}) does not match file stem {res_path.stem!r}"
            )

        editor_problem = editor_type_problem(res_path.stem, meta, per_editor or {})
        if editor_problem:
            errors.append(f"{rel}: {editor_problem}")

        if output.get("scratchCleanupOk") is not True:
            errors.append(f"{rel}: output.scratchCleanupOk must be true")

        if isinstance(meta, dict) and meta.get("timedOut"):
            errors.append(f"{rel}: output.meta.timedOut is true")

        if isinstance(meta, dict) and meta.get("closedEarly"):
            errors.append(f"{rel}: output.meta.closedEarly is true")

        if "fatalError" in output and output["fatalError"] is not None:
            errors.append(f"{rel}: output contains fatalError ({output.get('fatalError')!r})")

        if "selfCheckError" in output and output["selfCheckError"] is not None:
            errors.append(
                f"{rel}: output contains selfCheckError ({output.get('selfCheckError')!r})"
            )

        checks = output.get("checks")
        if not isinstance(checks, dict) or not checks:
            errors.append(f"{rel}: output.checks must be a non-empty object")
        if isinstance(checks, dict):
            rp = checks.get("receivedPayloads")
            if isinstance(rp, dict):
                rp_actual = rp.get("actual") if isinstance(rp.get("actual"), dict) else rp
                missing = rp_actual.get("missingPayloads")
                if isinstance(missing, list) and len(missing) > 0:
                    errors.append(
                        f"{rel}: output.checks.receivedPayloads.missingPayloads is non-empty ({missing!r})"
                    )
            for check_name, check_val in checks.items():
                if not isinstance(check_val, dict):
                    continue
                mismatches = check_val.get("mismatches")
                if isinstance(mismatches, list) and any(
                    isinstance(m, dict)
                    and m.get("expected") == "present"
                    and m.get("actual") == "missing"
                    for m in mismatches
                ):
                    errors.append(
                        f"{rel}: output.checks.{check_name} never ran (marked missing by selfCheck)"
                    )

        if node_bin:
            probe_js = probe_js_for_stem(root, res_path.stem)
            if probe_js is not None:
                replay = replay_probe_results(probe_js, data, node_bin=node_bin)
                if "error" in replay:
                    errors.append(f"{rel}: {replay['error']}")
                elif "skipped" in replay:
                    errors.append(
                        f"{rel}: replay against EXPECTED was skipped ({replay['skipped']}); "
                        f"{probe_js.relative_to(root).as_posix()} must define EXPECTED and the self-check block"
                    )
                elif "summary" in replay:
                    summary = replay["summary"]
                    b_drift = summary.get("behaviorDrift") or []
                    m_drift = summary.get("messageDrift") or []
                    no_exp = summary.get("noExpectation") or []
                    if b_drift:
                        detail = _format_drift_detail(replay, b_drift)
                        errors.append(
                            f"{rel}: replay against EXPECTED reported behaviorDrift: {detail}"
                        )
                    if m_drift:
                        detail = _format_drift_detail(replay, m_drift)
                        errors.append(
                            f"{rel}: replay against EXPECTED reported messageDrift: {detail}"
                        )
                    unallowed_no_exp = [
                        k for k in no_exp if (res_path.stem, k) not in PLAN_TIER_NO_EXPECTATION
                    ]
                    if unallowed_no_exp:
                        errors.append(
                            f"{rel}: checks missing from EXPECTED (not in PLAN_TIER_NO_EXPECTATION): {unallowed_no_exp}"
                        )

    return errors


def _is_negative_import_fixture(pdir: Path, text: str) -> bool:
    if pdir.name != "loader-regex":
        return False
    first_lines = "\n".join(text.splitlines()[:3])
    return "NEGATIVE-FIXTURE: import-loader-regex" in first_lines


def check_probes(
    root: Path,
    skip_node: bool = False,
    allow_pending: bool = False,
) -> list[str]:
    """Validate probe scripts, inline UI scripts, self-check parity, and committed results."""
    errors: list[str] = []
    probes_dir = root / "probes"
    if not probes_dir.is_dir():
        return ["probes/: directory not found"]

    top_level_js = sorted(
        p for p in probes_dir.glob("*.js") if p.name != "probe.js"
    )
    plugin_dirs = sorted(
        d
        for d in probes_dir.iterdir()
        if d.is_dir() and d.name != "results" and (d / "code.js").is_file()
    )

    per_editor = per_editor_stems(root)
    js_targets: list[Path] = list(top_level_js)
    html_targets: list[Path] = []
    negative_fixtures: list[Path] = []
    expected_stems: list[str] = [p.stem for p in top_level_js]

    for pdir in plugin_dirs:
        code_path = pdir / "code.js"
        code_text = code_path.read_text(encoding="utf-8")
        if _is_negative_import_fixture(pdir, code_text):
            negative_fixtures.append(code_path)
            continue
        js_targets.append(code_path)
        editor_types = per_editor_editor_types(pdir)
        if editor_types is None:
            expected_stems.append(pdir.name)
        elif not editor_types:
            errors.append(
                f"{pdir.relative_to(root).as_posix()}/manifest.json: a per-editor probe (code.js defines "
                "EXPECTED_BY_EDITOR) needs a manifest.json listing its editors in \"editorType\""
            )
        else:
            # One results file per editor the manifest lists, e.g. multi-editor-figjam.json
            expected_stems.extend(f"{pdir.name}-{e}" for e in editor_types)
        ui_path = pdir / "ui.html"
        if ui_path.is_file():
            html_targets.append(ui_path)

    node_bin: str | None = None
    if not skip_node:
        node_bin = shutil.which("node")
        if not node_bin:
            errors.append(
                "node not found on PATH: install Node.js or pass --skip-node for node-less sandboxes"
            )

    for js_path in top_level_js:
        rel = js_path.relative_to(root).as_posix()
        text = js_path.read_text(encoding="utf-8")
        if "figma.showUI(" in text:
            errors.append(f"{rel}: top-level probe must stay UI-less (found figma.showUI())")

    for neg_path in negative_fixtures:
        rel = neg_path.relative_to(root).as_posix()
        text = neg_path.read_text(encoding="utf-8")
        if not IMPORT_SCANNER_RE.search(text):
            errors.append(
                f"{rel}: negative import-loader-regex fixture must match IMPORT_SCANNER_RE"
            )
        if node_bin:
            node_err = _validate_js_with_node(node_bin, text, rel)
            if node_err:
                errors.append(node_err)

    first_block_file: str | None = None
    first_block_text: str | None = None

    for js_path in js_targets:
        rel = js_path.relative_to(root).as_posix()
        text = js_path.read_text(encoding="utf-8")

        m = IMPORT_SCANNER_RE.search(text)
        if m:
            line_no = text[: m.start()].count("\n") + 1
            errors.append(
                f"{rel}:{line_no}: matches Figma raw-text import loader regex"
            )

        if node_bin:
            node_err = _validate_js_with_node(node_bin, text, rel)
            if node_err:
                errors.append(node_err)

        block = _extract_self_check_block(text)
        if block is None:
            errors.append(f"{rel}: missing self-check block")
        elif first_block_text is None:
            first_block_file = rel
            first_block_text = block
        elif block != first_block_text:
            errors.append(f"{rel}: self-check block differs from {first_block_file}")

    for html_path in html_targets:
        rel = html_path.relative_to(root).as_posix()
        html_text = html_path.read_text(encoding="utf-8")
        for idx, script in enumerate(extract_html_scripts(html_text), start=1):
            label = f"{rel} <script #{idx}>"
            m = IMPORT_SCANNER_RE.search(script)
            if m:
                line_no = script[: m.start()].count("\n") + 1
                errors.append(
                    f"{label}:{line_no}: matches Figma raw-text import loader regex"
                )
            if node_bin:
                node_err = _validate_js_with_node(node_bin, script, label)
                if node_err:
                    errors.append(node_err)

    errors.extend(
        _check_results(
            root,
            expected_stems,
            node_bin=node_bin,
            allow_pending=allow_pending,
            per_editor=per_editor,
        )
    )

    return errors


_TABLE_CELL_SPLIT_RE = re.compile(r"(?<!\\)\|")
NOTE_LINK_RE = re.compile(r"\]\((notes/[^)#\s]+)")


def _split_table_row(line: str) -> list[str]:
    """Split a GFM table row into stripped cells, keeping escaped '\\|' inside a cell."""
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|") and not body.endswith("\\|"):
        body = body[:-1]
    return [c.strip() for c in _TABLE_CELL_SPLIT_RE.split(body)]


def _validate_source_cell(
    root: Path,
    rel: str,
    line_no: int,
    source_cell: str,
    probe_checks_cache: dict[Path, set[str]],
    results_map: dict[str, dict[str, Any]],
) -> list[str]:
    errors: list[str] = []
    segments = [seg.strip() for seg in source_cell.split(";") if seg.strip()]
    for seg in segments:
        low = seg.lower()
        if low == "docs" or low.startswith("field-observed"):
            continue
        is_explicit_probe = low.startswith("probe:")
        body = seg[len("probe:") :].strip() if is_explicit_probe else seg
        m = SOURCE_PROBE_SEG_RE.match(body)
        if not m:
            errors.append(
                f"{rel}:{line_no}: malformed table Source reference {seg!r} (expected 'docs', 'field-observed ...', or 'probe: <file> <checkKeys>')"
            )
            continue
        probe_rel = m.group(1)
        keys_raw = re.sub(r"\([^)]*\)", "", m.group(2))
        target_path = root / "probes" / probe_rel
        if not target_path.is_file():
            errors.append(
                f"{rel}:{line_no}: table Source references missing probe file 'probes/{probe_rel}'"
            )
            continue
        if target_path not in probe_checks_cache:
            probe_checks_cache[target_path] = extract_all_probe_checks(
                target_path.read_text(encoding="utf-8")
            )
        assigned = probe_checks_cache[target_path]
        stems = result_stems_for_probe_rel(root, probe_rel)

        for raw_key in keys_raw.split(","):
            key = raw_key.strip().strip("`")
            if not key:
                continue
            if key not in assigned:
                errors.append(
                    f"{rel}:{line_no}: table Source cites check {key!r} which is not assigned in probes/{probe_rel}"
                )
            else:
                for stem in stems:
                    res_data = results_map.get(stem)
                    res_checks = (
                        res_data.get("output", {}).get("checks")
                        if isinstance(res_data, dict) and isinstance(res_data.get("output"), dict)
                        else None
                    )
                    if isinstance(res_checks, dict) and key not in res_checks:
                        errors.append(
                            f"{rel}:{line_no}: table Source cites check {key!r} missing from probes/results/{stem}.json"
                        )
    return errors


def _validate_note_file(
    root: Path,
    note_path: Path,
    allow_pending: bool,
    results_map: dict[str, dict[str, Any]],
) -> list[str]:
    errors: list[str] = []
    rel = note_path.relative_to(root).as_posix()
    raw_lines = note_path.read_text(encoding="utf-8").splitlines()

    non_fence_lines: list[tuple[int, str]] = []
    fence_char: str | None = None
    for idx, line in enumerate(raw_lines, start=1):
        stripped = line.lstrip()
        if fence_char is None:
            if stripped.startswith("```"):
                fence_char = "`"
                continue
            if stripped.startswith("~~~"):
                fence_char = "~"
                continue
            non_fence_lines.append((idx, line))
        else:
            if stripped.startswith(fence_char * 3):
                fence_char = None

    # 1. Reject legacy - **Verified:**, unallowed Pending live probe, and malformed provenance anywhere outside fences
    current_heading: str | None = None
    for line_no, line in non_fence_lines:
        if line.startswith("### "):
            current_heading = line[4:].strip()
        elif line.startswith("# ") or line.startswith("## "):
            current_heading = None

        stripped = line.lstrip()
        loc = f"{rel}:{line_no} ({current_heading})" if current_heading else f"{rel}:{line_no}"
        if VERIFIED_LEGACY_RE.match(stripped):
            errors.append(f"{loc}: legacy '- **Verified:**' bullet is not allowed")
        if PENDING_PROBE_RE.match(stripped) and not allow_pending:
            errors.append(
                f"{loc}: 'Pending live probe' bullet is not allowed without --allow-pending"
            )
        if LIVE_PROBED_PREFIX_RE.match(stripped) and not LIVE_PROBED_RE.match(line):
            errors.append(
                f"{loc}: Live-probed bullet must start with '- **Live-probed:** YYYY-MM-DD'"
            )
        if LIVE_PROBED_PREFIX_RE.match(stripped) and current_heading is None:
            errors.append(
                f"{loc}: Live-probed bullet must sit inside a '### ' entry, where its stamp is checked against probes/results/"
            )
        if FIELD_OBSERVED_PREFIX_RE.match(stripped) and not FIELD_OBSERVED_RE.match(line):
            errors.append(
                f"{loc}: Field-observed bullet must start with '- **Field-observed:** YYYY-MM'"
            )
        if APIS_PREFIX_RE.match(line) and current_heading is None:
            errors.append(f"{loc}: '- **APIs:**' bullet must sit inside a '### ' entry")

    probe_cache: dict[Path, list[str]] = {}
    probe_checks_cache: dict[Path, set[str]] = {}

    def get_probe_lines(target_path: Path) -> list[str]:
        if target_path not in probe_cache:
            probe_cache[target_path] = target_path.read_text(encoding="utf-8").splitlines()
        return probe_cache[target_path]

    # 2. Require a Source column on every markdown table outside fences and validate probe: cells
    i = 0
    while i < len(non_fence_lines) - 1:
        line_no, header_line = non_fence_lines[i]
        next_no, sep_line = non_fence_lines[i + 1]
        if next_no == line_no + 1 and "|" in header_line and TABLE_SEP_RE.match(sep_line):
            cells = _split_table_row(header_line)
            if "Source" not in cells:
                errors.append(
                    f"{rel}:{line_no}: markdown table is missing a 'Source' column"
                )
            else:
                src_idx = cells.index("Source")
                j = i + 2
                prev_no = next_no
                while j < len(non_fence_lines):
                    row_no, row_line = non_fence_lines[j]
                    if row_no != prev_no + 1 or "|" not in row_line:
                        break
                    row_cells = _split_table_row(row_line)
                    if src_idx >= len(row_cells) or not row_cells[src_idx]:
                        errors.append(
                            f"{rel}:{row_no}: table row has an empty or missing Source cell"
                        )
                    else:
                        errors.extend(
                            _validate_source_cell(
                                root,
                                rel,
                                row_no,
                                row_cells[src_idx],
                                probe_checks_cache,
                                results_map,
                            )
                        )
                    prev_no = row_no
                    j += 1
                i = j
                continue
        i += 1

    # 3. Validate every (../probes/<relpath>#L<num>) link outside fences
    for line_no, line in non_fence_lines:
        if PROBE_ANY_LINK_RE.search(line) and not PROBE_BULLET_RE.match(line):
            errors.append(
                f"{rel}:{line_no}: probe links belong on a single-line '- **Probe:**' bullet "
                "(a link on any other line, including a wrapped continuation, is never bound to results)"
            )
        for m in ANY_PROBE_ANCHOR_RE.finditer(line):
            probe_rel = m.group(1)
            target_line = int(m.group(2))
            target_path = root / "probes" / probe_rel
            if not target_path.is_file():
                errors.append(
                    f"{rel}:{line_no}: broken probe link '../probes/{probe_rel}#L{target_line}' (file not found)"
                )
                continue
            target_lines = get_probe_lines(target_path)
            if target_line < 1 or target_line > len(target_lines):
                errors.append(
                    f"{rel}:{line_no}: probe anchor '../probes/{probe_rel}#L{target_line}' is out of range (1..{len(target_lines)})"
                )
                continue
            actual = target_lines[target_line - 1].strip()
            if not NUMBERED_CHECK_RE.match(actual):
                errors.append(
                    f"{rel}:{line_no}: probe anchor '../probes/{probe_rel}#L{target_line}' does not point to a numbered '// <n>. ...' comment (found {actual!r})"
                )

    # 4. Validate provenance, check-key bindings, and version/date parity on every ### entry
    entries: list[tuple[int, str, list[tuple[int, str]]]] = []
    current_entry: tuple[int, str, list[tuple[int, str]]] | None = None

    for line_no, line in non_fence_lines:
        if line.startswith("### "):
            if current_entry is not None:
                entries.append(current_entry)
            current_entry = (line_no, line[4:].strip(), [])
        elif line.startswith("# ") or line.startswith("## "):
            if current_entry is not None:
                entries.append(current_entry)
                current_entry = None
        elif current_entry is not None:
            current_entry[2].append((line_no, line))

    if current_entry is not None:
        entries.append(current_entry)

    for heading_line, heading_text, body in entries:
        live_bullets = [(ln_no, ln) for ln_no, ln in body if LIVE_PROBED_RE.match(ln)]
        has_live = bool(live_bullets)
        has_field = any(FIELD_OBSERVED_RE.match(ln) for _, ln in body)
        has_pending = any(PENDING_PROBE_RE.match(ln.lstrip()) for _, ln in body)
        has_malformed_prov = any(
            (LIVE_PROBED_PREFIX_RE.match(ln.lstrip()) and not LIVE_PROBED_RE.match(ln))
            or (FIELD_OBSERVED_PREFIX_RE.match(ln.lstrip()) and not FIELD_OBSERVED_RE.match(ln))
            for _, ln in body
        )

        if has_live:
            probe_bullets = [(ln_no, ln) for ln_no, ln in body if PROBE_BULLET_RE.match(ln)]
            if not probe_bullets:
                errors.append(
                    f"{rel}:{heading_line} ({heading_text}): Live-probed entry is missing a '- **Probe:**' link"
                )
            else:
                all_links = [
                    m.group(0)
                    for _, pb in probe_bullets
                    for m in PROBE_ANY_LINK_RE.finditer(pb)
                ]
                if not all_links or not all(
                    PROBE_FILE_ANCHOR_RE.fullmatch(lk) for lk in all_links
                ):
                    errors.append(
                        f"{rel}:{heading_line} ({heading_text}): Live-probed '- **Probe:**' bullet must link only to probe files with #L<num> anchors"
                    )
                else:
                    all_bindings: list[tuple[int, str, int, list[str]]] = []
                    for pb_line, pb in probe_bullets:
                        links_in_pb = list(PROBE_FILE_ANCHOR_RE.finditer(pb))
                        bindings_in_pb = parse_probe_bullet_bindings(pb)
                        if len(bindings_in_pb) != len(links_in_pb):
                            errors.append(
                                f"{rel}:{pb_line} ({heading_text}): every '- **Probe:**' link must name its check key(s) in backticks, e.g. ([`...#L<n>`](...) (`checkKey`))"
                            )
                        for probe_rel, anchor_line, keys in bindings_in_pb:
                            all_bindings.append((pb_line, probe_rel, anchor_line, keys))

                    linked_stems: set[str] = set()
                    for pb_line, probe_rel, anchor_line, keys in all_bindings:
                        target_path = root / "probes" / probe_rel
                        stems = result_stems_for_probe_rel(root, probe_rel)
                        linked_stems.update(stems)
                        if not target_path.is_file():
                            continue
                        target_lines = get_probe_lines(target_path)
                        if not (1 <= anchor_line <= len(target_lines)):
                            continue
                        section_keys = extract_probe_section_checks(target_lines, anchor_line)
                        for key in keys:
                            if key not in section_keys:
                                errors.append(
                                    f"{rel}:{pb_line} ({heading_text}): anchor '../probes/{probe_rel}#L{anchor_line}' does not assign check {key!r} (section assigns {sorted(section_keys)})"
                                )
                            for stem in stems:
                                res_data = results_map.get(stem)
                                res_checks = (
                                    res_data.get("output", {}).get("checks")
                                    if isinstance(res_data, dict)
                                    and isinstance(res_data.get("output"), dict)
                                    else None
                                )
                                if isinstance(res_checks, dict) and key not in res_checks:
                                    errors.append(
                                        f"{rel}:{pb_line} ({heading_text}): check {key!r} is missing from probes/results/{stem}.json"
                                    )

                    # Cross-check Live-probed date and Figma Desktop version against committed results
                    for live_line_no, live_line in live_bullets:
                        sm = LIVE_PROBED_STAMP_RE.match(live_line)
                        if not sm:
                            if any(s in results_map for s in linked_stems):
                                errors.append(
                                    f"{rel}:{live_line_no} ({heading_text}): Live-probed bullet must include '· Figma Desktop <version>' to match probes/results/"
                                )
                            continue
                        stamp_date, stamp_version = sm.group(1), sm.group(2)
                        for stem in sorted(linked_stems):
                            res_data = results_map.get(stem)
                            if not isinstance(res_data, dict):
                                continue
                            res_date = res_data.get("runDate")
                            res_version = res_data.get("figmaDesktopVersion")
                            if isinstance(res_date, str) and stamp_date != res_date:
                                errors.append(
                                    f"{rel}:{live_line_no} ({heading_text}): Live-probed date {stamp_date!r} does not match probes/results/{stem}.json runDate {res_date!r}"
                                )
                            if isinstance(res_version, str) and stamp_version != res_version:
                                errors.append(
                                    f"{rel}:{live_line_no} ({heading_text}): Live-probed Figma Desktop version {stamp_version!r} does not match probes/results/{stem}.json figmaDesktopVersion {res_version!r}"
                                )

        if not (has_live or has_field or has_pending or has_malformed_prov):
            errors.append(
                f"{rel}:{heading_line} ({heading_text}): missing valid provenance bullet (Live-probed or Field-observed)"
            )

        errors.extend(_validate_apis_bullet(rel, heading_line, heading_text, body))

    return errors


def _apis_list_problem(rest: str) -> str | None:
    """Return why the text after '- **APIs:** ' is malformed, or None."""
    if rest == "none":
        return None
    names: list[str] = []
    for item in rest.split(", "):
        m = API_ITEM_RE.match(item)
        if not m:
            return f"{item!r} is not one backticked name (separate names with ', ', or write 'none')"
        if not API_NAME_RE.match(m.group(1)):
            return (
                f"{m.group(1)!r} is not a 'figma.a.b' chain, a 'Type.member' or a 'Type' name "
                "(as in @figma/plugin-typings, without parentheses)"
            )
        names.append(m.group(1))
    dupes = sorted({n for n in names if names.count(n) > 1})
    if dupes:
        return f"lists {dupes} more than once"
    return None


def _validate_apis_bullet(
    rel: str, heading_line: int, heading_text: str, body: list[tuple[int, str]]
) -> list[str]:
    """Every entry has exactly one well-formed '- **APIs:**' bullet among its header bullets."""
    where = f"{rel}:{heading_line} ({heading_text})"
    apis = [(i, ln_no, ln) for i, (ln_no, ln) in enumerate(body) if APIS_PREFIX_RE.match(ln)]
    if not apis:
        return [
            f"{where}: missing '- **APIs:**' bullet (the APIs the entry is about, or 'none'; see README.md)"
        ]
    if len(apis) > 1:
        return [f"{where}: has {len(apis)} '- **APIs:**' bullets; keep one"]
    idx, ln_no, line = apis[0]
    m = APIS_BULLET_RE.match(line)
    if not m:
        return [f"{rel}:{ln_no} ({heading_text}): APIs bullet must read '- **APIs:** `Name`, ...' or '- **APIs:** none'"]
    problem = _apis_list_problem(m.group(1).rstrip())
    if problem:
        return [f"{rel}:{ln_no} ({heading_text}): APIs bullet {problem}"]
    # The header bullets are the first run of '- ' lines under the heading. Provenance and
    # Probe bullets are looked for in the whole entry, so one after the APIs bullet is caught
    # even when a blank line separates them.
    start = 0
    while start < len(body) and not body[start][1].strip():
        start += 1
    end = start
    while end < len(body) and body[end][1].startswith("- "):
        end += 1
    provenance = [
        i
        for i, (_, ln) in enumerate(body)
        if LIVE_PROBED_PREFIX_RE.match(ln)
        or FIELD_OBSERVED_PREFIX_RE.match(ln)
        or PENDING_PROBE_RE.match(ln)
        or PROBE_BULLET_RE.match(ln)
    ]
    if not (start <= idx < end) or not provenance or max(provenance) > idx:
        return [
            f"{rel}:{ln_no} ({heading_text}): APIs bullet belongs in the bullets under the heading, "
            "after the provenance and '- **Probe:**' bullets"
        ]
    return []


def check_repo(
    root: Path,
    skip_node: bool = False,
    allow_pending: bool = False,
) -> list[str]:
    """Run all repository integrity checks and return a list of error strings."""
    errors: list[str] = []
    errors.extend(check_probes(root, skip_node=skip_node, allow_pending=allow_pending))

    # The shared lint rule file ships with the linter: validate it whenever the linter is present
    if (root / "scripts" / "lint_plugin.py").is_file() or (root / "rules" / "lint-rules.json").is_file():
        errors.extend(validate_rules_file(root, node_bin=None if skip_node else shutil.which("node")))

    skill_path = root / "SKILL.md"
    readme_path = root / "README.md"
    skill_text = ""
    readme_text = ""

    if not skill_path.is_file():
        errors.append("SKILL.md: file not found")
    else:
        skill_text = skill_path.read_text(encoding="utf-8")
        line_count = len(skill_text.splitlines())
        if line_count > 100:
            errors.append(f"SKILL.md: {line_count} lines exceeds the 100-line limit")

    if not readme_path.is_file():
        errors.append("README.md: file not found")
    else:
        readme_text = readme_path.read_text(encoding="utf-8")

    for doc_name, doc_text in (("SKILL.md", skill_text), ("README.md", readme_text)):
        for m in NOTE_LINK_RE.finditer(doc_text):
            if not (root / m.group(1)).is_file():
                errors.append(f"{doc_name}: link to {m.group(1)} points to a missing file")

    results_map = _load_results_map(root)

    notes_dir = root / "notes"
    if not notes_dir.is_dir():
        errors.append("notes/: directory not found")
    else:
        for note_path in sorted(notes_dir.glob("*.md")):
            note_ref = f"notes/{note_path.name}"
            if skill_path.is_file() and note_ref not in skill_text:
                errors.append(f"{note_ref}: not linked in SKILL.md")
            if readme_path.is_file() and note_ref not in readme_text:
                errors.append(f"{note_ref}: not linked in README.md")
            errors.extend(
                _validate_note_file(
                    root,
                    note_path,
                    allow_pending=allow_pending,
                    results_map=results_map,
                )
            )

    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate figma-plugin-field-notes probes, notes, anchors, and metadata."
    )
    parser.add_argument(
        "--skip-node",
        action="store_true",
        help="Skip node vm.Script and EXPECTED replay validation (for node-less sandboxes).",
    )
    parser.add_argument(
        "--allow-pending",
        action="store_true",
        help="Allow '- **Pending live probe:**' entries during local WIP.",
    )
    parser.add_argument(
        "--probes-only",
        action="store_true",
        help="Only run probe checks (skip notes, SKILL.md, and README.md).",
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Repository root directory.",
    )
    args = parser.parse_args(argv)

    if args.probes_only:
        errors = check_probes(
            args.root,
            skip_node=args.skip_node,
            allow_pending=args.allow_pending,
        )
    else:
        errors = check_repo(
            args.root,
            skip_node=args.skip_node,
            allow_pending=args.allow_pending,
        )

    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    print("OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
