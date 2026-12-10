// Not flagged: string values, and closePlugin() followed by return, else, an enclosing }, a sibling if, or break.
const node = figma.currentPage.selection[0];
// A string, JSON.stringify(), a variable, '' to delete the key, and a comma inside a string.
node.setPluginData('meta', JSON.stringify({ a: 1 }));
node.setPluginData('label', 'a, {b}');
node.setPluginData('count', String(3));
node.setPluginData('meta', value);
node.setPluginData('meta', '');
function main() {
  if (!node) {
    figma.closePlugin('Select a layer.');
    return;
  }
  if (node.type !== 'TEXT') return figma.closePlugin('Select text.');
  if (done) figma.closePlugin();
  else run();
  if (cancel) {
    figma.closePlugin();
  } else {
    run();
  }
  if (finished) figma.closePlugin();
}
figma.ui.onmessage = (msg) => {
  if (msg.type === 'cancel') {
    figma.closePlugin();
  }
  if (msg.type === 'create') {
    run();
  }
};
run().then(() => figma.closePlugin());
switch (command) {
  case 'quit':
    if (dirty) figma.closePlugin();
    break;
}
// throw, continue, or another closePlugin() right after it.
function stop() {
  if (!node) {
    figma.closePlugin();
    throw new Error('No layer');
  }
  if (empty) figma.closePlugin('Empty');
  figma.closePlugin();
}
for (const n of nodes) {
  if (n.locked) {
    figma.closePlugin();
    continue;
  }
  n.name = 'Unlocked';
}
