// FILL before appending, null on cornerRadius and strokeWeight, and effect bindings that drop spread.
const parent = figma.createFrame();
parent.layoutMode = 'HORIZONTAL';
// layoutSizing* = 'FILL' on a new node before it's appended is flagged, on the line that creates the node.
const child = figma.createFrame();
child.resize(100, 40);
child.layoutSizingHorizontal = 'FILL';
parent.appendChild(child);
let label = figma.createText();
label.layoutSizingVertical = "FILL";
const instance = component.createInstance();
instance.layoutSizingHorizontal = 'FILL';
// setBoundVariable('cornerRadius' or 'strokeWeight', null) is flagged.
frame.setBoundVariable('cornerRadius', null);
frame.setBoundVariable("strokeWeight", null);
// setBoundVariableForEffect() with 'color' and nothing setting spread after it is flagged.
const bound = figma.variables.setBoundVariableForEffect(shadow, 'color', colorVar);
frame.effects = [bound];
