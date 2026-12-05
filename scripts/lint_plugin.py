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

from scripts.check import IMPORT_SCANNER_RE  # noqa: E402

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

SYNC_API_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"\bfigma\.getNodeById\s*\("),
        "figma.getNodeById() throws under documentAccess: 'dynamic-page'; use await figma.getNodeByIdAsync().",
    ),
    (
        re.compile(r"\bfigma\.getStyleById\s*\("),
        "figma.getStyleById() throws under documentAccess: 'dynamic-page'; use await figma.getStyleByIdAsync().",
    ),
    (
        re.compile(r"\bfigma\.currentPage\s*=(?!=)"),
        "figma.currentPage = ... throws under documentAccess: 'dynamic-page'; use await figma.setCurrentPageAsync(page).",
    ),
    (
        re.compile(r"\bfigma\.getLocal(Paint|Text|Effect|Grid)Styles\s*\("),
        "figma.getLocal*Styles() throws under documentAccess: 'dynamic-page'; use await figma.getLocal*StylesAsync().",
    ),
    (
        re.compile(r"\.\s*(fill|stroke|effect|text|grid)StyleId\s*=(?!=)"),
        "Assigning node.*StyleId directly throws under documentAccess: 'dynamic-page'; use await node.set*StyleIdAsync(id).",
    ),
]

MAIN_COMPONENT_DTO_ASSIGN_RE = re.compile(r"\b([A-Za-z0-9_$]+)\.\s*mainComponent\s*=\s*\{")
MAIN_COMPONENT_READ_RE = re.compile(
    r"(?:\b([A-Za-z0-9_$]+))?\.\s*mainComponent\b(?!\s*Async|\s*=(?!=))"
)
MAIN_COMPONENT_DTO_WINDOW_LINES = 25

DOCUMENTCHANGE_ON_RE = re.compile(r"\bfigma\.on\s*\(\s*(['\"])documentchange\1")
LOAD_ALL_PAGES_RE = re.compile(r"\bloadAllPagesAsync\s*\(")

FROZEN_MUTATE_METHOD_RE = re.compile(
    r"\.(?:fills|strokes|effects)\.(?:push|pop|shift|unshift|splice|sort|reverse)\s*\("
)
FROZEN_INDEX_ASSIGN_RE = re.compile(
    r"\.(?:fills|strokes|effects)\s*\[\s*[^\]]+\s*\](?:\.[A-Za-z0-9_$]+)*\s*=(?!=)"
)

LOAD_FONT_DIRECT_RE = re.compile(
    # Also catches TypeScript's `node!.fontName`, `node.fontName!` and `node.fontName as FontName`.
    r"\bfigma\.loadFontAsync\s*\(\s*[A-Za-z0-9_$?.!]+\.fontName\s*(?:!\s*)?(?:as\s+[A-Za-z0-9_$.]+\s*)?\)"
)
EMPTY_RANGE_FONT_RE = re.compile(r"\.getRangeAllFontNames\s*\(\s*0\s*,\s*0\s*\)")

BOUND_VAR_PAINT_RE = re.compile(
    r"\.setBoundVariable\s*\(\s*(['\"])(fills|strokes)\1"
)

SHARED_DATA_NS_RE = re.compile(
    r"\.(?:setSharedPluginData|getSharedPluginData|getSharedPluginDataKeys)\s*\(\s*(['\"])([^'\"]*)\1"
)
VALID_SHARED_NS_RE = re.compile(r"^[A-Za-z0-9_.]{3,}$")

UI_WEB_STORAGE_RE = re.compile(
    r"(?<![.\w$])(?:(?:window|globalThis)\.)?(localStorage|sessionStorage)(?!\s*:)"
)
UI_INDEXEDDB_OPEN_RE = re.compile(r"\bindexedDB\.open\s*\(")
UI_NONSECURE_CRYPTO_RE = re.compile(r"\bcrypto\.(subtle\s*\.|randomUUID\s*\()")
UI_PARENT_POSTMSG_OBJ_RE = re.compile(r"\bparent\.postMessage\s*\(\s*\{")


@dataclass
class LintFinding:
    rule: str
    path: str
    line: int
    message: str
    note: str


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
                raw_sample = resolved.read_text(encoding="utf-8", errors="ignore")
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
            target_resolved = target.resolve()
            for child in sorted(target.rglob("*")):
                rel_parts = child.resolve().relative_to(target_resolved).parts
                if any(part in SKIP_DIRS for part in rel_parts):
                    continue
                if child.is_file():
                    register(child)

    ordered = sorted(discovered.items(), key=lambda kv: kv[0].as_posix())
    return ordered, dynamic_page


def _lint_code_chunk(
    raw_code: str,
    *,
    display_path: str,
    role: str,
    base_line: int,
    dynamic_page: bool,
    project_has_load_all: bool,
) -> list[LintFinding]:
    findings: list[LintFinding] = []

    # 1. Raw-text Figma import-expression loader scanner (comments INCLUDED!)
    for m in IMPORT_SCANNER_RE.finditer(raw_code):
        findings.append(
            LintFinding(
                rule="import-loader-regex",
                path=display_path,
                line=_line_of(raw_code, m.start(), base_line),
                message="Matches Figma's raw-text import loader regex (rejects comments too with line-1 SyntaxError).",
                note="notes/sandbox-and-loader.md",
            )
        )

    cleaned = strip_js_comments(raw_code)
    code_only = strip_js_comments(raw_code, blank_strings=True)
    code_only_lines = code_only.splitlines()

    if role in ("worker", "both"):
        # 2. Sync APIs under dynamic-page
        if dynamic_page:
            for pattern, msg in SYNC_API_PATTERNS:
                for m in pattern.finditer(code_only):
                    findings.append(
                        LintFinding(
                            rule="dynamic-page-sync-api",
                            path=display_path,
                            line=_line_of(code_only, m.start(), base_line),
                            message=msg,
                            note="notes/dynamic-page-and-events.md",
                        )
                    )

            dto_mc_lines: dict[str, list[int]] = {}
            for dm in MAIN_COMPONENT_DTO_ASSIGN_RE.finditer(code_only):
                dto_mc_lines.setdefault(dm.group(1), []).append(
                    code_only[: dm.start()].count("\n")
                )
            for m in MAIN_COMPONENT_READ_RE.finditer(code_only):
                recv = m.group(1)
                rel_line = code_only[: m.start()].count("\n")
                if recv and any(
                    0 <= rel_line - assign_line <= MAIN_COMPONENT_DTO_WINDOW_LINES
                    for assign_line in dto_mc_lines.get(recv, ())
                ):
                    continue
                findings.append(
                    LintFinding(
                        rule="dynamic-page-sync-api",
                        path=display_path,
                        line=base_line + rel_line,
                        message="instance.mainComponent throws under documentAccess: 'dynamic-page'; use await instance.getMainComponentAsync().",
                        note="notes/dynamic-page-and-events.md",
                    )
                )

            # 3. documentchange registered without loadAllPagesAsync anywhere in worker code
            if not project_has_load_all:
                for m in DOCUMENTCHANGE_ON_RE.finditer(cleaned):
                    findings.append(
                        LintFinding(
                            rule="documentchange-without-loadall",
                            path=display_path,
                            line=_line_of(cleaned, m.start(), base_line),
                            message="figma.on('documentchange', ...) throws under dynamic-page unless await figma.loadAllPagesAsync() is called first.",
                            note="notes/dynamic-page-and-events.md",
                        )
                    )

        # 4. Direct mutation of frozen fills/strokes/effects arrays or entries
        for pattern in (FROZEN_MUTATE_METHOD_RE, FROZEN_INDEX_ASSIGN_RE):
            for m in pattern.finditer(code_only):
                findings.append(
                    LintFinding(
                        rule="frozen-paint-mutation",
                        path=display_path,
                        line=_line_of(code_only, m.start(), base_line),
                        message="fills, strokes, and effects arrays and paint objects are frozen; clone before mutating and reassign.",
                        note="notes/nodes-layout-and-text.md",
                    )
                )

        # 5. Unchecked loadFontAsync(node.fontName) and getRangeAllFontNames(0, 0)
        for m in LOAD_FONT_DIRECT_RE.finditer(code_only):
            rel_line = code_only[: m.start()].count("\n")
            window_start = max(0, rel_line - 6)
            context = "\n".join(code_only_lines[window_start : rel_line + 1])
            if "figma.mixed" not in context:
                findings.append(
                    LintFinding(
                        rule="mixed-font-load",
                        path=display_path,
                        line=base_line + rel_line,
                        message="Passing textNode.fontName directly to figma.loadFontAsync() throws on multi-style text (figma.mixed); guard with figma.mixed or branch on characters.length + getRangeAllFontNames().",
                        note="notes/nodes-layout-and-text.md",
                    )
                )

        for m in EMPTY_RANGE_FONT_RE.finditer(code_only):
            findings.append(
                LintFinding(
                    rule="mixed-font-load",
                    path=display_path,
                    line=_line_of(code_only, m.start(), base_line),
                    message="getRangeAllFontNames(0, 0) throws 'Empty range selected' on empty text nodes.",
                    note="notes/nodes-layout-and-text.md",
                )
            )

        # 6. setBoundVariable('fills' | 'strokes', ...)
        for m in BOUND_VAR_PAINT_RE.finditer(cleaned):
            prop = m.group(2)
            findings.append(
                LintFinding(
                    rule="paint-bound-variable",
                    path=display_path,
                    line=_line_of(cleaned, m.start(), base_line),
                    message=f"setBoundVariable('{prop}', ...) throws; bind paint variables with figma.variables.setBoundVariableForPaint() on a cloned paint.",
                    note="notes/variables-and-tokens.md",
                )
            )

        # 7. Invalid setSharedPluginData namespace literal
        for m in SHARED_DATA_NS_RE.finditer(cleaned):
            ns = m.group(2)
            if not VALID_SHARED_NS_RE.match(ns):
                findings.append(
                    LintFinding(
                        rule="shared-namespace-invalid",
                        path=display_path,
                        line=_line_of(cleaned, m.start(), base_line),
                        message=f"Shared plugin data namespace {ns!r} is invalid at runtime (must be >= 3 chars using only [A-Za-z0-9_.], no hyphens/spaces).",
                        note="notes/storage-and-plugin-data.md",
                    )
                )

    if role in ("ui", "both"):
        # 8. Blocked web storage in ui.html data: null-origin iframe
        for m in UI_WEB_STORAGE_RE.finditer(code_only):
            api = m.group(1)
            findings.append(
                LintFinding(
                    rule="ui-blocked-storage",
                    path=display_path,
                    line=_line_of(code_only, m.start(), base_line),
                    message=f"{api} throws a SecurityError in ui.html's data: null-origin iframe; route persistence through code.js (figma.clientStorage / setPluginData).",
                    note="notes/storage-and-plugin-data.md",
                )
            )

        for m in UI_INDEXEDDB_OPEN_RE.finditer(code_only):
            findings.append(
                LintFinding(
                    rule="ui-blocked-storage",
                    path=display_path,
                    line=_line_of(code_only, m.start(), base_line),
                    message="indexedDB.open() throws synchronously in ui.html's data: null-origin iframe; route persistence through code.js.",
                    note="notes/storage-and-plugin-data.md",
                )
            )

        # 9. Non-secure-context crypto traps in ui.html
        for m in UI_NONSECURE_CRYPTO_RE.finditer(code_only):
            member = m.group(1).rstrip(".(").strip()
            findings.append(
                LintFinding(
                    rule="ui-nonsecure-crypto",
                    path=display_path,
                    line=_line_of(code_only, m.start(), base_line),
                    message=f"crypto.{member} is undefined in ui.html (data: null-origin isSecureContext === false); use crypto.getRandomValues() instead.",
                    note="notes/ui-iframe-and-os.md",
                )
            )

        # 10. Unwrapped parent.postMessage({ ... }, '*') — inspect cleaned (keep string keys like 'pluginMessage')
        for m in UI_PARENT_POSTMSG_OBJ_RE.finditer(cleaned):
            brace_idx = m.end() - 1
            obj_literal = _extract_balanced_brace_object(cleaned, brace_idx)
            if "pluginMessage" not in obj_literal:
                findings.append(
                    LintFinding(
                        rule="ui-unwrapped-postmessage",
                        path=display_path,
                        line=_line_of(cleaned, m.start(), base_line),
                        message="parent.postMessage() without a { pluginMessage: ... } wrapper is silently dropped by Figma.",
                        note="notes/sandbox-and-loader.md",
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

    # Pre-scan worker files for loadAllPagesAsync to avoid cross-file false positives.
    project_has_load_all = False
    file_contents: list[tuple[Path, str, str]] = []
    for file_path, role in targets:
        try:
            text = file_path.read_text(encoding="utf-8")
        except OSError:
            continue
        file_contents.append((file_path, role, text))
        if role in ("worker", "both") and file_path.suffix.lower() in JS_EXTS:
            if LOAD_ALL_PAGES_RE.search(strip_js_comments(text)):
                project_has_load_all = True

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
                        project_has_load_all=project_has_load_all,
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
                    project_has_load_all=project_has_load_all,
                )
            )

    filtered = [f for f in all_findings if f.rule not in ignored]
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
        help="Rule ID to suppress (may be passed multiple times).",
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
