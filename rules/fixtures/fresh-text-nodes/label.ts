export async function makeTitle(): Promise<TextNode> {
  const title: TextNode = figma.createText();
  await figma.loadFontAsync(title.fontName as FontName);
  return title;
}
