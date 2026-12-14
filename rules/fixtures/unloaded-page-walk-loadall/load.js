// The project's only loadAllPagesAsync() call, in a worker file of its own.
export async function loadEverything() {
  await figma.loadAllPagesAsync();
}
