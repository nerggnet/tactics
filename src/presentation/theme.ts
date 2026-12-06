// Visual constants. The game renders at a fixed GBA resolution and is scaled up by integer factors.

export const SCREEN_W = 240;
export const SCREEN_H = 160;
export const TILE = 16;

/**
 * The game's font, bundled (assets/fonts, loaded by fonts.ts) so text looks and measures the
 * same everywhere: DejaVu Sans Mono, which Apple's Menlo is based on. Menus line up columns
 * with spaces, so it must stay monospaced.
 */
export const FONT = '"Tactics Mono", Menlo, Consolas, monospace';

const STANDARD = {
  player: 0x2f5fd0,
  enemy: 0xc8323c,
  ally: 0x2e9e4a,
  acted: 0x6a6a72,
  unitBorder: 0x101018,
  letter: 0xffffff,
  hpBack: 0x202020,
  hpFill: 0x68e068,
  moveRange: 0x3a78ff,
  threat: 0xff3030,
  path: 0xfff4b0,
  pathEdge: 0x7a5a10,
  cursor: 0xffe040,
  cursorShadow: 0x403000,
  panelFill: 0x1c2c6c,
  panelBorder: 0xd8e0f8,
  panelShadow: 0x0a1030,
  highlight: 0x3c64c8,
  text: 0xffffff,
  textDim: 0xa8b4d8,
  attackRange: 0xff4040,
  staffRange: 0x40d060,
  advantage: 0x80ff80,
  disadvantage: 0xff8080,
  crit: 0xffe040,
  /** Hit raised by a bonded partner nearby (supports). */
  bond: 0xff9ad8,
};

/**
 * Options → Colours: colour-blind friendly (2.8). Red and green never carry meaning on their
 * own: the factions are blue, vermillion and yellow, ranges blue, orange and sky blue, the
 * danger zone purple (from the Okabe–Ito palette), and the overlays get patterns too.
 */
const COLOR_BLIND: Partial<typeof STANDARD> = {
  player: 0x0072b2,
  enemy: 0xd55e00,
  ally: 0xe8d838,
  hpFill: 0x56b4e9,
  moveRange: 0x2a7ad8,
  threat: 0xcc79a7,
  attackRange: 0xe69f00,
  staffRange: 0x56e4e9,
  advantage: 0x56b4e9,
  disadvantage: 0xe69f00,
};

/** The colours in use: the standard palette, or the colour-blind one (setColorBlind). */
export const PALETTE: { -readonly [K in keyof typeof STANDARD]: number } = { ...STANDARD };

let colorBlind = false;

/** Switches the palette. Scenes read PALETTE as they draw, so what is drawn next uses it. */
export function setColorBlind(on: boolean): void {
  colorBlind = on;
  Object.assign(PALETTE, STANDARD, on ? COLOR_BLIND : {});
}

/** Whether the colour-blind palette (and the overlay patterns) is on. */
export const isColorBlind = (): boolean => colorBlind;

/** Placeholder terrain colours: [base, detail]. */
export const TERRAIN_COLORS: Readonly<Record<string, readonly [number, number]>> = {
  plains: [0x8cc46c, 0x7ab25c],
  forest: [0x5a9a48, 0x2f6a2c],
  mountain: [0xa8865a, 0x6e5434],
  peak: [0x7a6248, 0xeeeeee],
  water: [0x3a74c8, 0x8cb8f0],
  bridge: [0xb08048, 0x6e4a24],
  wall: [0x5c5c68, 0x3c3c46],
  fort: [0x9a9aa4, 0x5c5c68],
  village: [0x8cc46c, 0xd09858],
  throne: [0x8a6aa8, 0xe0c040],
  floor: [0xb8a07a, 0xa48c66],
  pillar: [0xb8a07a, 0x6e6a60],
  gate: [0x7a5a3a, 0x3c2c1c],
  door: [0x6a4424, 0x3a2410],
  chest: [0xb8a07a, 0xc8901c],
  chest_empty: [0xb8a07a, 0x7a5a30],
  sea: [0x2a5aa8, 0x6a9ad8],
  ruins: [0x8a8a70, 0x4a4438],
  ballista: [0xb8a07a, 0x5a3a10],
  sand: [0xe0c888, 0xc8a860],
  oasis: [0xe0c888, 0x3a8ad0],
  fire: [0x6e6a64, 0xff8a24],
  ash: [0x7c7870, 0x5a5650],
  old_bridge: [0x9a8a6e, 0x5a4a3a],
  cracked_wall: [0x5c5c68, 0x24242e],
};
