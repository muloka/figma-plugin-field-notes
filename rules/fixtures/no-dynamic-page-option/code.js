const a = figma.getNodeById('1:2');
figma.on('documentchange', () => {});
const v = figma.variables.createVariable('a', collection.id, 'FLOAT');
node.setBoundVariable('width', widthVar.id);
node.setExplicitVariableModeForCollection(theme.id, dark.modeId);
