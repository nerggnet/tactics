import { Application, TextureStyle } from "pixi.js";
import { content } from "../content";
import { BattleScene } from "./battleScene";
import { Input } from "./input";
import { SCREEN_H, SCREEN_W } from "./theme";

/** Longest frame we simulate, so a backgrounded tab doesn't cause a huge jump. */
const MAX_FRAME_MS = 100;

export async function startApp(mount: HTMLElement): Promise<void> {
  TextureStyle.defaultOptions.scaleMode = "nearest";

  const app = new Application();
  await app.init({ width: SCREEN_W, height: SCREEN_H, background: 0x000000, antialias: false });
  mount.appendChild(app.canvas);

  // The game is laid out at 240×160 and shown at the largest integer scale that fits.
  // Rendering at scale × devicePixelRatio keeps shapes and text crisp.
  const fit = () => {
    const scale = Math.max(1, Math.floor(Math.min(window.innerWidth / SCREEN_W, window.innerHeight / SCREEN_H)));
    app.renderer.resize(SCREEN_W, SCREEN_H, scale * window.devicePixelRatio);
    app.canvas.style.width = `${SCREEN_W * scale}px`;
    app.canvas.style.height = `${SCREEN_H * scale}px`;
  };
  fit();
  window.addEventListener("resize", fit);

  // `?seed=123` makes a battle's random rolls reproducible (handy for bug reports).
  const seedParam = new URLSearchParams(window.location.search).get("seed");
  const seed = seedParam !== null && /^\d+$/.test(seedParam) ? Number(seedParam) : undefined;
  // `?chapter=ch2` starts at a specific chapter.
  const chapterParam = new URLSearchParams(window.location.search).get("chapter");
  const chapter = chapterParam !== null && content.chapters[chapterParam] ? chapterParam : content.firstChapter;
  const scene = new BattleScene(content, chapter, seed, new Input(window));
  app.stage.addChild(scene.root);
  app.ticker.add((ticker) => scene.update(Math.min(ticker.deltaMS, MAX_FRAME_MS)));
}
