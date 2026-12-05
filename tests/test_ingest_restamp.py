import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.ingest import extract_probe_json, ingest_probe_output  # noqa: E402
from scripts.restamp import restamp_notes  # noqa: E402


def write_file(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


class IngestAndRestampTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        probe_src = (ROOT_DIR / "probes" / "sandbox-and-loader.js").read_text(encoding="utf-8")
        start = probe_src.index("// Self-check block:")
        end = probe_src.index("// End self-check block") + len("// End self-check block")
        self.self_check_block = probe_src[start:end]

        write_file(
            self.root / "probes/sample.js",
            "// 1. Check A\n"
            "results.checks.checkA = { ok: true };\n"
            "// 2. Check B\n"
            "results.checks.checkB = { ok: true };\n\n"
            "var PROBE = 'sample';\n"
            "var EXPECTED = { checkA: { ok: true }, checkB: { ok: true } };\n"
            + self.self_check_block
            + "\n",
        )
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Entry A\n\n"
            "- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design\n"
            "- **Probe:** [`probes/sample.js#L1`](../probes/sample.js#L1) (`checkA`)\n\n"
            "### Entry B\n\n"
            "- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design\n"
            "- **Probe:** [`probes/sample.js#L3`](../probes/sample.js#L3) (`checkB`)\n",
        )

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_ingest_rejects_bad_probe_output(self) -> None:
        with self.assertRaises(ValueError):
            ingest_probe_output(
                {"meta": {"probe": "sample"}, "scratchCleanupOk": False, "checks": {}},
                root=self.root,
                version="126.13.0",
                host="fresh dev plugin",
                run_date="2026-12-10",
                skip_node=True,
            )
        with self.assertRaises(ValueError):
            ingest_probe_output(
                {"meta": {"probe": "unknown"}, "scratchCleanupOk": True, "checks": {"a": 1}},
                root=self.root,
                version="126.13.0",
                host="fresh dev plugin",
                run_date="2026-12-10",
                skip_node=True,
            )
        # Reject empty checks
        with self.assertRaises(ValueError):
            ingest_probe_output(
                {"meta": {"probe": "sample"}, "scratchCleanupOk": True, "checks": {}},
                root=self.root,
                version="126.13.0",
                host="fresh dev plugin",
                run_date="2026-12-10",
                skip_node=True,
            )
        # Reject re-wrapping an already-wrapped results envelope
        with self.assertRaises(ValueError):
            ingest_probe_output(
                {
                    "figmaDesktopVersion": "126.12.8",
                    "runDate": "2026-12-04",
                    "host": "fresh dev plugin",
                    "output": {"meta": {"probe": "sample"}, "scratchCleanupOk": True, "checks": {"checkA": {"ok": True}}},
                },
                root=self.root,
                version="999.0.0",
                host="fresh dev plugin",
                run_date="2027-01-01",
                skip_node=True,
            )

    def test_extract_probe_json_rejects_multiple_objects(self) -> None:
        multi = '{"meta": {"probe": "a"}, "checks": {}}\n{"meta": {"probe": "b"}, "checks": {}}'
        with self.assertRaises(ValueError):
            extract_probe_json(multi)

    def test_extract_probe_json_handles_noisy_devtools_console(self) -> None:
        noisy = (
            "compiled_wasm.js.br:2 Canvas2D warning\n"
            "vendor-abc.min.js.br:144 {\n"
            '  "meta": { "probe": "sample" },\n'
            '  "checks": { "checkA": { "ok": true } },\n'
            '  "scratchCleanupOk": true\n'
            "}\n"
            "trailing noise\n"
        )
        parsed = extract_probe_json(noisy)
        self.assertEqual(parsed["meta"]["probe"], "sample")
        self.assertTrue(parsed["scratchCleanupOk"])

    def test_ingest_dry_run_and_write(self) -> None:
        raw = {
            "meta": {"probe": "sample"},
            "scratchCleanupOk": True,
            "checks": {"checkA": {"ok": True}, "checkB": {"ok": True}},
        }
        dry = ingest_probe_output(
            raw,
            root=self.root,
            version="126.13.0",
            host="fresh dev plugin",
            run_date="2026-12-10",
            plan="Pro Plan",
            dry_run=True,
            skip_node=True,
        )
        self.assertFalse(dry["written"])
        self.assertFalse((self.root / "probes/results/sample.json").exists())

        res = ingest_probe_output(
            raw,
            root=self.root,
            version="126.13.0",
            host="fresh dev plugin",
            run_date="2026-12-10",
            plan="Pro Plan",
            dry_run=False,
            skip_node=True,
        )
        self.assertTrue(res["written"])
        saved = json.loads((self.root / "probes/results/sample.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["figmaDesktopVersion"], "126.13.0")
        self.assertEqual(saved["runDate"], "2026-12-10")
        self.assertEqual(saved["figmaPlan"], "Pro Plan")
        self.assertEqual(saved["output"]["meta"]["probe"], "sample")

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_restamp_updates_clean_entries_and_holds_back_drifted(self) -> None:
        raw = {
            "meta": {"probe": "sample"},
            "scratchCleanupOk": True,
            "checks": {
                "checkA": {"ok": True},
                "checkB": {"ok": False},
            },
        }
        ingest_probe_output(
            raw,
            root=self.root,
            version="126.13.0",
            host="fresh dev plugin",
            run_date="2026-12-10",
            dry_run=False,
            skip_node=False,
        )

        # Dry run must not touch the file
        before = (self.root / "notes/sample.md").read_text(encoding="utf-8")
        dry_report = restamp_notes(self.root, write=False, skip_node=False)
        self.assertEqual(len(dry_report["updated"]), 1)
        self.assertEqual(dry_report["updated"][0]["heading"], "Entry A")
        self.assertEqual(len(dry_report["held_back"]), 1)
        self.assertEqual(dry_report["held_back"][0]["heading"], "Entry B")
        self.assertIn("drifted", dry_report["held_back"][0]["reason"])
        self.assertEqual((self.root / "notes/sample.md").read_text(encoding="utf-8"), before)

        # Write updates Entry A and leaves Entry B untouched
        restamp_notes(self.root, write=True, skip_node=False)
        after = (self.root / "notes/sample.md").read_text(encoding="utf-8")
        self.assertIn("2026-12-10 · Figma Desktop 126.13.0 (Plugin API 1.0.0) · Design", after)
        self.assertIn("2026-12-04 · Figma Desktop 126.12.8 (Plugin API 1.0.0) · Design", after)

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_restamp_holds_back_no_expectation_checks(self) -> None:
        write_file(
            self.root / "probes/sample.js",
            "// 1. Check A\n"
            "results.checks.checkA = { ok: true };\n"
            "// 2. Plan-tier check without EXPECTED\n"
            "results.checks.modeLimit = { limit: 10 };\n\n"
            "var PROBE = 'sample';\n"
            "var EXPECTED = { checkA: { ok: true } };\n"
            + self.self_check_block
            + "\n",
        )
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Plan-tier entry\n\n"
            "- **Live-probed:** 2026-12-04 · Figma Desktop 126.12.8 · Design\n"
            "- **Probe:** [`probes/sample.js#L3`](../probes/sample.js#L3) (`modeLimit`)\n",
        )
        ingest_probe_output(
            {
                "meta": {"probe": "sample"},
                "scratchCleanupOk": True,
                "checks": {"checkA": {"ok": True}, "modeLimit": {"limit": 999}},
            },
            root=self.root,
            version="127.0.0",
            host="fresh dev plugin",
            run_date="2026-12-20",
            dry_run=False,
            skip_node=False,
        )
        report = restamp_notes(self.root, write=False, skip_node=False)
        self.assertEqual(len(report["updated"]), 0)
        self.assertEqual(len(report["held_back"]), 1)
        self.assertIn("no EXPECTED", report["held_back"][0]["reason"])


if __name__ == "__main__":
    unittest.main()
