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

    def _extra_without_guards(self, case: str, replace: dict) -> list[tuple[str, int, str]]:
        """Run a fixture with some rules' guards replaced; return the findings it doesn't expect."""
        # Check the ids before changing anything, so a misspelled id can't leave other guards changed
        self.assertLessEqual(set(replace), {rule.id for rule in RULES})
        saved = {}
        try:
            for rule in RULES:
                if rule.id in replace:
                    saved[rule.id] = rule.data["guard"]
                    rule.data["guard"] = replace[rule.id](rule.data["guard"])
            actual, expected = run_fixture(FIXTURES_DIR / case)
        finally:
            for rule in RULES:
                if rule.id in saved:
                    rule.data["guard"] = saved[rule.id]
        return [(f["path"], f["line"], f["id"]) for f in actual if f not in expected["findings"]]

    def test_fixture_runner_fails_when_the_feature_check_guards_are_removed(self) -> None:
        # Negative control: without the typeof, import.meta and own-crypto guards, checked globals are flagged again
        ids = [
            "worker-global-text-encoder",
            "worker-global-text-decoder",
            "worker-global-url",
            "worker-global-url-search-params",
            "worker-global-structured-clone",
            "worker-global-crypto",
        ]
        extra = self._extra_without_guards("worker-missing-globals-safe", {i: lambda g: None for i in ids})
        self.assertEqual(
            extra,
            [
                ("code.js", 4, "worker-global-text-encoder"),
                ("code.js", 7, "worker-global-text-decoder"),
                ("code.js", 12, "worker-global-structured-clone"),
                ("code.js", 14, "worker-global-crypto"),
                ("code.js", 15, "worker-global-url"),
                ("crypto-check.js", 3, "worker-global-crypto"),
                ("ids.test.js", 4, "worker-global-crypto"),
                ("lookalikes.js", 7, "worker-global-crypto"),
                ("lookalikes.js", 9, "worker-global-url-search-params"),
                # each typeof form, and the other globalThis.crypto checks
                ("more.js", 2, "worker-global-text-encoder"),
                ("more.js", 3, "worker-global-text-decoder"),
                ("more.js", 4, "worker-global-url"),
                ("more.js", 5, "worker-global-url-search-params"),
                ("more.js", 7, "worker-global-crypto"),
                ("more.js", 8, "worker-global-crypto"),
                # classes and crypto imported from Node's own modules, more than 10 lines above
                ("node-modules.test.js", 14, "worker-global-text-encoder"),
                ("node-modules.test.js", 15, "worker-global-text-decoder"),
                ("node-modules.test.js", 16, "worker-global-url"),
                ("node-modules.test.js", 17, "worker-global-url-search-params"),
                ("node-modules.test.js", 18, "worker-global-crypto"),
                ("node-modules.test.js", 21, "worker-global-structured-clone"),
                ("vite.config.js", 3, "worker-global-url"),
            ],
        )

    def test_fixture_runner_fails_when_the_websocket_import_guard_is_removed(self) -> None:
        # Negative control: without the project-wide import guard, Node code's new WebSocket() is flagged
        extra = self._extra_without_guards("worker-missing-globals-safe", {"worker-global-browser-class": lambda g: None})
        self.assertEqual(extra, [("server.js", 3, "worker-global-browser-class")])

    def test_fixture_runner_fails_when_the_literal_spread_guard_is_removed(self) -> None:
        # Negative control: keeping only the field guard flags a literal whose spread may carry the field
        ids = ["effect-missing-visible", "gradient-missing-transform", "image-paint-missing-scale-mode", "vector-path-missing-winding-rule"]
        for rule in RULES:
            if rule.id in ids:
                self.assertEqual(rule.data["guard"]["params"]["guards"][-1]["params"]["text"], "...")
        extra = self._extra_without_guards(
            "paint-literals-and-hyperlinks-safe", {i: lambda g: g["params"]["guards"][0] for i in ids}
        )
        self.assertEqual(
            extra,
            [
                ("code.js", 4, "effect-missing-visible"),
                ("code.js", 15, "gradient-missing-transform"),
                ("code.js", 16, "image-paint-missing-scale-mode"),
                ("code.js", 17, "vector-path-missing-winding-rule"),
            ],
        )

    def test_fixture_runner_fails_when_the_is_in_document_guard_is_removed(self) -> None:
        # Negative control: without the project-wide isInDocument guard, the filtered call is flagged
        extra = self._extra_without_guards("slots-safe", {"get-instances-outside-document": lambda g: None})
        self.assertEqual(extra, [("code.js", 5, "get-instances-outside-document")])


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

    def test_messages_name_the_global_the_node_and_the_field(self) -> None:
        def messages(case: str) -> dict[int, str]:
            found = lint_paths([FIXTURES_DIR / case], base_dir=FIXTURES_DIR / case)
            return {f.line: f.message for f in found if f.path == "code.js"}

        globals_ = messages("worker-missing-globals")
        self.assertTrue(globals_[3].startswith("TextEncoder is undefined in code.js"))
        self.assertTrue(globals_[4].startswith("TextDecoder is undefined in code.js"))
        self.assertTrue(globals_[9].startswith("URLSearchParams is undefined in code.js"))
        self.assertIn("so crypto.randomUUID throws", globals_[11])
        self.assertIn("so crypto.subtle throws", globals_[15])
        self.assertIn("hash or encrypt with a pure-JS library", globals_[15])
        self.assertTrue(globals_[13].startswith("WebSocket is undefined in code.js"))
        layout = messages("layout-and-bindings")
        self.assertTrue(layout[5].startswith("child.layoutSizingHorizontal = 'FILL' further down"))
        self.assertIn("call parent.appendChild(child) first", layout[5])
        self.assertTrue(layout[9].startswith("label.layoutSizingVertical = 'FILL'"))
        self.assertIn("pass null for topLeftRadius", layout[14])
        self.assertIn("pass null for strokeTopWeight", layout[15])
        close = messages("plugin-data-and-close-plugin")
        self.assertIn("at the top level, where return doesn't compile", close[9])

    def test_websocket_import_guard_reads_each_import_form(self) -> None:
        # A Node file that imports WebSocket at run time hides new WebSocket() everywhere; a type-only import doesn't
        forms = {
            "const WebSocket = require('ws');": False,
            "const { WebSocket } = require('ws');": False,
            "import WebSocket from 'ws';": False,
            "import * as WebSocket from 'ws';": False,
            "import {\n  WebSocket,\n  WebSocketServer\n} from 'ws';": False,
            "import ws, { WebSocket } from 'ws';": False,
            "import type { WebSocket } from 'ws';": True,
            "import { WebSocketServer } from 'ws';": True,
        }
        for i, (line, flagged) in enumerate(forms.items()):
            with self.subTest(form=line):
                root = self.root / f"case{i}"
                write_file(root / "code.js", "figma.notify('x');\nconst ws = new WebSocket(url);\n")
                write_file(root / "server.ts", line + "\n")
                ids = [f.id for f in lint_paths([root], base_dir=root)]
                self.assertEqual("worker-global-browser-class" in ids, flagged)

    def test_typeof_check_counts_up_to_10_lines_above(self) -> None:
        for gap, flagged in ((9, False), (10, True)):
            with self.subTest(lines_between=gap):
                root = self.root / f"typeof{gap}"
                filler = "figma.notify('x');\n" * gap
                write_file(root / "code.js", "if (typeof URL === 'function') {\n" + filler + "  const u = new URL(s);\n}\n")
                ids = [f.id for f in lint_paths([root], base_dir=root)]
                self.assertEqual("worker-global-url" in ids, flagged)

    def test_fill_before_append_looks_800_characters_ahead(self) -> None:
        # FILL set within the window is flagged; past it, it isn't
        for filler, flagged in ((700, True), (900, False)):
            with self.subTest(filler=filler):
                root = self.root / f"fill{filler}"
                pad = "x".join(["a"] * (filler // 2))
                write_file(
                    root / "code.js",
                    f"const card = figma.createFrame();\nconst pad = '{pad}';\ncard.layoutSizingHorizontal = 'FILL';\n",
                )
                ids = [f.id for f in lint_paths([root], base_dir=root)]
                self.assertEqual("fill-before-append" in ids, flagged)

    def test_reset_slot_read_looks_800_characters_ahead(self) -> None:
        # A read of the children within the window is flagged; past it, it isn't
        for filler, flagged in ((700, True), (900, False)):
            with self.subTest(filler=filler):
                root = self.root / f"reset{filler}"
                pad = "x".join(["a"] * (filler // 2))
                write_file(root / "code.js", f"slot.resetSlot();\nconst pad = '{pad}';\nfigma.notify(slot.children[0].name);\n")
                ids = [f.id for f in lint_paths([root], base_dir=root)]
                self.assertEqual("reset-slot-removed-child" in ids, flagged)

    def test_reset_slot_skips_a_removed_check_up_to_200_characters_after_the_read(self) -> None:
        for filler, flagged in ((100, False), (300, True)):
            with self.subTest(filler=filler):
                root = self.root / f"removed{filler}"
                pad = "x".join(["a"] * (filler // 2))
                write_file(
                    root / "code.js",
                    f"slot.resetSlot();\nconst names = slot.children.map((c) => c.name);\nconst pad = '{pad}';\n"
                    "if (names.length && figma.currentPage.selection[0].removed) figma.notify('gone');\n",
                )
                ids = [f.id for f in lint_paths([root], base_dir=root)]
                self.assertEqual("reset-slot-removed-child" in ids, flagged)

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
