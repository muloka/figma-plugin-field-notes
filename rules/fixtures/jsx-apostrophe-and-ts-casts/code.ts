async function go(node: TextNode) {
  await figma.loadFontAsync(node.fontName as FontName);
  await figma.loadFontAsync(node!.fontName!);
  const label = `multi
line template ' still a string`;
  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
}
