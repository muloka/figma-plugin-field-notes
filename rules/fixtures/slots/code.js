// Flagged: getInstancesAsync() in a project with no isInDocument filter, and a slot's children read as nodes after resetSlot().
const component = figma.currentPage.selection[0];
const instances = await component.getInstancesAsync();
figma.notify(`${instances.length} instances`);
const fetched = await (await figma.getNodeByIdAsync(componentId)).getInstancesAsync();
component
  . getInstancesAsync ( )
  .then((found) => found.forEach((i) => i.swapComponent(other)));
// Not flagged: the call in a comment, component.getInstancesAsync(), or in a string.
const label = 'component.getInstancesAsync()';
const slot = component.children[0];
slot.resetSlot();
for (const child of slot.children) console.log(child.name);
body.resetSlot();
const names = body.children.map((c) => c.name);
panel.resetSlot();
panel.children[0].name = 'First';
card.resetSlot();
const big = card.findAll((n) => n.name.startsWith('Big'));
frame.resetSlot(); const title = frame.findOne((n) => n.type === 'TEXT');
grid
  .resetSlot ( );
grid.children.forEach((c) => console.log(c.name));
// Not flagged: a reset and a read in a comment, grid.resetSlot(); grid.children[0].name, or in a string.
const usage = 'grid.resetSlot(); grid.children[0].name';
// The guard ignores isInDocument in a comment or a string.
const hint = 'Filter the results with isInDocument()';
const maybe = await component.getInstancesAsync?.();
ctx.slot.resetSlot();
const first = ctx.slot.children[0].name;
header.resetSlot();
const copy = [...header.children].map((c) => c.name);
footer.resetSlot();
const listed = Array.from(footer.children, (c) => c.name);
row.resetSlot();
const texts = row.findAllWithCriteria({ types: ['TEXT'] });
side.resetSlot();
if (side === picked) console.log(side.children[0].name);
left.resetSlot();
right.resetSlot();
left.children.forEach((c) => console.log(c.name));
right.children.forEach((c) => console.log(c.name));
