#!/usr/bin/env python3
"""Ingest raw Figma Desktop probe console JSON into probes/results/<probe>.json."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.check import (  # noqa: E402
    DATE_RE,
    _format_drift_detail,
    probe_js_for_stem,
    replay_probe_results,
)


def extract_probe_json(raw_text: str) -> dict[str, Any]:
    """Parse probe JSON from clean input or noisy Figma DevTools console output."""
    try:
        parsed = json.loads(raw_text)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    decoder = json.JSONDecoder()
    candidates: list[dict[str, Any]] = []
    idx = 0
    while True:
        brace = raw_text.find("{", idx)
        if brace == -1:
            break
        try:
            obj, end = decoder.raw_decode(raw_text, brace)
        except json.JSONDecodeError:
            idx = brace + 1
            continue
        if isinstance(obj, dict) and (
            isinstance(obj.get("meta"), dict)
            or isinstance(obj.get("output"), dict)
        ):
            candidates.append(obj)
        idx = end

    if len(candidates) > 1:
        raise ValueError(
            f"found {len(candidates)} probe JSON objects in input; paste one probe run at a time"
        )
    if len(candidates) == 1:
        return candidates[0]
    raise ValueError("no valid probe JSON object found in input")


def _validate_raw_output(output: Any, root: Path) -> tuple[str | None, list[str]]:
    errors: list[str] = []
    if not isinstance(output, dict):
        return None, ["probe output must be a JSON object"]

    meta = output.get("meta")
    stem = meta.get("probe") if isinstance(meta, dict) else None
    if not isinstance(stem, str) or not stem.strip():
        errors.append("missing output.meta.probe")
        return None, errors

    if probe_js_for_stem(root, stem) is None:
        errors.append(f"unknown probe stem {stem!r} (no matching probes/{stem}.js or probes/{stem}/code.js)")

    if output.get("scratchCleanupOk") is not True:
        errors.append(f"output.scratchCleanupOk is {output.get('scratchCleanupOk')!r} (must be true)")
    if isinstance(meta, dict) and meta.get("timedOut"):
        errors.append("output.meta.timedOut is true")
    if isinstance(meta, dict) and meta.get("closedEarly"):
        errors.append("output.meta.closedEarly is true")
    if "fatalError" in output and output["fatalError"] is not None:
        errors.append(f"output contains fatalError: {output['fatalError']!r}")
    if "selfCheckError" in output and output["selfCheckError"] is not None:
        errors.append(f"output contains selfCheckError: {output['selfCheckError']!r}")

    checks = output.get("checks")
    if not isinstance(checks, dict) or len(checks) == 0:
        errors.append("output.checks must be a non-empty object")
    else:
        rp = checks.get("receivedPayloads")
        if isinstance(rp, dict):
            rp_actual = rp.get("actual") if isinstance(rp.get("actual"), dict) else rp
            missing = rp_actual.get("missingPayloads")
            if isinstance(missing, list) and len(missing) > 0:
                errors.append(f"output.checks.receivedPayloads.missingPayloads is non-empty: {missing!r}")

    return stem, errors


def ingest_probe_output(
    raw_data: dict[str, Any],
    *,
    root: Path,
    version: str,
    host: str,
    run_date: str,
    plan: str | None = None,
    dry_run: bool = False,
    skip_node: bool = False,
) -> dict[str, Any]:
    """Validate, wrap, replay, and (unless dry_run) write probes/results/<probe>.json."""
    if not version.strip():
        raise ValueError("version must be non-empty")
    if not host.strip():
        raise ValueError("host must be non-empty")
    if not DATE_RE.match(run_date):
        raise ValueError(f"run_date must match YYYY-MM-DD (got {run_date!r})")

    # Reject already-wrapped probes/results/ envelopes so old evidence cannot be silently relabeled.
    if isinstance(raw_data, dict) and isinstance(raw_data.get("output"), dict) and "figmaDesktopVersion" in raw_data:
        raise ValueError(
            "input is already a wrapped probes/results/ file; pass raw Figma console output instead"
        )
    output = raw_data

    stem, errors = _validate_raw_output(output, root)
    if errors or stem is None:
        raise ValueError("; ".join(errors))

    wrapped: dict[str, Any] = {
        "figmaDesktopVersion": version.strip(),
        "runDate": run_date,
        "host": host.strip(),
    }
    if plan is not None and plan.strip():
        wrapped["figmaPlan"] = plan.strip()
    wrapped["output"] = output

    replay: dict[str, Any] | None = None
    probe_js = probe_js_for_stem(root, stem)
    if not skip_node and probe_js is not None:
        replay = replay_probe_results(probe_js, wrapped)

    dest = root / "probes" / "results" / f"{stem}.json"
    if not dry_run:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(wrapped, indent=2) + "\n", encoding="utf-8")

    return {
        "stem": stem,
        "dest": dest,
        "wrapped": wrapped,
        "replay": replay,
        "written": not dry_run,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Wrap raw Figma Desktop probe console JSON into probes/results/<probe>.json and replay EXPECTED."
    )
    parser.add_argument(
        "input_file",
        nargs="?",
        default="-",
        help="Path to raw probe JSON file, or '-' to read from stdin (default: stdin).",
    )
    parser.add_argument(
        "--version",
        required=True,
        help="Figma Desktop version from the About dialog (e.g. 126.13.0).",
    )
    parser.add_argument(
        "--host",
        required=True,
        help="Host description (e.g. 'fresh dev plugin (probes/manifest.example.json)').",
    )
    parser.add_argument(
        "--date",
        default=dt.date.today().isoformat(),
        help="Run date in YYYY-MM-DD (default: today).",
    )
    parser.add_argument(
        "--plan",
        default=None,
        help="Optional Figma plan label (e.g. 'Pro Plan') for plan-tier checks like modeLimit.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and replay without writing probes/results/<probe>.json.",
    )
    parser.add_argument(
        "--skip-node",
        action="store_true",
        help="Skip Node replay against EXPECTED.",
    )
    parser.add_argument(
        "--fail-on-drift",
        action="store_true",
        help="Exit non-zero if replay detects behaviorDrift or messageDrift.",
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=ROOT_DIR,
        help="Repository root directory.",
    )
    args = parser.parse_args(argv)

    try:
        if args.input_file == "-":
            raw_text = sys.stdin.read()
        else:
            raw_text = Path(args.input_file).read_text(encoding="utf-8")
        raw_data = extract_probe_json(raw_text)
    except Exception as exc:  # noqa: BLE001
        print(f"ERROR: failed to read JSON input: {exc}", file=sys.stderr)
        return 1

    try:
        res = ingest_probe_output(
            raw_data,
            root=args.root,
            version=args.version,
            host=args.host,
            run_date=args.date,
            plan=args.plan,
            dry_run=args.dry_run,
            skip_node=args.skip_node,
        )
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    action = "Wrote" if res["written"] else "Validated (dry-run)"
    rel_dest = res["dest"].relative_to(args.root).as_posix()
    print(f"{action} {rel_dest} (Figma Desktop {args.version}, {args.date})")

    replay = res["replay"]
    has_drift = False
    if isinstance(replay, dict):
        if "error" in replay:
            print(f"WARNING: replay error: {replay['error']}", file=sys.stderr)
        elif "summary" in replay:
            s = replay["summary"]
            b_drift = s.get("behaviorDrift") or []
            m_drift = s.get("messageDrift") or []
            no_exp = s.get("noExpectation") or []
            print(
                f"Replay: {s.get('matched', 0)}/{s.get('total', 0)} matched"
                + (f", noExpectation={no_exp}" if no_exp else "")
            )
            if b_drift:
                has_drift = True
                print(f"DRIFT (behavior): {_format_drift_detail(replay, b_drift)}")
            if m_drift:
                has_drift = True
                print(f"DRIFT (message): {_format_drift_detail(replay, m_drift)}")

    if args.fail_on_drift and has_drift:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
