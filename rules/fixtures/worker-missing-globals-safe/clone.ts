figma.notify('clone');
function structuredClone(v: any): any {
  return JSON.parse(JSON.stringify(v));
}
class Store {
  structuredClone(v: unknown): Record<string, unknown> {
    return {};
  }
}
type Subtle = typeof crypto.subtle;
