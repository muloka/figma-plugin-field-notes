// A node created a few lines above has one font, so loading its fontName is safe
async function addLabels(picked) {
  const label = figma.createText();
  await figma.loadFontAsync(label.fontName);
  label.characters = 'Label';

  const sticky = figma.createSticky();
  await figma.loadFontAsync(sticky.text.fontName);

  let shape;
  shape = figma.createShapeWithText();
  await figma.loadFontAsync(shape.text.fontName);

  // A new connector's label font reads as { family: "", style: "" }, and loading it throws: still flagged
  const conn = figma.createConnector();
  await figma.loadFontAsync(conn.text.fontName);

  // A node from elsewhere may have mixed styles: still flagged
  await figma.loadFontAsync(picked.fontName);
  await figma.loadFontAsync(picked.text.fontName);
}

// Created 6 lines above the load: flagged again
async function later() {
  const old = figma.createText();
  step(1);
  step(2);
  step(3);
  step(4);
  step(5);
  await figma.loadFontAsync(old.fontName);
}

// Created exactly 5 lines above the load: still skipped
async function atTheLimit() {
  const five = figma.createText();
  step(1);
  step(2);
  step(3);
  step(4);
  await figma.loadFontAsync(five.fontName);
}

// Assigning a property doesn't count for a variable with the same name: flagged
async function property(label) {
  this.label = figma.createText();
  await figma.loadFontAsync(label.fontName);
}

// Same line, a $ name, and a figma.mixed check with no captured name: all skipped
async function oneLiners() {
  const $t = figma.createText(); await figma.loadFontAsync($t.fontName);
  if (this.label.fontName !== figma.mixed) { await figma.loadFontAsync(this.label.fontName); }
}
