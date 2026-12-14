// Not flagged: the project loads every page in load.js, so these walks and loops are safe.
import { loadEverything } from './load.js';
await loadEverything();
await walkNodes(figma.root.children);
for (const page of figma.root.children) {
  for (const frame of page.children) console.log(frame.name);
}
figma.root.children.forEach((page) => console.log(page.findAll().length));
