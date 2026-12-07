// A string that names loadAllPagesAsync() is not a call, so it mustn't silence documentchange-without-loadall.
const hint = 'Call figma.loadAllPagesAsync() before listening';
figma.on('documentchange', (event) => {
  console.log(hint, event.documentChanges.length);
});
