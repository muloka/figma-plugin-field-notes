// Skipped: a TypeScript-annotated object literal. Flagged: target is declared with a type and no value, and the next line's object literal mustn't count for it.
const result: Record<string, string> = {};
const text = (await figma.getNodeByIdAsync('1:3')) as TextNode;
result.textStyleId = text.textStyleId;
let target: FrameNode
const opts = { name: 'frame' }
target = figma.createFrame()
target.fillStyleId = 'S:5'
