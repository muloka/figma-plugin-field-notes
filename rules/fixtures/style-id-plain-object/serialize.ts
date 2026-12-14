// Skipped: base is an object literal 30 lines above the style id copies, past the old 25-line window.
function serialize(node: SceneNode) {
  const base: { [key: string]: unknown } = {
    id: node.id,
    type: node.type,
  };
  if ('name' in node) base.name = node.name;
  if ('visible' in node) base.visible = node.visible;
  if ('locked' in node) base.locked = node.locked;
  if ('opacity' in node) base.opacity = node.opacity;
  if ('blendMode' in node) base.blendMode = node.blendMode;
  if ('isMask' in node) base.isMask = node.isMask;
  if ('x' in node) base.x = node.x;
  if ('y' in node) base.y = node.y;
  if ('width' in node) base.width = node.width;
  if ('height' in node) base.height = node.height;
  if ('rotation' in node) base.rotation = node.rotation;
  if ('layoutAlign' in node) base.layoutAlign = node.layoutAlign;
  if ('layoutGrow' in node) base.layoutGrow = node.layoutGrow;
  if ('layoutPositioning' in node) base.layoutPositioning = node.layoutPositioning;
  if ('constraints' in node) base.constraints = node.constraints;
  if ('minWidth' in node) base.minWidth = node.minWidth;
  if ('maxWidth' in node) base.maxWidth = node.maxWidth;
  if ('minHeight' in node) base.minHeight = node.minHeight;
  if ('maxHeight' in node) base.maxHeight = node.maxHeight;
  if ('fills' in node) base.fills = node.fills;
  if ('strokes' in node) base.strokes = node.strokes;
  if ('strokeWeight' in node) base.strokeWeight = node.strokeWeight;
  if ('strokeAlign' in node) base.strokeAlign = node.strokeAlign;
  if ('effects' in node) base.effects = node.effects;
  if ('cornerRadius' in node) base.cornerRadius = node.cornerRadius;
  if ('clipsContent' in node) base.clipsContent = node.clipsContent;
  if ('fillStyleId' in node) base.fillStyleId = node.fillStyleId;
  if ('strokeStyleId' in node) base.strokeStyleId = node.strokeStyleId;
  return base;
}
figma.ui.postMessage(serialize(figma.currentPage.selection[0]));
