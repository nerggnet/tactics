// The game's menu and system text, by language. Story text (dialogue, chapter names, the
// ending) comes from content/*.json, and the engine's own words (objectives) stay in the engine.
//
// To add a language:
//   1. Copy EN below to a new object (say `DE`), typed `Record<StringKey, string>`, and translate
//      the values. Keep every key, and keep each `{placeholder}` as it is: `t` fills them in.
//   2. Register it in LANGUAGES (`de: DE`); `setLanguage("de")` switches to it.
//   3. Run `npm test`: strings.test.ts checks that it has exactly EN's keys and placeholders,
//      and that menu labels still fit their windows (the font is monospaced).
// Some text is spaced into columns with padEnd in code; a translation may need shorter words.

const EN = {
  // Loading screen
  "app.loading": "Loading artwork… {percent}%",

  // Title screen
  "title.logo": "VELDEN",
  "title.subtitle": "The Serpent's Throne",
  "title.resume": "Resume Chapter",
  "title.continue": "Continue",
  "title.newGame": "New Game",
  "title.help": "How to Play",
  "title.backup": "Backup & Restore",
  "title.extras": "Extras",
  "title.options": "Options",

  // Save slots
  "slots.headerNew": "New Game: choose a slot",
  "slots.headerContinue": "Continue: choose a slot",
  "slots.slot": "Slot {n}",
  "slots.empty": "— empty —",
  "slots.unreadable": "Unreadable save",
  "slots.chapter": "Chapter {tag}: {title}",
  "slots.lost": "Lost in chapter {tag}",
  "slots.complete": "Campaign complete",
  "slots.casual": "Casual",
  "slots.hard": "Hard",
  "slots.plus": "NG+{n}",
  "slots.ironman": "Ironman",
  "slots.frugal": "Frugal",
  "slots.cheated": "cheats used",
  "slots.newCampaign": "New campaign",
  "slots.lord": "{name} Lv {level}",
  "slots.units": "{n} units",
  "slots.hintConfirm": "Overwrite this slot? A: yes   B: no",
  "slots.hintOverwrite": "A: choose (overwrites)   B: back",
  "slots.hint": "A: choose   B: back",

  // Message screens
  "message.pressA": "Press A",
  "message.error": "Something went wrong",
  "message.errorSaved": "The battle was saved: choose Resume Chapter to continue it.",
  "message.saveError": "The save could not be loaded: {message}",
  "message.suspendDiscarded": "A suspended chapter could not be loaded and was discarded ({message}).",
  "message.updating": "Updating",
  "message.starting": "Starting…",
  "message.updateFailed": "The update failed",
  "message.updateFailedBody": "{message}\nYou can keep playing this version.",
  "message.campaignLost": "Campaign lost",
  "message.campaignLostBody": "This Ironman campaign was lost in {where}. Start a new game to try again.",
  "message.ironmanLost": "The campaign is lost",
  "message.ironmanLostBody": "{chapter} was lost, and with it the Ironman campaign.",
  "message.replayed": "{chapter}: replayed",
  "message.replayWon": "Won on turn {turn}",
  "message.replayFallen": ", {n} fallen (they're fine: this was a replay)",
  "message.replayRank": "Rank {rank}",
  "message.replayNewBest": "  · a new best!",
  "message.replayBest": "  ·  best {rank}",
  "message.chapterComplete": "{title}: complete",
  "message.skirmishWon": "Skirmish at {title}: won",
  "message.support": "{names}: support {rank}",

  // Backup & Restore
  "backup.export": "Export saves",
  "backup.import": "Import saves",
  "backup.back": "Back",
  "backup.replace": "Replace my saves",
  "backup.cancel": "Cancel",
  "backup.checking": "Checking storage…",
  "backup.working": "Working…",
  "backup.noFile": "No file chosen",
  "backup.confirm": "{summary} Replace your saves with it?",
  "backup.cancelled": "Import cancelled",
  "backup.disk": "Saves are files on this computer. A backup is a single file you can keep or move to another computer.",
  "backup.persistent": "This browser keeps the saves (persistent storage). A backup also lets you move them to another device.",
  "backup.bestEffort":
    "The browser may clear these saves (Safari after a week without playing). Export a backup now and then, or add the game to your Home Screen.",
  "backup.unknown": "Export a backup now and then to keep your saves safe, or to move them to another device.",
  "backup.notBackup": "That file is not a Velden backup",
  "backup.slot": "slot {list}",
  "backup.slots": "slots {list}",
  "backup.suspended": "a suspended chapter",
  "backup.and": " and ",
  "backup.has": "The backup has {parts}.",
  "backup.restored": "Saves restored.",

  // How to Play
  "help.heading": "How to Play · {title}",
  "help.footer": "{page}/{count}   ←→ page   B back",
  "help.goal.title": "The goal",
  "help.goal.text":
    "Lead Aren's army through 13 chapters, by one of two roads. Each chapter is a battle with an objective: rout every enemy, " +
    "defeat a boss, seize a throne, survive or defend for some turns, reach a spot, escape, or escort someone (Start → Objective). " +
    "If Aren falls the battle is lost; anyone else who falls is gone for good " +
    "(in Casual mode they return after the chapter).",
  "help.controls.title": "Controls",
  "help.controls.text":
    "A (X, or tap): select, confirm; skip a battle scene\n" +
    "B (Z, Esc): cancel; hold to fast-forward\n" +
    "Arrows: move the cursor (or tap a tile)\n" +
    "L (A key): next ready unit\n" +
    "R (S key): unit info\n" +
    "Start (Enter): map menu\n" +
    "Select (Backspace): enemy danger zone\n" +
    "Gamepads and the on-screen pad work too.",
  "help.turn.title": "Your turn",
  "help.turn.text":
    "Select a unit, pick where it moves (blue), then an action: Attack, Staff, Item, Trade, Talk, Rescue, " +
    "Visit, Seize, Escape or Wait. Red tiles (orange and striped with colour-blind colours) show what it could attack. When everyone has acted the enemy moves; " +
    "end your turn early from the Start menu.",
  "help.combat.title": "Combat",
  "help.combat.text":
    "The forecast shows damage, hit and crit chances for both sides. Swords beat axes, axes beat lances, " +
    "lances beat swords (+1 damage, +15 hit); magic has its own triangle. Much faster units strike twice (×2). " +
    "Bows are effective against fliers, hammers against armour. Forests and forts add defence and avoid.",
  "help.between.title": "Between battles",
  "help.between.text":
    "In the preparations pick who fights, trade items, use the convoy, take free weapons from the " +
    "Armory, and shop with the gold you win. Units gain EXP; at level 10 a Mentor Crest promotes a unit, mostly into one of two classes. " +
    "Between chapters the world map shows the road. After chapter 6 it forks: choose one. Optional side chapters show in green, and skirmishes give extra EXP and gold.",
  "help.friends.title": "Friends",
  "help.friends.text":
    "Pairs who fight side by side grow closer: watch their talks under Supports in the preparations, and they hit and dodge " +
    "better near each other. Extras on the title screen replays the talks you have seen, plays the music and shows everyone you have met. " +
    "After the ending, Continue replays chapters for better ranks or starts New Game+. Back up your saves from the title screen.",
  "help.tips.title": "Tips",
  "help.tips.text":
    "Select (Backspace) shows every tile the enemies can reach; A on an enemy shows its range. Enemies face left " +
    "and have a dashed line under them (allies a dotted one). Keep healers and fliers behind the front line. " +
    "Options → Text size makes the text larger.",

  // Credits
  "credits.subtitle": "The Serpent's Throne  ·  v{version}",
  "credits.text":
    "Made by Niclas Tenggren.\n\n" +
    "Built with PixiJS, Vite and Tauri.\n" +
    "Font: DejaVu Sans Mono, © Bitstream, Inc.\nand the DejaVu authors (Vera license).\n\n" +
    "Free and open source (MIT License):\n" +
    "github.com/nerggnet/tactics",
  "credits.back": "B back",

  // New Game: mode
  "mode.title": "New Game: choose a mode",
  "mode.hint": "You can't change these later.   A: choose   B: back",
  "mode.classic": "Classic",
  "mode.casual": "Casual",
  "mode.hard": "Hard",
  "mode.ironman": "Ironman: {state}",
  "mode.frugal": "Frugal: {state}",
  "mode.on": "on",
  "mode.off": "off",
  "mode.about.classic": "Fallen units are lost for good — the way the genre was meant to be played. Every decision counts.",
  "mode.about.casual":
    "Fallen units leave the battle but return after the chapter, with their items and the stats they had before it. " +
    "If Aren falls, the battle is still lost. Start → Rewind goes back a few turns.",
  "mode.about.hard":
    "Classic, against tougher enemies: they are a level or two higher and their commanders are stronger. " + "For players who know the genre.",
  "mode.about.ironman": "A challenge rule: a chapter lost is the campaign lost, and there is no Rewind. (Skirmishes can still be lost.)",
  "mode.about.frugal": "A challenge rule: no shop and no free Armory. The army makes do with what it finds and carries.",

  // Options
  "options.title": "Options",
  "options.controlsTitle": "Options · Controls",
  "options.hint": "←→ change   B back",
  "options.controlsHint": "A rebind   B back   (gamepads always work)",
  "options.pressKey": "press a key…",
  "options.waiting": "Press the new key",
  "options.reset": "Reset to defaults",
  "options.row.animationSpeed": "Animation speed",
  "options.row.battleScenes": "Battle scenes",
  "options.row.music": "Music",
  "options.row.sfx": "Sound effects",
  "options.row.touch": "Touch controls",
  "options.row.devConsole": "Developer console",
  "options.row.textSize": "Text size",
  "options.row.screenSize": "Screen size",
  "options.row.colours": "Colours",
  "options.row.controls": "Controls…",
  "options.row.back": "Back",
  "options.value.normal": "Normal",
  "options.value.fast": "Fast",
  "options.value.instant": "Instant",
  "options.value.auto": "Auto",
  "options.value.on": "On",
  "options.value.off": "Off",
  "options.value.yourAttacks": "Your attacks",
  "options.value.offMap": "Off (map)",
  "options.value.onConsole": "On (press :)",
  "options.value.large": "Large",
  "options.value.wholePixels": "Whole pixels",
  "options.value.fillWindow": "Fill window",
  "options.value.colourBlind": "Colour-blind",
  "options.value.standard": "Standard",
  "button.up": "Up",
  "button.down": "Down",
  "button.left": "Left",
  "button.right": "Right",
  "button.a": "A  confirm",
  "button.b": "B  cancel / hold: fast",
  "button.l": "L  next unit",
  "button.r": "R  unit info",
  "button.start": "Start  map menu",
  "button.select": "Select  danger zone",

  // Preparations
  "prep.title": "Preparations · Chapter {tag}: {title}",
  "prep.titleReplay": "Replay · Chapter {tag}: {title}",
  "prep.titleSkirmish": "Preparations · Skirmish at {title}",
  "prep.menu.units": "Pick Units",
  "prep.menu.items": "Items",
  "prep.menu.armory": "Armory",
  "prep.menu.shop": "Shop",
  "prep.menu.supports": "Supports",
  "prep.menu.supportsNew": "Supports (new)",
  "prep.menu.fight": "Fight!",
  "prep.took": "Took {item}",
  "prep.notEnoughGold": "Not enough gold",
  "prep.got": "{name} got {item}",
  "prep.sentToConvoy": "{item} sent to the convoy",
  "prep.wontBuy": "The shop won't buy that",
  "prep.sellFor": "Sell for {value} gold? A: yes",
  "prep.sold": "Sold {item} for {value} gold",
  "prep.convoy": "Convoy",
  "prep.gold": "{n} gold",
  "prep.transferSwapHint": "A pick / place   B done",
  "prep.transferMoveHint": "A send / take   B done",
  "prep.menuHint": "{deployed}/{slots} units deployed  ·  {gold}  ·  Start: fight",
  "prep.lord": "  (lord)",
  "prep.recordsOne": "{n} chapter, {kills} defeated",
  "prep.recordsMany": "{n} chapters, {kills} defeated",
  "prep.deploy": "Deploy {deployed}/{slots}",
  "prep.unitRecords": "{name}: {records}",
  "prep.toggleHint": "A: toggle  ·  B: back",
  "prep.whoseItems": "Whose items?  ·  A: choose  ·  B: back",
  "prep.armoryWho": "Armory: free basic gear  ·  who?  ·  B: back",
  "prep.uses": "{n} uses",
  "prep.armoryHint": "A: take  ·  B: back",
  "prep.buy": "Buy",
  "prep.sell": "Sell",
  "prep.back": "B: back",
  "prep.use": "use ",
  "prep.usesShort": "uses",
  "prep.nothingForSale": "Nothing for sale here  ·  B: back",
  "prep.buyHint": "A: buy  ·  B: back",
  "prep.convoyCount": "Convoy   {n}/{size}",
  "prep.whoGets": "{item}: who gets it?  ·  B: back",
  "prep.items": "{n} items",
  "prep.convoyItems": "Convoy   {n} items",
  "prep.sellWhose": "Sell whose items?  ·  {gold}",
  "prep.nothingToSell": "Nothing to sell  ·  B: back",
  "prep.sellHint": "A: sell  ·  B: back",
  "prep.readyFor": "Ready for {rank}",
  "prep.aTaken": "A is taken",
  "prep.noPairs": "No pairs in the army yet  ·  B: back",
  "prep.watchHint": "A: watch their conversation  ·  B: back",
  "prep.blockedHint": "Each unit can reach A with one partner  ·  B: back",
  "prep.growHint": "Fight side by side to grow closer  ·  B: back",
  "prep.tradeWith": "Trade with {name}",
  "prep.convoyWith": "Convoy ({n} items)",
  "prep.exchange": "{name}: exchange items with…  ·  B: back",

  // Extras
  "extras.title": "Extras",
  "extras.menu.supports": "Supports",
  "extras.menu.sound": "Sound Room",
  "extras.menu.gallery": "Gallery",
  "extras.menu.credits": "Credits",
  "extras.about.supports": "Watch support conversations again",
  "extras.about.sound": "Listen to the music",
  "extras.about.gallery": "The characters you have met",
  "extras.about.credits": "Who made the game",
  "extras.unknown": "???",
  "extras.supportsTitle": "Extras · Supports ({seen}/{total} seen)",
  "extras.chooseHint": "A: choose a conversation  ·  B: back",
  "extras.notSeenHint": "Not seen yet: grow closer in a campaign  ·  B: back",
  "extras.pairTitle": "Extras · {pair}",
  "extras.support": "Support {rank}",
  "extras.supportNotSeen": "Support {rank}  (not seen yet)",
  "extras.watchHint": "A: watch  ·  B: back",
  "extras.reachHint": "Reach this rank in a campaign first  ·  B: back",
  "extras.soundTitle": "Extras · Sound Room",
  "extras.heard": "Heard {where}  ·  A: play  ·  B: back",
  "extras.galleryTitle": "Extras · Gallery ({met}/{total} met)",
  "extras.joins": "Chapter {tag}",
  "extras.back": "B: back",
  "extras.track.title": "Velden",
  "extras.track.title.where": "on the title screen",
  "extras.track.story": "Tales by the Fire",
  "extras.track.story.where": "in chapter intros and outros",
  "extras.track.prep": "Before the March",
  "extras.track.prep.where": "in preparations",
  "extras.track.player": "Forward!",
  "extras.track.player.where": "in your phase",
  "extras.track.enemy": "The Enemy Moves",
  "extras.track.enemy.where": "in the enemy phase",
  "extras.track.boss": "The Serpent's Guard",
  "extras.track.boss.where": "in the hardest enemy phases",
  "extras.track.highland": "Over the Wolfspine",
  "extras.track.highland.where": "on the mountain road",
  "extras.track.coast": "Salt and Smoke",
  "extras.track.coast.where": "on the coast road",
  "extras.track.desert": "The Singing Dunes",
  "extras.track.desert.where": "in the desert",
  "extras.track.finale": "The Last Fight",
  "extras.track.finale.where": "in the final chapter",
  "extras.track.ending": "Home Again",
  "extras.track.ending.where": "in the ending",

  // Finished campaign
  "finished.menu.sequel": "The Regent's Shadow",
  "finished.about.sequel": "A year later: go on with this army into the north of Varnhold",
  "finished.headingSequel": "The Regent's Shadow complete{plus}",
  "finished.menu.replay": "Replay a chapter",
  "finished.menu.plus": "New Game+",
  "finished.menu.back": "Back",
  "finished.about.replay": "Fight a chapter again with your final army, for a better rank",
  "finished.about.plus": "Start again from chapter 1: supports carry over, enemies are stronger",
  "finished.about.back": "Back to the title screen",
  "finished.heading": "Campaign complete{plus}",
  "finished.plus": "  ·  New Game+{n}",
  "finished.replayTitle": "Replay a chapter",
  "finished.best": "best {rank}",
  "finished.replayHint": "A: fight it again (nothing you do there is kept but the rank)  ·  B: back",

  // World map
  "world.title": "Velden and Varnhold",
  "world.velden": "VELDEN",
  "world.varnhold": "VARNHOLD",
  "world.sea": "Gray Sea",
  "world.gold": "{n} gold",
  "world.choose": "  ·  ←→ choose",
  "world.side": "A side chapter",
  "world.fork": "One road of two",
  "world.next": "The next battle",
  "world.chapter": "Chapter {tag}: {title}",
  "world.march": "{what}  ·  A: march on{more}",
  "world.ground": "Proving Ground: {name}",
  "world.groundDetail": "A new battlefield  ·  Enemies Lv {level}  ·  {gold} gold{more}",
  "world.skirmish": "Skirmish at {title}",
  "world.skirmishDetail": "Enemies Lv {level}  ·  {gold} gold  ·  A: fight{more}",

  // Chapter texts
  "chapter.heading": "Chapter {tag}: {title}",
  "chapter.rankTurn": "Rank {rank} · {turns} turn (par {par})",
  "chapter.rankTurns": "Rank {rank} · {turns} turns (par {par})",
  "chapter.best": "Best: {name}, {kills} defeated",
  "chapter.reward": "Reward: {reward} gold ({total} in all)",
  "chapter.everyone": "Everyone made it through.",
  "chapter.rejoinChapter": "{names} fell, and will rejoin for the next chapter.",
  "chapter.rejoinBattle": "{names} fell, and will rejoin for the next battle.",
  "chapter.fallen": "Fallen: {names}.",
  "chapter.saved": "Progress saved to slot {n}.",
  "chapter.notSaved": "Progress is not saved in this run.",
  "chapter.cheated": "Cheats were used in this battle; the save is marked.",
  "chapter.together": "Together: {fights} {fightsWord}, {kills} {killsWord} defeated",
  "chapter.fight": "fight",
  "chapter.fights": "fights",
  "chapter.enemy": "enemy",
  "chapter.enemies": "enemies",
  "chapter.theEnd": "The End",
  "chapter.thanks": "Thank you for playing!",
  "chapter.inMemory": "In memory of {names}.",
  "chapter.cameHome": "Everyone came home.",
  "chapter.ranks": "{turns} turns · {s} of {count} chapters ranked S",
  "chapter.cheatedRun": "(Cheats were used in this playthrough.)",

  // Battle
  "battle.skirmish": "Skirmish",
  "battle.chapter": "Chapter {tag}",
  "battle.skirmishTitle": "Skirmish: {title}",
  "battle.tideIn": "tide in on turn {turn}",
  "battle.tideOut": "tide out on turn {turn}",
  "battle.stormOn": "storm on turn {turn}",
  "battle.calmOn": "calm on turn {turn}",
  "battle.startOfTurn": "Start of turn {turn}",
  "battle.turn": "Turn {turn}",
  "battle.victoryHint": "Press A to continue",
  "battle.skirmishLostHint": "Press A to return to the map",
  "battle.ironmanLostHint": "Ironman: the campaign is lost",
  "battle.retryHint": "Press A to retry the chapter",
  "battle.victory": "Victory!",
  "battle.gameOver": "Game Over",
  "battle.playerPhase": "Player Phase",
  "battle.enemyPhase": "Enemy Phase",
  "battle.allyPhase": "Ally Phase",
  "battle.turnNote": "Turn {turn}  ·  {note}",
  "battle.tip": "Tip",
  "battle.promoteTo": "Promote to",
  "battle.ballista": "Ballista",
  "battle.convoy": "Convoy",
  "battle.tradeHint": "A pick / place   B done",
  "battle.supplyHint": "A send / take   ←→ switch   B done",
  "battle.gold": "Gold",
  "battle.asleep": "Asleep",
  "battle.def": "DEF {n}",
  "battle.avo": "AVO {n}",
  "battle.sleepHit": "Sleep  Hit {n}%",
  "battle.screenNumbers": "HIT {hit}  DMG {dmg}  CRT {crt}",
  "battle.broke": "Broke!",
  "battle.miss": "MISS",
  "battle.critical": "CRITICAL {n}",
  "battle.crit": "CRIT {n}",
  "forecast.mt": "Mt",
  "forecast.hit": "Hit",
  "forecast.crt": "Crt",

  // Map menu
  "mapMenu.objective": "Objective",
  "mapMenu.rewind": "Rewind",
  "mapMenu.suspend": "Suspend",
  "mapMenu.options": "Options",
  "mapMenu.endTurn": "End Turn",

  // A unit's actions and items
  "action.seize": "Seize",
  "action.escape": "Escape",
  "action.talk": "Talk",
  "action.attack": "Attack",
  "action.staff": "Staff",
  "action.visit": "Visit",
  "action.shop": "Shop",
  "action.open": "Open",
  "action.drop": "Drop",
  "action.rescue": "Rescue",
  "action.item": "Item",
  "action.trade": "Trade",
  "action.supply": "Supply",
  "action.wait": "Wait",
  "item.use": "Use",
  "item.equip": "Equip",
  "item.discard": "Discard",
  "item.class": "{class}: {weapons}, Mov {mov}.",
  "item.skill": " {name}: {text}.",
  "weapon.sword": "Sword",
  "weapon.lance": "Lance",
  "weapon.axe": "Axe",
  "weapon.bow": "Bow",
  "weapon.anima": "Anima",
  "weapon.light": "Light",
  "weapon.dark": "Dark",
  "weapon.staff": "Staff",

  // Toasts and popups during battle
  "toast.toConvoy": "{name}'s items went to the convoy",
  "toast.convoyFull": " (convoy full: {n} lost)",
  "toast.usedUp": "{item} used up",
  "toast.broke": "{item} broke!",
  "toast.promotion": "Promotion!  {name}: {class}",
  "toast.sentToConvoy": "Sent to convoy: {item}",
  "toast.got": "Got: {item}",
  "toast.bought": "Bought: {item} ({gold} gold left)",
  "toast.boughtToConvoy": "Sent to convoy: {item} ({gold} gold left)",
  "toast.gold": "Got {amount} gold ({total} in all)",
  "toast.asleep": "Asleep!",
  "toast.resisted": "Resisted",
  "toast.razed": "A village was burned!",
  "toast.joined": "{name} joined the army!",
  "toast.escaped": "{name} escaped",
  "toast.gotAway": "{name} got away with the {item}!",
  "toast.thief": "A thief",
  "toast.stole": "{name} stole the {item}!",
  "toast.stormIn": "A sandstorm blows in!",
  "toast.stormOut": "The sandstorm dies down.",
  "toast.tideIn": "The tide is coming in!",
  "toast.tideOut": "The tide is going out.",
  "toast.levelUp": "Level Up!  {name}  Lv {level}",

  // Stats
  "stat.hp": "HP",
  "stat.str": "Str",
  "stat.mag": "Mag",
  "stat.skl": "Skl",
  "stat.spd": "Spd",
  "stat.lck": "Lck",
  "stat.def": "Def",
  "stat.res": "Res",
  "stat.con": "Con",
  "stat.mov": "Mov",
  "stat.lv": "Lv",
  "stat.items": "Items",
  "stat.hint": "↑↓ unit   B close",
  "stat.regenerate": "Regenerate",
  "stat.regenerateText": "Heals {n}% of its HP each phase",
  "stat.atk": "Atk",
  "stat.hit": "Hit",
  "stat.avo": "Avo",
  "stat.crt": "Crt",
  "rank.sword": "Swd",
  "rank.lance": "Lnc",
  "rank.axe": "Axe",
  "rank.bow": "Bow",
  "rank.anima": "Anm",
  "rank.light": "Lgt",
  "rank.dark": "Drk",
  "rank.staff": "Stf",
};

/** A piece of UI text. */
export type StringKey = keyof typeof EN;

/** Every language the game has, by id. English is the reference: the others must match its keys. */
export const LANGUAGES: Readonly<Record<string, Readonly<Record<StringKey, string>>>> = {
  en: EN,
};

let current: Readonly<Record<StringKey, string>> = EN;

/** Switches the UI text to a registered language; unknown ids keep the current one. Returns whether it switched. */
export function setLanguage(id: string): boolean {
  const lang = LANGUAGES[id];
  if (!lang) return false;
  current = lang;
  return true;
}

/** The text for `key` in the current language, with `{name}` placeholders filled from `params`. */
export function t(key: StringKey, params?: Readonly<Record<string, string | number>>): string {
  const text = current[key] ?? EN[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}
