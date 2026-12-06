#!/usr/bin/env python3
"""Zero-dependency static linter for Figma plugins based on figma-plugin-field-notes."""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import asdict, dataclass
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.lint_rules import CompiledRule, guard_regex_of, load_compiled_rules  # noqa: E402

SKIP_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    ".turbo",
    "dist",
    "build",
}
JS_EXTS = {".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx"}
HTML_EXTS = {".html", ".htm"}

# Every pattern, message, note link and guard lives in rules/lint-rules.json (shared with other linters).
RULES: list[CompiledRule] = load_compiled_rules()


@dataclass
class LintFinding:
    rule: str
    path: str
    line: int
    message: str
    note: str
    id: str = ""
    entry: str = ""


class _PositionedScriptParser(HTMLParser):
    """Extract inline <script> blocks together with their 1-based start line in the HTML."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.scripts: list[tuple[int, str]] = []
        self._capturing = False
        self._chunks: list[str] = []
        self._start_line = 1

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "script":
            attr_names = {k.lower() for k, _ in attrs}
            if "src" not in attr_names:
                self._capturing = True
                self._chunks = []
                start_text = self.get_starttag_text() or ""
                self._start_line = self.getpos()[0] + start_text.count("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._capturing:
            self.scripts.append((self._start_line, "".join(self._chunks)))
            self._capturing = False
            self._chunks = []

    def handle_data(self, data: str) -> None:
        if self._capturing:
            self._chunks.append(data)


def extract_html_scripts_with_lines(html_text: str) -> list[tuple[int, str]]:
    parser = _PositionedScriptParser()
    parser.feed(html_text)
    parser.close()
    return parser.scripts


_REGEX_PRECEDING_KEYWORDS = {
    "return",
    "case",
    "throw",
    "in",
    "of",
    "typeof",
    "void",
    "delete",
    "new",
    "else",
    "do",
    "yield",
    "await",
}
_REGEX_PRECEDING_CHARS = set("([{,;:?=!&|^~+-*%<>")


def _can_start_regex(prev_sig_char: str, prev_word: str) -> bool:
    if prev_sig_char == "":
        return True
    if prev_sig_char in _REGEX_PRECEDING_CHARS:
        return True
    if prev_word in _REGEX_PRECEDING_KEYWORDS:
        return True
    return False


def strip_js_comments(code: str, *, blank_strings: bool = False) -> str:
    """Replace JS/TS comments (and optionally string/regex contents) with spaces, preserving line numbers."""
    out: list[str] = []
    i = 0
    n = len(code)
    state = "code"
    quote = ""
    in_regex_class = False
    prev_sig_char = ""
    prev_word = ""
    cur_word: list[str] = []

    def flush_word() -> None:
        nonlocal prev_word
        if cur_word:
            prev_word = "".join(cur_word)
            cur_word.clear()

    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        if state == "code":
            if ch == "/" and nxt == "/":
                flush_word()
                state = "line_comment"
                out.append("  ")
                i += 2
                continue
            if ch == "/" and nxt == "*":
                flush_word()
                state = "block_comment"
                out.append("  ")
                i += 2
                continue
            if ch == "/" and nxt not in ("/", "*") and _can_start_regex(prev_sig_char, prev_word):
                flush_word()
                state = "regex"
                in_regex_class = False
                out.append("/")
                prev_sig_char = "/"
                prev_word = ""
                i += 1
                continue
            if ch in ("'", '"', "`"):
                flush_word()
                state = "string"
                quote = ch
                out.append(ch)
                prev_sig_char = ch
                prev_word = ""
                i += 1
                continue
            if ch.isalnum() or ch in ("_", "$"):
                cur_word.append(ch)
                prev_sig_char = ch
            else:
                if cur_word:
                    flush_word()
                if not ch.isspace():
                    prev_sig_char = ch
                    prev_word = ""
            out.append(ch)
            i += 1
        elif state == "line_comment":
            if ch == "\n":
                state = "code"
                out.append("\n")
            else:
                out.append(" ")
            i += 1
        elif state == "block_comment":
            if ch == "*" and nxt == "/":
                state = "code"
                out.append("  ")
                i += 2
            elif ch == "\n":
                out.append("\n")
                i += 1
            else:
                out.append(" ")
                i += 1
        elif state == "regex":
            if ch == "\\" and i + 1 < n:
                if blank_strings:
                    out.append("\n" if code[i + 1] == "\n" else "  ")
                else:
                    out.append(ch)
                    out.append(code[i + 1])
                i += 2
                continue
            if ch == "\n":
                state = "code"
                out.append("\n")
                i += 1
                continue
            if ch == "[" and not in_regex_class:
                in_regex_class = True
                out.append(" " if blank_strings else ch)
                i += 1
                continue
            if ch == "]" and in_regex_class:
                in_regex_class = False
                out.append(" " if blank_strings else ch)
                i += 1
                continue
            if ch == "/" and not in_regex_class:
                state = "code"
                prev_sig_char = "/"
                out.append("/")
                i += 1
                continue
            out.append(" " if blank_strings else ch)
            i += 1
        elif state == "string":
            if ch == "\\" and i + 1 < n:
                if blank_strings:
                    out.append("\n" if code[i + 1] == "\n" else "  ")
                else:
                    out.append(ch)
                    out.append(code[i + 1])
                i += 2
                continue
            if ch == quote:
                state = "code"
                prev_sig_char = quote
                out.append(ch)
            elif ch == "\n" and quote != "`":
                # A raw newline can't sit inside a '...' or "..." string, so whatever opened this
                # "string" (e.g. the apostrophe in JSX text like <p>Don't</p>) ends at the line.
                state = "code"
                out.append("\n")
            elif blank_strings:
                out.append("\n" if ch == "\n" else " ")
            else:
                out.append(ch)
            i += 1
    return "".join(out)


def _extract_balanced_brace_object(code: str, open_brace_idx: int) -> str:
    """Extract a balanced '{ ... }' slice starting at open_brace_idx."""
    depth = 0
    for idx in range(open_brace_idx, len(code)):
        ch = code[idx]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return code[open_brace_idx : idx + 1]
    return code[open_brace_idx : open_brace_idx + 240]


def _line_of(text: str, offset: int, base_line: int = 1) -> int:
    return base_line + text[:offset].count("\n")


def _load_manifest(manifest_path: Path) -> dict[str, Any]:
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:  # noqa: BLE001
        return {}


def _collect_targets(
    paths: list[Path],
    manifest_override: Path | None = None,
) -> tuple[list[tuple[Path, str]], bool]:
    """Return list of (file_path, role) where role is 'worker', 'ui', or 'both', plus dynamic_page flag."""
    manifest_path: Path | None = manifest_override
    manifest_dir: Path | None = manifest_override.parent if manifest_override else None

    if manifest_path is None and len(paths) == 1 and paths[0].is_dir():
        candidate = paths[0] / "manifest.json"
        if candidate.is_file():
            manifest_path = candidate
            manifest_dir = paths[0]

    has_manifest = bool(manifest_path and manifest_path.is_file())
    manifest = _load_manifest(manifest_path) if has_manifest and manifest_path is not None else {}
    if has_manifest:
        dynamic_page = manifest.get("documentAccess") == "dynamic-page"
    else:
        dynamic_page = True

    manifest_workers: set[Path] = set()
    manifest_uis: set[Path] = set()
    if manifest_dir is not None:
        main_entry = manifest.get("main")
        if isinstance(main_entry, str) and main_entry.strip():
            p = (manifest_dir / main_entry).resolve()
            if p.is_file():
                manifest_workers.add(p)
        ui_entry = manifest.get("ui")
        if isinstance(ui_entry, str) and ui_entry.strip():
            p = (manifest_dir / ui_entry).resolve()
            if p.is_file():
                manifest_uis.add(p)
        elif isinstance(ui_entry, dict):
            for val in ui_entry.values():
                if isinstance(val, str) and val.strip():
                    p = (manifest_dir / val).resolve()
                    if p.is_file():
                        manifest_uis.add(p)

    discovered: dict[Path, str] = {}

    def register(file_path: Path) -> None:
        resolved = file_path.resolve()
        ext = resolved.suffix.lower()
        if ext not in JS_EXTS and ext not in HTML_EXTS:
            return
        if ext in HTML_EXTS or resolved in manifest_uis:
            role = "ui"
        elif resolved in manifest_workers:
            role = "worker"
        elif ext in {".tsx", ".jsx"}:
            role = "ui"
        else:
            # Inspect stripped code (not comments/strings) to distinguish UI scripts from code.js worker files
            try:
                raw_sample = resolved.read_text(encoding="utf-8", errors="replace")
            except OSError:
                return
            sample = strip_js_comments(raw_sample, blank_strings=True)
            has_figma = "figma." in sample
            has_dom_or_parent = (
                "parent.postMessage" in sample
                or "document." in sample
                or "window." in sample
            )
            if has_figma and not has_dom_or_parent:
                role = "worker"
            elif has_dom_or_parent and not has_figma:
                role = "ui"
            else:
                role = "both"
        discovered[resolved] = role

    for p in manifest_workers | manifest_uis:
        register(p)

    for target in paths:
        if target.is_file():
            register(target)
        elif target.is_dir():
            for child in sorted(target.rglob("*")):
                # Skip by the path as walked, not the resolved one: a symlink may point outside the target
                rel_parts = child.relative_to(target).parts
                if any(part in SKIP_DIRS for part in rel_parts):
                    continue
                if child.is_file():
                    register(child)

    ordered = sorted(discovered.items(), key=lambda kv: kv[0].as_posix())
    return ordered, dynamic_page


def _scan_texts(raw_code: str) -> dict[str, str]:
    return {
        "raw": raw_code,
        "noComments": strip_js_comments(raw_code),
        "codeOnly": strip_js_comments(raw_code, blank_strings=True),
    }


def _role_applies(rule_role: str, chunk_role: str) -> bool:
    if rule_role == "any":
        return True
    return chunk_role in (rule_role, "both")


def _guard_skips(
    rule: CompiledRule,
    m: re.Match[str],
    text: str,
    lines: list[str],
    rel_line: int,
    project_matches: dict[str, bool],
    assigned_cache: dict[str, dict[str, list[int]]],
) -> bool:
    """Apply the rule's guard (see rules/README.md); True means the match is not reported."""
    guard = rule.data.get("guard")
    if guard is None:
        return False
    if guard["kind"] == "anyOf":
        return any(
            _single_guard_skips(rule, f"{rule.id}#{i}", sub, m, text, lines, rel_line, project_matches, assigned_cache)
            for i, sub in enumerate(guard["params"]["guards"])
        )
    return _single_guard_skips(rule, rule.id, guard, m, text, lines, rel_line, project_matches, assigned_cache)


def _single_guard_skips(
    rule: CompiledRule,
    cache_key: str,
    guard: dict[str, Any],
    m: re.Match[str],
    text: str,
    lines: list[str],
    rel_line: int,
    project_matches: dict[str, bool],
    assigned_cache: dict[str, dict[str, list[int]]],
) -> bool:
    kind = guard["kind"]
    params = guard["params"]
    if kind == "skipIfReceiverAssignedAbove":
        recv = m.group(params["receiverGroup"])
        if not recv:
            return False
        if cache_key not in assigned_cache:
            assigned: dict[str, list[int]] = {}
            assign_re = guard_regex_of(guard)
            assert assign_re is not None
            for am in assign_re.finditer(text):
                assigned.setdefault(am.group(params["assignReceiverGroup"]), []).append(
                    text[: am.start()].count("\n")
                )
            assigned_cache[cache_key] = assigned
        return any(
            0 <= rel_line - assign_line <= params["linesAbove"]
            for assign_line in assigned_cache[cache_key].get(recv, ())
        )
    if kind == "skipIfTextWithinLinesAbove":
        window = lines[max(0, rel_line - params["linesAbove"]) : rel_line + 1]
        return params["text"] in "\n".join(window)
    if kind == "skipIfCaptureMatches":
        value = m.group(params["group"]) or ""
        return re.search(params["pattern"], value) is not None
    if kind == "skipIfProjectMatches":
        return project_matches.get(rule.id, False)
    if kind == "skipIfObjectLiteralContains":
        return params["text"] in _extract_balanced_brace_object(text, m.end() - 1)
    raise ValueError(f"unknown guard kind {kind!r} in rule {rule.id!r}")


def _lint_code_chunk(
    raw_code: str,
    *,
    display_path: str,
    role: str,
    base_line: int,
    dynamic_page: bool,
    project_matches: dict[str, bool],
) -> list[LintFinding]:
    findings: list[LintFinding] = []
    texts = _scan_texts(raw_code)
    # Lines are split on "\n" only, the same way finding line numbers are counted
    lines_by_scan = {name: text.split("\n") for name, text in texts.items()}
    assigned_cache: dict[str, dict[str, list[int]]] = {}

    for rule in RULES:
        if not _role_applies(rule.data["role"], role):
            continue
        if rule.data["dynamicPageOnly"] and not dynamic_page:
            continue
        scan = rule.data["scan"]
        text = texts[scan]
        for m in rule.regex.finditer(text):
            rel_line = text[: m.start()].count("\n")
            if _guard_skips(rule, m, text, lines_by_scan[scan], rel_line, project_matches, assigned_cache):
                continue
            findings.append(
                LintFinding(
                    rule=rule.rule,
                    path=display_path,
                    line=base_line + rel_line,
                    message=rule.render_message(m),
                    note=rule.data["note"],
                    id=rule.id,
                    entry=rule.data["entry"],
                )
            )
    return findings


def lint_paths(
    paths: list[Path],
    *,
    manifest: Path | None = None,
    dynamic_page_override: bool | None = None,
    ignore_rules: set[str] | None = None,
    base_dir: Path | None = None,
) -> list[LintFinding]:
    """Lint Figma plugin files or directories and return sorted LintFinding entries."""
    targets, detected_dynamic_page = _collect_targets(paths, manifest_override=manifest)
    dynamic_page = (
        detected_dynamic_page if dynamic_page_override is None else dynamic_page_override
    )
    ignored = ignore_rules or set()

    # Pre-scan project files for skipIfProjectMatches guards (e.g. loadAllPagesAsync anywhere in worker code).
    project_guards = [r for r in RULES if r.guard_kind == "skipIfProjectMatches"]
    project_matches = {r.id: False for r in project_guards}
    file_contents: list[tuple[Path, str, str]] = []
    for file_path, role in targets:
        try:
            # Invalid UTF-8 becomes U+FFFD rather than stopping the whole run
            text = file_path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        file_contents.append((file_path, role, text))
        if file_path.suffix.lower() not in JS_EXTS:
            continue
        texts: dict[str, str] | None = None
        for r in project_guards:
            if project_matches[r.id] or not _role_applies(r.guard_params["role"], role):
                continue
            texts = texts or _scan_texts(text)
            assert r.guard_regex is not None
            if r.guard_regex.search(texts[r.guard_params["scan"]]):
                project_matches[r.id] = True

    all_findings: list[LintFinding] = []
    for file_path, role, text in file_contents:
        if base_dir is not None:
            try:
                display_path = file_path.relative_to(base_dir.resolve()).as_posix()
            except ValueError:
                display_path = file_path.as_posix()
        else:
            display_path = file_path.as_posix()

        if file_path.suffix.lower() in HTML_EXTS:
            for start_line, script in extract_html_scripts_with_lines(text):
                all_findings.extend(
                    _lint_code_chunk(
                        script,
                        display_path=display_path,
                        role="ui",
                        base_line=start_line,
                        dynamic_page=dynamic_page,
                        project_matches=project_matches,
                    )
                )
        else:
            all_findings.extend(
                _lint_code_chunk(
                    text,
                    display_path=display_path,
                    role=role,
                    base_line=1,
                    dynamic_page=dynamic_page,
                    project_matches=project_matches,
                )
            )

    filtered = [f for f in all_findings if f.rule not in ignored and f.id not in ignored]
    filtered.sort(key=lambda f: (f.path, f.line, f.rule))
    return filtered


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Statically lint a Figma plugin directory or files for high-cost runtime traps."
    )
    parser.add_argument(
        "paths",
        nargs="+",
        type=Path,
        help="Plugin directory or source files to lint.",
    )
    parser.add_argument(
        "--manifest",
        type=Path,
        default=None,
        help="Explicit path to manifest.json (auto-detected when linting a directory).",
    )
    parser.add_argument(
        "--no-dynamic-page",
        action="store_true",
        help="Disable dynamic-page sync API and documentchange rules.",
    )
    parser.add_argument(
        "--ignore-rule",
        action="append",
        default=[],
        help="Rule ID (e.g. dynamic-page-sync-api) or single pattern id from rules/lint-rules.json to suppress (repeatable).",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="as_json",
        help="Emit findings as JSON.",
    )
    args = parser.parse_args(argv)

    base_dir = args.paths[0] if len(args.paths) == 1 and args.paths[0].is_dir() else Path.cwd()
    findings = lint_paths(
        args.paths,
        manifest=args.manifest,
        dynamic_page_override=False if args.no_dynamic_page else None,
        ignore_rules=set(args.ignore_rule),
        base_dir=base_dir,
    )

    if args.as_json:
        print(json.dumps([asdict(f) for f in findings], indent=2))
    elif findings:
        for f in findings:
            print(f"{f.path}:{f.line}: [{f.rule}] {f.message} (see {f.note})")
    else:
        print("OK (0 findings)")

    return 1 if findings else 0


if __name__ == "__main__":
    raise SystemExit(main())
