const DEFAULT = 50;
const LARGEST = 100;

/** How many items a page holds when this many are asked for: 0, or nothing said, leaves it to us. */
export function sizeOfPage(asked = 0): number {
  return asked > 0 ? Math.min(asked, LARGEST) : DEFAULT;
}
