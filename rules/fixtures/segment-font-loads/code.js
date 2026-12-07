// Each segment from getStyledTextSegments(['fontName']) has one font: skipped
async function sameLine(node) {
  for (const s of node.getStyledTextSegments(['fontName'])) await figma.loadFontAsync(s.fontName);
}

// Collect the unique fonts first, then load each once: skipped
async function uniqueFonts(node) {
  const segments = node.getStyledTextSegments(['fontName']);
  const seen = new Set();
  const fonts = [];
  for (const seg of segments) {
    const key = seg.fontName.family + '/' + seg.fontName.style;
    if (seen.has(key)) continue;
    seen.add(key);
    fonts.push(seg);
  }
  for (const seg of fonts) {
    await figma.loadFontAsync(seg.fontName);
  }
}

// The call exactly 12 lines above the load: still skipped
async function atTheLimit(node) {
  const segments = node.getStyledTextSegments(['fontName']);
  step(1);
  step(2);
  step(3);
  step(4);
  step(5);
  step(6);
  step(7);
  step(8);
  step(9);
  step(10);
  step(11);
  for (const seg of segments) await figma.loadFontAsync(seg.fontName);
}

// The call 13 lines above the load: flagged
async function tooFar(node) {
  const segments = node.getStyledTextSegments(['fontName']);
  step(1);
  step(2);
  step(3);
  step(4);
  step(5);
  step(6);
  step(7);
  step(8);
  step(9);
  step(10);
  step(11);
  step(12);
  for (const seg of segments) await figma.loadFontAsync(seg.fontName);
}

// A feature check names the method without calling it: the node's own fontName is flagged
async function featureCheck(node) {
  if (typeof node.getStyledTextSegments === 'function') {
    await figma.loadFontAsync(node.fontName);
  }
}
