// The first physical card is a buffer before the logical first card.
// After the one-card animation, reorder the keyed cards and recenter in
// one render. The viewport looks identical on both sides of the rebase.
export type LoopPosition = { start: number; offset: number; animate: boolean };
export const loopStart: LoopPosition = { start: 0, offset: 1, animate: false };
export const wrapIndex = (index: number, count: number) => ((index % count) + count) % count;
export function orderedLoop<T>(items: readonly T[], position: LoopPosition): T[] {
  return items.map((_, index) => items[wrapIndex(position.start + index - 1, items.length)]);
}
export function settleLoop(position: LoopPosition, count: number): LoopPosition {
  if (!position.animate) return position;
  return { start: wrapIndex(position.start + position.offset - 1, count), offset: 1, animate: false };
}
export function moveLoop(position: LoopPosition, direction: -1 | 1, count: number, reducedMotion: boolean): LoopPosition {
  if (position.animate) return position;
  return reducedMotion
    ? { start: wrapIndex(position.start + direction, count), offset: 1, animate: false }
    : { ...position, offset: 1 + direction, animate: true };
}
