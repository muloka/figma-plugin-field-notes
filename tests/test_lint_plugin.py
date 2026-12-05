import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.lint_plugin import lint_paths  # noqa: E402


def write_file(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")


class LintPluginTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_clean_plugin_has_zero_findings(self) -> None:
        write_file(
            self.root / "manifest.json",
            json.dumps(
                {
                    "name": "Clean Plugin",
                    "main": "code.js",
                    "ui": "ui.html",
                    "documentAccess": "dynamic-page",
                }
            ),
        )
        write_file(
            self.root / "code.js",
            "async function run() {\n"
            "  await figma.loadAllPagesAsync();\n"
            "  figma.on('documentchange', function () {});\n"
            "  const node = await figma.getNodeByIdAsync('1:2');\n"
            "  const mc = await inst.getMainComponentAsync();\n"
            "  props.mainComponent = { id: mc.id, isVariant: true };\n"
            "  if (props.mainComponent.isVariant) props.mainComponent.name = mc.name;\n"
            "  await figma.setCurrentPageAsync(page);\n"
            "  const fills = node.fills.slice();\n"
            "  fills[0] = figma.variables.setBoundVariableForPaint(fills[0], 'color', v);\n"
            "  node.fills = fills;\n"
            "  if (text.fontName !== figma.mixed) {\n"
            "    await figma.loadFontAsync(text.fontName);\n"
            "  }\n"
            "  node.setSharedPluginData('com.example_plugin', 'k', 'v');\n"
            "  // Comments mentioning localStorage or figma.getNodeById() are ignored\n"
            "  const msg = 'figma.getNodeById is banned in dynamic-page';\n"
            "}\n",
        )
        write_file(
            self.root / "ui.html",
            "<!doctype html>\n"
            "<html><body><script>\n"
            "const hasSubtle = typeof crypto !== 'undefined' && typeof crypto.subtle !== 'undefined';\n"
            "const buf = new Uint8Array(16);\n"
            "crypto.getRandomValues(buf);\n"
            "parent.postMessage({ pluginMessage: { type: 'UI_READY' } }, '*');\n"
            "</script></body></html>\n",
        )
        self.assertEqual(lint_paths([self.root], base_dir=self.root), [])

    def test_catches_all_high_cost_red_flags(self) -> None:
        write_file(
            self.root / "manifest.json",
            json.dumps(
                {
                    "name": "Buggy Plugin",
                    "main": "code.js",
                    "ui": "ui.html",
                    "documentAccess": "dynamic-page",
                }
            ),
        )
        write_file(
            self.root / "code.js",
            "// token-import\n"
            "// triggers Figma raw-text scanner\n"
            "const a = figma.getNodeById('1:2');\n"
            "const b = figma.getStyleById('S:1');\n"
            "const styles = figma.getLocalPaintStyles();\n"
            "rect.fillStyleId = 'S:1';\n"
            "const c = inst.mainComponent;\n"
            "figma.currentPage = otherPage;\n"
            "figma.on('documentchange', () => {});\n"
            "rect.fills.push({ type: 'SOLID', color: { r: 1, g: 0, b: 0 } });\n"
            "rect.strokes[0].color.r = 0;\n"
            "await figma.loadFontAsync(textNode.fontName);\n"
            "const fonts = textNode.getRangeAllFontNames(0, 0);\n"
            "rect.setBoundVariable('fills', colorVar);\n"
            "rect.setSharedPluginData('my-kebab-ns', 'k', 'v');\n"
            "rect.setSharedPluginData('ab', 'k', 'v');\n",
        )
        write_file(
            self.root / "ui.html",
            "<!doctype html>\n"
            "<html>\n"
            "<body>\n"
            "<script>\n"
            "const x = localStorage.getItem('k');\n"
            "const y = window.sessionStorage.getItem('k');\n"
            "indexedDB.open('db', 1);\n"
            "crypto.subtle.digest('SHA-256', buf);\n"
            "const id = crypto.randomUUID();\n"
            "parent.postMessage({ type: 'READY' }, '*');\n"
            "</script>\n"
            "</body></html>\n",
        )

        findings = lint_paths([self.root], base_dir=self.root)
        rules = {f.rule for f in findings}
        expected_rules = {
            "import-loader-regex",
            "dynamic-page-sync-api",
            "documentchange-without-loadall",
            "frozen-paint-mutation",
            "mixed-font-load",
            "paint-bound-variable",
            "shared-namespace-invalid",
            "ui-blocked-storage",
            "ui-nonsecure-crypto",
            "ui-unwrapped-postmessage",
        }
        self.assertEqual(rules, expected_rules, findings)

        # Verify HTML inline script line numbers map to the original HTML file lines
        html_findings = {f.rule: f.line for f in findings if f.path == "ui.html"}
        self.assertEqual(html_findings["ui-unwrapped-postmessage"], 10)

        # Verify --ignore-rule filtering works
        filtered = lint_paths(
            [self.root],
            base_dir=self.root,
            ignore_rules={"ui-blocked-storage", "dynamic-page-sync-api"},
        )
        self.assertNotIn("ui-blocked-storage", {f.rule for f in filtered})
        self.assertNotIn("dynamic-page-sync-api", {f.rule for f in filtered})

    def test_no_dynamic_page_disables_dynamic_page_rules(self) -> None:
        write_file(
            self.root / "code.js",
            "const a = figma.getNodeById('1:2');\n"
            "figma.on('documentchange', () => {});\n",
        )
        self.assertEqual(
            lint_paths([self.root], dynamic_page_override=False, base_dir=self.root),
            [],
        )

    def test_legacy_manifest_without_document_access_does_not_flag_dynamic_page(self) -> None:
        write_file(
            self.root / "manifest.json",
            json.dumps({"name": "Legacy", "main": "code.js"}),
        )
        write_file(
            self.root / "code.js",
            "const a = figma.getNodeById('1:2');\n"
            "figma.currentPage = otherPage;\n",
        )
        self.assertEqual(lint_paths([self.root], base_dir=self.root), [])

    def test_regex_literal_direct_index_assign_quoted_pluginmessage_and_multiline_script(self) -> None:
        write_file(
            self.root / "manifest.json",
            json.dumps(
                {
                    "name": "Edge Cases",
                    "main": "code.js",
                    "ui": "ui.html",
                    "documentAccess": "dynamic-page",
                }
            ),
        )
        write_file(
            self.root / "code.js",
            "// comment mentioning window.localStorage should not flip role to UI\n"
            "const cleaned = url.replace(/\\/*$/, '');\n"
            "const n = figma.getNodeById('1:2');\n"
            "node.fills[0] = solidPaint;\n",
        )
        write_file(
            self.root / "ui.html",
            "<!doctype html>\n"
            "<html><body>\n"
            "<script\n"
            "  type=\"text/javascript\">\n"
            "const cfg = { localStorage: true };\n"
            "const x = obj.localStorage;\n"
            "parent.postMessage({ 'pluginMessage': { type: 'OK' } }, '*');\n"
            "parent.postMessage({ type: 'BAD' }, '*');\n"
            "</script></body></html>\n",
        )
        findings = lint_paths([self.root], base_dir=self.root)
        by_rule = {(f.path, f.line, f.rule) for f in findings}
        self.assertIn(("code.js", 3, "dynamic-page-sync-api"), by_rule)
        self.assertIn(("code.js", 4, "frozen-paint-mutation"), by_rule)
        self.assertIn(("ui.html", 8, "ui-unwrapped-postmessage"), by_rule)
        # Must NOT false-positive on cfg.localStorage, obj.localStorage, or quoted 'pluginMessage'
        self.assertEqual(len(findings), 3, findings)

    def test_jsx_apostrophe_and_typescript_fontname_casts(self) -> None:
        write_file(
            self.root / "manifest.json",
            json.dumps({"name": "TSX", "main": "code.js", "ui": "ui.html", "documentAccess": "dynamic-page"}),
        )
        write_file(self.root / "ui.html", "<!doctype html><html><body></body></html>\n")
        # An apostrophe in JSX text must not swallow the rest of the file as a string
        write_file(
            self.root / "App.tsx",
            "export function App() {\n"
            "  return <p>Don't store anything here</p>;\n"
            "}\n"
            "const v = localStorage.getItem('x');\n"
            "const u = crypto.randomUUID();\n",
        )
        write_file(
            self.root / "code.ts",
            "async function go(node: TextNode) {\n"
            "  await figma.loadFontAsync(node.fontName as FontName);\n"
            "  await figma.loadFontAsync(node!.fontName!);\n"
            "  const label = `multi\n"
            "line template ' still a string`;\n"
            "  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });\n"
            "}\n",
        )
        findings = lint_paths([self.root], base_dir=self.root)
        by_rule = {(f.path, f.line, f.rule) for f in findings}
        self.assertIn(("App.tsx", 4, "ui-blocked-storage"), by_rule)
        self.assertIn(("App.tsx", 5, "ui-nonsecure-crypto"), by_rule)
        self.assertIn(("code.ts", 2, "mixed-font-load"), by_rule)
        self.assertIn(("code.ts", 3, "mixed-font-load"), by_rule)
        self.assertEqual(len(findings), 4, findings)


if __name__ == "__main__":
    unittest.main()
