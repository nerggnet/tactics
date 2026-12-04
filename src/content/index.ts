// Bundles every content file at build time and validates it once at startup.
// Adding a chapter or map only requires dropping a JSON file into /content/chapters or /maps.

import classes from "../../content/classes.json";
import items from "../../content/items.json";
import skills from "../../content/skills.json";
import supports from "../../content/supports.json";
import terrain from "../../content/terrain.json";
import units from "../../content/units.json";
import { loadContent, type GameContent } from "./load";

const chapters = import.meta.glob("../../content/chapters/*.json", { eager: true, import: "default" });
const maps = import.meta.glob("../../maps/*.json", { eager: true, import: "default" });

export const content: GameContent = loadContent({ terrain, classes, items, units, chapters, maps, supports, skills });
