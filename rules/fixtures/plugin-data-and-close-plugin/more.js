figma.notify('more');
if (!sel.length) {
  figma.notify(
    'Select at least one frame to export.',
    { error: true },
  );
  figma.closePlugin();
}
run();
if (done) {
  figma.closePlugin();
};
run();
if (a) {
  log('one');
  log('two');
  figma.closePlugin();
}
run();
