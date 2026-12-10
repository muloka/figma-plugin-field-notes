// Not flagged: FILL after appending, the corner and side fields, and spread set back after binding.
const parent = figma.createFrame();
parent.layoutMode = 'HORIZONTAL';
// Appended first, inserted first, passed to a helper first, HUG, or a parameter of another function.
const appended = figma.createFrame();
parent.appendChild(appended);
appended.layoutSizingHorizontal = 'FILL';
const inserted = figma.createRectangle();
parent.insertChild(0, inserted);
inserted.layoutSizingVertical = 'FILL';
const viaHelper = figma.createRectangle();
add(parent, viaHelper);
viaHelper.layoutSizingHorizontal = 'FILL';
const hug = figma.createFrame();
hug.layoutSizingHorizontal = 'HUG';
const makeText = () => {
  const n = figma.createText();
  return n;
};
const stretch = (n) => { n.layoutSizingHorizontal = 'FILL'; };
// Each corner or side passed null, and a variable passed to cornerRadius.
frame.setBoundVariable('topLeftRadius', null);
frame.setBoundVariable('strokeTopWeight', null);
frame.setBoundVariable('cornerRadius', radiusVar);
// 'color' bound with spread set back after it, and other fields bound.
const kept = { ...figma.variables.setBoundVariableForEffect(shadow, 'color', colorVar) };
if (shadow.spread !== undefined) kept.spread = shadow.spread;
const spreadBound = figma.variables.setBoundVariableForEffect(shadow, 'spread', spreadVar);
const blur = figma.variables.setBoundVariableForEffect(layerBlur, 'radius', radiusVar);
// Each of these stops the search by itself: a reassignment, a return, an arrow function, a function.
let reused = figma.createFrame();
reused = existingFrame;
reused.layoutSizingHorizontal = 'FILL';
function build() {
  const made = figma.createFrame();
  return made;
}
made.layoutSizingHorizontal = 'FILL';
const later = figma.createFrame();
const fillLater = () => later.layoutSizingHorizontal = 'FILL';
const deferred = figma.createFrame();
function fillDeferred() { deferred.layoutSizingVertical = 'FILL'; }
