// How the 240×160 game is scaled to the window (Options → Screen size). app.ts registers
// the function that re-fits the canvas.

let whole = false;
let refit: () => void = () => {};

/** Only whole-number scales (2×, 3×…), leaving a border, instead of filling the window. */
export const wholePixels = (): boolean => whole;

export function setWholePixels(on: boolean): void {
  if (on === whole) return;
  whole = on;
  refit();
}

export function onRefit(f: () => void): void {
  refit = f;
}
