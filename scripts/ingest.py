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
    PLAN_TIER_NO_EXPECTATION,
    VERSION_RE,
    _format_drift_detail,
    editor_type_problem,
    per_editor_stems,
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
    editor_problem = editor_type_problem(stem, meta, per_editor_stems(root))
    if editor_problem:
        errors.append(editor_problem)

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


def replay_problem(replay: dict[str, Any] | None, stem: str | None = None) -> str | None:
    """Describe why a replay doesn't vouch for the results (no run, error, skip, or drift), else None.

    With ``stem``, checks that have no EXPECTED entry also count (unless allowlisted in
    PLAN_TIER_NO_EXPECTATION), because scripts/check.py rejects them.
    """
    if replay is None:
        return "replay against EXPECTED did not run"
    if "error" in replay:
        return f"replay error: {replay['error']}"
    if "skipped" in replay:
        return f"replay against EXPECTED was skipped ({replay['skipped']})"
    summary = replay.get("summary") or {}
    parts = []
    b_drift = summary.get("behaviorDrift") or []
    m_drift = summary.get("messageDrift") or []
    if b_drift:
        parts.append(f"behavior drift: {_format_drift_detail(replay, b_drift)}")
    if m_drift:
        parts.append(f"message drift: {_format_drift_detail(replay, m_drift)}")
    if stem is not None:
        no_exp = [k for k in (summary.get("noExpectation") or []) if (stem, k) not in PLAN_TIER_NO_EXPECTATION]
        if no_exp:
            parts.append(f"checks with no EXPECTED entry: {', '.join(no_exp)}")
    return "; ".join(parts) or None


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
    fail_on_drift: bool = False,
) -> dict[str, Any]:
    """Validate, wrap, replay, and (unless dry_run, or fail_on_drift finds a problem) write probes/results/<probe>.json."""
    if not VERSION_RE.match(version.strip()):
        raise ValueError(
            f"version must be digits and dots as shown in Figma's About dialog, e.g. 126.12.8 (got {version!r})"
        )
    if fail_on_drift and skip_node:
        raise ValueError("fail_on_drift needs the Node replay; don't combine it with skip_node")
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

    blocked = replay_problem(replay, stem=stem) if fail_on_drift else None

    dest = root / "probes" / "results" / f"{stem}.json"
    written = not dry_run and blocked is None
    if written:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(wrapped, indent=2) + "\n", encoding="utf-8")

    return {
        "stem": stem,
        "dest": dest,
        "wrapped": wrapped,
        "replay": replay,
        "written": written,
        "blocked": blocked,
    }


def rewrap_results(root: Path, *, dry_run: bool = False) -> list[dict[str, Any]]:
    """Recompute each committed results file's {expected, drift} wrappers and summary.

    The wrappers and summary are derived from the probe's EXPECTED at the time it ran, so they go
    stale when EXPECTED is corrected later. This replays the committed `actual` values against the
    current EXPECTED and rewrites only the derived fields; every `actual` value is left as recorded.
    """
    report: list[dict[str, Any]] = []
    results_dir = root / "probes" / "results"
    for res_path in sorted(results_dir.glob("*.json")):
        rel = res_path.relative_to(root).as_posix()
        data = json.loads(res_path.read_text(encoding="utf-8"))
        probe_js = probe_js_for_stem(root, res_path.stem)
        output = data.get("output") if isinstance(data, dict) else None
        if probe_js is None or not isinstance(output, dict) or not isinstance(output.get("checks"), dict):
            report.append({"file": rel, "status": "skipped", "reason": "no probe or no output.checks"})
            continue
        replay = replay_probe_results(probe_js, data)
        if "summary" not in replay or not isinstance(replay.get("checks"), dict):
            report.append({"file": rel, "status": "skipped", "reason": replay_problem(replay) or "no replay"})
            continue

        def actual_of(entry: Any) -> Any:
            return entry.get("actual") if isinstance(entry, dict) and "drift" in entry else entry

        old_checks = output["checks"]
        new_checks = replay["checks"]
        for name, entry in old_checks.items():
            if name in new_checks and actual_of(entry) != actual_of(new_checks[name]):
                raise RuntimeError(f"{rel}: rewrap would change the recorded actual of {name!r}")

        if old_checks == new_checks and output.get("summary") == replay["summary"]:
            report.append({"file": rel, "status": "unchanged"})
            continue
        output["checks"] = new_checks
        output["summary"] = replay["summary"]
        if not dry_run:
            res_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
        report.append({"file": rel, "status": "rewrapped", "summary": replay["summary"]})
    return report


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
        help="Figma Desktop version from the About dialog (e.g. 126.13.0). Required unless --rewrap.",
    )
    parser.add_argument(
        "--host",
        help="Host description (e.g. 'fresh dev plugin (probes/manifest.example.json)'). Required unless --rewrap.",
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
        help="Don't write, and exit non-zero, if the replay drifts, errors, or is skipped.",
    )
    parser.add_argument(
        "--rewrap",
        action="store_true",
        help="Instead of ingesting, recompute every committed results file's {expected, drift} wrappers "
        "and summary against the current EXPECTED (recorded actual values are never changed).",
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=ROOT_DIR,
        help="Repository root directory.",
    )
    args = parser.parse_args(argv)

    if args.rewrap:
        try:
            report = rewrap_results(args.root, dry_run=args.dry_run)
        except RuntimeError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1
        for item in report:
            if item["status"] != "unchanged":
                print(f"{item['status'].upper():10} {item['file']}" + (f" ({item['reason']})" if "reason" in item else ""))
        changed = sum(1 for item in report if item["status"] == "rewrapped")
        print(f"{'Would rewrap' if args.dry_run else 'Rewrapped'} {changed} of {len(report)} results files")
        return 0

    if not args.version or not args.host:
        parser.error("--version and --host are required unless --rewrap is given")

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
            fail_on_drift=args.fail_on_drift,
        )
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if res["blocked"]:
        action = "NOT written (--fail-on-drift)"
    else:
        action = "Wrote" if res["written"] else "Validated (dry-run)"
    rel_dest = res["dest"].relative_to(args.root).as_posix()
    print(f"{action} {rel_dest} (Figma Desktop {args.version}, {args.date})")

    replay = res["replay"]
    has_drift = False
    if isinstance(replay, dict):
        if "error" in replay:
            print(f"WARNING: replay error: {replay['error']}", file=sys.stderr)
        elif "skipped" in replay:
            print(f"WARNING: replay against EXPECTED was skipped ({replay['skipped']})", file=sys.stderr)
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

    if res["blocked"]:
        print(f"ERROR: {res['blocked']}", file=sys.stderr)
        return 1
    if args.fail_on_drift and has_drift:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
