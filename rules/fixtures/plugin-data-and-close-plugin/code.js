// setPluginData() takes only strings, and figma.closePlugin() does not stop the code after it.
const node = figma.currentPage.selection[0];
// An object, a number or null passed to setPluginData() is flagged.
node.setPluginData('meta', { a: 1 });
node.setPluginData('count', 3);
node.setPluginData('clonedFrom', null);
node.setPluginData(KEY, -1.5);
// closePlugin() in an if or else, followed by more code, is flagged on the if or else line.
if (!node) {
  figma.closePlugin('Select a layer.');
}
figma.showUI(__html__);
if (node.type !== 'TEXT') figma.closePlugin('Select a text layer.');
node.characters = 'Hi';
if (node.locked) {
  figma.notify('Locked');
  figma.closePlugin();
  node.locked = false;
}
if (ready) {
  run();
} else {
  figma.closePlugin('Nothing to do.');
}
figma.notify('Done');
// Inside a function, after a call that takes an options object, without semicolons, or before an if in the braces.
function check() {
  if (!node) {
    figma.notify('Select a layer', { error: true });
    figma.closePlugin();
  }
  node.remove();
}
if (!ready) {
  figma.notify('Not ready')
  figma.closePlugin()
}
node.name = 'Ready'
if (node.removed) {
  figma.closePlugin();
  if (debug) console.log('still runs');
}
