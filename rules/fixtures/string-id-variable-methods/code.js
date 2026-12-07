// Variable methods given an id instead of the object, in a dynamic-page plugin.
// createVariable: the collection's id, written out or from .id, is flagged; the collection is not.
const a = figma.variables.createVariable('a', collection.id, 'FLOAT');
const b = figma.variables.createVariable(`b/${key}`, 'VariableCollectionId:1:2', 'COLOR');
const c = figma.variables.createVariable('c', collection, 'FLOAT');
// setBoundVariable: an id is flagged; the variable, null, and a lookup keyed by an id are not.
node.setBoundVariable('width', widthVar.id);
node.setBoundVariable(field, "VariableID:3:4");
node.setBoundVariable('width', widthVar);
node.setBoundVariable('width', null);
node.setBoundVariable(field, swap[alias.id]);
const paint = figma.variables.setBoundVariableForPaint(base, 'color', colorVar);
// set/clearExplicitVariableModeForCollection: an id is flagged, including through ?.; the collection is not.
node.setExplicitVariableModeForCollection(theme.id, dark.modeId);
node.setExplicitVariableModeForCollection('VariableCollectionId:146:927', '146:1');
node.setExplicitVariableModeForCollection(theme, dark.modeId);
node.clearExplicitVariableModeForCollection(this.theme?.id);
node.clearExplicitVariableModeForCollection(theme);
// Blind spot: an id held in a variable with another name isn't flagged, though it throws too.
node.setExplicitVariableModeForCollection(collectionId, modeId);
// node.setBoundVariable('width', widthVar.id); in a comment is not flagged.
// A createVariable method on another object is not flagged.
store.createVariable('a', group.id, 'FLOAT');
// The multi-line form with a trailing comma, and an indexed collection, are flagged.
node.setBoundVariable(
  'width',
  widthVar.id,
);
node.setExplicitVariableModeForCollection(collections[0].id, modeId);
// A literal id that isn't the whole argument is not flagged.
node.setBoundVariable('width', 'VariableID:1:2' in map ? map[k] : null);
// Blind spot: a call in an earlier argument hides the id.
figma.variables.createVariable(getName(), collection.id, 'FLOAT');
