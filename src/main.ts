import { startApp } from "./presentation/app";

const mount = document.querySelector<HTMLElement>("#app");
if (!mount) throw new Error("Missing #app element");
startApp(mount).catch((err: unknown) => {
  console.error(err);
  mount.textContent = `Failed to start: ${String(err)}`;
});
