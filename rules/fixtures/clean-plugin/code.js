async function run() {
  await figma.loadAllPagesAsync();
  figma.on('documentchange', function () {});
  const node = await figma.getNodeByIdAsync('1:2');
  const mc = await inst.getMainComponentAsync();
  props.mainComponent = { id: mc.id, isVariant: true };
  if (props.mainComponent.isVariant) props.mainComponent.name = mc.name;
  await figma.setCurrentPageAsync(page);
  const fills = node.fills.slice();
  fills[0] = figma.variables.setBoundVariableForPaint(fills[0], 'color', v);
  node.fills = fills;
  if (text.fontName !== figma.mixed) {
    await figma.loadFontAsync(text.fontName);
  }
  node.setSharedPluginData('com.example_plugin', 'k', 'v');
  // Comments mentioning localStorage or figma.getNodeById() are ignored
  const msg = 'figma.getNodeById is banned in dynamic-page';
}
