// Flagged: a walk from figma.root.children, and loops that read a page's children or call find*() on it before loading it.
let remapped = 0;
async function walkNodes(nodes) {
  for (const node of nodes) {
    for (const key of node.getSharedPluginDataKeys("tokens")) {
      if (node.getSharedPluginData("tokens", key) === "color.old") {
        node.setSharedPluginData("tokens", key, "color.new");
        remapped++;
      }
    }
    if ("children" in node) await walkNodes(node.children);
  }
}
await walkNodes(figma.root.children);
const total = countNodes(figma . root . children, 0);
for (const page of figma.root.children) {
  for (const frame of page.children) console.log(frame.name);
}
for (let p of figma.root.children) {
  const texts = p.findAllWithCriteria({ types: ['TEXT'] });
}
figma.root.children.forEach((page) => {
  console.log(page.children.length);
});
const frames = figma.root.children.flatMap(async (pg) => pg
  .findChildren((n) => n.type === 'FRAME'));
figma.root.children.map(function (sheet) { return sheet.findOne((n) => n.name === 'Logo'); });
// Loaded only after its children are read, so still flagged.
for (var page of figma.root.children) {
  const first = page.children[0];
  await page.loadAsync();
}
// figma.loadAllPagesAsync() named in a comment, or in a string, isn't a call, so it doesn't silence the rule.
const hint = 'Call figma.loadAllPagesAsync() first';
// An unawaited loadAsync() doesn't count: the read runs before the page has loaded.
for (const page of figma.root.children) {
  page.loadAsync();
  console.log(page.children.length);
}
const nonEmpty = figma.root.children.filter((p) => p.children.length > 0);
for (const page of figma.root.children) console.log(page?.children.length);
walk(0, figma.root.children);
// Pages loaded elsewhere, even all of them, don't count: only an awaited loadAsync() in the same loop does.
await Promise.all(figma.root.children.map((p) => p.loadAsync()));
for (const page of figma.root.children) console.log(page.children.length);
