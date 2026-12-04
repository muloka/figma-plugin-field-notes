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

IMPORT_SCANNER_RE = re.compile(
    r"^(.*)\bimport\s*(\(|//|/\*|<!--|-->)",
    re.MULTILINE,
)

SELF_CHECK_START_RE = re.compile(r"^// Self-check block:.*$", re.MULTILINE)
SELF_CHECK_END_RE = re.compile(r"^// End self-check block\s*$", re.MULTILINE)
NUMBERED_CHECK_RE = re.compile(r"^//\s*\d+\.\s+\S")
LIVE_PROBED_RE = re.compile(r"^- \*\*Live-probed:\*\* \d{4}-\d{2}-\d{2}\b")
LIVE_PROBED_PREFIX_RE = re.compile(r"^- \*\*Live-probed:?\*\*:?")
FIELD_OBSERVED_RE = re.compile(r"^- \*\*Field-observed:\*\* \d{4}-\d{2}(-\d{2})?\b")
FIELD_OBSERVED_PREFIX_RE = re.compile(r"^- \*\*Field-observed:?\*\*:?")
PENDING_PROBE_RE = re.compile(r"^- \*\*Pending live probe:?\*\*:?")
VERIFIED_LEGACY_RE = re.compile(r"^- \*\*Verified:?\*\*:?")
PROBE_BULLET_RE = re.compile(r"^- \*\*Probe:\*\*")
PROBE_FILE_ANCHOR_RE = re.compile(r"\(\.\./probes/([^)#\s]+\.(?:js|html))#L(\d+)\)")
PROBE_ANY_LINK_RE = re.compile(r"\(\.\./probes/[^)\s]+\)")
ANY_PROBE_ANCHOR_RE = re.compile(r"\(\.\./probes/([^)#\s]+)#L(\d+)\)")
TABLE_SEP_RE = re.compile(r"^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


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


def _check_results(root: Path, expected_stems: list[str]) -> list[str]:
    errors: list[str] = []
    results_dir = root / "probes" / "results"
    if not results_dir.exists():
        return errors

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

        version = data.get("figmaDesktopVersion")
        if not isinstance(version, str) or not version.strip():
            errors.append(f"{rel}: missing or invalid figmaDesktopVersion")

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

    return errors


def check_probes(root: Path, skip_node: bool = False) -> list[str]:
    """Validate probe scripts, inline UI scripts, self-check parity, and committed results."""
    errors: list[str] = []
    probes_dir = root / "probes"
    if not probes_dir.is_dir():
        return ["probes/: directory not found"]

    top_level_js = sorted(
        p for p in probes_dir.glob("*.js") if p.name != "probe.js"
    )
    ui_code = probes_dir / "ui-iframe" / "code.js"
    ui_html = probes_dir / "ui-iframe" / "ui.html"

    js_targets: list[Path] = list(top_level_js)
    if ui_code.is_file():
        js_targets.append(ui_code)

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

    if ui_html.is_file():
        rel = ui_html.relative_to(root).as_posix()
        html_text = ui_html.read_text(encoding="utf-8")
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

    expected_stems = [p.stem for p in top_level_js]
    if (probes_dir / "ui-iframe").is_dir():
        expected_stems.append("ui-iframe")
    errors.extend(_check_results(root, expected_stems))

    return errors


def _validate_note_file(
    root: Path,
    note_path: Path,
    allow_pending: bool,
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
        if FIELD_OBSERVED_PREFIX_RE.match(stripped) and not FIELD_OBSERVED_RE.match(line):
            errors.append(
                f"{loc}: Field-observed bullet must start with '- **Field-observed:** YYYY-MM'"
            )

    # 2. Require a Source column on every markdown table outside fences
    for i in range(len(non_fence_lines) - 1):
        line_no, header_line = non_fence_lines[i]
        next_no, sep_line = non_fence_lines[i + 1]
        if next_no == line_no + 1 and "|" in header_line and TABLE_SEP_RE.match(sep_line):
            cells = [c.strip() for c in header_line.strip().strip("|").split("|")]
            if "Source" not in cells:
                errors.append(
                    f"{rel}:{line_no}: markdown table is missing a 'Source' column"
                )

    # 3. Validate every (../probes/<relpath>#L<num>) link outside fences
    probe_cache: dict[Path, list[str]] = {}
    for line_no, line in non_fence_lines:
        for m in ANY_PROBE_ANCHOR_RE.finditer(line):
            probe_rel = m.group(1)
            target_line = int(m.group(2))
            target_path = root / "probes" / probe_rel
            if not target_path.is_file():
                errors.append(
                    f"{rel}:{line_no}: broken probe link '../probes/{probe_rel}#L{target_line}' (file not found)"
                )
                continue
            if target_path not in probe_cache:
                probe_cache[target_path] = target_path.read_text(
                    encoding="utf-8"
                ).splitlines()
            target_lines = probe_cache[target_path]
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

    # 4. Validate provenance on every ### entry outside fences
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
        has_live = any(LIVE_PROBED_RE.match(ln) for _, ln in body)
        has_field = any(FIELD_OBSERVED_RE.match(ln) for _, ln in body)
        has_pending = any(PENDING_PROBE_RE.match(ln.lstrip()) for _, ln in body)
        has_malformed_prov = any(
            (LIVE_PROBED_PREFIX_RE.match(ln.lstrip()) and not LIVE_PROBED_RE.match(ln))
            or (FIELD_OBSERVED_PREFIX_RE.match(ln.lstrip()) and not FIELD_OBSERVED_RE.match(ln))
            for _, ln in body
        )

        if has_live:
            probe_bullets = [ln for _, ln in body if PROBE_BULLET_RE.match(ln)]
            if not probe_bullets:
                errors.append(
                    f"{rel}:{heading_line} ({heading_text}): Live-probed entry is missing a '- **Probe:**' link"
                )
            else:
                all_links = [
                    m.group(0)
                    for pb in probe_bullets
                    for m in PROBE_ANY_LINK_RE.finditer(pb)
                ]
                if not all_links or not all(
                    PROBE_FILE_ANCHOR_RE.fullmatch(lk) for lk in all_links
                ):
                    errors.append(
                        f"{rel}:{heading_line} ({heading_text}): Live-probed '- **Probe:**' bullet must link only to probe files with #L<num> anchors"
                    )

        if not (has_live or has_field or has_pending or has_malformed_prov):
            errors.append(
                f"{rel}:{heading_line} ({heading_text}): missing valid provenance bullet (Live-probed or Field-observed)"
            )

    return errors


def check_repo(
    root: Path,
    skip_node: bool = False,
    allow_pending: bool = False,
) -> list[str]:
    """Run all repository integrity checks and return a list of error strings."""
    errors: list[str] = []
    errors.extend(check_probes(root, skip_node=skip_node))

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
            errors.extend(_validate_note_file(root, note_path, allow_pending=allow_pending))

    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate figma-plugin-field-notes probes, notes, anchors, and metadata."
    )
    parser.add_argument(
        "--skip-node",
        action="store_true",
        help="Skip node vm.Script syntax validation (for node-less sandboxes).",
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
        errors = check_probes(args.root, skip_node=args.skip_node)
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
