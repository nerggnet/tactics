// The developer console's commands: stats, cheats and shortcuts, typed after ":".
// Battle commands work on a copy of the GameState and hand the result back to the battle
// scene; global ones (chapter, epilogue, speed) go through the host. Pure logic only —
// the console UI lives in devConsole.ts.

import { chapterNumber, chapterOrder } from "../content/campaign";
import { ignite } from "../engine/terrainFx";
import type { GameContent } from "../content/load";
import { getItem, MAX_INVENTORY, stackName } from "../engine/items";
import { evaluateOutcome, describeObjective } from "../engine/objectives";
import { EXP_PER_LEVEL, gainExp, MAX_LEVEL, STAT_KEYS } from "../engine/progression";
import type { Faction, GameState, ItemDef, Pos, Stats, UnitState } from "../engine/types";
import { ANIMATION_SPEEDS, type AnimationSpeed } from "./settings";

/** The battle in progress, as the console sees it. */
export type BattleHandle = {
  readonly state: GameState;
  /** The unit under the map cursor, if any (the default target of unit commands). */
  readonly cursorUnitId: string | null;
  /** The map cursor's tile. */
  readonly cursor: Pos;
  /** Null when the battle can't be changed right now (e.g. during the enemy phase). */
  readonly busy: string | null;
  /** Replaces the battle state (sprites, fog and the win/loss check follow). */
  update(state: GameState): void;
};

export type ConsoleHost = {
  readonly content: GameContent;
  battle(): BattleHandle | null;
  /** Restarts the current chapter from its preparations. */
  restart(): boolean;
  /** Jumps to a chapter (unsaved, like ?chapter=). */
  jumpTo(chapterId: string): void;
  /** Plays the final outro and the epilogue (like ?epilogue=). */
  epilogue(fallen: readonly string[]): void;
  setSpeed(speed: AnimationSpeed): void;
  /** Makes the next frame throw (tests the error screen). */
  crash(): void;
};

type Command = {
  readonly usage: string;
  readonly help: string;
  /** Needs a battle in progress. */
  readonly battle?: boolean;
  readonly run: (host: ConsoleHost, args: string[], b: BattleHandle | null) => string[];
  /** Tab completion for argument `index` (0-based): the words it may be. */
  readonly complete?: (host: ConsoleHost, index: number) => readonly Completion[];
};

/** A word Tab can insert, found by its own start or by the start of `name`. */
type Completion = { readonly word: string; readonly name?: string };

const squash = (t: string) => t.toLowerCase().replace(/[\s_-]/g, "");

const STAT_NAMES = STAT_KEYS as readonly string[];

/** A unit by id or name (case-insensitive, prefixes allowed), or the unit under the cursor. */
function findUnit(state: GameState, b: BattleHandle, ref: string | undefined): UnitState | string {
  if (!ref) {
    const u = b.cursorUnitId ? state.units.find((x) => x.id === b.cursorUnitId) : undefined;
    return u ?? "No unit under the cursor — name one (e.g. 'aren')";
  }
  const r = ref.toLowerCase();
  const exact = state.units.find((u) => u.id.toLowerCase() === r || u.name.toLowerCase() === r);
  if (exact) return exact;
  const matches = state.units.filter((u) => u.name.toLowerCase().startsWith(r) || u.id.toLowerCase().startsWith(r));
  if (matches.length === 1) return matches[0]!;
  return matches.length === 0 ? `No unit '${ref}'` : `'${ref}' could be ${matches.map((u) => u.name).join(", ")}`;
}

/** Units for "all", "player", "enemies", "allies", "boss", or a single unit. */
function findUnits(state: GameState, b: BattleHandle, ref: string | undefined, fallbackAll: Faction | null = null): UnitState[] | string {
  const r = ref?.toLowerCase();
  const byFaction = (f: Faction) => state.units.filter((u) => u.faction === f);
  if (r === "all" || (r === undefined && fallbackAll)) return byFaction(fallbackAll ?? "player");
  if (r === "player" || r === "players") return byFaction("player");
  if (r === "enemy" || r === "enemies") return byFaction("enemy");
  if (r === "ally" || r === "allies") return byFaction("ally");
  if (r === "boss") return state.units.filter((u) => u.isBoss);
  const u = findUnit(state, b, ref);
  return typeof u === "string" ? u : [u];
}

const replaceUnits = (state: GameState, changed: readonly UnitState[]): GameState => ({
  ...state,
  units: state.units.map((u) => changed.find((c) => c.id === u.id) ?? u),
});

const describe = (host: ConsoleHost, u: UnitState): string[] => {
  const cls = host.content.data.classes[u.classId]?.name ?? u.classId;
  const s = u.stats;
  const items = u.inventory.map((i) => `${stackName(host.content.data, i)} (${i.uses})`).join(", ") || "—";
  const ranks = Object.entries(u.weaponRanks).map(([k, v]) => `${k} ${v}`).join(", ");
  return [
    `${u.name} [${u.id}] · ${cls} Lv ${u.level}${u.growths ? ` · EXP ${u.exp}` : ""} · ${u.faction} at (${u.pos.x},${u.pos.y})${u.isBoss ? " · boss" : ""}`,
    `HP ${u.hp}/${s.hp}  Str ${s.str}  Mag ${s.mag}  Skl ${s.skl}  Spd ${s.spd}  Lck ${s.lck}  Def ${s.def}  Res ${s.res}  Con ${s.con}`,
    `Items: ${items}`,
    ...(ranks ? [`Weapon EXP: ${ranks}`] : []),
    ...(u.growths ? [`Growths: ${STAT_KEYS.map((k) => `${k} ${u.growths![k]}%`).join(" ")}`] : []),
  ];
};

/** Applies a changed state, checking whether removing units ended the battle. */
function commit(b: BattleHandle, state: GameState, died: readonly UnitState[] = []): void {
  const outcome = state.outcome === "ongoing" ? evaluateOutcome(state, died) : state.outcome;
  b.update({ ...state, outcome, cheated: true });
}

/** Item kinds as a player might type them: "swords", "staves", "items" (consumables). */
const KIND_WORDS: Readonly<Record<string, string>> = { staves: "staff", items: "consumable", consumables: "consumable" };
const NOT_WEAPONS = new Set(["staff", "consumable"]);

/**
 * Items grouped by kind, one per line with the id 'give' takes. `filter` is a kind (singular
 * or plural), "weapons", or text in the id or name.
 */
export function listItems(items: readonly ItemDef[], filter: string): string[] {
  const f = filter.trim().toLowerCase();
  const kinds = new Set(items.map((i) => i.kind as string));
  const kind = KIND_WORDS[f] ?? (kinds.has(f) ? f : kinds.has(f.replace(/s$/, "")) ? f.replace(/s$/, "") : undefined);
  const shown = items.filter((i) =>
    !f ? true : kind ? i.kind === kind : f === "weapons" ? !NOT_WEAPONS.has(i.kind) : squash(i.id).includes(squash(f)) || squash(i.name).includes(squash(f)),
  );
  if (shown.length === 0) return [`No items match '${filter}' (try 'items', 'items swords' or 'items weapons')`];
  const lines: string[] = [];
  for (const k of [...new Set(shown.map((i) => i.kind as string))]) {
    lines.push(`${k}:`);
    for (const i of shown.filter((x) => x.kind === k)) {
      const rank = "rank" in i && i.rank ? `rank ${i.rank}` : "";
      lines.push(`  ${i.id.padEnd(16)} ${i.name.padEnd(16)} ${rank.padEnd(7)} ${i.uses ? `${i.uses} use${i.uses === 1 ? "" : "s"}` : ""}`.trimEnd());
    }
  }
  return [...lines, "Give one with e.g. 'give aren silver_sword' (or its name)."];
}

export const COMMANDS: Readonly<Record<string, Command>> = {
  help: {
    usage: "help [command]",
    help: "List the commands, or explain one",
    run: (_h, [name]) => {
      if (name) {
        const c = COMMANDS[name.toLowerCase()];
        return c ? [c.usage, `  ${c.help}`] : [`No command '${name}'`];
      }
      return [
        "Commands (unit = name or id; omitted = the unit under the cursor):",
        ...Object.values(COMMANDS).map((c) => `  ${c.usage.padEnd(28)} ${c.help}`),
        "Keys: Enter runs, Esc closes, ↑↓ history, Tab completes.",
      ];
    },
  },
  units: {
    usage: "units [player|enemy|ally]",
    help: "List units with HP and position",
    battle: true,
    run: (_h, [f], b) => {
      const want = f?.toLowerCase().replace(/s$/, "").replace(/ie$/, "y");
      const list = b!.state.units.filter((u) => !want || want === "all" || u.faction === want);
      return list.map((u) => `${u.faction.padEnd(6)} ${u.name.padEnd(10)} Lv${String(u.level).padStart(2)}  HP ${String(u.hp).padStart(2)}/${String(u.stats.hp).padEnd(2)}  (${u.pos.x},${u.pos.y})${u.hasActed ? "  acted" : ""}${u.isBoss ? "  boss" : ""}`);
    },
  },
  stats: {
    usage: "stats [unit]",
    help: "Show a unit's stats, items, ranks and growths",
    battle: true,
    run: (h, [ref], b) => {
      const u = findUnit(b!.state, b!, ref);
      return typeof u === "string" ? [u] : describe(h, u);
    },
  },
  objective: {
    usage: "objective",
    help: "Show the objective, turn and RNG state",
    battle: true,
    run: (_h, _a, b) => [describeObjective(b!.state), `Turn ${b!.state.turn}, ${b!.state.phase} phase · RNG ${b!.state.rng}`],
  },
  heal: {
    usage: "heal [unit|all|enemies]",
    help: "Restore HP to full (all = your army)",
    battle: true,
    run: (_h, [ref], b) => {
      const us = findUnits(b!.state, b!, ref);
      if (typeof us === "string") return [us];
      commit(b!, replaceUnits(b!.state, us.map(({ sleep: _, ...u }) => ({ ...u, hp: u.stats.hp }))));
      return [`Healed ${us.map((u) => u.name).join(", ") || "nobody"}`];
    },
  },
  refresh: {
    usage: "refresh [unit|all]",
    help: "Let units that have acted move again",
    battle: true,
    run: (_h, [ref], b) => {
      const us = findUnits(b!.state, b!, ref, "player");
      if (typeof us === "string") return [us];
      commit(b!, replaceUnits(b!.state, us.map((u) => ({ ...u, hasActed: false, hasMoved: false }))));
      return [`Refreshed ${us.length} unit${us.length === 1 ? "" : "s"}`];
    },
  },
  kill: {
    usage: "kill <unit|enemies|boss>",
    help: "Remove units from the map (counts for the objective)",
    battle: true,
    run: (_h, [ref], b) => {
      if (!ref) return ["Kill whom? e.g. 'kill enemies' or 'kill boss'"];
      const us = findUnits(b!.state, b!, ref);
      if (typeof us === "string") return [us];
      const ids = new Set(us.map((u) => u.id));
      commit(b!, { ...b!.state, units: b!.state.units.filter((u) => !ids.has(u.id)) }, us);
      return [`Removed ${us.map((u) => u.name).join(", ") || "nobody"}`];
    },
  },
  win: {
    usage: "win",
    help: "Win the battle now",
    battle: true,
    run: (_h, _a, b) => {
      b!.update({ ...b!.state, outcome: "victory", cheated: true });
      return ["Victory!"];
    },
  },
  restart: {
    usage: "restart",
    help: "Restart the chapter from its preparations",
    run: (h) => (h.restart() ? ["Restarting the chapter"] : ["No chapter in progress"]),
  },
  level: {
    usage: "level [unit] [n]",
    help: "Level a unit up n times (default 1), rolling its growths",
    battle: true,
    run: (h, args, b) => {
      const n = Number(args.at(-1));
      const count = Number.isInteger(n) && args.length > 0 ? n : 1;
      const ref = Number.isInteger(n) && args.length > 0 ? args.slice(0, -1).join(" ") || undefined : args.join(" ") || undefined;
      const u = findUnit(b!.state, b!, ref);
      if (typeof u === "string") return [u];
      if (!u.growths) return [`${u.name} doesn't gain levels`];
      const r = gainExp(h.content.data, { ...u, exp: 0 }, count * EXP_PER_LEVEL, b!.state.rng);
      commit(b!, { ...replaceUnits(b!.state, [{ ...r.unit, exp: u.exp }]), rng: r.rng });
      return [`${u.name}: Lv ${u.level} → ${r.unit.level}`, ...describe(h, r.unit).slice(1, 2)];
    },
  },
  items: {
    usage: "items [kind|text]",
    help: "List the items 'give' takes, e.g. 'items swords', 'items weapons', 'items silver'",
    run: (h, args) => listItems(Object.values(h.content.data.items), args.join(" ")),
  },
  give: {
    usage: "give [unit] <item>",
    help: "Give an item (by id or name); to the convoy if the unit is full",
    battle: true,
    // The first argument may be the unit or the item; after that, only the item.
    complete: (h, index) => {
      const items = Object.values(h.content.data.items).map((i) => ({ word: i.id, name: i.name }));
      const units = h.battle()?.state.units.map((u) => ({ word: u.id, name: u.name })) ?? [];
      return index === 0 ? [...units, ...items] : items;
    },
    run: (h, args, b) => {
      if (args.length === 0) return ["Give what? e.g. 'give aren silver_sword'"];
      const items = Object.values(h.content.data.items);
      const tryItem = (s: string) => items.find((i) => squash(i.id) === squash(s) || squash(i.name) === squash(s));
      // The item is the longest tail of the arguments that names one.
      for (let split = 0; split < args.length; split++) {
        const item = tryItem(args.slice(split).join(" "));
        if (!item) continue;
        const u = findUnit(b!.state, b!, args.slice(0, split).join(" ") || undefined);
        if (typeof u === "string") return [u];
        const stack = { itemId: item.id, uses: item.uses };
        if (u.inventory.length < MAX_INVENTORY) {
          commit(b!, replaceUnits(b!.state, [{ ...u, inventory: [...u.inventory, stack] }]));
          return [`${u.name} received ${item.name}`];
        }
        commit(b!, { ...b!.state, convoy: [...b!.state.convoy, stack] });
        return [`${u.name}'s items are full: ${item.name} went to the convoy`];
      }
      return [`No item '${args.join(" ")}' ('items' lists them)`];
    },
  },
  set: {
    usage: "set [unit] <stat> <n>",
    help: "Set a stat (hp = current HP; maxhp, str, mag, skl, spd, lck, def, res, con, level; sleep = turns asleep)",
    battle: true,
    run: (_h, args, b) => {
      const n = Number(args.at(-1));
      const stat = args.at(-2)?.toLowerCase();
      if (args.length < 2 || !Number.isInteger(n) || !stat) return ["Usage: set [unit] <stat> <n>"];
      const u = findUnit(b!.state, b!, args.slice(0, -2).join(" ") || undefined);
      if (typeof u === "string") return [u];
      let next: UnitState;
      if (stat === "hp") next = { ...u, hp: Math.max(1, Math.min(u.stats.hp, n)) };
      else if (stat === "maxhp") next = { ...u, stats: { ...u.stats, hp: Math.max(1, n) }, hp: Math.min(u.hp, Math.max(1, n)) };
      else if (stat === "level") next = { ...u, level: Math.max(1, Math.min(MAX_LEVEL, n)) };
      else if (stat === "sleep") {
        const { sleep: _, ...awake } = u;
        next = n > 0 ? { ...awake, sleep: n } : awake;
      }
      else if (STAT_NAMES.includes(stat)) next = { ...u, stats: { ...u.stats, [stat]: Math.max(0, n) } as Stats };
      else return [`No stat '${stat}'`];
      commit(b!, replaceUnits(b!.state, [next]));
      return [`${u.name}: ${stat} = ${n}`];
    },
  },
  move: {
    usage: "move [unit] <x> <y>",
    help: "Teleport a unit to an empty tile",
    battle: true,
    run: (_h, args, b) => {
      const [x, y] = args.slice(-2).map(Number);
      if (args.length < 2 || !Number.isInteger(x) || !Number.isInteger(y)) return ["Usage: move [unit] <x> <y>"];
      const s = b!.state;
      if (x! < 0 || y! < 0 || x! >= s.map.width || y! >= s.map.height) return [`(${x},${y}) is off the map (${s.map.width}×${s.map.height})`];
      const u = findUnit(s, b!, args.slice(0, -2).join(" ") || undefined);
      if (typeof u === "string") return [u];
      if (s.units.some((o) => o.id !== u.id && o.pos.x === x && o.pos.y === y)) return [`(${x},${y}) is taken`];
      commit(b!, replaceUnits(s, [{ ...u, pos: { x: x!, y: y! } }]));
      return [`${u.name} → (${x},${y})`];
    },
  },
  fog: {
    usage: "fog [on|off]",
    help: "Toggle fog of war",
    battle: true,
    run: (_h, [v], b) => {
      const on = v === undefined ? !b!.state.fog : v.toLowerCase() === "on";
      commit(b!, { ...b!.state, fog: on });
      return [`Fog of war ${on ? "on" : "off"}`];
    },
  },
  fire: {
    usage: "fire [x y]",
    help: "Set a forest alight (under the cursor, or at x y)",
    battle: true,
    run: (h, args, b) => {
      const s = b!.state;
      const [x, y] = args.length >= 2 ? args.slice(-2).map(Number) : [b!.cursor.x, b!.cursor.y];
      if (!Number.isInteger(x) || !Number.isInteger(y) || x! < 0 || y! < 0 || x! >= s.map.width || y! >= s.map.height) return ["Usage: fire [x y] (on the map)"];
      const lit = ignite(h.content.data, { ...s, fire: s.fire ?? { burning: [] } }, [{ x: x!, y: y! }]);
      if (lit.events.length === 0) return [`Nothing to burn at (${x},${y}): only forests catch fire`];
      commit(b!, lit.state);
      return [`Fire at (${x},${y}); it spreads through the forest each turn`];
    },
  },
  night: {
    usage: "night [on|off]",
    help: "Make it night (fog, stronger dark magic) or day, until the cycle turns",
    battle: true,
    run: (_h, [v], b) => {
      const s = b!.state;
      const on = v === undefined ? !(s.daylight?.night ?? false) : v.toLowerCase() === "on";
      const daylight = s.daylight ?? { every: 3, from: on ? ("night" as const) : ("day" as const), night: on };
      commit(b!, { ...s, daylight: { ...daylight, night: on } });
      return [on ? "Night" : "Day"];
    },
  },
  instantlevel: {
    usage: "instantlevel [on|off]",
    help: "Every action that gives EXP gives a level (whole campaign)",
    battle: true,
    run: (_h, [v], b) => {
      const on = v === undefined ? !b!.state.instantLevel : v.toLowerCase() === "on";
      commit(b!, { ...b!.state, instantLevel: on });
      return [on ? "Instant level-ups on: every action that gives EXP gives a level, from now on in this campaign" : "Instant level-ups off"];
    },
  },
  chapter: {
    usage: "chapter [id|number]",
    help: "List the chapters, or jump to one (not saved)",
    run: (h, [ref]) => {
      const order = chapterOrder(h.content);
      // Chapters off the first route (another road at a fork) are listed by their number too.
      const all = [...order, ...Object.keys(h.content.chapters).filter((id) => !order.includes(id))].sort(
        (a, b) => chapterNumber(h.content, a) - chapterNumber(h.content, b),
      );
      if (!ref) return all.map((id) => `${String(chapterNumber(h.content, id)).padStart(2)}  ${id.padEnd(5)} ${h.content.chapters[id]!.title}`);
      const id = /^\d+$/.test(ref) ? order[Number(ref) - 1] : all.find((c) => c === ref.toLowerCase());
      if (!id) return [`No chapter '${ref}'`];
      h.jumpTo(id);
      return [`Jumping to ${id}: ${h.content.chapters[id]!.title} (progress is not saved)`];
    },
  },
  epilogue: {
    usage: "epilogue [fallen unit ids…]",
    help: "Play the final outro and the epilogue (not saved)",
    run: (h, fallen) => {
      h.epilogue(fallen.map((f) => f.toLowerCase()));
      return ["Playing the ending"];
    },
  },
  speed: {
    usage: "speed <normal|fast|instant>",
    help: "Set the animation speed",
    run: (h, [v]) => {
      const s = ANIMATION_SPEEDS.find((x) => x === v?.toLowerCase());
      if (!s) return [`Usage: speed <${ANIMATION_SPEEDS.join("|")}>`];
      h.setSpeed(s);
      return [`Animation speed: ${s}`];
    },
  },
  crash: {
    usage: "crash",
    help: "Cause an error on purpose (tests the error screen; a battle is saved first)",
    run: (h) => {
      h.crash();
      return ["Crashing…"];
    },
  },
};

/** Runs one console line and returns the lines to print. */
export function runCommand(host: ConsoleHost, line: string): string[] {
  const [name, ...args] = line.trim().split(/\s+/);
  if (!name) return [];
  const cmd = COMMANDS[name.toLowerCase()];
  if (!cmd) return [`Unknown command '${name}' — type 'help'`];
  const battle = host.battle();
  if (cmd.battle) {
    if (!battle) return [`'${name}' only works in a battle`];
    if (battle.busy) return [battle.busy];
    if (battle.state.outcome !== "ongoing") return ["The battle is already over"];
  }
  try {
    return cmd.run(host, args, battle);
  } catch (e) {
    return [`Error: ${e instanceof Error ? e.message : String(e)}`];
  }
}

/** Command names starting with `prefix` (for Tab completion). */
export const completions = (prefix: string): string[] => Object.keys(COMMANDS).filter((c) => c.startsWith(prefix.toLowerCase()));

/**
 * Tab on the console line `text`: the line completed as far as the matches agree (a
 * single match also gets a trailing space), and the matches to show when there are
 * several. Completes the command name, then the arguments of commands that support it.
 */
export function completeLine(host: ConsoleHost, text: string): { text: string; options: string[] } {
  const words = text.split(" ");
  const last = words.at(-1)!;
  const head = text.slice(0, text.length - last.length);
  let options: string[];
  if (words.length === 1) options = completions(last);
  else {
    const cmd = COMMANDS[words[0]!.toLowerCase()];
    const index = words.slice(1).filter((w, i, all) => w !== "" || i === all.length - 1).length - 1;
    const want = squash(last);
    const found = (cmd?.complete?.(host, index) ?? []).filter((c) => squash(c.word).startsWith(want) || (c.name !== undefined && squash(c.name).startsWith(want)));
    options = [...new Set(found.map((c) => c.word))];
  }
  if (options.length === 0) return { text, options: [] };
  if (options.length === 1) return { text: `${head}${options[0]} `, options: [] };
  // As far as the matches agree, but never shorter than what was typed.
  let common = options[0]!;
  for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
  return { text: common.length > last.length ? head + common : text, options };
}
