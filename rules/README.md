# Shared lint rules

`lint-rules.json` is the single list of static checks behind `scripts/lint_plugin.py`. Other linters read the same file, so a rule is written once. Each rule restates the safe pattern of a note entry, and links to that entry.

- **Read it from a tagged release.** Pin the tag and its commit. The format is versioned by `schemaVersion`; it is `1`.
- **What counts as breaking** (a major field-notes release): changing `schemaVersion`, removing or renaming a rule `id`, or changing what a guard kind means. Adding a rule, a fixture or a guard kind is a minor release, and an existing rule can start using the new guard kind in that release.
- **A reader must reject a rule file that uses a guard kind it doesn't know**, rather than drop the guard or the rule, so it stays on its pinned tag until it implements the new kind.
- **What `scripts/check.py` enforces:** the schema below, that every pattern compiles in both Python and JavaScript, that each `note` + `entry` is a real `### ` entry anchor, and that every rule has fixtures.

## Rule fields

Every rule has all of these keys:

- **`id`**: unique, kebab-case, stable. One pattern per id.
- **`rule`**: the reported rule name. Several ids share one (`dynamic-page-sync-api` covers 6). `lint_plugin.py --ignore-rule` accepts either.
- **`pattern`**: a regex in the syntax Python `re` and JavaScript `RegExp` share. Lookbehind needs ES2018.
- **`flags`**: `[]` or `["multiline"]` (`re.MULTILINE` / `m`). A JavaScript implementation adds `g` itself to find every match.
- **`scan`**: which text the pattern runs over:
  - `raw`: the source as is, comments included.
  - `noComments`: comments replaced with spaces.
  - `codeOnly`: comments, and the contents of strings, template literals and regex literals, replaced with spaces.

  Both stripped forms keep every newline, so line numbers don't move. The reference is `strip_js_comments()` in `scripts/lint_plugin.py`; the fixtures pin down its edge cases (regex literals, JSX apostrophes, multi-line templates).

  **Known gap:** `codeOnly` also blanks the code inside a template literal's `${...}`, so `codeOnly` rules don't see it: `` `${figma.getNodeById(id).name}` `` isn't flagged. It will be fixed in every implementation at once, since fixing one alone would make them disagree.
- **`role`**: `worker` (`code.js` side), `ui` (`ui.html` side) or `any`. A file whose role is `both` gets the worker and the UI rules.
- **`dynamicPageOnly`**: when `true`, the rule runs only for plugins with `"documentAccess": "dynamic-page"`. `lint_plugin.py` assumes `dynamic-page` when there's no manifest.
- **`captures`**: `{ name: group }` for the message placeholders. `{}` when the message has none.
- **`guard`**: `null`, or `{ "kind": ..., "params": {...} }` (see below).
- **`message`**: the finding text. `{name}` is replaced by the capture `captures[name]`; any other brace is literal text.
- **`note`** and **`entry`**: the note file and the GitHub anchor of its `### ` entry, so `note#entry` is a working link.

## Matching

Source files are read as UTF-8, with invalid bytes replaced by U+FFFD. Lines are split on `\n` only: other characters that Python or Unicode treat as line breaks (`\v`, `\f`, `\x1c`–`\x1e`, `\x85`, `\u2028`, `\u2029`, a lone `\r`) stay inside their line. Guard line windows count lines the same way.

Python and JavaScript differ in two ways that matter here. `\b` treats non-ASCII letters as word characters in Python and not in JavaScript, so a `\b` next to a name such as `tamaño` can match in one engine only; newer patterns use an ASCII lookaround such as `(?<![A-Za-z0-9_$.\u0080-\uFFFF])` there instead. A counted repetition such as `[\s\S]{0,800}` counts code points in Python and UTF-16 code units in JavaScript, so each character outside the Basic Multilingual Plane (an emoji, say) inside the window makes it one character shorter in JavaScript. Such a character also falls outside a `\u0080-\uFFFF` range in Python but not in JavaScript, which sees two UTF-16 surrogates, so a name containing one (`x𝒜c`) can match in Python only.

For each code chunk (a JS/TS file, or one inline `<script>` of an HTML file, which is always `ui`), and for each rule in file order:

1. Skip the rule if its `role` doesn't apply or it is `dynamicPageOnly` in a non-`dynamic-page` plugin.
2. Find every non-overlapping match of `pattern` in the `scan` text.
3. The line is the chunk's first line plus the number of `\n` before the match start. For an inline script, the first line is the HTML line where the script's text begins.
4. Drop the match if its guard says so. Otherwise report `{ id, rule, path, line, message, note, entry }`.

`lint_plugin.py` sorts findings by path, then line, then `rule`, keeping file order for ties.

## Guard kinds

A guard says when a match is **not** reported.

- **`skipIfReceiverAssignedAbove`** `{ receiverGroup, assignPattern, assignReceiverGroup, linesAbove }`: skip when capture `receiverGroup` is set and `assignPattern` matched the same name, in `assignReceiverGroup`, on the match's line or up to `linesAbove` lines above it. The assignments are every non-overlapping match of `assignPattern` over the chunk's scan text (the rule's `scan`), and each counts on the line where it starts. When `receiverGroup` captured nothing, this guard doesn't skip the match.
- **`skipIfTextWithinLinesAbove`** `{ text, linesAbove }`: skip when `text` occurs on the match's line or the `linesAbove` lines above it, in the scan text.
- **`skipIfCaptureMatches`** `{ group, pattern }`: skip when `pattern` matches (searches) capture `group`.
- **`skipIfProjectMatches`** `{ pattern, scan, role }`: skip when `pattern` matches the `scan` text of any JS/TS file of that `role` in the project. A single script is its own project.
- **`skipIfObjectLiteralContains`** `{ text }`: the pattern ends at a `{`. Take the balanced `{...}` from there in the scan text, counting braces only, or the next 240 characters when it never closes. Skip when it contains `text`.
- **`anyOf`** `{ guards }`: skip when any guard in the non-empty `guards` list would. Each listed guard is evaluated on its own, against the same match. The list can't contain `anyOf` or `skipIfProjectMatches`.

## Fixtures

`fixtures/<case>/` is a small plugin (`manifest.json`, `code.js`, `ui.html`, other source files) plus `expected.json`:

```json
{
  "options": { "dynamicPage": false },
  "findings": [{ "id": "sync-get-node-by-id", "rule": "dynamic-page-sync-api", "path": "code.js", "line": 3 }],
  "negativeFor": ["sync-current-page-assign"]
}
```

- **`findings`**: the exact list a linter must produce for that directory, in the order above. Paths are relative to the case directory.
- **`options.dynamicPage`** (optional): overrides the manifest's `documentAccess`.
- **`negativeFor`**: rules the case exercises with a near-miss, which must not fire.

Every rule appears in at least one case's `findings` and one case's `negativeFor`. `tests/test_lint_plugin.py` runs all cases against `lint_plugin.py`, and a second implementation should run the same cases.
