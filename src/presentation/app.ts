import { Application, TextureStyle } from "pixi.js";
import { content } from "../content";
import { defaultStore, Saves } from "../platform/saves";
import { art } from "./art";
import { Game } from "./game";
import { Input } from "./input";
import { t } from "./strings";
import { SCREEN_H, SCREEN_W } from "./theme";
import { PANEL_HEIGHT, SIDE_WIDTH, TouchControls } from "./touchControls";
import { DevConsole } from "./devConsole";
import { onRefit, wholePixels } from "./display";
import { loadFonts } from "./fonts";
import { preventZoom } from "../platform/noZoom";

/** Longest frame we simulate, so a backgrounded tab doesn't cause a huge jump. */
const MAX_FRAME_MS = 100;
/**
 * In the end-to-end tests (?e2e) frames may be much longer: CI machines draw slowly, and
 * with the 100 ms cap their animations ran in slow motion (a fight took minutes).
 */
const E2E_MAX_FRAME_MS = 1000;

export async function startApp(mount: HTMLElement): Promise<void> {
  TextureStyle.defaultOptions.scaleMode = "nearest";
  preventZoom();

  const app = new Application();
  // autoStart: false — the frame loop at the end of this function drives updates and
  // rendering itself, so that an error can't stop it.
  await app.init({ width: SCREEN_W, height: SCREEN_H, background: 0x000000, antialias: false, autoStart: false });
  mount.appendChild(app.canvas);

  // The game is laid out at 240×160 and drawn at the window's full resolution
  // (scale × devicePixelRatio), so shapes and text stay crisp at any scale. By default it
  // fills the window (keeping its 3:2 shape); art pixels then differ by at most one screen
  // pixel in size, which is hard to see on today's screens. Options → Screen size → Whole
  // pixels uses the largest whole-number scale instead (except on small screens, where that
  // would be 1×). With touch controls the game leaves room for them: below it in portrait,
  // beside it in landscape.
  const input = new Input(window);
  let touch: TouchControls | null = null;
  const fit = () => {
    const controls = touch?.visible ? touch.orientation : null;
    const w = window.innerWidth - (controls === "landscape" ? 2 * SIDE_WIDTH : 0);
    const h = window.innerHeight - (controls === "portrait" ? PANEL_HEIGHT : 0);
    const fitScale = Math.min(w / SCREEN_W, h / SCREEN_H);
    const dpr = window.devicePixelRatio;
    let resolution: number;
    if (wholePixels() && fitScale >= 2) resolution = Math.floor(fitScale) * dpr;
    else {
      // A canvas of whole device pixels in exactly 3:2 (width a multiple of 3), so the
      // browser never resamples it.
      const k = Math.max(3, Math.floor((Math.max(0.5, fitScale) * dpr * SCREEN_W) / 3) * 3);
      resolution = k / SCREEN_W;
    }
    app.renderer.resize(SCREEN_W, SCREEN_H, resolution);
    app.canvas.style.width = `${(SCREEN_W * resolution) / dpr}px`;
    app.canvas.style.height = `${(SCREEN_H * resolution) / dpr}px`;
    // Portrait: centre the game in the space above the controls.
    mount.style.height = controls === "portrait" ? `calc(100% - ${PANEL_HEIGHT}px)` : "";
  };
  touch = new TouchControls(input, fit);
  onRefit(fit);
  fit();
  window.addEventListener("resize", fit);

  const params = new URLSearchParams(window.location.search);
  // `?seed=123` makes every battle's random rolls reproducible (handy for bug reports).
  const seedParam = params.get("seed");
  const seed = seedParam !== null && /^\d+$/.test(seedParam) ? Number(seedParam) : undefined;
  // `?chapter=ch2` jumps straight into a chapter, without saving (development).
  const chapterParam = params.get("chapter");
  const startChapter = chapterParam !== null && content.chapters[chapterParam] ? chapterParam : undefined;
  // `?epilogue` plays the final outro and the epilogue with everyone recruited;
  // `?epilogue=bryn,caius` has those characters fall (development).
  const epilogueParam = params.get("epilogue");
  const epilogue = epilogueParam !== null ? epilogueParam.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : undefined;

  // The loading screen in index.html: switch its bar from "busy" to real progress.
  const fill = document.querySelector<HTMLElement>("#loading .fill");
  const text = document.querySelector<HTMLElement>("#loading .text");
  fill?.classList.add("real");
  performance.mark("tactics:art-start");
  const fonts = loadFonts();
  await art.load((done) => {
    if (fill) fill.style.width = `${Math.round(done * 100)}%`;
    if (text) text.textContent = t("app.loading", { percent: Math.round(done * 100) });
  }); // optional artwork from assets/; placeholders otherwise
  await fonts;
  performance.measure("tactics:art", "tactics:art-start");
  const store = defaultStore();
  const game = new Game(app.stage, input, content, new Saves(store, content), store, {
    touch,
    ...(seed !== undefined ? { seed } : {}),
    ...(startChapter ? { startChapter } : {}),
    ...(epilogue ? { epilogue } : {}),
  });
  game.start();
  // Phones close background tabs: save the battle whenever the page is hidden or closed.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") game.autoSuspend();
  });
  window.addEventListener("pagehide", () => game.autoSuspend());
  document.querySelector("#loading")?.remove();
  // `?e2e`: a read-only hook for the end-to-end tests (e2e/).
  if (params.has("e2e")) (window as unknown as { __tactics: unknown }).__tactics = { info: () => game.debugInfo(), overflow: () => game.overflow() };
  performance.mark("tactics:ready");
  new DevConsole(game.consoleHost(), () => game.consoleEnabled);

  // Taps and drags on the game itself (touch or mouse): a short press without much
  // movement is a tap; moving further turns it into a drag (e.g. scrolling the map).
  const toGame = (e: PointerEvent) => {
    const r = app.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * SCREEN_W) / r.width, y: ((e.clientY - r.top) * SCREEN_H) / r.height };
  };
  let press: { id: number; x: number; y: number; lastX: number; lastY: number; time: number; dragging: boolean } | null = null;
  app.canvas.style.touchAction = "none";
  app.canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || press) return;
    const p = toGame(e);
    press = { id: e.pointerId, x: p.x, y: p.y, lastX: p.x, lastY: p.y, time: performance.now(), dragging: false };
    app.canvas.setPointerCapture(e.pointerId);
  });
  app.canvas.addEventListener("pointermove", (e) => {
    if (!press || e.pointerId !== press.id) return;
    const p = toGame(e);
    if (!press.dragging && Math.hypot(p.x - press.x, p.y - press.y) > 6) press.dragging = true;
    if (press.dragging) game.drag(p.x - press.lastX, p.y - press.lastY);
    press.lastX = p.x;
    press.lastY = p.y;
  });
  const end = (e: PointerEvent, cancelled: boolean) => {
    if (!press || e.pointerId !== press.id) return;
    const tap = !press.dragging && !cancelled && performance.now() - press.time < 600;
    const { x, y } = press;
    press = null;
    if (tap) game.tap(x, y);
  };
  app.canvas.addEventListener("pointerup", (e) => end(e, false));
  app.canvas.addEventListener("pointercancel", (e) => end(e, true));
  // The frame loop. Pixi's own ticker stops for good when a frame throws, which froze the
  // game; here the next frame is always scheduled first, and an error goes to the game,
  // which saves the battle and shows what happened.
  const maxFrame = params.has("e2e") ? E2E_MAX_FRAME_MS : MAX_FRAME_MS;
  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min(Math.max(0, now - last), maxFrame);
    last = now;
    try {
      game.update(dt);
      app.renderer.render(app.stage);
    } catch (e) {
      game.fail(e);
    }
  };
  requestAnimationFrame(frame);
}
