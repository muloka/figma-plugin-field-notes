// Appended through a cast or a non-null assertion first, and 'color' unbound with null.
export function cards(parent: FrameNode): void {
  const cast = figma.createFrame();
  parent.appendChild(cast as SceneNode);
  cast.layoutSizingHorizontal = 'FILL';
  const asserted = figma.createFrame();
  parent.appendChild(asserted!);
  asserted.layoutSizingVertical = 'FILL';
  const unbound = figma.variables.setBoundVariableForEffect(shadow, 'color', null);
}
