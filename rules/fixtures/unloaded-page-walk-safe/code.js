// Not flagged: page names and counts, a page found by name and opened, and pages loaded in the loop before their
// children are read.
const names = figma.root.children.map((p) => p.name);
const icons = figma.root.children.find((p) => p.name === 'Icons');
await figma.setCurrentPageAsync(icons);
const count = figma.root.children.length;
const pages = Array.from(figma.root.children);
if (figma.root.children) console.log(count);
for (const page of figma.root.children) {
  await page.loadAsync();
  for (const frame of page.children) console.log(frame.name);
}
figma.root.children.forEach(async (sheet) => {
  await sheet.loadAsync();
  console.log(sheet.findAll().length);
});
// Not flagged: the walk in a comment, walkNodes(figma.root.children), or in a string.
const usage = 'walkNodes(figma.root.children); for (const page of figma.root.children) page.children';
for (const leaf of figma.root.children) console.log(leaf.name, leaf.id);
// Not flagged: a loop that reads only names, followed by another binding of the same name that reads children.
for (const page of figma.root.children) console.log(page.name);
figma.root.children.forEach((sheet) => console.log(sheet.name));
for (const sheet of [figma.currentPage]) console.log(sheet.children.length);
const page = figma.currentPage;
console.log(page.children.length);
// Not flagged: a page list for the UI, then an unrelated callback that binds the same name and reads children.
const list = figma.root.children.map((n) => ({ id: n.id, name: n.name }));
const leaves = figma.currentPage.findAll((n) => 'children' in n && n.children.length === 0);
for (const sheet of figma.root.children) console.log(sheet.name);
function countKids(sheet) { return sheet.children.length; }
// Not flagged: built-ins given the pages.
const unique = new Set(figma.root.children);
const text = String(figma.root.children);
