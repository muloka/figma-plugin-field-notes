import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.check import (  # noqa: E402
    IMPORT_SCANNER_RE,
    check_probes,
    check_repo,
    extract_html_scripts,
)
from scripts.lint_rules import entry_slugs, github_slug, validate_rules_file  # noqa: E402

SELF_CHECK_BLOCK = """// Self-check block: minimal test fixture
function finishProbe(results) { return results; }
// End self-check block
"""


def write_file(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


class CheckRepoTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self._build_valid_fixture()

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _build_valid_fixture(self) -> None:
        write_file(
            self.root / "SKILL.md",
            "---\nname: figma-plugin-field-notes\n---\n\n- [notes/sample.md](notes/sample.md)\n",
        )
        write_file(
            self.root / "README.md",
            "# Repo\n\n- [Sample](notes/sample.md)\n",
        )
        write_file(
            self.root / "probes/sample.js",
            "// Header\n"
            "// 1. First check\n"
            "try {\n"
            "  results.checks.check1 = { ok: true };\n"
            "} catch (e) {}\n"
            "\n"
            + SELF_CHECK_BLOCK,
        )
        write_file(
            self.root / "probes/ui-iframe/code.js",
            "// 1. Open UI\n"
            "figma.showUI(__html__);\n"
            "results.checks.uiCheck = { ok: true };\n"
            "\n"
            + SELF_CHECK_BLOCK,
        )
        write_file(
            self.root / "probes/ui-iframe/ui.html",
            "<!doctype html>\n"
            "<html><body><script>\n"
            "// 1. Origin check\n"
            "checks.originCheck = { ok: true };\n"
            "</script></body></html>\n",
        )
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "## Capability map\n\n"
            "| Feature | Behavior | Source |\n"
            "|---|---|---|\n"
            "| Sample | Works | probe: sample.js check1 |\n\n"
            "### Sample live-probed entry\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n"
            "- **Probe:** [`probes/sample.js#L2`](../probes/sample.js#L2) (`check1`)\n"
            "- **APIs:** `figma.getNodeByIdAsync`\n\n"
            "**What happens:** Works.\n",
        )

    def test_valid_fixture_passes(self) -> None:
        self.assertEqual(check_repo(self.root, skip_node=True), [])

    def test_html_inline_script_import_regex_fails(self) -> None:
        write_file(
            self.root / "probes/ui-iframe/ui.html",
            "<!doctype html>\n"
            "<html><body><script>\n"
            "// token-import\n"
            "// next\n"
            "var ok = true;\n"
            "</script></body></html>\n",
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("ui.html" in e and "import" in e for e in errors), errors)

    def test_probe_anchor_not_on_numbered_comment_fails(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Sample live-probed entry\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n"
            "- **Probe:** [`probes/sample.js#L3`](../probes/sample.js#L3)\n",
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("#L3" in e for e in errors), errors)

    def test_pending_live_probe_fails_default_and_passes_allow_pending(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Pending entry\n\n"
            "- **Pending live probe:** waiting on Figma Desktop run\n"
            "- **APIs:** none\n",
        )
        default_errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("Pending live probe" in e for e in default_errors), default_errors)
        self.assertEqual(check_repo(self.root, skip_node=True, allow_pending=True), [])

    def test_pending_or_malformed_provenance_fails_even_beside_valid_bullet(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "## Overview\n\n"
            "- **Pending live probe:** stray top-level pending note\n\n"
            "### Mixed entry\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.12.8\n"
            "- **Probe:** [`probes/sample.js#L2`](../probes/sample.js#L2) (`check1`)\n"
            "- **Pending live probe:** follow-up check\n"
            "- **Field-observed:** missing date\n",
        )
        errors = check_repo(self.root, skip_node=True)
        pending_errors = [e for e in errors if "Pending live probe" in e]
        self.assertEqual(len(pending_errors), 2, errors)
        self.assertTrue(any("Field-observed" in e for e in errors), errors)

        allowed_errors = check_repo(self.root, skip_node=True, allow_pending=True)
        self.assertFalse(any("Pending live probe" in e for e in allowed_errors), allowed_errors)
        self.assertTrue(any("Field-observed" in e for e in allowed_errors), allowed_errors)

    def test_live_probed_missing_probe_link_and_undated_field_observed_fail(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Entry A\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n\n"
            "### Entry B\n\n"
            "- **Field-observed:** Figma Desktop\n",
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("Entry A" in e and "Probe" in e for e in errors), errors)
        self.assertTrue(any("Entry B" in e and "Field-observed" in e for e in errors), errors)

    def test_apis_bullet_is_required_well_formed_and_in_the_header(self) -> None:
        head = (
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n"
            "- **Probe:** [`probes/sample.js#L2`](../probes/sample.js#L2) (`check1`)\n"
        )

        def errors_for(entry_body: str, before: str = "") -> list[str]:
            write_file(
                self.root / "notes/sample.md",
                "# Sample\n\n" + before + "### Entry\n\n" + entry_body + "\n**What happens:** Works.\n",
            )
            return [e for e in check_repo(self.root, skip_node=True) if "APIs" in e]

        # Accepted forms: a figma chain, Type.member, a type name, or 'none'
        for ok in (
            "`figma.variables.createVariable`, `ComponentNode.createInstance`, `VariableAlias`",
            "none",
        ):
            self.assertEqual(errors_for(head + f"- **APIs:** {ok}\n"), [], ok)

        self.assertTrue(any("missing '- **APIs:**'" in e for e in errors_for(head)))
        for bad, why in (
            ("figma.getNodeByIdAsync", "backticked"),
            ("`ComponentNode.createInstance()`", "without parentheses"),
            ("`createInstance`", "'Type.member'"),
            ("`figma.root`; `figma.mixed`", "backticked"),
            ("`figma.root`, `figma.root`", "more than once"),
            ("", "must read"),
        ):
            found = errors_for(head + f"- **APIs:** {bad}\n")
            self.assertTrue(any(why in e for e in found), (bad, found))

        two = errors_for(head + "- **APIs:** none\n- **APIs:** `figma.root`\n")
        self.assertTrue(any("keep one" in e for e in two), two)
        first = errors_for("- **APIs:** none\n" + head)
        self.assertTrue(any("after the provenance" in e for e in first), first)
        in_body = errors_for(head + "\n- **APIs:** none\n")
        self.assertTrue(any("after the provenance" in e for e in in_body), in_body)
        live, probe = head.splitlines(keepends=True)
        before_probe = errors_for(live + "- **APIs:** none\n\n" + probe)
        self.assertTrue(any("after the provenance" in e for e in before_probe), before_probe)
        stray = errors_for(head + "- **APIs:** none\n", before="## Overview\n\n- **APIs:** none\n\n")
        self.assertTrue(any("inside a '### ' entry" in e for e in stray), stray)

    def test_orphan_note_and_skill_over_100_lines_fail(self) -> None:
        write_file(
            self.root / "notes/orphan.md",
            "# Orphan\n\n"
            "### Orphan entry\n\n"
            "- **Field-observed:** 2026-12 · Figma Desktop\n",
        )
        write_file(
            self.root / "SKILL.md",
            "---\nname: figma-plugin-field-notes\n---\n"
            + "notes/sample.md\n"
            + ("line\n" * 97),
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("orphan.md" in e for e in errors), errors)
        self.assertTrue(any("SKILL.md" in e and "100" in e for e in errors), errors)

    def test_top_level_probe_calling_showui_fails(self) -> None:
        write_file(
            self.root / "probes/sample.js",
            "// Header\n"
            "// 1. First check\n"
            "figma.showUI(__html__);\n\n"
            + SELF_CHECK_BLOCK,
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("showUI" in e for e in errors), errors)

    def test_verified_bullet_fails_even_beside_live_probed(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Legacy bullet entry\n\n"
            "- **Verified:** 2026-12-03 · Old style\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n"
            "- **Probe:** [`probes/sample.js#L2`](../probes/sample.js#L2) (`check1`)\n",
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("Verified" in e for e in errors), errors)

    def test_probe_link_without_line_anchor_fails(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Folder link entry\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n"
            "- **Probe:** [`probes/ui-iframe/`](../probes/ui-iframe/)\n",
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("#L" in e for e in errors), errors)

    def test_headings_inside_code_fences_are_not_entries(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "### Valid entry with fence\n\n"
            "- **Field-observed:** 2026-12 · Figma Desktop\n"
            "- **APIs:** none\n\n"
            "```md\n"
            "### Not an entry\n"
            "- **Verified:** legacy inside fence\n"
            "| A | B |\n"
            "|---|---|\n"
            "| 1 | 2 |\n"
            "```\n",
        )
        self.assertEqual(check_repo(self.root, skip_node=True), [])

    def test_notes_table_without_source_column_fails(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "## Capability map\n\n"
            "| Feature | Behavior |\n"
            "|---|---|\n"
            "| Sample | Works |\n\n"
            "### Valid entry\n\n"
            "- **Field-observed:** 2026-12 · Figma Desktop\n",
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("Source" in e for e in errors), errors)

    def test_self_check_block_missing_or_different_fails(self) -> None:
        # Case A: probes/ui-iframe/code.js block differs by one character
        write_file(
            self.root / "probes/ui-iframe/code.js",
            "// 1. Open UI\n"
            "figma.showUI(__html__);\n\n"
            + SELF_CHECK_BLOCK.replace("return results;", "return  results;"),
        )
        errors_diff = check_repo(self.root, skip_node=True)
        self.assertTrue(any("self-check block" in e for e in errors_diff), errors_diff)

        # Case B: probes/sample.js has no block markers at all
        write_file(
            self.root / "probes/sample.js",
            "// Header\n// 1. First check\nvar x = 1;\n",
        )
        errors_missing = check_repo(self.root, skip_node=True)
        self.assertTrue(any("self-check block" in e for e in errors_missing), errors_missing)

    def test_scratch_runner_copy_is_ignored(self) -> None:
        write_file(
            self.root / "probes/probe.js",
            "figma.showUI(__html__);\n// import(\n",
        )
        self.assertEqual(check_repo(self.root, skip_node=True), [])

    def test_bad_results_file_fails(self) -> None:
        write_file(
            self.root / "probes/results/sample.json",
            json.dumps(
                {
                    "figmaDesktopVersion": "126.11.11",
                    "runDate": "2026-12-03",
                    "host": "fresh dev plugin",
                    "output": {
                        "meta": {"probe": "other", "timedOut": True, "closedEarly": True},
                        "scratchCleanupOk": False,
                        "fatalError": "",
                        "selfCheckError": "",
                        "checks": {
                            "receivedPayloads": {
                                "actual": {"missingPayloads": ["node"]}
                            },
                            "neverRan": {
                                "expected": {"ok": True},
                                "actual": None,
                                "drift": "behavior",
                                "mismatches": [
                                    {"path": "neverRan", "expected": "present", "actual": "missing"}
                                ],
                            },
                        },
                    },
                }
            ),
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("sample.json" in e and "meta.probe" in e for e in errors), errors)
        self.assertTrue(any("sample.json" in e and "scratchCleanupOk" in e for e in errors), errors)
        self.assertTrue(any("sample.json" in e and "fatalError" in e for e in errors), errors)
        self.assertTrue(any("sample.json" in e and "selfCheckError" in e for e in errors), errors)
        self.assertTrue(any("sample.json" in e and "timedOut" in e for e in errors), errors)
        self.assertTrue(any("sample.json" in e and "closedEarly" in e for e in errors), errors)
        self.assertTrue(any("sample.json" in e and "missingPayloads" in e for e in errors), errors)
        self.assertTrue(any("sample.json" in e and "neverRan" in e for e in errors), errors)
        self.assertTrue(any("ui-iframe.json" in e for e in errors), errors)

    def test_checker_edge_cases_indented_colon_tilde_fence_short_table_and_readme_orphan(self) -> None:
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "## Short table\n\n"
            "| A | B |\n"
            "|-|-|\n"
            "| 1 | 2 |\n\n"
            "### Entry with bypass attempts\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.12.8\n"
            "- **Probe:** [`probes/sample.js#L2`](../probes/sample.js#L2), [`probes/ui-iframe/`](../probes/ui-iframe/)\n"
            "  - **Verified:** indented legacy\n"
            "- **Verified**: colon outside bold\n"
            "- **Pending live probe**: colon outside bold\n\n"
            "~~~md\n"
            "### Inside tilde fence\n"
            "- **Verified:** ignored\n"
            "~~~\n",
        )
        write_file(self.root / "README.md", "")
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("Source" in e for e in errors), errors)
        self.assertEqual(len([e for e in errors if "Verified" in e]), 2, errors)
        self.assertTrue(any("Pending live probe" in e for e in errors), errors)
        self.assertTrue(any("#L" in e for e in errors), errors)
        self.assertTrue(any("README.md" in e and "sample.md" in e for e in errors), errors)
        self.assertFalse(any("Inside tilde fence" in e for e in errors), errors)

    def test_valid_results_files_pass(self) -> None:
        checks_by_stem = {
            "sample": {"check1": {"expected": {"ok": True}, "actual": {"ok": True}, "drift": None}},
            "ui-iframe": {"uiCheck": {"expected": {"ok": True}, "actual": {"ok": True}, "drift": None}},
        }
        for stem, checks in checks_by_stem.items():
            write_file(
                self.root / f"probes/results/{stem}.json",
                json.dumps(
                    {
                        "figmaDesktopVersion": "126.11.11",
                        "runDate": "2026-12-03",
                        "host": "fresh dev plugin",
                        "output": {
                            "meta": {"probe": stem},
                            "scratchCleanupOk": True,
                            "checks": checks,
                        },
                    }
                ),
            )
        self.assertEqual(check_repo(self.root, skip_node=True), [])

    def test_design_probe_results_from_another_editor_fail(self) -> None:
        def write_results(meta: dict[str, Any]) -> None:
            write_file(
                self.root / "probes/results/sample.json",
                json.dumps(
                    {
                        "figmaDesktopVersion": "126.12.8",
                        "runDate": "2026-12-05",
                        "host": "fresh dev plugin",
                        "output": {
                            "meta": meta,
                            "scratchCleanupOk": True,
                            "checks": {"check1": {"expected": {"ok": True}, "actual": {"ok": True}, "drift": None}},
                        },
                    }
                ),
            )

        # A Design-editor probe run in FigJam (e.g. the runner opened in a FigJam file) fails
        write_results({"probe": "sample", "editorType": "figjam"})
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(
            any("editorType is 'figjam'" in e and "Design-editor probe" in e for e in errors), errors
        )
        # A Design run, or a probe that doesn't report its editor, passes
        for meta in ({"probe": "sample", "editorType": "figma"}, {"probe": "sample"}):
            write_results(meta)
            errors = check_repo(self.root, skip_node=True)
            self.assertFalse([e for e in errors if "editorType" in e], (meta, errors))

    def test_probe_check_key_binding_table_source_and_version_parity(self) -> None:
        write_file(
            self.root / "probes/sample.js",
            "// Header\n"
            "// 1. First check\n"
            "results.checks.check1 = { ok: true };\n"
            "// 2. Second check\n"
            "results.checks.check2 = { ok: true };\n\n"
            + SELF_CHECK_BLOCK,
        )
        for stem, checks in (
            ("sample", {"check1": {"ok": True}, "check2": {"ok": True}}),
            ("ui-iframe", {"uiCheck": {"ok": True}}),
        ):
            write_file(
                self.root / f"probes/results/{stem}.json",
                json.dumps(
                    {
                        "figmaDesktopVersion": "126.12.8",
                        "runDate": "2026-12-04",
                        "host": "fresh dev plugin",
                        "output": {
                            "meta": {"probe": stem},
                            "scratchCleanupOk": True,
                            "checks": checks,
                        },
                    }
                ),
            )

        # Anchor points to section 1 (assigns check1) while claiming check2,
        # table Source cites missing check, and Live-probed date/version disagree with results.
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n"
            "## Capability map\n\n"
            "| Feature | Behavior | Source |\n"
            "|---|---|---|\n"
            "| Sample | Works | probe: sample.js ghostCheck |\n\n"
            "### Wrong check binding\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n"
            "- **Probe:** [`probes/sample.js#L2`](../probes/sample.js#L2) (`check2`)\n",
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("ghostCheck" in e for e in errors), errors)
        self.assertTrue(any("does not assign check 'check2'" in e for e in errors), errors)
        self.assertTrue(any("runDate" in e for e in errors), errors)
        self.assertTrue(any("figmaDesktopVersion" in e for e in errors), errors)

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_results_replay_catches_behavior_and_message_drift(self) -> None:
        probe_text = (ROOT_DIR / "probes" / "sandbox-and-loader.js").read_text(encoding="utf-8")
        start = probe_text.index("// Self-check block:")
        end = probe_text.index("// End self-check block") + len("// End self-check block")
        real_block = probe_text[start:end]

        write_file(
            self.root / "probes/sample.js",
            "// Header\n"
            "// 1. First check\n"
            "results.checks.check1 = { ok: true, error: 'exact msg' };\n\n"
            "var PROBE = 'sample';\n"
            "var EXPECTED = { check1: { ok: true, error: 'exact msg' } };\n"
            + real_block
            + "\n",
        )
        write_file(
            self.root / "probes/ui-iframe/code.js",
            "// 1. Open UI\n"
            "figma.showUI(__html__);\n"
            "results.checks.uiCheck = { ok: true };\n\n"
            "var PROBE = 'ui-iframe';\n"
            "var EXPECTED = { uiCheck: { ok: true } };\n"
            + real_block
            + "\n",
        )
        write_file(
            self.root / "probes/results/ui-iframe.json",
            json.dumps(
                {
                    "figmaDesktopVersion": "126.11.11",
                    "runDate": "2026-12-03",
                    "host": "fresh dev plugin",
                    "output": {
                        "meta": {"probe": "ui-iframe"},
                        "scratchCleanupOk": True,
                        "checks": {"uiCheck": {"ok": True}},
                    },
                }
            ),
        )

        # Case 1: exact match passes even if stored summary was stale/missing
        write_file(
            self.root / "probes/results/sample.json",
            json.dumps(
                {
                    "figmaDesktopVersion": "126.11.11",
                    "runDate": "2026-12-03",
                    "host": "fresh dev plugin",
                    "output": {
                        "meta": {"probe": "sample"},
                        "scratchCleanupOk": True,
                        "checks": {
                            "check1": {
                                "expected": None,
                                "actual": {"ok": True, "error": "exact msg"},
                                "drift": None,
                            }
                        },
                    },
                }
            ),
        )
        self.assertEqual(check_repo(self.root, skip_node=False), [])

        # Case 2: behaviorDrift fails CI
        write_file(
            self.root / "probes/results/sample.json",
            json.dumps(
                {
                    "figmaDesktopVersion": "126.11.11",
                    "runDate": "2026-12-03",
                    "host": "fresh dev plugin",
                    "output": {
                        "meta": {"probe": "sample"},
                        "scratchCleanupOk": True,
                        "checks": {
                            "check1": {
                                "expected": {"ok": True, "error": "exact msg"},
                                "actual": {"ok": False, "error": "exact msg"},
                                "drift": None,
                            }
                        },
                    },
                }
            ),
        )
        b_errors = check_repo(self.root, skip_node=False)
        self.assertTrue(any("behaviorDrift" in e and "check1" in e for e in b_errors), b_errors)

        # Case 3: messageDrift fails CI
        write_file(
            self.root / "probes/results/sample.json",
            json.dumps(
                {
                    "figmaDesktopVersion": "126.11.11",
                    "runDate": "2026-12-03",
                    "host": "fresh dev plugin",
                    "output": {
                        "meta": {"probe": "sample"},
                        "scratchCleanupOk": True,
                        "checks": {
                            "check1": {
                                "expected": {"ok": True, "error": "exact msg"},
                                "actual": {"ok": True, "error": "reworded msg"},
                                "drift": None,
                            }
                        },
                    },
                }
            ),
        )
        m_errors = check_repo(self.root, skip_node=False)
        self.assertTrue(any("messageDrift" in e and "check1" in e for e in m_errors), m_errors)

    def test_extract_html_scripts_skips_src_scripts(self) -> None:
        html = (
            '<script src="ext.js">ignored()</script>'
            "<script>var a = 1;</script>"
            "<script type=\"text/javascript\">var b = 2;</script>"
        )
        scripts = extract_html_scripts(html)
        self.assertEqual(scripts, ["var a = 1;", "var b = 2;"])
        self.assertIsNotNone(IMPORT_SCANNER_RE.search("// foo import\n// bar"))

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_node_vm_script_catches_syntax_error(self) -> None:
        self.assertEqual(check_probes(self.root, skip_node=False), [])
        write_file(
            self.root / "probes/sample.js",
            "// Header\n// 1. Bad JS\nfunction ( {\n" + SELF_CHECK_BLOCK,
        )
        errors = check_probes(self.root, skip_node=False)
        self.assertTrue(any("sample.js" in e for e in errors), errors)

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_self_check_behavior_vs_message_drift_and_missing_expected_checks(self) -> None:
        probe_text = (ROOT_DIR / "probes" / "sandbox-and-loader.js").read_text(encoding="utf-8")
        start = probe_text.index("// Self-check block:")
        end = probe_text.index("// End self-check block") + len("// End self-check block")
        block = probe_text[start:end]
        harness = (
            "var PROBE = 'test';\n"
            "var EXPECTED = {\n"
            "  disappearedErr: { error: 'boom' },\n"
            "  rewordedErr: { error: 'old message' },\n"
            "  neverRan: { ok: true }\n"
            "};\n"
            + block
            + "\n"
            "var r = { meta: {}, checks: { disappearedErr: { error: null }, rewordedErr: { error: 'new message' } } };\n"
            "selfCheck(r, EXPECTED);\n"
            "process.stdout.write(JSON.stringify(r));\n"
        )
        proc = subprocess.run(
            [shutil.which("node"), "-e", harness],
            capture_output=True,
            text=True,
            check=True,
        )
        out = json.loads(proc.stdout)
        self.assertEqual(out["checks"]["disappearedErr"]["drift"], "behavior")
        self.assertEqual(out["checks"]["rewordedErr"]["drift"], "message")
        self.assertEqual(out["checks"]["neverRan"]["drift"], "behavior")
        self.assertIn("disappearedErr", out["summary"]["behaviorDrift"])
        self.assertIn("neverRan", out["summary"]["behaviorDrift"])
        self.assertEqual(out["summary"]["messageDrift"], ["rewordedErr"])

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_self_check_empty_object_expectation_must_match_exactly(self) -> None:
        probe_text = (ROOT_DIR / "probes" / "sandbox-and-loader.js").read_text(encoding="utf-8")
        start = probe_text.index("// Self-check block:")
        end = probe_text.index("// End self-check block") + len("// End self-check block")
        block = probe_text[start:end]
        harness = (
            "var PROBE = 'test';\n"
            "var EXPECTED = {\n"
            "  stillEmpty: { refs: {} },\n"
            "  gainedKeys: { refs: {} },\n"
            "  wentMissing: { refs: {} },\n"
            "  extraKeysIgnored: { refs: { a: 1 } }\n"
            "};\n"
            + block
            + "\n"
            "var r = { meta: {}, checks: {\n"
            "  stillEmpty: { refs: {} },\n"
            "  gainedKeys: { refs: { characters: 'Label#1:2' } },\n"
            "  wentMissing: {},\n"
            "  extraKeysIgnored: { refs: { a: 1, b: 2 } }\n"
            "} };\n"
            "selfCheck(r, EXPECTED);\n"
            "process.stdout.write(JSON.stringify(r));\n"
        )
        proc = subprocess.run(
            [shutil.which("node"), "-e", harness],
            capture_output=True,
            text=True,
            check=True,
        )
        out = json.loads(proc.stdout)
        self.assertIsNone(out["checks"]["stillEmpty"]["drift"])
        self.assertEqual(out["checks"]["gainedKeys"]["drift"], "behavior")
        self.assertEqual(out["checks"]["wentMissing"]["drift"], "behavior")
        self.assertIsNone(out["checks"]["extraKeysIgnored"]["drift"])

    def test_multi_dev_plugin_discovery_and_negative_fixture(self) -> None:
        write_file(
            self.root / "probes/network-access/code.js",
            "// 1. Fetch\nresults.checks.workerFetch = { ok: true };\n\n" + SELF_CHECK_BLOCK,
        )
        write_file(
            self.root / "probes/network-access/ui.html",
            "<!doctype html><html><body><script>\nvar ok = true;\n</script></body></html>\n",
        )
        write_file(
            self.root / "probes/loader-regex/code.js",
            "// NEGATIVE-FIXTURE: import-loader-regex\n// token-import\n// next\nvar x = 1;\n",
        )
        # Valid negative fixture + new dev plugin pass when no probes/results/ dir exists yet
        self.assertEqual(check_repo(self.root, skip_node=True), [])

        # Once probes/results/ exists, strict mode requires network-access.json (not loader-regex.json)
        for stem, checks in (
            ("sample", {"check1": {"ok": True}}),
            ("ui-iframe", {"uiCheck": {"ok": True}}),
        ):
            write_file(
                self.root / f"probes/results/{stem}.json",
                json.dumps(
                    {
                        "figmaDesktopVersion": "126.11.11",
                        "runDate": "2026-12-03",
                        "host": "fresh dev plugin",
                        "output": {"meta": {"probe": stem}, "scratchCleanupOk": True, "checks": checks},
                    }
                ),
            )
        strict_errors = check_repo(self.root, skip_node=True, allow_pending=False)
        self.assertTrue(any("network-access.json" in e for e in strict_errors), strict_errors)
        self.assertFalse(any("loader-regex" in e for e in strict_errors), strict_errors)
        self.assertEqual(check_repo(self.root, skip_node=True, allow_pending=True), [])

        # A negative fixture that fails to match IMPORT_SCANNER_RE must error
        write_file(
            self.root / "probes/loader-regex/code.js",
            "// NEGATIVE-FIXTURE: import-loader-regex\nvar harmless = 1;\n",
        )
        neg_errors = check_repo(self.root, skip_node=True, allow_pending=True)
        self.assertTrue(any("loader-regex" in e and "IMPORT_SCANNER_RE" in e for e in neg_errors), neg_errors)

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_unlisted_no_expectation_check_fails_strict_replay(self) -> None:
        probe_text = (ROOT_DIR / "probes" / "sandbox-and-loader.js").read_text(encoding="utf-8")
        start = probe_text.index("// Self-check block:")
        end = probe_text.index("// End self-check block") + len("// End self-check block")
        real_block = probe_text[start:end]

        write_file(
            self.root / "probes/sample.js",
            "// 1. First check\n"
            "results.checks.check1 = { ok: true };\n"
            "results.checks.unverifiedCheck = { ok: true };\n\n"
            "var PROBE = 'sample';\n"
            "var EXPECTED = { check1: { ok: true } };\n"
            + real_block
            + "\n",
        )
        write_file(
            self.root / "probes/ui-iframe/code.js",
            "// 1. Open UI\n"
            "figma.showUI(__html__);\n"
            "results.checks.uiCheck = { ok: true };\n\n"
            "var PROBE = 'ui-iframe';\n"
            "var EXPECTED = { uiCheck: { ok: true } };\n"
            + real_block
            + "\n",
        )
        write_file(
            self.root / "probes/results/ui-iframe.json",
            json.dumps(
                {
                    "figmaDesktopVersion": "126.11.11",
                    "runDate": "2026-12-03",
                    "host": "fresh dev plugin",
                    "output": {
                        "meta": {"probe": "ui-iframe"},
                        "scratchCleanupOk": True,
                        "checks": {"uiCheck": {"ok": True}},
                    },
                }
            ),
        )
        write_file(
            self.root / "probes/results/sample.json",
            json.dumps(
                {
                    "figmaDesktopVersion": "126.11.11",
                    "runDate": "2026-12-03",
                    "host": "fresh dev plugin",
                    "output": {
                        "meta": {"probe": "sample"},
                        "scratchCleanupOk": True,
                        "checks": {
                            "check1": {"ok": True},
                            "unverifiedCheck": {"ok": True},
                        },
                    },
                }
            ),
        )
        errors = check_probes(self.root, skip_node=False)
        self.assertTrue(
            any("unverifiedCheck" in e and "PLAN_TIER_NO_EXPECTATION" in e for e in errors),
            errors,
        )

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_multi_editor_variants_replay_per_editor_and_bind_every_variant(self) -> None:
        probe_text = (ROOT_DIR / "probes" / "sandbox-and-loader.js").read_text(encoding="utf-8")
        start = probe_text.index("// Self-check block:")
        end = probe_text.index("// End self-check block") + len("// End self-check block")
        real_block = probe_text[start:end]

        def write_result(stem: str, editor: str, checks: dict, run_date: str = "2026-12-03") -> None:
            write_file(
                self.root / f"probes/results/{stem}.json",
                json.dumps(
                    {
                        "figmaDesktopVersion": "126.11.11",
                        "runDate": run_date,
                        "host": "fresh dev plugin",
                        "output": {
                            "meta": {"probe": stem, "editorType": editor},
                            "scratchCleanupOk": True,
                            "checks": checks,
                        },
                    }
                ),
            )

        write_file(
            self.root / "probes/sample.js",
            "// Header\n// 1. First check\nresults.checks.check1 = { ok: true };\n\n"
            "var PROBE = 'sample';\nvar EXPECTED = { check1: { ok: true } };\n"
            + real_block
            + "\n",
        )
        write_file(
            self.root / "probes/ui-iframe/code.js",
            "// 1. Open UI\nfigma.showUI(__html__);\nresults.checks.uiCheck = { ok: true };\n\n"
            "var PROBE = 'ui-iframe';\nvar EXPECTED = { uiCheck: { ok: true } };\n"
            + real_block
            + "\n",
        )
        write_file(
            self.root / "probes/multi-editor/manifest.json",
            json.dumps({"name": "fixture", "editorType": ["figma", "dev"]}),
        )
        write_file(
            self.root / "probes/multi-editor/code.js",
            "// 1. Editor surface\n"
            "results.checks.surface = { canCreate: true };\n\n"
            "var EDITOR_TYPE = typeof figma.editorType === 'string' ? figma.editorType : 'unknown';\n"
            "var PROBE = 'multi-editor-' + EDITOR_TYPE;\n"
            "var EXPECTED_BY_EDITOR = {\n"
            "  figma: { surface: { canCreate: true } },\n"
            "  dev: { surface: { canCreate: false } }\n"
            "};\n"
            "var EXPECTED = EXPECTED_BY_EDITOR[EDITOR_TYPE] || {};\n"
            + real_block
            + "\n",
        )
        write_result("sample", "figma", {"check1": {"ok": True}})
        write_result("ui-iframe", "figma", {"uiCheck": {"ok": True}})
        write_result("multi-editor-figma", "figma", {"surface": {"canCreate": True}})
        write_result("multi-editor-dev", "dev", {"surface": {"canCreate": False}})
        write_file(
            self.root / "notes/sample.md",
            (self.root / "notes/sample.md").read_text(encoding="utf-8")
            + "\n### Multi-editor entry\n\n"
            "- **Live-probed:** 2026-12-03 · Figma Desktop 126.11.11\n"
            "- **Probe:** [`probes/multi-editor/code.js#L1`](../probes/multi-editor/code.js#L1) (`surface`)\n"
            "- **APIs:** `figma.editorType`\n\n"
            "**What happens:** Differs per editor.\n",
        )

        # Each variant replays against its own editor's EXPECTED, so differing actuals both pass
        self.assertEqual(check_repo(self.root, skip_node=False), [])

        # A variant whose output matches another editor's baseline is behavior drift for that variant only
        write_result("multi-editor-dev", "dev", {"surface": {"canCreate": True}})
        errors = check_repo(self.root, skip_node=False)
        self.assertTrue(
            any("multi-editor-dev.json" in e and "behaviorDrift" in e for e in errors), errors
        )
        self.assertFalse(any("multi-editor-figma.json" in e for e in errors), errors)

        # Note stamps are cross-checked against every variant's runDate
        write_result("multi-editor-dev", "dev", {"surface": {"canCreate": False}}, run_date="2026-12-04")
        errors = check_repo(self.root, skip_node=False)
        self.assertTrue(
            any("Multi-editor entry" in e and "multi-editor-dev.json runDate" in e for e in errors),
            errors,
        )
        write_result("multi-editor-dev", "dev", {"surface": {"canCreate": False}})
        self.assertEqual(check_repo(self.root, skip_node=False), [])

        # Required variants come from the manifest, not from whichever results files exist
        (self.root / "probes/results/multi-editor-dev.json").unlink()
        errors = check_repo(self.root, skip_node=False)
        self.assertTrue(
            any("multi-editor-dev.json: missing committed probe results file" in e for e in errors),
            errors,
        )

        # A results file saved under another editor's name is rejected even if its values match
        write_result("multi-editor-dev", "figma", {"surface": {"canCreate": False}})
        errors = check_repo(self.root, skip_node=False)
        self.assertTrue(
            any("multi-editor-dev.json" in e and "does not match the file's editor 'dev'" in e for e in errors),
            errors,
        )
        write_result("multi-editor-dev", "dev", {"surface": {"canCreate": False}})

        # Stems that only share a probe's prefix are orphans, not variants
        for orphan in ("multi-editor-slides", "ui-iframe-typo"):
            write_result(orphan, "slides", {"surface": {"canCreate": True}})
            errors = check_repo(self.root, skip_node=False)
            self.assertTrue(
                any(f"{orphan}.json: no probe produces this results file" in e for e in errors),
                errors,
            )
            (self.root / f"probes/results/{orphan}.json").unlink()

        # A per-editor probe without a manifest editorType list is rejected
        write_file(self.root / "probes/multi-editor/manifest.json", json.dumps({"name": "fixture"}))
        errors = check_repo(self.root, skip_node=False)
        self.assertTrue(
            any("probes/multi-editor/manifest.json: a per-editor probe" in e for e in errors), errors
        )

    def test_probe_links_off_the_probe_bullet_and_stamps_outside_entries_fail(self) -> None:
        base = (self.root / "notes/sample.md").read_text(encoding="utf-8")
        # A wrapped continuation line's link would never be bound to results, so it is rejected
        write_file(
            self.root / "notes/sample.md",
            base.replace(
                "(`check1`)\n",
                "(`check1`),\n  [`probes/sample.js#L2`](../probes/sample.js#L2) (`totallyBogusKey`)\n",
            ),
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("probe links belong on a single-line '- **Probe:**' bullet" in e for e in errors), errors)

        # A Live-probed stamp under a ## section is never compared with results, so it is rejected
        write_file(
            self.root / "notes/sample.md",
            base.replace(
                "| Feature | Behavior | Source |",
                "- **Live-probed:** 2020-01-01 · Figma Desktop 1.0.0 · made up\n\n| Feature | Behavior | Source |",
            ),
        )
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("must sit inside a '### ' entry" in e for e in errors), errors)

    def test_table_source_cells_and_doc_links(self) -> None:
        base = (self.root / "notes/sample.md").read_text(encoding="utf-8")
        # Escaped pipes stay inside their cell; the Source cell is still found and validated
        write_file(
            self.root / "notes/sample.md",
            base.replace("| Sample | Works |", "| `a \\| b` | Works |"),
        )
        self.assertEqual(check_repo(self.root, skip_node=True), [])

        for row in ("| Sample | Works |  |", "| Sample | Works |"):
            write_file(
                self.root / "notes/sample.md",
                base.replace("| Sample | Works | probe: sample.js check1 |", row),
            )
            errors = check_repo(self.root, skip_node=True)
            self.assertTrue(any("empty or missing Source cell" in e for e in errors), (row, errors))
        write_file(self.root / "notes/sample.md", base)

        skill = (self.root / "SKILL.md").read_text(encoding="utf-8")
        write_file(self.root / "SKILL.md", skill + "- [Gone](notes/does-not-exist.md)\n")
        errors = check_repo(self.root, skip_node=True)
        self.assertTrue(any("SKILL.md: link to notes/does-not-exist.md points to a missing file" in e for e in errors), errors)

    @unittest.skipUnless(shutil.which("node"), "node is not on PATH")
    def test_results_without_evidence_fail(self) -> None:
        probe_text = (ROOT_DIR / "probes" / "sandbox-and-loader.js").read_text(encoding="utf-8")
        start = probe_text.index("// Self-check block:")
        end = probe_text.index("// End self-check block") + len("// End self-check block")
        real_block = probe_text[start:end]
        sample_probe = (
            "// Header\n// 1. First check\nresults.checks.check1 = { ok: true };\n\n"
            "var PROBE = 'sample';\nvar EXPECTED = { check1: { ok: true } };\n" + real_block + "\n"
        )
        write_file(self.root / "probes/sample.js", sample_probe)
        write_file(
            self.root / "probes/ui-iframe/code.js",
            "// 1. Open UI\nfigma.showUI(__html__);\nresults.checks.uiCheck = { ok: true };\n\n"
            "var PROBE = 'ui-iframe';\nvar EXPECTED = { uiCheck: { ok: true } };\n" + real_block + "\n",
        )

        def write_result(stem: str, output_checks: Any, version: str = "126.11.11") -> None:
            output: dict[str, Any] = {"meta": {"probe": stem}, "scratchCleanupOk": True}
            if output_checks is not None:
                output["checks"] = output_checks
            write_file(
                self.root / f"probes/results/{stem}.json",
                json.dumps(
                    {
                        "figmaDesktopVersion": version,
                        "runDate": "2026-12-03",
                        "host": "fresh dev plugin",
                        "output": output,
                    }
                ),
            )

        write_result("ui-iframe", {"uiCheck": {"ok": True}})
        write_result("sample", {"check1": {"ok": True}})
        self.assertEqual(check_probes(self.root, skip_node=False), [])

        # Missing, empty, or non-object checks are not evidence
        for bad in (None, {}, [{"ok": True}]):
            write_result("sample", bad)
            errors = check_probes(self.root, skip_node=False)
            self.assertTrue(
                any("sample.json: output.checks must be a non-empty object" in e for e in errors),
                (bad, errors),
            )
        write_result("sample", {"check1": {"ok": True}})

        # A probe whose EXPECTED went missing can't be replayed, so its results can't pass
        write_file(
            self.root / "probes/sample.js",
            sample_probe.replace("var EXPECTED = {", "var EXPECTED_DISABLED = {"),
        )
        errors = check_probes(self.root, skip_node=False)
        self.assertTrue(
            any("sample.json: replay against EXPECTED was skipped (no-expected)" in e for e in errors),
            errors,
        )
        write_file(self.root / "probes/sample.js", sample_probe)

        # Versions must be plain digits and dots, so restamp can rewrite them cleanly
        write_result("sample", {"check1": {"ok": True}}, version="126.13.0 (beta)")
        errors = check_probes(self.root, skip_node=False)
        self.assertTrue(any("figmaDesktopVersion must be digits and dots" in e for e in errors), errors)


class LintRuleFileTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        write_file(
            self.root / "notes/sample.md",
            "# Sample\n\n### `figma.getNodeById()` throws — use the async one\n\nBody.\n\n"
            "```md\n### Not an entry inside a fence\n```\n",
        )
        self.rule = {
            "id": "import-loader-scanner",
            "rule": "import-loader-regex",
            "pattern": "^(.*)\\bimport\\s*(\\(|//)",
            "flags": ["multiline"],
            "scan": "raw",
            "role": "any",
            "dynamicPageOnly": False,
            "captures": {},
            "guard": None,
            "message": "Matches the loader regex.",
            "note": "notes/sample.md",
            "entry": "figmagetnodebyid-throws--use-the-async-one",
        }
        self.node_bin = shutil.which("node")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write(self, rules: "list[dict[str, Any]]", fixtures: "dict[str, dict[str, Any]] | None" = None) -> None:
        write_file(self.root / "rules/lint-rules.json", json.dumps({"schemaVersion": 1, "rules": rules}))
        if fixtures is None:
            fixtures = {
                "pos": {"findings": [{"id": r["id"], "rule": r["rule"], "path": "code.js", "line": 1} for r in rules]},
                "neg": {"findings": [], "negativeFor": [r["id"] for r in rules]},
            }
        for name, exp in fixtures.items():
            write_file(self.root / f"rules/fixtures/{name}/expected.json", json.dumps(exp))

    def test_slugs_match_github_and_skip_fenced_headings(self) -> None:
        self.assertEqual(github_slug("`setSharedPluginData` namespaces must be 3–1,000 characters"),
                         "setsharedplugindata-namespaces-must-be-31000-characters")
        slugs = entry_slugs((self.root / "notes/sample.md").read_text(encoding="utf-8"))
        self.assertEqual(slugs, {"figmagetnodebyid-throws--use-the-async-one"})

    def test_valid_rule_file_passes(self) -> None:
        self.write([self.rule])
        self.assertEqual(validate_rules_file(self.root, node_bin=self.node_bin), [])

    def test_reworded_heading_duplicate_ids_and_bad_placeholders_fail(self) -> None:
        moved = dict(self.rule, entry="old-heading-anchor")
        templated = dict(self.rule, id="templated", message="Bad {ns} here", captures={"api": 1})
        self.write([moved, dict(moved), templated])
        errors = "\n".join(validate_rules_file(self.root, node_bin=self.node_bin))
        self.assertIn("is not the anchor of a '### ' entry", errors)
        self.assertIn("duplicate rule ids ['import-loader-scanner']", errors)
        self.assertIn("message placeholders ['ns'] must match captures ['api']", errors)

    def test_unknown_guard_and_out_of_range_groups_fail(self) -> None:
        guarded = dict(self.rule, id="guarded", guard={"kind": "skipIfMoonIsFull", "params": {}})
        grouped = dict(self.rule, id="grouped", guard={"kind": "skipIfCaptureMatches", "params": {"group": 9, "pattern": "^x$"}})
        self.write([self.rule, guarded, grouped])
        errors = "\n".join(validate_rules_file(self.root, node_bin=self.node_bin))
        self.assertIn("rule 'guarded' guard must be {kind, params}", errors)
        self.assertIn("rule 'grouped' guard group must name a group 1..2", errors)

    def test_any_of_checks_each_guard_and_rejects_nesting(self) -> None:
        text_guard = {"kind": "skipIfTextWithinLinesAbove", "params": {"text": "x", "linesAbove": 2}}
        ok = dict(self.rule, id="any-ok", guard={"kind": "anyOf", "params": {"guards": [
            text_guard, {"kind": "skipIfCaptureMatches", "params": {"group": 1, "pattern": "^x$"}}]}})
        nested = dict(self.rule, id="any-nested", guard={"kind": "anyOf", "params": {"guards": [
            {"kind": "anyOf", "params": {"guards": [text_guard]}}]}})
        project = dict(self.rule, id="any-project", guard={"kind": "anyOf", "params": {"guards": [
            {"kind": "skipIfProjectMatches", "params": {"pattern": "x", "scan": "raw", "role": "worker"}}]}})
        empty = dict(self.rule, id="any-empty", guard={"kind": "anyOf", "params": {"guards": []}})
        bad_group = dict(self.rule, id="any-bad-group", guard={"kind": "anyOf", "params": {"guards": [
            text_guard, {"kind": "skipIfCaptureMatches", "params": {"group": 9, "pattern": "^x$"}}]}})
        self.write([self.rule, ok])
        self.assertEqual(validate_rules_file(self.root, node_bin=self.node_bin), [])
        self.write([self.rule, nested, project, empty, bad_group])
        errors = "\n".join(validate_rules_file(self.root, node_bin=self.node_bin))
        self.assertIn("rule 'any-nested' anyOf[0] guard anyOf can't contain anyOf", errors)
        self.assertIn("rule 'any-project' anyOf[0] guard anyOf can't contain skipIfProjectMatches", errors)
        self.assertIn("rule 'any-empty' guard anyOf guards must be a non-empty list", errors)
        self.assertIn("rule 'any-bad-group' anyOf[1] guard group must name a group 1..2", errors)

    @unittest.skipUnless(shutil.which("node"), "node not on PATH")
    def test_guard_patterns_inside_any_of_are_compiled_in_javascript(self) -> None:
        py_only = dict(self.rule, id="any-py-only", guard={"kind": "anyOf", "params": {"guards": [
            {"kind": "skipIfTextWithinLinesAbove", "params": {"text": "x", "linesAbove": 2}},
            {"kind": "skipIfReceiverAssignedAbove", "params": {
                "receiverGroup": 1, "assignPattern": "(?P<name>x)\\s*=", "assignReceiverGroup": 1, "linesAbove": 2}}]}})
        self.write([self.rule, py_only])
        errors = validate_rules_file(self.root, node_bin=self.node_bin)
        self.assertTrue(
            any("rule 'any-py-only' anyOf[1] guard assignPattern" in e and "JavaScript RegExp" in e for e in errors), errors
        )

    def test_a_guard_kind_that_is_not_a_string_is_an_error_not_a_crash(self) -> None:
        listed = dict(self.rule, id="listed", guard={"kind": "anyOf", "params": {"guards": [{"kind": ["x"], "params": {}}]}})
        self.write([self.rule, listed])
        errors = "\n".join(validate_rules_file(self.root, node_bin=None))
        self.assertIn("rule 'listed' anyOf[0] guard must be {kind, params}", errors)
        self.assertNotIn("'anyOf'", errors.split("rule 'listed' anyOf[0] guard must be")[1].split("\n")[0])

    @unittest.skipUnless(shutil.which("node"), "node not on PATH")
    def test_python_only_regex_syntax_fails_the_javascript_compile(self) -> None:
        py_only = dict(self.rule, id="py-only", pattern="(?P<name>figma)\\.getNodeById\\(")
        self.write([self.rule, py_only])
        errors = validate_rules_file(self.root, node_bin=self.node_bin)
        self.assertTrue(any("rule 'py-only' pattern" in e and "JavaScript RegExp" in e for e in errors), errors)

    def test_rules_without_positive_and_negative_fixtures_fail(self) -> None:
        self.write([self.rule], fixtures={"pos": {"findings": [], "negativeFor": []}})
        errors = validate_rules_file(self.root, node_bin=None)
        self.assertIn("rules/fixtures: no fixture expects a finding from rule 'import-loader-scanner'", errors)
        self.assertIn("rules/fixtures: no fixture lists rule 'import-loader-scanner' in negativeFor", errors)

    def test_repo_rule_file_is_valid(self) -> None:
        self.assertEqual(validate_rules_file(ROOT_DIR, node_bin=shutil.which("node")), [])


if __name__ == "__main__":
    unittest.main()
