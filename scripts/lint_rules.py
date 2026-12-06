#!/usr/bin/env python3
"""Load, compile and validate rules/lint-rules.json, the lint rule list shared with other linters.

The rule file is a public interface: lint_plugin.py reads it here, and other projects (for example a
JavaScript linter) read the same JSON from a tagged release. Everything a second implementation needs
to know about the format is checked by validate_rules_file(); rules/README.md documents it.
"""

from __future__ import annotations

import json
import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
RULES_REL = "rules/lint-rules.json"
FIXTURES_REL = "rules/fixtures"
SCHEMA_VERSION = 1

SCANS = {"raw", "noComments", "codeOnly"}
ROLES = {"worker", "ui", "any"}
FLAG_NAMES = {"multiline": re.MULTILINE}
ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
PLACEHOLDER_RE = re.compile(r"\{([A-Za-z][A-Za-z0-9]*)\}")

# Guard kinds: each describes when a match is NOT reported. Value = {param: type}.
GUARD_PARAMS: dict[str, dict[str, type]] = {
    # Skip when the match's receiver (capture `receiverGroup`) was assigned by `assignPattern`
    # (receiver in `assignReceiverGroup`) on the same line or up to `linesAbove` lines above.
    "skipIfReceiverAssignedAbove": {
        "receiverGroup": int,
        "assignPattern": str,
        "assignReceiverGroup": int,
        "linesAbove": int,
    },
    # Skip when `text` occurs on the match's line or the `linesAbove` lines above it (in the scanned text).
    "skipIfTextWithinLinesAbove": {"text": str, "linesAbove": int},
    # Skip when capture `group` matches `pattern` (e.g. a namespace that is valid).
    "skipIfCaptureMatches": {"group": int, "pattern": str},
    # Skip when `pattern` matches anywhere in the project's files of `role`, scanned as `scan`.
    "skipIfProjectMatches": {"pattern": str, "scan": str, "role": str},
    # The match ends at '{'; skip when the balanced {...} literal starting there contains `text`.
    "skipIfObjectLiteralContains": {"text": str},
    # Skip when any guard in `guards` would. They can't be anyOf or skipIfProjectMatches themselves.
    "anyOf": {"guards": list},
}
ANY_OF_EXCLUDED = ("anyOf", "skipIfProjectMatches")

RULE_KEYS = {
    "id": str,
    "rule": str,
    "pattern": str,
    "flags": list,
    "scan": str,
    "role": str,
    "dynamicPageOnly": bool,
    "captures": dict,
    "guard": (dict, type(None)),
    "message": str,
    "note": str,
    "entry": str,
}


@dataclass
class CompiledRule:
    data: dict[str, Any]
    regex: re.Pattern[str]
    guard_regex: re.Pattern[str] | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def id(self) -> str:
        return self.data["id"]

    @property
    def rule(self) -> str:
        return self.data["rule"]

    @property
    def guard_kind(self) -> str | None:
        guard = self.data.get("guard")
        return guard["kind"] if guard else None

    @property
    def guard_params(self) -> dict[str, Any]:
        guard = self.data.get("guard")
        return guard["params"] if guard else {}

    def render_message(self, m: re.Match[str]) -> str:
        captures = self.data.get("captures") or {}

        def sub(pm: re.Match[str]) -> str:
            name = pm.group(1)
            if name not in captures:
                return pm.group(0)
            value = m.group(captures[name])
            return value if value is not None else ""

        return PLACEHOLDER_RE.sub(sub, self.data["message"])


def regex_flags(flags: list[str]) -> int:
    value = 0
    for name in flags:
        value |= FLAG_NAMES[name]
    return value


def load_rules_doc(path: Path | None = None) -> dict[str, Any]:
    rules_path = path or (ROOT_DIR / RULES_REL)
    return json.loads(rules_path.read_text(encoding="utf-8"))


def guard_regex_of(guard: dict[str, Any] | None) -> re.Pattern[str] | None:
    """The compiled `assignPattern` or `pattern` of a single (non-anyOf) guard, if it has one."""
    if not guard:
        return None
    params = guard["params"]
    if "assignPattern" in params:
        return re.compile(params["assignPattern"])
    if "pattern" in params:
        return re.compile(params["pattern"])
    return None


def compile_rules(doc: dict[str, Any]) -> list[CompiledRule]:
    compiled: list[CompiledRule] = []
    for data in doc["rules"]:
        regex = re.compile(data["pattern"], regex_flags(data.get("flags") or []))
        guard = data.get("guard")
        guard_regex = guard_regex_of(guard) if guard and guard["kind"] != "anyOf" else None
        compiled.append(CompiledRule(data=data, regex=regex, guard_regex=guard_regex))
    return compiled


def load_compiled_rules(path: Path | None = None) -> list[CompiledRule]:
    return compile_rules(load_rules_doc(path))


def import_scanner_re(path: Path | None = None) -> re.Pattern[str]:
    """Figma's raw-text import loader regex, as stored in the rule file."""
    for rule in load_compiled_rules(path):
        if rule.id == "import-loader-scanner":
            return rule.regex
    raise KeyError("rule 'import-loader-scanner' missing from rules/lint-rules.json")


def github_slug(heading: str) -> str:
    """GitHub's heading anchor (github-slugger): lowercase, keep letters/digits/_/-/space, spaces to '-'."""
    s = heading.strip().lower()
    s = re.sub(r"[^\w\- ]", "", s)
    return s.replace(" ", "-")


def entry_slugs(note_text: str) -> set[str]:
    """Anchors of the '### ' entry headings in a note, outside code fences, with GitHub's -1, -2 suffixes."""
    seen: dict[str, int] = {}
    entries: set[str] = set()
    fence: str | None = None
    for line in note_text.splitlines():
        stripped = line.lstrip()
        if fence is None and (stripped.startswith("```") or stripped.startswith("~~~")):
            fence = stripped[:3]
            continue
        if fence is not None:
            if stripped.startswith(fence):
                fence = None
            continue
        m = re.match(r"^(#{1,6}) (.*)$", line)
        if not m:
            continue
        base = github_slug(m.group(2))
        count = seen.get(base, 0)
        seen[base] = count + 1
        slug = base if count == 0 else f"{base}-{count}"
        if m.group(1) == "###":
            entries.add(slug)
    return entries


def _check_type(errors: list[str], label: str, value: Any, expected: Any) -> bool:
    if not isinstance(value, expected) or (expected is int and isinstance(value, bool)):
        errors.append(f"{label} has the wrong type ({type(value).__name__})")
        return False
    return True


def _validate_rule(root: Path, idx: int, data: Any, errors: list[str]) -> list[tuple[str, str, list[str]]]:
    """Validate one rule; return the (label, pattern, flags) triples Node should also compile."""
    label = f"{RULES_REL}: rules[{idx}]"
    to_compile: list[tuple[str, str, list[str]]] = []
    if not isinstance(data, dict):
        errors.append(f"{label} must be an object")
        return to_compile
    rid = data.get("id")
    if isinstance(rid, str):
        label = f"{RULES_REL}: rule {rid!r}"
    missing = sorted(set(RULE_KEYS) - set(data))
    unknown = sorted(set(data) - set(RULE_KEYS))
    if missing:
        errors.append(f"{label} is missing {missing}")
    if unknown:
        errors.append(f"{label} has unknown keys {unknown}")
    ok = True
    for key, expected in RULE_KEYS.items():
        if key in data:
            ok &= _check_type(errors, f"{label} {key}", data[key], expected)
    if missing or not ok:
        return to_compile

    for key in ("id", "rule"):
        if not ID_RE.match(data[key]):
            errors.append(f"{label} {key} must be kebab-case (got {data[key]!r})")
    if data["scan"] not in SCANS:
        errors.append(f"{label} scan must be one of {sorted(SCANS)}")
    if data["role"] not in ROLES:
        errors.append(f"{label} role must be one of {sorted(ROLES)}")
    bad_flags = [f for f in data["flags"] if f not in FLAG_NAMES]
    if bad_flags:
        errors.append(f"{label} has unknown flags {bad_flags} (allowed: {sorted(FLAG_NAMES)})")
        return to_compile

    try:
        regex = re.compile(data["pattern"], regex_flags(data["flags"]))
    except re.error as exc:
        errors.append(f"{label} pattern does not compile in Python ({exc})")
        return to_compile
    to_compile.append((f"{label} pattern", data["pattern"], data["flags"]))

    captures = data["captures"]
    for name, group in captures.items():
        if not PLACEHOLDER_RE.fullmatch("{" + name + "}"):
            errors.append(f"{label} capture name {name!r} must be letters and digits")
        if not isinstance(group, int) or isinstance(group, bool) or not 1 <= group <= regex.groups:
            errors.append(f"{label} capture {name!r} must name a group 1..{regex.groups}")
    placeholders = set(PLACEHOLDER_RE.findall(data["message"]))
    if placeholders != set(captures):
        errors.append(
            f"{label} message placeholders {sorted(placeholders)} must match captures {sorted(captures)}"
        )

    if data["guard"] is not None:
        _validate_guard(errors, label, data["guard"], data, regex, to_compile)

    note_path = root / data["note"]
    if not data["note"].startswith("notes/") or not note_path.is_file():
        errors.append(f"{label} note {data['note']!r} is not a file under notes/")
    elif data["entry"] not in entry_slugs(note_path.read_text(encoding="utf-8")):
        errors.append(
            f"{label} entry {data['entry']!r} is not the anchor of a '### ' entry in {data['note']} "
            "(was the heading reworded?)"
        )
    return to_compile


def _node_compile_errors(node_bin: str, items: list[tuple[str, str, list[str]]]) -> list[str]:
    js_flags = {"multiline": "m"}
    payload = [[label, pattern, "g" + "".join(js_flags[f] for f in flags)] for label, pattern, flags in items]
    script = (
        "const items=JSON.parse(require('fs').readFileSync(0,'utf8'));const bad=[];"
        "for(const [label,p,f] of items){try{new RegExp(p,f)}catch(e){bad.push(label+': '+e.message)}}"
        "process.stdout.write(JSON.stringify(bad));"
    )
    proc = subprocess.run(
        [node_bin, "-e", script], input=json.dumps(payload), text=True, capture_output=True, check=False
    )
    if proc.returncode != 0:
        return [f"{RULES_REL}: node could not check the patterns ({proc.stderr.strip()[:200]})"]
    return [f"{msg} (JavaScript RegExp)" for msg in json.loads(proc.stdout or "[]")]


def _validate_guard(
    errors: list[str],
    label: str,
    guard: Any,
    data: dict[str, Any],
    regex: re.Pattern[str],
    to_compile: list[tuple[str, str, list[str]]],
    *,
    inside_any_of: bool = False,
) -> None:
    """Check one guard against GUARD_PARAMS; an anyOf guard checks each guard it lists."""
    kind = guard.get("kind") if isinstance(guard, dict) else None
    params = guard.get("params") if isinstance(guard, dict) else None
    allowed = sorted(k for k in GUARD_PARAMS if not (inside_any_of and k in ANY_OF_EXCLUDED))
    if (
        not isinstance(guard, dict)
        or set(guard) != {"kind", "params"}
        or not isinstance(kind, str)
        or kind not in GUARD_PARAMS
        or not isinstance(params, dict)
    ):
        errors.append(f"{label} guard must be {{kind, params}} with kind in {allowed}")
        return
    if inside_any_of and kind in ANY_OF_EXCLUDED:
        errors.append(f"{label} guard anyOf can't contain {kind}")
        return
    spec = GUARD_PARAMS[kind]
    if set(params) != set(spec):
        errors.append(f"{label} guard {kind} params must be exactly {sorted(spec)}")
        return
    for pname, ptype in spec.items():
        _check_type(errors, f"{label} guard {pname}", params[pname], ptype)
    if kind == "anyOf":
        guards = params["guards"]
        if isinstance(guards, list) and not guards:
            errors.append(f"{label} guard anyOf guards must be a non-empty list")
        if not isinstance(guards, list) or not guards:
            return
        for i, sub in enumerate(guards):
            _validate_guard(errors, f"{label} anyOf[{i}]", sub, data, regex, to_compile, inside_any_of=True)
        return
    for gname in ("receiverGroup", "group"):
        g = params.get(gname)
        if isinstance(g, int) and not 1 <= g <= regex.groups:
            errors.append(f"{label} guard {gname} must name a group 1..{regex.groups}")
    for pname in ("assignPattern", "pattern"):
        if isinstance(params.get(pname), str):
            try:
                gre = re.compile(params[pname])
            except re.error as exc:
                errors.append(f"{label} guard {pname} does not compile in Python ({exc})")
                continue
            to_compile.append((f"{label} guard {pname}", params[pname], []))
            ag = params.get("assignReceiverGroup")
            if pname == "assignPattern" and isinstance(ag, int) and not 1 <= ag <= gre.groups:
                errors.append(f"{label} guard assignReceiverGroup must name a group 1..{gre.groups}")
    if kind == "skipIfProjectMatches":
        if params.get("scan") not in SCANS:
            errors.append(f"{label} guard scan must be one of {sorted(SCANS)}")
        if params.get("role") not in ROLES:
            errors.append(f"{label} guard role must be one of {sorted(ROLES)}")
    if kind == "skipIfObjectLiteralContains" and not data["pattern"].endswith(r"\{"):
        errors.append(f"{label} pattern must end at '{{' for skipIfObjectLiteralContains")


def _validate_fixtures(root: Path, rule_ids: set[str]) -> list[str]:
    errors: list[str] = []
    fixtures_dir = root / FIXTURES_REL
    if not fixtures_dir.is_dir():
        return [f"{FIXTURES_REL}/: directory not found (every rule needs fixtures)"]
    positive: set[str] = set()
    negative: set[str] = set()
    for case in sorted(p for p in fixtures_dir.iterdir() if p.is_dir()):
        rel = f"{FIXTURES_REL}/{case.name}/expected.json"
        try:
            exp = json.loads((case / "expected.json").read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{rel}: missing or invalid ({exc})")
            continue
        if not isinstance(exp, dict) or not isinstance(exp.get("findings"), list):
            errors.append(f"{rel}: must be an object with a 'findings' list")
            continue
        unknown = sorted(set(exp) - {"options", "findings", "negativeFor"})
        if unknown:
            errors.append(f"{rel}: unknown keys {unknown}")
        options = exp.get("options", {})
        if not isinstance(options, dict) or set(options) - {"dynamicPage"}:
            errors.append(f"{rel}: options may only set 'dynamicPage'")
        for f in exp["findings"]:
            if not isinstance(f, dict) or set(f) != {"id", "rule", "path", "line"}:
                errors.append(f"{rel}: each finding must be exactly {{id, rule, path, line}} (got {f!r})")
            elif f["id"] not in rule_ids:
                errors.append(f"{rel}: finding names unknown rule id {f['id']!r}")
            else:
                positive.add(f["id"])
        neg = exp.get("negativeFor", [])
        if not isinstance(neg, list) or any(not isinstance(n, str) for n in neg):
            errors.append(f"{rel}: negativeFor must be a list of rule ids")
            continue
        for n in neg:
            if n not in rule_ids:
                errors.append(f"{rel}: negativeFor names unknown rule id {n!r}")
            elif any(isinstance(f, dict) and f.get("id") == n for f in exp["findings"]):
                errors.append(f"{rel}: {n!r} is in negativeFor but also expected as a finding")
            else:
                negative.add(n)
    for rid in sorted(rule_ids - positive):
        errors.append(f"{FIXTURES_REL}: no fixture expects a finding from rule {rid!r}")
    for rid in sorted(rule_ids - negative):
        errors.append(f"{FIXTURES_REL}: no fixture lists rule {rid!r} in negativeFor")
    return errors


def validate_rules_file(root: Path, node_bin: str | None = None) -> list[str]:
    """Check the rule file's schema, patterns (Python and, with node_bin, JavaScript), note anchors and fixtures."""
    path = root / RULES_REL
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return [f"{RULES_REL}: file not found (scripts/lint_plugin.py reads its rules from it)"]
    except Exception as exc:  # noqa: BLE001
        return [f"{RULES_REL}: invalid JSON ({exc})"]
    if not isinstance(doc, dict) or set(doc) != {"schemaVersion", "rules"}:
        return [f"{RULES_REL}: must be an object with exactly 'schemaVersion' and 'rules'"]
    if doc["schemaVersion"] != SCHEMA_VERSION:
        return [f"{RULES_REL}: schemaVersion must be {SCHEMA_VERSION} (got {doc['schemaVersion']!r})"]
    if not isinstance(doc["rules"], list) or not doc["rules"]:
        return [f"{RULES_REL}: rules must be a non-empty list"]

    errors: list[str] = []
    to_compile: list[tuple[str, str, list[str]]] = []
    ids: list[str] = []
    for idx, data in enumerate(doc["rules"]):
        to_compile.extend(_validate_rule(root, idx, data, errors))
        if isinstance(data, dict) and isinstance(data.get("id"), str):
            ids.append(data["id"])
    dupes = sorted({i for i in ids if ids.count(i) > 1})
    if dupes:
        errors.append(f"{RULES_REL}: duplicate rule ids {dupes}")
    if "import-loader-scanner" not in ids:
        errors.append(f"{RULES_REL}: rule 'import-loader-scanner' is required (check.py reads it)")
    if node_bin and to_compile:
        errors.extend(_node_compile_errors(node_bin, to_compile))
    errors.extend(_validate_fixtures(root, set(ids)))
    return errors
