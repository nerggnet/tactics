/**
 * Keeps phone browsers from zooming the page. The game is played by tapping, and two quick
 * taps (say, moving the cursor and then confirming) count as a double tap, which zooms in;
 * pinches zoom too. Safari on iOS ignores `user-scalable=no` in the viewport tag, so the
 * gestures are blocked here as well, and if the page gets zoomed anyway it is zoomed back out.
 *
 * The game reads taps as pointer events, which still arrive when the touch events' default
 * actions (zooming, and the click that follows a tap) are prevented. Text fields (the
 * developer console) keep their default behavior, so they can still be focused by tapping.
 */
export function preventZoom(): void {
  const isField = (target: EventTarget | null) =>
    target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
  const block = (e: Event) => {
    if (!isField(e.target)) e.preventDefault();
  };
  // A double tap zooms at the second tap's end; preventing every tap's end stops it.
  document.addEventListener("touchend", block, { passive: false });
  // Pinches: two-finger moves, and Safari's gesture events.
  document.addEventListener("touchmove", (e) => e.touches.length > 1 && e.preventDefault(), { passive: false });
  for (const type of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(type, block, { passive: false });
  document.addEventListener("dblclick", block, { passive: false });

  // Zoomed anyway: setting the viewport tag again makes the browser return to scale 1.
  const viewport = window.visualViewport;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!viewport || !meta) return;
  const content = meta.content;
  let resetting = false;
  viewport.addEventListener("resize", () => {
    if (viewport.scale <= 1.01 || resetting) return;
    resetting = true;
    meta.content = "width=device-width, initial-scale=1.0, maximum-scale=1.0";
    setTimeout(() => {
      meta.content = content;
      resetting = false;
    }, 50);
  });
}
