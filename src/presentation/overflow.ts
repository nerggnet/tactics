// A check for text that doesn't fit (for end-to-end tests, ?e2e): every visible text on the
// stage must lie inside the window (Panel) it is drawn in, or inside the screen if it isn't
// in one. The battle map's own texts (damage numbers, foresight) are left out: they move
// with the map and may scroll off the edge.

import { Text, type Container } from "pixi.js";
import { MapView } from "./battle/mapView";
import { SCREEN_H, SCREEN_W } from "./theme";
import { Panel } from "./ui";

export type Overflow = { readonly text: string; readonly by: number; readonly inside: "panel" | "screen" };

/** How far a text may stick out (antialiased glyph edges). */
const SLACK = 1;

export function overflowingTexts(stage: Container): Overflow[] {
  const out: Overflow[] = [];
  const visit = (node: Container, panel: Panel | null, shown: boolean) => {
    if (node instanceof MapView) return;
    const visible = shown && node.visible && node.alpha > 0;
    if (!visible) return;
    const within = node instanceof Panel ? node : panel;
    if (node instanceof Text && node.text.trim() !== "") {
      const b = node.getBounds();
      const tl = stage.toLocal({ x: b.x, y: b.y });
      const br = stage.toLocal({ x: b.x + b.width, y: b.y + b.height });
      let box = { x0: 0, y0: 0, x1: SCREEN_W, y1: SCREEN_H };
      if (within) {
        const p = within.getBounds();
        const ptl = stage.toLocal({ x: p.x, y: p.y });
        // The panel's own size (its bounds include the shadow and the text that overflows).
        box = { x0: ptl.x, y0: ptl.y, x1: ptl.x + within.panelWidth, y1: ptl.y + within.panelHeight };
      }
      const by = Math.max(box.x0 - tl.x, box.y0 - tl.y, br.x - box.x1, br.y - box.y1);
      if (by > SLACK) out.push({ text: node.text, by: Math.round(by), inside: within ? "panel" : "screen" });
    }
    for (const child of node.children) visit(child as Container, within, visible);
  };
  visit(stage, null, true);
  return out;
}
