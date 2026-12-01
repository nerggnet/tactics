// Loads the bundled font before anything is drawn. Without it each platform picked its own
// monospace font (Menlo on Macs, Consolas on Windows, whatever Linux had), so text looked
// different everywhere, and on Linux could change size once a fallback was swapped.

import regular from "../../assets/fonts/DejaVuSansMono.woff2?url";
import bold from "../../assets/fonts/DejaVuSansMono-Bold.woff2?url";

export async function loadFonts(): Promise<void> {
  if (typeof FontFace === "undefined" || typeof document === "undefined") return;
  const faces = [
    new FontFace("Tactics Mono", `url(${regular})`, { weight: "400" }),
    new FontFace("Tactics Mono", `url(${bold})`, { weight: "700" }),
  ];
  await Promise.all(
    faces.map(async (face) => {
      try {
        document.fonts.add(await face.load());
      } catch (e) {
        console.warn("Could not load the game's font; using the system's", e);
      }
    }),
  );
}
