// The project's isInDocument filter, in a worker file of its own.
export function isInDocument(node) {
  let n = node;
  while (n.parent) n = n.parent;
  return n === figma.root;
}
export const keepInDocument = (nodes) => nodes.filter(isInDocument);
