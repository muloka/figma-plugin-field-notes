#!/usr/bin/env python3
"""Update Live-probed stamps in notes/*.md for entries whose checks replay cleanly."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.check import (  # noqa: E402
    LIVE_PROBED_STAMP_RE,
    PLAN_TIER_NO_EXPECTATION,
    PROBE_ANY_LINK_RE,
    PROBE_BULLET_RE,
    VERSION_RE,
    parse_probe_bullet_bindings,
    probe_js_for_stem,
    replay_probe_results,
    result_stems_for_probe_rel,
)

_STAMP_REPLACE_RE = re.compile(
    r"^(- \*\*Live-probed:\*\* )(\d{4}-\d{2}-\d{2})(\s*·\s*Figma Desktop )([^\s(·]+)(.*)$"
)


def _evaluate_results(
    root: Path,
    skip_node: bool = False,
) -> dict[str, dict[str, Any]]:
    results_dir = root / "probes" / "results"
    node_bin: str | None = None
    if not skip_node:
        node_bin = shutil.which("node")
        if not node_bin:
            raise RuntimeError(
                "node not found on PATH: install Node.js or pass --skip-node explicitly"
            )
    status_by_stem: dict[str, dict[str, Any]] = {}
    if not results_dir.is_dir():
        return status_by_stem

    for res_path in sorted(results_dir.glob("*.json")):
        stem = res_path.stem
        try:
            data = json.loads(res_path.read_text(encoding="utf-8"))
        except Exception as exc:  # noqa: BLE001
            status_by_stem[stem] = {"error": f"invalid JSON ({exc})"}
            continue

        if not isinstance(data, dict):
            status_by_stem[stem] = {"error": "top-level JSON must be an object"}
            continue

        output = data.get("output")
        checks = output.get("checks") if isinstance(output, dict) else None
        available = set(checks.keys()) if isinstance(checks, dict) else set()
        drifted: set[str] = set()
        no_expectation: set[str] = set()
        replay_error: str | None = None

        probe_js = probe_js_for_stem(root, stem)
        if node_bin and probe_js is not None:
            replay = replay_probe_results(probe_js, data, node_bin=node_bin)
            if "error" in replay:
                replay_error = replay["error"]
            elif "skipped" in replay:
                # A skipped replay (e.g. no EXPECTED) vouches for nothing
                replay_error = f"replay against EXPECTED was skipped ({replay['skipped']})"
            elif "summary" in replay:
                summary = replay["summary"]
                drifted.update(summary.get("behaviorDrift") or [])
                drifted.update(summary.get("messageDrift") or [])
                no_expectation.update(summary.get("noExpectation") or [])
        elif isinstance(output, dict) and isinstance(output.get("summary"), dict):
            summary = output["summary"]
            drifted.update(summary.get("behaviorDrift") or [])
            drifted.update(summary.get("messageDrift") or [])
            no_expectation.update(summary.get("noExpectation") or [])

        status_by_stem[stem] = {
            "version": data.get("figmaDesktopVersion"),
            "runDate": data.get("runDate"),
            "available": available,
            "drifted": drifted,
            "no_expectation": no_expectation,
            "error": replay_error,
        }

    return status_by_stem


def restamp_notes(
    root: Path,
    *,
    write: bool = False,
    skip_node: bool = False,
) -> dict[str, list[dict[str, Any]]]:
    """Compute (and optionally apply) safe Live-probed stamp updates across notes/*.md."""
    status_by_stem = _evaluate_results(root, skip_node=skip_node)
    report: dict[str, list[dict[str, Any]]] = {
        "updated": [],
        "unchanged": [],
        "held_back": [],
        "manual_review": [],
    }

    notes_dir = root / "notes"
    if not notes_dir.is_dir():
        return report

    for note_path in sorted(notes_dir.glob("*.md")):
        rel = note_path.relative_to(root).as_posix()
        raw_lines = note_path.read_text(encoding="utf-8").splitlines(keepends=True)
        plain_lines = [ln.rstrip("\r\n") for ln in raw_lines]

        # Identify fenced lines so headings inside fences are ignored.
        in_fence: list[bool] = []
        fence_char: str | None = None
        for line in plain_lines:
            stripped = line.lstrip()
            if fence_char is None:
                if stripped.startswith("```"):
                    fence_char = "`"
                    in_fence.append(True)
                    continue
                if stripped.startswith("~~~"):
                    fence_char = "~"
                    in_fence.append(True)
                    continue
                in_fence.append(False)
            else:
                in_fence.append(True)
                if stripped.startswith(fence_char * 3):
                    fence_char = None

        # Group ### entries with their 0-based line indices.
        entries: list[tuple[int, str, list[int]]] = []
        current: tuple[int, str, list[int]] | None = None
        for idx, line in enumerate(plain_lines):
            if in_fence[idx]:
                continue
            if line.startswith("### "):
                if current is not None:
                    entries.append(current)
                current = (idx, line[4:].strip(), [])
            elif line.startswith("# ") or line.startswith("## "):
                if current is not None:
                    entries.append(current)
                    current = None
            elif current is not None:
                current[2].append(idx)
        if current is not None:
            entries.append(current)

        modified = False
        for _, heading, body_indices in entries:
            live_indices = [i for i in body_indices if LIVE_PROBED_STAMP_RE.match(plain_lines[i])]
            if not live_indices:
                continue

            stray_links = [
                i + 1
                for i in body_indices
                if not in_fence[i]
                and PROBE_ANY_LINK_RE.search(plain_lines[i])
                and not PROBE_BULLET_RE.match(plain_lines[i])
            ]
            if stray_links:
                report["held_back"].append(
                    {
                        "note": rel,
                        "heading": heading,
                        "reason": f"probe link outside the '- **Probe:**' bullet line (line(s) {stray_links}); run scripts/check.py",
                    }
                )
                continue

            bindings: list[tuple[str, str]] = []
            for i in body_indices:
                if PROBE_BULLET_RE.match(plain_lines[i]):
                    for probe_rel, _, keys in parse_probe_bullet_bindings(plain_lines[i]):
                        for stem in result_stems_for_probe_rel(root, probe_rel):
                            for key in keys:
                                bindings.append((stem, key))

            if not bindings:
                report["held_back"].append(
                    {
                        "note": rel,
                        "heading": heading,
                        "reason": "no bound probe checks on '- **Probe:**' bullet",
                    }
                )
                continue

            reasons: list[str] = []
            plan_tier_reasons: list[str] = []
            versions: set[str] = set()
            dates: set[str] = set()
            for stem, key in bindings:
                st = status_by_stem.get(stem)
                if st is None:
                    reasons.append(f"missing probes/results/{stem}.json")
                    continue
                if st.get("error"):
                    reasons.append(f"{stem}: {st['error']}")
                    continue
                if key not in st["available"]:
                    reasons.append(f"{stem}.{key} missing from results")
                elif key in st["drifted"]:
                    reasons.append(f"{stem}.{key} drifted")
                elif key in st.get("no_expectation", set()):
                    if (stem, key) in PLAN_TIER_NO_EXPECTATION:
                        plan_tier_reasons.append(
                            f"{stem}.{key} is plan-tier and has no EXPECTED baseline by design (check its stamp by hand)"
                        )
                    else:
                        reasons.append(f"{stem}.{key} has no EXPECTED baseline (manual review required)")
                if isinstance(st.get("version"), str):
                    versions.add(st["version"])
                if isinstance(st.get("runDate"), str):
                    dates.add(st["runDate"])

            if not reasons and (len(versions) != 1 or len(dates) != 1):
                reasons.append(
                    f"linked probes disagree on version/date (versions={sorted(versions)}, dates={sorted(dates)})"
                )
            bad_versions = sorted(v for v in versions if not VERSION_RE.match(v))
            if bad_versions:
                reasons.append(
                    f"results figmaDesktopVersion {bad_versions} is not digits and dots like '126.12.8'"
                )

            if reasons:
                report["held_back"].append(
                    {
                        "note": rel,
                        "heading": heading,
                        "reason": "; ".join(sorted(set(reasons))),
                    }
                )
                continue
            if plan_tier_reasons:
                report["manual_review"].append(
                    {
                        "note": rel,
                        "heading": heading,
                        "reason": "; ".join(sorted(set(plan_tier_reasons))),
                    }
                )
                continue

            target_version = next(iter(versions))
            target_date = next(iter(dates))

            for live_idx in live_indices:
                line = plain_lines[live_idx]
                m = _STAMP_REPLACE_RE.match(line)
                if not m:
                    continue
                old_date, old_version = m.group(2), m.group(4)
                if old_date == target_date and old_version == target_version:
                    report["unchanged"].append(
                        {
                            "note": rel,
                            "heading": heading,
                            "date": target_date,
                            "version": target_version,
                        }
                    )
                    continue

                eol = raw_lines[live_idx][len(line) :]
                new_line = f"{m.group(1)}{target_date}{m.group(3)}{target_version}{m.group(5)}"
                raw_lines[live_idx] = new_line + eol
                modified = True
                report["updated"].append(
                    {
                        "note": rel,
                        "heading": heading,
                        "from": f"{old_date} / {old_version}",
                        "to": f"{target_date} / {target_version}",
                    }
                )

        if write and modified:
            note_path.write_text("".join(raw_lines), encoding="utf-8")

    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Restamp Live-probed entries in notes/*.md whose probe checks replay cleanly."
    )
    parser.add_argument(
        "--write",
        action="store_true",
        help="Write updated stamps to notes/*.md (default: dry-run preview).",
    )
    parser.add_argument(
        "--skip-node",
        action="store_true",
        help="Skip Node replay and inspect stored output.summary instead.",
    )
    parser.add_argument(
        "--root",
        type=Path,
        default=ROOT_DIR,
        help="Repository root directory.",
    )
    args = parser.parse_args(argv)

    report = restamp_notes(args.root, write=args.write, skip_node=args.skip_node)
    mode = "Applied" if args.write else "Dry-run"
    print(
        f"{mode}: {len(report['updated'])} updated, "
        f"{len(report['unchanged'])} already current, "
        f"{len(report['held_back'])} held back, "
        f"{len(report['manual_review'])} left for manual review"
    )
    for item in report["updated"]:
        print(f"  UPDATE {item['note']} :: {item['heading']} ({item['from']} -> {item['to']})")
    for item in report["held_back"]:
        print(f"  HELD   {item['note']} :: {item['heading']} — {item['reason']}")
    for item in report["manual_review"]:
        print(f"  MANUAL {item['note']} :: {item['heading']} — {item['reason']}")

    return 1 if report["held_back"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
