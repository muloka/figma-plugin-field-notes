// Not flagged: reads after resetSlot() that check removed in a filter, a loop, a findAll() callback, or a helper
// defined between the reset and the read.
slot.resetSlot();
const live = slot.children.filter((c) => !c.removed);
panel.resetSlot();
for (const child of panel.children) {
  if (child.removed) continue;
  console.log(child.name);
}
body.resetSlot();
const hits = body.findAll((n) => !n.removed && n.name === 'Hit');
list.resetSlot();
const isLive = (n) => !n.removed;
list.children.filter(isLive).forEach((c) => console.log(c.name));
