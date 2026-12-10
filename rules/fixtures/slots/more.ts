// Flagged: ?. and !. on the slot, ?. on children, and toSorted().
const pane = figma.currentPage.selection[0] as SlotNode | undefined;
pane?.resetSlot();
pane?.children.forEach((c) => console.log(c.name));
tray!.resetSlot();
const firstName = tray.children?.[0].name;
shelf.resetSlot();
const sorted = shelf.children?.toSorted((a, b) => a.x - b.x);
