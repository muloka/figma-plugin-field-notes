// A FontName from figma.listAvailableFontsAsync() is never figma.mixed: skipped
async function pickInter() {
  const all = await figma.listAvailableFontsAsync();
  const pick = all.filter((f) => f.fontName.family === "Inter");
  await Promise.all(pick.map((f) => figma.loadFontAsync(f.fontName)));
}

// List, find, then load the match: skipped
async function chooseFont() {
  const list = await figma.listAvailableFontsAsync();
  const match = list.find((f) => f.fontName.style === "Regular");
  if (match) { await figma.loadFontAsync(match.fontName); return match.fontName; }
}

// Listed exactly 6 lines above the load: still skipped
async function atTheLimit() {
  const fonts = await figma.listAvailableFontsAsync();
  const first = fonts[0];
  step(1);
  step(2);
  step(3);
  step(4);
  await figma.loadFontAsync(first.fontName);
}

// Listed 7 lines above the load, as when a helper further up lists the fonts: flagged
async function tooFar() {
  const fonts = await figma.listAvailableFontsAsync();
  const first = fonts[0];
  step(1);
  step(2);
  step(3);
  step(4);
  step(5);
  await figma.loadFontAsync(first.fontName);
}

// The name in a comment or a string doesn't count: flagged
async function notACall(label) {
  // figma.listAvailableFontsAsync() ran earlier
  const why = "listAvailableFontsAsync";
  await figma.loadFontAsync(label.fontName);
}

// Known blind spot: a text node's font loaded within 6 lines of a font listing is
// skipped too, though it can be figma.mixed. Load each range's font instead (see the note).
async function blindSpot(node) {
  const fonts = await figma.listAvailableFontsAsync();
  figma.ui.postMessage({ type: "fonts", fonts });
  await figma.loadFontAsync(node.fontName);
}
