// Not flagged: literals with the field, a spread (...) that may carry it, another paint type, or built elsewhere.
const node = figma.createRectangle();
node.effects = [{ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.25 }, offset: { x: 0, y: 4 }, radius: 8, visible: true, blendMode: 'NORMAL' }];
node.effects = [{ ...base, type: 'INNER_SHADOW' }];
const effect = { type: 'DROP_SHADOW', radius: 8 };
node.fills = [{ type: 'GRADIENT_RADIAL', gradientTransform: [[1, 0, 0], [0, 1, 0]], gradientStops: [] }];
node.strokes = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
node.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }];
vector.vectorPaths = [{ windingRule: 'NONZERO', data: 'M 0 0 L 10 0 Z' }];
// A typeof check on getRangeHyperlink()'s result, or a comparison with figma.mixed.
const link = text.getRangeHyperlink(0, 5);
if (link && typeof link === 'object') {}
const mixed = text.getRangeHyperlink(0, 5) === figma.mixed;
// A spread in each kind of literal, and a local variable named vectorPaths.
node.fills = [{ ...gradient, type: 'GRADIENT_LINEAR' }];
node.strokes = [{ ...picture, type: 'IMAGE' }];
vector.vectorPaths = [{ ...path }];
const vectorPaths = [{ data: 'M 0 0 L 10 0 Z' }];
