#!/usr/bin/env python3
"""Stage the files for one run of the websocket-access probe. The steps are in code.js's header.

    python3 probes/websocket-access/stage.py <1-5> [--resume-from <earlier JSON>]

Every stage writes a build marker ({ stage, file }) into code.js and ui.html, writes the stage's
networkAccess into code.js (so each record says what the manifest allowed), and then writes manifest.json.
Stage 1 is the committed state. --resume-from writes the checks from an earlier run's JSON into the code, for
when the record in the Figma file was lost or overwritten; the next run starts from them instead of that
record and lists them under meta.resumedChecks.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent

BASE = {
    "name": "Field Notes — WebSocket Access Probe",
    "id": "field-notes-websocket-access-probe",
    "api": "1.0.0",
    "main": "code.js",
    "ui": "ui.html",
    "editorType": ["figma"],
    "documentAccess": "dynamic-page",
}
REASONING = "Live probe of which networkAccess entries let a plugin UI reach a local WebSocket and HTTP server."

HTTP_PORT = "http://localhost:8790"
WS_PORT = "ws://localhost:8790"
HTTP_BARE = "http://localhost"
WS_BARE = "ws://localhost"

# Port 8791 is never listed in any stage.
STAGES = {
    # Port-specific entries only: can a plugin drop the bare entries?
    1: {"allowedDomains": [HTTP_PORT, WS_PORT], "reasoning": REASONING},
    # Bare entries only: do they cover a non-default port?
    2: {"allowedDomains": [HTTP_BARE, WS_BARE], "reasoning": REASONING},
    # An http:// entry alone: does it cover ws:// on the same host and port?
    3: {"allowedDomains": [HTTP_PORT], "reasoning": REASONING},
    # A ws:// entry alone: does it cover fetch() over http:// on the same host and port?
    4: {"allowedDomains": [WS_PORT], "reasoning": REASONING},
    # Bare and port entries in both lists, the shape a local MCP bridge plugin uses: the baseline.
    5: {
        "allowedDomains": [HTTP_BARE, HTTP_PORT, WS_BARE, WS_PORT],
        "reasoning": REASONING,
        "devAllowedDomains": [HTTP_BARE, HTTP_PORT, WS_BARE, WS_PORT],
    },
}


def replace_line(text: str, name: str, pattern: str, line: str) -> str:
    new, count = re.subn(pattern, lambda m: m.group(1) + line, text, flags=re.M)
    if count != 1:
        raise SystemExit(f"{name}: expected one line matching {pattern!r}, found {count}")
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
    parser.add_argument("stage", type=int, choices=sorted(STAGES))
    parser.add_argument("--resume-from", type=Path, help="an earlier run's JSON whose checks the next run starts from")
    args = parser.parse_args()

    network_access = STAGES[args.stage]
    resume = read_resume(args.resume_from) if args.resume_from and args.stage > 1 else None

    # Build every file in memory first and write each one once, with manifest.json last, so a run that hot
    # reload starts mid-write sees as few half-staged files as possible.
    code, ui = HERE / "code.js", HERE / "ui.html"
    code_text, ui_text = code.read_text(encoding="utf-8"), ui.read_text(encoding="utf-8")
    code_text = replace_line(code_text, "code.js", r"^(\s*)var BUILD = \{.*\};$",
                             f"var BUILD = {{ stage: {args.stage}, file: 'code.js' }};")
    code_text = replace_line(code_text, "code.js", r"^(\s*)var STAGED_NETWORK_ACCESS = .*;$",
                             f"var STAGED_NETWORK_ACCESS = {json.dumps(network_access, ensure_ascii=False)};")
    code_text = replace_line(code_text, "code.js", r"^(\s*)var RESUME = .*;$",
                             f"var RESUME = {json.dumps(resume, ensure_ascii=False) if resume is not None else 'null'};")
    ui_text = replace_line(ui_text, "ui.html", r"^(\s*)var UI_BUILD = \{.*\};$",
                           f"var UI_BUILD = {{ stage: {args.stage}, file: 'ui.html' }};")

    manifest = dict(BASE)
    manifest["networkAccess"] = network_access
    code.write_text(code_text, encoding="utf-8")
    ui.write_text(ui_text, encoding="utf-8")
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Staged {args.stage}: networkAccess={json.dumps(network_access)}")


if __name__ == "__main__":
    main()
