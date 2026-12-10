// Effect, paint and vector-path literals written straight to a node without a field Figma requires.
const node = figma.createRectangle();
node.effects = [{ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.25 }, offset: { x: 0, y: 4 }, radius: 8, blendMode: 'NORMAL' }];
node.effects = [{
  type: 'LAYER_BLUR',
  radius: 4,
}];
node.effects = [{ type: 'INNER_SHADOW', color: shade, offset: { x: 0, y: 1 }, radius: 2, blendMode: 'NORMAL' }];
node.effects = [{ type: 'BACKGROUND_BLUR', radius: 6 }];
node.fills = [{ type: 'GRADIENT_LINEAR', gradientStops: [{ position: 0, color: { r: 1, g: 0, b: 0, a: 1 } }] }];
node.strokes = [{ type: 'GRADIENT_ANGULAR', gradientStops: stops }];
node.fills = [{ gradientStops: [{ position: 0, color: { r: 0, g: 0, b: 0, a: 1 } }], type: 'GRADIENT_DIAMOND' }];
node.fills = [{ type: 'IMAGE', imageHash: image.hash }];
vector.vectorPaths = [{ data: 'M 0 0 L 10 0 Z' }];
// getRangeHyperlink() compared with null, or tested for truthiness in an if, is flagged.
if (text.getRangeHyperlink(0, 5)) {}
if (!text.getRangeHyperlink(0, text.characters.length)) {}
const linked = text.getRangeHyperlink(0, 5) !== null;
if (text.getRangeHyperlink(0, 5) === null) {}
if (null === text.getRangeHyperlink(0, 5)) {}
if (text.getRangeHyperlink(0, 5) && ready) {}
