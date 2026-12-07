import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.lint_plugin import RULES, lint_paths  # noqa: E402

FIXTURES_DIR = ROOT_DIR / "rules" / "fixtures"


def write_file(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


def fixture_cases() -> list[Path]:
    return sorted(p for p in FIXTURES_DIR.iterdir() if p.is_dir())


def run_fixture(case: Path) -> tuple[list[dict], dict]:
    expected = json.loads((case / "expected.json").read_text(encoding="utf-8"))
    dynamic_page = expected.get("options", {}).get("dynamicPage")
    findings = lint_paths([case], dynamic_page_override=dynamic_page, base_dir=case)
    actual = [{"id": f.id, "rule": f.rule, "path": f.path, "line": f.line} for f in findings]
    return actual, expected


class SharedFixtureTests(unittest.TestCase):
    """rules/fixtures/<case>/expected.json is the contract every implementation of the rule file must meet."""

    def test_every_fixture_matches_its_expected_findings(self) -> None:
        cases = fixture_cases()
        self.assertGreaterEqual(len(cases), 7)
        for case in cases:
            with self.subTest(case=case.name):
                actual, expected = run_fixture(case)
                self.assertEqual(actual, expected["findings"])
                fired = {f["id"] for f in actual}
                self.assertFalse(fired & set(expected.get("negativeFor", [])))

    def test_fixture_runner_fails_when_a_guard_is_removed(self) -> None:
        # Negative control: dropping the figma.mixed guard must break the clean-plugin fixture
        rule = next(r for r in RULES if r.id == "mixed-font-load-direct")
        saved = rule.data["guard"]
        rule.data["guard"] = None
        try:
            actual, expected = run_fixture(FIXTURES_DIR / "clean-plugin")
        finally:
            rule.data["guard"] = saved
        self.assertNotEqual(actual, expected["findings"])
        self.assertIn("mixed-font-load-direct", {f["id"] for f in actual})

    def test_fixture_runner_fails_when_the_fresh_node_guard_is_removed(self) -> None:
        # Negative control: keeping only the figma.mixed guard flags the just-created nodes again
        rule = next(r for r in RULES if r.id == "mixed-font-load-direct")
        saved = rule.data["guard"]
        rule.data["guard"] = saved["params"]["guards"][0]
        try:
            actual, expected = run_fixture(FIXTURES_DIR / "fresh-text-nodes")
        finally:
            rule.data["guard"] = saved
        extra = [(f["path"], f["line"]) for f in actual if f not in expected["findings"]]
        self.assertEqual(
            extra, [("code.js", 4), ("code.js", 8), ("code.js", 12), ("code.js", 41), ("code.js", 52), ("label.ts", 3)]
        )

    def test_fixture_runner_fails_when_the_font_listing_guard_is_removed(self) -> None:
        # Negative control: without the listAvailableFontsAsync guard, loads from the font list are flagged again
        rule = next(r for r in RULES if r.id == "mixed-font-load-direct")
        saved = rule.data["guard"]
        rule.data["guard"] = {"kind": "anyOf", "params": {"guards": saved["params"]["guards"][:2]}}
        try:
            actual, expected = run_fixture(FIXTURES_DIR / "font-listing")
        finally:
            rule.data["guard"] = saved
        extra = [(f["path"], f["line"]) for f in actual if f not in expected["findings"]]
        self.assertEqual(extra, [("code.js", 5), ("code.js", 12), ("code.js", 23), ("code.js", 50)])

    def test_fixture_runner_fails_when_the_segments_guard_is_removed(self) -> None:
        # Negative control: without the getStyledTextSegments( guard, loads of segment fonts are flagged again
        rule = next(r for r in RULES if r.id == "mixed-font-load-direct")
        saved = rule.data["guard"]
        guards = saved["params"]["guards"]
        self.assertEqual(guards[-1]["params"]["text"], "getStyledTextSegments(")
        rule.data["guard"] = {"kind": "anyOf", "params": {"guards": guards[:-1]}}
        try:
            actual, expected = run_fixture(FIXTURES_DIR / "segment-font-loads")
        finally:
            rule.data["guard"] = saved
        extra = [(f["path"], f["line"]) for f in actual if f not in expected["findings"]]
        self.assertEqual(extra, [("code.js", 3), ("code.js", 18), ("code.js", 36)])

    def test_fixture_runner_fails_when_the_loadall_guard_scans_strings(self) -> None:
        # Negative control: with noComments, a string naming loadAllPagesAsync() silences the rule again
        rule = next(r for r in RULES if r.id == "documentchange-without-loadall")
        saved = rule.data["guard"]["params"]["scan"]
        rule.data["guard"]["params"]["scan"] = "noComments"
        try:
            actual, expected = run_fixture(FIXTURES_DIR / "loadall-in-string")
        finally:
            rule.data["guard"]["params"]["scan"] = saved
        self.assertEqual(actual, [])
        self.assertNotEqual(actual, expected["findings"])


class LintPluginTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_messages_fill_in_captured_names(self) -> None:
        findings = lint_paths([FIXTURES_DIR / "all-red-flags"], base_dir=FIXTURES_DIR / "all-red-flags")
        messages = {(f.id, f.line): f.message for f in findings}
        self.assertTrue(messages[("paint-bound-variable", 14)].startswith("setBoundVariable('fills', ...) throws"))
        self.assertIn("namespace 'my-kebab-ns' is invalid", messages[("shared-namespace-invalid", 15)])
        self.assertTrue(messages[("ui-web-storage", 6)].startswith("sessionStorage throws a SecurityError"))
        self.assertTrue(messages[("ui-nonsecure-crypto", 8)].startswith("crypto.subtle is undefined"))
        self.assertTrue(messages[("ui-nonsecure-crypto", 9)].startswith("crypto.randomUUID is undefined"))
        for f in findings:
            self.assertNotRegex(f.message, r"\{[A-Za-z]+\}", f)
            self.assertTrue(f.note.startswith("notes/") and f.entry, f)

    def test_string_id_messages_name_the_method(self) -> None:
        case = FIXTURES_DIR / "string-id-variable-methods"
        messages = {f.line: f.message for f in lint_paths([case], base_dir=case)}
        self.assertTrue(messages[14].startswith("setExplicitVariableModeForCollection() given a collection id throws"))
        self.assertTrue(messages[17].startswith("clearExplicitVariableModeForCollection() given a collection id throws"))
        self.assertNotIn(20, messages)

    def test_ignore_rule_accepts_shared_rule_ids_and_pattern_ids(self) -> None:
        case = FIXTURES_DIR / "all-red-flags"
        filtered = lint_paths(
            [case], base_dir=case, ignore_rules={"ui-blocked-storage", "dynamic-page-sync-api"}
        )
        self.assertNotIn("ui-blocked-storage", {f.rule for f in filtered})
        self.assertNotIn("dynamic-page-sync-api", {f.rule for f in filtered})

        only_one = lint_paths([case], base_dir=case, ignore_rules={"sync-get-node-by-id"})
        ids = {f.id for f in only_one}
        self.assertNotIn("sync-get-node-by-id", ids)
        self.assertIn("sync-get-style-by-id", ids)

    def test_documentchange_guard_sees_load_all_pages_in_another_worker_file(self) -> None:
        write_file(
            self.root / "manifest.json",
            json.dumps({"name": "Split", "main": "code.js", "documentAccess": "dynamic-page"}),
        )
        write_file(self.root / "code.js", "figma.on('documentchange', () => {});\n")
        self.assertEqual(
            [f.id for f in lint_paths([self.root], base_dir=self.root)], ["documentchange-without-loadall"]
        )
        write_file(self.root / "boot.js", "export async function boot() { await figma.loadAllPagesAsync(); }\n")
        self.assertEqual(lint_paths([self.root], base_dir=self.root), [])

    def test_symlink_pointing_outside_the_folder_does_not_crash(self) -> None:
        write_file(self.root / "outside/shared.js", "const n = figma.getNodeById('1:2');\n")
        write_file(self.root / "plugin/code.js", "const m = figma.getNodeById('3:4');\n")
        (self.root / "plugin/shared.js").symlink_to(self.root / "outside/shared.js")
        (self.root / "plugin/node_modules").mkdir()
        (self.root / "plugin/node_modules/dep.js").symlink_to(self.root / "outside/shared.js")
        findings = lint_paths([self.root / "plugin"], base_dir=self.root / "plugin")
        # The symlinked file is linted once under its real path; the one under node_modules is skipped
        self.assertEqual(sorted(f.line for f in findings), [1, 1])
        self.assertEqual(len({f.path for f in findings}), 2)


if __name__ == "__main__":
    unittest.main()
