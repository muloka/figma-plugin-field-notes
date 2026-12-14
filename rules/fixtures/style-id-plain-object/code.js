const out = {};
const node = await figma.getNodeByIdAsync('1:2');
if (node && node.type === "TEXT") {
  out.textStyleId = node.textStyleId;
  out.fillStyleId = node.fillStyleId;
}
let copy = { name: "x" };
copy.effectStyleId = "S:1";
node.textStyleId = "S:2";
figma.currentPage.selection[0].fillStyleId = "S:3";
const frame = figma.createFrame();
frame.gridStyleId = "S:4";
