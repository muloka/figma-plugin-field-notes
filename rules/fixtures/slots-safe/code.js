// Not flagged: getInstancesAsync() in a project whose isInDocument filter is in another worker file (helpers.js), and
// reads after resetSlot() of the length only, after a return, in a later function, after a reassignment, of another
// node, or before the reset. removed.js checks removed.
const component = figma.currentPage.selection[0];
const kept = keepInDocument(await component.getInstancesAsync());
card.resetSlot();
figma.notify(String(card.children.length));
const resetOnly = (target) => {
  target.resetSlot();
  return target;
};
const firstName = (target) => target.children[0].name;
function clearSlot(box) {
  box.resetSlot();
}
function listSlot(box) {
  const names = box.children.map((c) => c.name);
  figma.notify(names.join(', '));
}
let current = findSlot(first);
current.resetSlot();
current = findSlot(second);
console.log(current.children[0].name);
inner.resetSlot();
const outerNames = outer.children.map((c) => c.name);
const before = frame.children.map((c) => c.name);
frame.resetSlot();
myslot.resetSlot();
const other = slot.children[0];
node.resetSlot();
const nested = othernode.children[0];
card2.resetSlot();
const deeper = wrapper.card2.children[0];
wrapper.tile.resetSlot();
const loose = tile.children[0];
