// TypeScript: a typed declaration, and a name that starts with $.
export function card(parent: FrameNode): FrameNode {
  const card: FrameNode = figma.createFrame();
  card.layoutSizingHorizontal = 'FILL';
  parent.appendChild(card);
  const $badge = figma.createFrame();
  $badge.layoutSizingVertical = 'FILL';
  parent.appendChild($badge);
  return card;
}
