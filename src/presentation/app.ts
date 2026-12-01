import { Application, TextureStyle } from "pixi.js";
import { content } from "../content";
import { defaultStore, Saves } from "../platform/saves";
import { art } from "./art";
import { Game } from "./game";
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

  await art.load(); // optional artwork from assets/; placeholders otherwise
  const store = defaultStore();
  const game = new Game(app.stage, new Input(window), content, new Saves(store, content), store, {
    ...(seed !== undefined ? { seed } : {}),
    ...(startChapter ? { startChapter } : {}),
    ...(epilogue ? { epilogue } : {}),
  });
  game.start();
  app.ticker.add((ticker) => game.update(Math.min(ticker.deltaMS, MAX_FRAME_MS)));
}
