#!/usr/bin/env python3
"""Stage the files for one run of the manifest-caching probe. The steps are in code.js's header.

    python3 probes/manifest-caching/stage.py <1-7> [--edit] [--resume-from <earlier JSON>]

Every stage writes a build marker ({ stage, file, edited }) into code.js and ui.html, and from stage 2 on
into the copies code-b.js and ui-b.html, so each run reports which file Figma loaded. Stage 1 writes the
committed state and deletes the copies. --edit (stages 4 and 5) marks the files as edited while the
plugin is open. --resume-from writes the checks from an earlier run's JSON into the code, for when the
record in the Figma file was lost or overwritten; the next run starts from them instead of that record and
lists them under meta.resumedChecks.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent

BASE = {
    "name": "Field Notes — Manifest Caching Probe",
    "id": "field-notes-manifest-caching-probe",
    "api": "1.0.0",
    "main": "code.js",
    "ui": "ui.html",
    "editorType": ["figma"],
}
REASONING = "Live probe of which manifest.json edits a development plugin picks up without a re-import."


def manifest_for(stage: int, edit: bool) -> dict:
    m = dict(BASE)
    if stage == 1:
        m["documentAccess"] = "dynamic-page"
        m["networkAccess"] = {"allowedDomains": ["none"]}
        return m
    # Stage 2: new main and ui files, no documentAccess, GitHub allowed, localhost as a dev domain, and the
    # currentuser permission.
    m["main"] = "code-b.js"
    m["ui"] = "ui-b.html"
    m["networkAccess"] = {
        "allowedDomains": ["https://api.github.com"],
        "devAllowedDomains": ["http://localhost:8787"],
        "reasoning": REASONING,
    }
    m["permissions"] = ["currentuser"]
    if stage == 2:
        return m
    # Stages 3-6: a new name and a two-command menu; documentAccess is back and the permission is gone.
    m["name"] = "Field Notes — Manifest Caching Probe (renamed)"
    m["menu"] = [
        {"name": "Run probe", "command": "run"},
        {"name": "Run probe (second command)", "command": "second"},
    ]
    m["documentAccess"] = "dynamic-page"
    del m["permissions"]
    if stage == 5 and edit:
        # Lets a run that hot reload starts show whether it read the manifest again.
        del m["documentAccess"]
    if stage == 6:
        # localhost moves from devAllowedDomains to allowedDomains.
        m["networkAccess"] = {
            "allowedDomains": ["https://api.github.com", "http://localhost:8787"],
            "reasoning": REASONING,
        }
    if stage == 7:
        # localhost is removed altogether.
        m["networkAccess"] = {"allowedDomains": ["https://api.github.com"], "reasoning": REASONING}
    return m


def with_marker(text: str, name: str, var: str, stage: int, file: str, edited: bool) -> str:
    marker = f"{{ stage: {stage}, file: '{file}', edited: {'true' if edited else 'false'} }}"
    new, count = re.subn(
        rf"^(\s*)var {var} = \{{.*\}};$",
        lambda m: f"{m.group(1)}var {var} = {marker};",
        text,
        flags=re.M,
    )
    if count != 1:
        raise SystemExit(f"{name}: expected one 'var {var} = {{...}};' line, found {count}")
    return new


def with_resume(text: str, name: str, resume: dict | None) -> str:
    value = json.dumps(resume, ensure_ascii=False) if resume is not None else "null"
    new, count = re.subn(r"^var RESUME = .*;$", lambda m: f"var RESUME = {value};", text, flags=re.M)
    if count != 1:
        raise SystemExit(f"{name}: expected one 'var RESUME = ...;' line, found {count}")
    return new


def read_resume(path: Path) -> dict:
    raw = json.loads(path.read_text(encoding="utf-8"))
    output = raw.get("output", raw)  # a results file wraps the probe's JSON in "output"
    checks = {}
    for key, entry in output["checks"].items():
        checks[key] = entry["actual"] if isinstance(entry, dict) and "actual" in entry else entry
    return {"checks": checks}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("stage", type=int, choices=range(1, 8))
    parser.add_argument("--edit", action="store_true", help="stages 4 and 5: mark the files as edited")
    parser.add_argument("--resume-from", type=Path, help="an earlier run's JSON whose checks the next run starts from")
    args = parser.parse_args()
    if args.edit and args.stage not in (4, 5):
        parser.error("--edit is only for stages 4 and 5")

    # Build every file in memory first and write each one once, with manifest.json last, so a run that hot
    # reload starts mid-write sees as few half-staged files as possible.
    code, ui = HERE / "code.js", HERE / "ui.html"
    code_text, ui_text = code.read_text(encoding="utf-8"), ui.read_text(encoding="utf-8")
    resume = read_resume(args.resume_from) if args.resume_from and args.stage > 1 else None
    code_text = with_resume(code_text, "code.js", resume)
    writes = [
        (code, with_marker(code_text, "code.js", "BUILD", args.stage, "code.js", args.edit)),
        (ui, with_marker(ui_text, "ui.html", "UI_BUILD", args.stage, "ui.html", args.edit)),
    ]
    if args.stage > 1:
        writes += [
            (HERE / "code-b.js", with_marker(code_text, "code-b.js", "BUILD", args.stage, "code-b.js", args.edit)),
            (HERE / "ui-b.html", with_marker(ui_text, "ui-b.html", "UI_BUILD", args.stage, "ui-b.html", args.edit)),
        ]
    manifest = manifest_for(args.stage, args.edit)
    for path, text in writes:
        path.write_text(text, encoding="utf-8")
    if args.stage == 1:
        for path in (HERE / "code-b.js", HERE / "ui-b.html"):
            path.unlink(missing_ok=True)
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Staged {args.stage}{' (edited)' if args.edit else ''}: main={manifest['main']} ui={manifest['ui']}")


if __name__ == "__main__":
    main()
