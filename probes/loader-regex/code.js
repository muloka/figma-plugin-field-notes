// NEGATIVE-FIXTURE: import-loader-regex
// Deliberate load-time failure repro for Red Flag #1 (Figma raw-text loader scanner).
// Valid classic JS (passes Node vm.Script), but rejected by Figma Desktop's loader with a bogus line-1 SyntaxError
// because the comment line below ends with the standalone word "import" directly above another "//" comment.

// token-import
// This second comment line triggers /^(.*)\bimport\s*(\(|\/\/|\/\*|<!--|-->)/m across the newline.
console.log(JSON.stringify({
  meta: { probe: 'loader-regex' },
  checks: { loadedUnexpectedly: true }
}));
figma.closePlugin('Unexpected: Figma loader allowed comment-import fixture');
