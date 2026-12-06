// Top-level flow: title → slot → (intro → preparations → battle → outro → save)* → the end.
// Owns the campaign, the save slot in use and the current scene.

import type { Container } from "pixi.js";
import { overflowingTexts } from "./overflow";
import { createBattle, skirmishBattle } from "../content/battle";
import {
  battleSlots,
  campaignAt,
  deployedUnits,
  deploySlotCount,
  fallenInBattle,
  finishChapter,
  finishSkirmish,
  START_GOLD,
  finishedCampaign,
  lastChapter,
  chapterLines,
  newCampaign,
  newPrequel, newSeal,
  newGamePlus,
  startSequel,
  canStartSequel,
  loseCampaign,
  type CampaignRules,
  finishReplay,
  prepareReplay,
  prepareChapter,
  withBattleCheats,
  type CampaignMode,
  type CampaignState,
} from "../content/campaign";
import type { GameContent } from "../content/load";
import { mostKills } from "../content/records";
import { raiseBond } from "../content/supports";
import { prepareSkirmish, skirmishReward, type Skirmish } from "../content/skirmish";
import { endTrials, floorReward, prepareTrials, startTrials, today, trialsFloor, trialsFloorWon, TRIALS_SQUAD } from "../content/trials";
import { WorldMapScene } from "./worldMapScene";
import { ExtrasScene, type ExtrasView } from "./extrasScene";
import puzzleFile from "../../content/puzzles.json";
import { puzzleBattle, type PuzzleDef, type PuzzleFile } from "../content/puzzles";
import { FinishedScene, type FinishedView } from "./finishedScene";
import type { GameState } from "../engine/types";
import { SaveError, type SlotId } from "../platform/saveFormat";
import type { SaveStore, Saves } from "../platform/saves";
import { availableUpdate, onUpdateAvailable, startUpdates, type AppUpdate } from "../platform/updates";
import { audio, type Sfx } from "./audio";
import { BattleScene } from "./battleScene";
import { DialogueScene } from "./dialogueScene";
import type { Button, Input } from "./input";
import { OptionsScene } from "./optionsScene";
import { BackupScene, CreditsScene, HelpScene, MessageScene, ModeScene, SlotScene, TitleScene } from "./menuScenes";
import { requestPersistentStorage } from "../platform/backupFile";
import { backupActions } from "./backupActions";
import { chapterHeading, chapterSummary, endingPages, skirmishSummary } from "./chapterText";
import { PrepScene } from "./prepScene";
import type { Scene } from "./scene";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Settings } from "./settings";
import type { Track } from "./songs";
import { t } from "./strings";
import { setLargeText } from "./ui";
import { setWholePixels } from "./display";
import { setColorBlind } from "./theme";
import type { ConsoleHost } from "./commands";

export type GameOptions = {
  /** Fixed RNG seed for every battle (reproducible runs); random when undefined. */
  readonly seed?: number;
  /** Jump straight into this chapter without saving (development). */
  readonly startChapter?: string;
  /** On-screen touch controls, shown or hidden by the Options setting. */
  readonly touch?: { setMode(mode: Settings["touchControls"]): void };
  /** Jump to the final outro and epilogue with these characters fallen (development). */
  readonly epilogue?: readonly string[];
};

/** The puzzles on offer (4.3), picked by `npm run puzzles`. */
const PUZZLES = puzzleFile as unknown as PuzzleFile;

export class Game {
  private scene: Scene | null = null;
  /** The campaign as it was at the start of the current chapter. */
  private campaign: CampaignState | null = null;
  /** Where progress is saved; null for unsaved (development) runs. */
  private slot: SlotId | null = null;
  private settings: Settings = DEFAULT_SETTINGS;
  /** The battle on screen (or under the Options screen), for automatic suspend saves. */
  private battle: { scene: BattleScene; prepared: CampaignState } | null = null;
  /** When recent errors happened (fail() gives up after several in quick succession). */
  private failures: number[] = [];
  private crashNext = false;
  /** Where the replay list was, to come back to it after a replay. */
  private replayView: FinishedView | null = null;

  constructor(
    private readonly stage: Container,
    private readonly input: Input,
    private readonly content: GameContent,
    private readonly saves: Saves,
    /** Raw storage, for settings. */
    private readonly store: SaveStore,
    private readonly options: GameOptions = {},
  ) {
    input.onAnyKey = () => audio.unlock();
  }

  start(): void {
    this.run(async () => {
      this.applySettings(await loadSettings(this.store));
      this.begin();
    });
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    this.input.setBindings(s.keys);
    audio.setVolumes(s.musicVolume, s.sfxVolume);
    this.options.touch?.setMode(s.touchControls);
    setLargeText(s.largeText);
    setWholePixels(s.wholePixels);
    setColorBlind(s.colorBlind);
  }

  /** Shows Options on top of the current scene and returns to it afterwards. */
  private openOptions(): void {
    const previous = this.scene;
    if (!previous) return;
    this.stage.removeChild(previous.root);
    const options: Scene = new OptionsScene(
      this.settings,
      this.input,
      (s) => {
        this.applySettings(s);
        void saveSettings(this.store, s).catch((e: unknown) => console.warn("Could not save settings", e));
      },
      () => {
        this.stage.removeChild(options.root);
        options.root.destroy({ children: true });
        this.scene = previous;
        this.stage.addChild(previous.root);
      },
    );
    this.scene = options;
    this.stage.addChild(options.root);
  }

  private begin(): void {
    // A new version found while the title screen is up appears on it straight away.
    onUpdateAvailable(() => {
      if (this.scene instanceof TitleScene) void this.showTitle();
    });
    // Idle: not in (or under) a battle, and not mid-dialogue of a chapter.
    startUpdates(() => this.battle === null && (this.scene === null || this.scene instanceof TitleScene || this.scene instanceof SlotScene || this.scene instanceof MessageScene));
    if (this.options.epilogue) {
      this.slot = null;
      this.showFinale(finishedCampaign(this.content, this.options.epilogue));
    } else if (this.options.startChapter) {
      this.slot = null;
      this.playChapter(campaignAt(this.content, this.options.startChapter));
    } else {
      void this.showTitle();
    }
  }

  update(dtMs: number): void {
    if (this.crashNext) {
      this.crashNext = false;
      throw new Error("A test error from the console (crash)");
    }
    this.input.update(dtMs);
    const buttons = this.input.drain();
    const scene = this.scene;
    if (!scene) return;
    if (!scene.ownsSounds) for (const b of buttons) audio.play(menuSound(b));
    scene.update(dtMs, buttons, (b) => this.input.isHeld(b));
  }

  /** Backup & Restore: export every save to a file, or replace them with a backup. */
  private showBackup(): void {
    const actions = backupActions(this.saves, async () => this.applySettings(await loadSettings(this.store)));
    this.show(new BackupScene(actions, () => void this.showTitle()));
  }

  /** What is on screen, for end-to-end tests (?e2e). */
  /** Texts that stick out of their window or the screen (?e2e; presentation/overflow.ts). */
  overflow(): ReturnType<typeof overflowingTexts> {
    return overflowingTexts(this.stage);
  }

  debugInfo(): Record<string, unknown> {
    const s = this.scene;
    return {
      scene: sceneName(s),
      ...(s instanceof MessageScene ? { title: s.title, body: s.body } : {}),
      ...(s instanceof BattleScene ? { battle: s.debugInfo() } : {}),
      ...(s instanceof PrepScene ? { prep: s.debugInfo() } : {}),
      ...(s instanceof WorldMapScene ? { world: s.debugInfo() } : {}),
      ...(s instanceof ExtrasScene ? { extras: s.debugInfo() } : {}),
      ...(s instanceof FinishedScene ? { finished: s.debugInfo() } : {}),
      ...(s instanceof ModeScene ? { mode: s.debugInfo() } : {}),
      ...(s instanceof DialogueScene ? { dialogue: s.debugInfo() } : {}),
      ...(s instanceof DialogueScene ? { heading: s.heading } : {}),
      chapterId: this.campaign?.chapterId ?? null,
    };
  }

  /** Whether ":" opens the developer console (Options → Developer console). */
  get consoleEnabled(): boolean {
    return this.settings.devConsole;
  }

  /** What the ":" developer console works with (see commands.ts). */
  consoleHost(): ConsoleHost {
    return {
      content: this.content,
      battle: () => (this.scene instanceof BattleScene ? this.scene.consoleHandle() : null),
      restart: () => {
        if (!(this.scene instanceof BattleScene) || !this.campaign?.chapterId) return false;
        const campaign = withBattleCheats(this.campaign, this.scene.currentState);
        const skirmish = this.battle?.prepared.skirmish;
        this.run(() => this.leaveBattle().then(() => (skirmish ? this.playSkirmish(campaign, skirmish) : this.playChapter(campaign, false))));
        return true;
      },
      jumpTo: (chapterId) => {
        this.slot = null;
        this.playChapter(campaignAt(this.content, chapterId));
      },
      epilogue: (fallen) => {
        this.slot = null;
        this.showFinale(finishedCampaign(this.content, fallen));
      },
      setSpeed: (speed) => {
        this.applySettings({ ...this.settings, animationSpeed: speed });
        void saveSettings(this.store, this.settings);
      },
      crash: () => {
        this.crashNext = true;
      },
    };
  }

  /**
   * Something threw (in a frame, a tap or a drag). Saves the battle in progress, clears the
   * screen and explains, instead of leaving a frozen game. If even that fails repeatedly,
   * it gives up quietly (the console has the details).
   */
  fail(e: unknown): void {
    console.error(e);
    const now = performance.now();
    this.failures = this.failures.filter((t) => now - t < 2000);
    this.failures.push(now);
    if (this.failures.length > 3) return;
    const saved = this.battle !== null && this.slot !== null && this.battle.scene.currentState.outcome === "ongoing";
    try {
      this.autoSuspend();
    } catch (e2) {
      console.error(e2);
    }
    this.battle = null;
    this.scene = null;
    for (const child of this.stage.removeChildren()) {
      try {
        child.destroy({ children: true });
      } catch {
        // already broken; dropping it is enough
      }
    }
    const message = e instanceof Error ? e.message : String(e);
    const where = e instanceof Error ? (e.stack?.split("\n").find((l) => l.includes("at ")) ?? "").trim() : "";
    this.show(
      new MessageScene(
        t("message.error"),
        `${saved ? `${t("message.errorSaved")}\n\n` : ""}${message}${where ? `\n${where.slice(0, 80)}` : ""}`,
        () => void this.showTitle(),
      ),
    );
  }

  /** A tap or click in screen pixels: the scene's own handling, or A in dialogue and messages. */
  tap(x: number, y: number): void {
    try {
      this.tapScene(x, y);
    } catch (e) {
      this.fail(e);
    }
  }

  private tapScene(x: number, y: number): void {
    const scene = this.scene;
    if (!scene) return;
    if (scene.tap) scene.tap(x, y);
    else if (scene instanceof DialogueScene || scene instanceof MessageScene) {
      this.input.press("a");
      this.input.release("a");
    }
  }

  drag(dx: number, dy: number): void {
    try {
      this.scene?.drag?.(dx, dy);
    } catch (e) {
      this.fail(e);
    }
  }

  /**
   * Switches scenes. Music: battles choose their own; otherwise `music` picks the track,
   * "keep" leaves the current one playing, and by default dialogue gets the story theme,
   * preparations the march and everything else the title theme.
   */
  private show(scene: Scene, music?: Track | "keep"): void {
    if (this.scene) {
      this.stage.removeChild(this.scene.root);
      this.scene.root.destroy({ children: true });
    }
    this.scene = scene;
    this.stage.addChild(scene.root);
    if (!(scene instanceof BattleScene)) audio.ambience(null);
    if (scene instanceof BattleScene || music === "keep") return;
    audio.music(music ?? (scene instanceof DialogueScene ? "story" : scene instanceof PrepScene ? "prep" : "title"));
  }

  /** Runs an async step; any error ends on a message screen instead of a frozen game. */
  private run(step: () => Promise<void>): void {
    step().catch((e: unknown) => {
      console.error(e);
      const message = e instanceof SaveError ? t("message.saveError", { message: e.message }) : String(e);
      this.show(new MessageScene(t("message.error"), message, () => void this.showTitle()));
    });
  }

  // --- Title & slots -----------------------------------------------------------

  private async showTitle(): Promise<void> {
    this.scene = null;
    const slots = await this.saves.slots();
    let canResume = false;
    let notice: string | undefined;
    try {
      canResume = (await this.saves.loadSuspend()) !== null;
    } catch (e) {
      notice = t("message.suspendDiscarded", { message: e instanceof Error ? e.message : String(e) });
      await this.saves.clearSuspend();
    }
    const canContinue = slots.some((s) => s.state === "ok");
    const update = availableUpdate();
    this.show(
      new TitleScene({ canResume, canContinue, ...(notice ? { notice } : {}), ...(update ? { update: update.label } : {}) }, (choice) => {
        if (choice === "update" && update) this.installUpdate(update);
        else if (choice === "resume") this.run(() => this.resume());
        else if (choice === "options") this.openOptions();
        else if (choice === "backup") this.showBackup();
        else if (choice === "help") this.show(new HelpScene(() => void this.showTitle()));
        else if (choice === "extras") this.run(() => this.showExtras());
        else this.run(() => this.pickSlot(choice === "new" ? "new" : "continue"));
      }),
    );
  }

  /** Extras: supports seen, the sound room, the gallery and the credits. */
  private async showExtras(view?: ExtrasView): Promise<void> {
    const unlocked = await this.saves.unlocked();
    // Before the Throne opens once a slot holds a finished first campaign (or the Shadow, or the prequel itself).
    const slots = await this.saves.slots();
    const finishedOne = slots.some(
      (s) => s.state === "ok" && (s.save.campaign.prequel === true || s.save.campaign.seal === true || s.save.campaign.sequel === true || (s.save.campaign.chapterId === null && !s.save.campaign.lost)),
    );
    const prequelOpen = this.content.prequel !== null && finishedOne;
    // The Serpent Seal (5.0) opens the same way: it tells the first campaign's war from the other side.
    const sealOpen = this.content.seal !== null && finishedOne;
    const again = (v: ExtrasView) => void this.run(() => this.showExtras(v));
    this.show(
      new ExtrasScene(
        this.content,
        unlocked,
        {
          watch: (heading, lines, allies, v) => this.show(new DialogueScene(heading, lines, allies, () => again(v))),
          credits: () => this.show(new CreditsScene(() => again({ kind: "menu", index: 4 })), "keep"),
          back: () => void this.showTitle(),
          prequel: prequelOpen ? () => void this.pickSlot("new", "prequel") : null,
          seal: sealOpen ? () => void this.pickSlot("new", "seal") : null,
          puzzles: { file: PUZZLES, today: new Date(), play: (def, title, v) => this.playPuzzle(def, title, v) },
        },
        view,
      ),
    );
  }

  /**
   * A puzzle (4.3), from Extras: won, it is noted and the list comes back; lost or restarted,
   * it starts again. Nothing of a campaign is touched, and it can't be suspended.
   */
  private playPuzzle(def: PuzzleDef, title: string, back: ExtrasView): void {
    // After the frame: the battle scene asking for it is still in the middle of its update.
    const again = () =>
      void this.run(async () => {
        await Promise.resolve();
        this.playPuzzle(def, title, back);
      });
    const scene = new BattleScene(
      this.content,
      // The battle scene wants a chapter (for music and tips); a puzzle has neither.
      this.content.routes[0]![0]!,
      puzzleBattle(this.content, def.seed, def.turns, def.ease),
      {
        speed: () => this.settings.animationSpeed,
        battleScenes: () => this.settings.battleScenes,
        onOptions: () => this.openOptions(),
        onVictory: () =>
          this.run(async () => {
            await this.saves.solvedPuzzle(def.id);
            this.show(new MessageScene(t("puzzles.solved"), t("puzzles.solvedBody", { title }), () => void this.run(() => this.showExtras(back))));
          }),
        onDefeat: again,
        onSuspend: null,
        heading: { title, over: t("puzzles.over") },
        puzzle: { onRestart: again, onQuit: () => void this.run(() => this.showExtras(back)) },
      },
      true,
    );
    this.show(scene);
  }

  /** Installs an update from the title screen (the game restarts when it's done). */
  private installUpdate(update: AppUpdate): void {
    const screen = new MessageScene(t("message.updating"), t("message.starting"), () => {}, false);
    this.show(screen);
    update.install((text) => screen.setBody(text)).catch((e: unknown) => {
      console.error(e);
      this.show(new MessageScene(t("message.updateFailed"), t("message.updateFailedBody", { message: e instanceof Error ? e.message : String(e) }), () => void this.showTitle()));
    });
  }

  /** `story`: a new game of Before the Throne or The Serpent Seal (from Extras) rather than the first campaign. */
  private async pickSlot(purpose: "new" | "continue", story: "main" | "prequel" | "seal" = "main"): Promise<void> {
    const slots = await this.saves.slots();
    this.show(
      new SlotScene(
        this.content,
        purpose,
        slots,
        (slot) =>
          purpose === "new"
            ? this.show(new ModeScene((mode, rules) => this.run(() => this.newGame(slot, mode, rules, story)), () => void this.pickSlot("new", story)))
            : this.run(() => this.continueGame(slot)),
        () => void this.showTitle(),
      ),
    );
  }

  private async newGame(slot: SlotId, mode: CampaignMode, rules: CampaignRules = {}, story: "main" | "prequel" | "seal" = "main"): Promise<void> {
    this.slot = slot;
    const campaign = story === "seal" ? newSeal(this.content, mode, rules) : story === "prequel" ? newPrequel(this.content, mode, rules) : newCampaign(this.content, mode, rules);
    await this.saves.saveCampaign(slot, campaign);
    void requestPersistentStorage(); // ask the browser to keep the saves
    this.playChapter(campaign);
  }

  private async continueGame(slot: SlotId): Promise<void> {
    const save = await this.saves.loadCampaign(slot);
    if (!save) return this.showTitle();
    this.slot = slot;
    if (save.campaign.lost) {
      const where = chapterHeading(this.content, save.campaign.lost);
      this.show(new MessageScene(t("message.campaignLost"), t("message.campaignLostBody", { where }), () => void this.showTitle()));
      return;
    }
    if (!save.campaign.chapterId) return this.showFinished(save.campaign);
    // After the first chapter the campaign goes on from the world map.
    if (save.campaign.completed.length > 0) this.showWorldMap(save.campaign);
    else this.playChapter(save.campaign);
  }

  private async resume(): Promise<void> {
    const s = await this.saves.loadSuspend();
    if (!s) return this.showTitle();
    await this.saves.clearSuspend(); // a suspend save is used once
    this.slot = s.slot;
    this.campaign = s.campaign;
    this.showBattle(s.prepared ?? prepareChapter(this.content, s.campaign), s.battle);
  }

  // --- Chapters ------------------------------------------------------------------

  private allies(campaign: CampaignState): Set<string> {
    return new Set(campaign.roster.map((u) => u.name));
  }

  /** Between chapters: the world map, where the next chapter or a skirmish is chosen. */
  private showWorldMap(campaign: CampaignState): void {
    this.campaign = campaign;
    this.show(
      new WorldMapScene(this.content, campaign, (choice) =>
        // At a fork the chosen road becomes the campaign's next chapter (until it is won, the
        // other road stays open on the map).
        choice.kind === "chapter" ? this.playChapter({ ...campaign, chapterId: choice.chapterId }) : this.playSkirmish(campaign, choice.skirmish),
      ),
      "prep",
    );
  }

  /** The preparations screen for `prepared` (a chapter's or a skirmish's), with `slots` deploy slots. */
  private showPrep(prepared: CampaignState, slots: number, fight: (p: CampaignState) => void, onSupports = false): void {
    // The Trials' squad is a copy of the army: its supports are watched in the campaign itself.
    const supports = prepared.skirmish?.floor === undefined;
    this.show(
      new PrepScene(
        this.content,
        prepared,
        slots,
        prepared.deployment ?? deployedUnits(prepared, slots).map((u) => u.id),
        fight,
        supports ? (edited, key) => this.run(() => this.watchSupport(edited, key, (raised) => this.showPrep(raised, slots, fight, true))) : null,
        onSupports,
      ),
    );
  }

  /** A finished campaign: replay a chapter (chapter select) or start New Game+. */
  private showFinished(campaign: CampaignState, view?: FinishedView): void {
    this.campaign = campaign;
    this.show(
      new FinishedScene(
        this.content,
        campaign,
        {
          replay: (chapterId, v) => this.playReplay(campaign, chapterId, v),
          sequel: () => void this.run(() => this.startTheSequel(campaign)),
          newGamePlus: () =>
            this.show(
              new ModeScene(
                (mode, rules) => this.run(() => this.startNewGamePlus(campaign, mode, rules)),
                () => this.showFinished(campaign),
              ),
            ),
          back: () => void this.showTitle(),
          trials: () => (campaign.trials?.run ? this.playTrialsFloor(campaign) : this.chooseTrialsSquad(campaign)),
          daily: () => this.chooseTrialsSquad(campaign, today()),
          giveUp: () =>
            void this.run(async () => {
              const ended = endTrials(campaign);
              if (this.slot) await this.saves.saveCampaign(this.slot, ended);
              this.showFinished(ended);
            }),
        },
        view,
      ),
    );
  }

  /** Replays a won chapter of a finished campaign with its final army: preparations, then the battle. */
  private playReplay(campaign: CampaignState, chapterId: string, view: FinishedView): void {
    this.campaign = campaign;
    this.replayView = view;
    const prepared = prepareReplay(campaign, chapterId);
    this.showPrep(prepared, deploySlotCount(this.content, chapterId), (p) => this.showBattle(p, createBattle(this.content, p, this.options.seed)));
  }

  // --- The Trials (3.5) ---------------------------------------------------------------

  /** A new Trials run (Today's Trial with `daily`): choose the squad, then floor 1. */
  private chooseTrialsSquad(campaign: CampaignState, daily?: string): void {
    this.campaign = campaign;
    const prepared = prepareTrials(this.content, campaign, this.options.seed ?? Date.now(), daily);
    this.showPrep(prepared, TRIALS_SQUAD, (p) =>
      this.run(async () => {
        const started = startTrials(campaign, p);
        if (this.slot) await this.saves.saveCampaign(this.slot, started);
        this.campaign = started;
        const floor = trialsFloor(started);
        this.showBattle(floor, skirmishBattle(this.content, floor));
      }),
    );
  }

  /** The run's next floor: preparations (a shop every fifth floor), then the battle. */
  private playTrialsFloor(campaign: CampaignState): void {
    this.campaign = campaign;
    const floor = trialsFloor(campaign);
    this.showPrep(floor, floor.deployment!.length, (p) => this.showBattle(p, skirmishBattle(this.content, p)));
  }

  /** A floor cleared: the run goes on (saved); back to the menu, where it continues. */
  private async trialsWon(prepared: CampaignState, final: GameState): Promise<void> {
    const floor = prepared.skirmish!.floor!;
    const next = trialsFloorWon(this.content, this.campaign!, prepared, final);
    this.campaign = next;
    if (this.slot) await this.saves.saveCampaign(this.slot, next);
    const fallen = fallenInBattle(this.content, prepared, final).map((u) => u.name);
    const run = next.trials!.run!;
    const body = [
      t("message.trialsGold", { gold: floorReward(floor), total: run.gold }),
      fallen.length > 0 ? t("message.trialsFallen", { names: fallen.join(", ") }) : t("message.trialsAllWell"),
      t("message.trialsNext", { floor: run.floor }),
    ].join("\n");
    this.show(new MessageScene(t("message.trialsCleared", { floor }), body, () => this.showFinished(next, { kind: "menu", index: this.trialsIndex(next) })), "keep");
  }

  /** Aren fell: the run is over, and only its best floor is kept. */
  private async trialsLost(): Promise<void> {
    const reached = this.campaign!.trials!.run!.floor;
    const ended = endTrials(this.campaign!);
    this.campaign = ended;
    if (this.slot) await this.saves.saveCampaign(this.slot, ended);
    const body = t("message.trialsOverBody", { floor: reached, best: ended.trials?.best ?? 0 });
    this.show(new MessageScene(t("message.trialsOver"), body, () => this.showFinished(ended, { kind: "menu", index: this.trialsIndex(ended) })));
  }

  /** Where The Trials are in the finished campaign's menu (after The Regent's Shadow, if offered). */
  private trialsIndex(campaign: CampaignState): number {
    return canStartSequel(this.content, campaign) ? 1 : 0;
  }

  /** New Game+ in the finished campaign's slot (it is replaced). */
  private async startNewGamePlus(finished: CampaignState, mode: CampaignMode, rules: CampaignRules): Promise<void> {
    const campaign = newGamePlus(this.content, finished, mode, rules);
    if (this.slot) await this.saves.saveCampaign(this.slot, campaign);
    this.playChapter(campaign);
  }

  /** The Regent's Shadow (3.0): the finished campaign goes on, from the first chapter's intro. */
  private async startTheSequel(finished: CampaignState): Promise<void> {
    const campaign = startSequel(this.content, finished);
    if (this.slot) await this.saves.saveCampaign(this.slot, campaign);
    this.playChapter(campaign);
  }

  /** Ironman: a lost chapter ends the campaign (saved as lost). */
  private async campaignLost(campaign: CampaignState, chapterId: string): Promise<void> {
    const lost = loseCampaign(campaign, chapterId);
    this.campaign = lost;
    if (this.slot) await this.saves.saveCampaign(this.slot, lost);
    this.show(new MessageScene(t("message.ironmanLost"), t("message.ironmanLostBody", { chapter: chapterHeading(this.content, chapterId) }), () => void this.showTitle()));
  }

  /** A won replay: the chapter's rank and the best so far, kept; nothing else changes. */
  private async replayWon(prepared: CampaignState, final: GameState): Promise<void> {
    const chapterId = prepared.chapterId!;
    const fallen = fallenInBattle(this.content, prepared, final).length;
    const { campaign, rank, best } = finishReplay(this.content, this.campaign!, chapterId, { turns: final.turn, fallen });
    if (this.slot) await this.saves.saveCampaign(this.slot, campaign);
    const better = rank === best && this.campaign!.bestRanks?.[chapterId] !== best;
    const won = `${t("message.replayWon", { turn: final.turn })}${fallen ? t("message.replayFallen", { n: fallen }) : ""}.`;
    const body = `${won}\n${t("message.replayRank", { rank })}${better ? t("message.replayNewBest") : t("message.replayBest", { rank: best })}`;
    this.show(
      new MessageScene(t("message.replayed", { chapter: chapterHeading(this.content, chapterId) }), body, () => this.showFinished(campaign, this.replayView ?? { kind: "chapters", index: 0 })),
      "keep",
    );
  }

  /** A skirmish: preparations, then the battle on the chapter's map. */
  private playSkirmish(campaign: CampaignState, skirmish: Skirmish): void {
    this.campaign = campaign;
    const prepared = prepareSkirmish(campaign, skirmish, START_GOLD);
    this.showPrep(prepared, battleSlots(this.content, prepared), (p) => this.showBattle(p, skirmishBattle(this.content, p)));
  }

  private playChapter(campaign: CampaignState, withIntro = true): void {
    this.campaign = campaign;
    const prepared = prepareChapter(this.content, campaign);
    const chapter = this.content.chapters[prepared.chapterId!]!;
    const slots = deploySlotCount(this.content, chapter.id);
    const fight = (p: CampaignState) => this.showBattle(p, createBattle(this.content, p, this.options.seed));
    const begin = (): void => this.showPrep(prepared, slots, fight);
    if (withIntro && chapter.intro.length > 0) {
      this.show(
        new DialogueScene(chapterHeading(this.content, chapter.id), chapterLines(this.content, chapter.id, "intro", prepared), this.allies(prepared), () => begin(), chapter.backdrop ?? null),
      );
    } else {
      begin();
    }
  }

  /**
   * A support conversation from preparations: plays it, raises the pair's rank (saved right
   * away, with the campaign as it was at the chapter's start) and goes back with `then`.
   */
  private async watchSupport(prepared: CampaignState, key: string, then: (raised: CampaignState) => void): Promise<void> {
    const support = this.content.supports.find((s) => s.key === key)!;
    const raised = raiseBond(this.content, prepared, key);
    const rank = raised.bonds![key]!.rank!;
    const names = support.units.map((id) => raised.roster.find((u) => u.id === id)!.name).join(" & ");
    this.campaign = { ...this.campaign!, bonds: raised.bonds! };
    if (this.slot) await this.saves.saveCampaign(this.slot, this.campaign);
    this.show(new DialogueScene(t("message.support", { names, rank }), support.conversations[rank], this.allies(raised), () => then(raised)));
  }

  private showBattle(prepared: CampaignState, battle: GameState): void {
    const skirmish = prepared.skirmish;
    const trial = skirmish?.floor !== undefined;
    const replay = prepared.replay === true;
    const chapterId = skirmish?.at ?? prepared.chapterId!;
    // A lost skirmish costs nothing: back to the world map as it was; a lost replay, back to the list.
    const ironman = this.campaign?.rules?.ironman === true && !skirmish && !replay;
    const defeated = () => {
      const campaign = withBattleCheats(this.campaign!, scene.currentState);
      if (trial) return void this.run(() => this.trialsLost());
      if (replay) return this.showFinished(this.campaign!, this.replayView ?? { kind: "chapters", index: 0 });
      if (ironman) return void this.run(() => this.campaignLost(campaign, chapterId));
      return skirmish ? this.showWorldMap(campaign) : this.playChapter(campaign, false);
    };
    const scene = new BattleScene(
      this.content,
      chapterId,
      battle,
      {
        speed: () => this.settings.animationSpeed,
        battleScenes: () => this.settings.battleScenes,
        onOptions: () => this.openOptions(),
        onVictory: (final) =>
          this.run(() =>
            this.leaveBattle().then(() =>
              trial ? this.trialsWon(prepared, final) : replay ? this.replayWon(prepared, final) : skirmish ? this.skirmishWon(prepared, final) : this.chapterWon(prepared, final),
            ),
          ),
        onDefeat: () => this.run(() => this.leaveBattle().then(defeated)),
        ironman,
        weather: skirmish?.ground ? null : (this.content.chapters[chapterId]?.weather ?? null),
        ambience: skirmish?.ground ? null : (this.content.chapters[chapterId]?.ambience ?? null),
        ...(trial ? { heading: { title: t("battle.trialsFloor", { floor: skirmish.floor }), over: t("battle.trials") } } : {}),
        onSuspend: this.slot
          ? (state) =>
              this.run(async () => {
                this.battle = null;
                await this.saves.suspend(this.slot, this.campaign!, prepared, state);
                await this.showTitle();
              })
          : null,
      },
      skirmish !== undefined,
    );
    this.battle = { scene, prepared };
    this.show(scene);
  }

  /**
   * Saves the battle in progress as a suspend save (Resume Chapter on the title screen).
   * Called when the page is hidden — phones often close background tabs, and a battle that
   * isn't saved would otherwise be lost. Only for real save slots.
   */
  autoSuspend(): void {
    const b = this.battle;
    if (!b || !this.slot || !this.campaign || b.scene.currentState.outcome !== "ongoing") return;
    void this.saves.suspend(this.slot, this.campaign, b.prepared, b.scene.currentState).catch((e: unknown) => console.warn("Auto-suspend failed", e));
  }

  /** The battle is over (won, lost, restarted): drop any automatic suspend save of it. */
  private async leaveBattle(): Promise<void> {
    const had = this.battle !== null;
    this.battle = null;
    if (had && this.slot) await this.saves.clearSuspend();
  }

  private async chapterWon(prepared: CampaignState, final: GameState): Promise<void> {
    const chapter = this.content.chapters[prepared.chapterId!]!;
    const next = finishChapter(this.content, prepared, final);
    this.campaign = next;
    if (this.slot) {
      await this.saves.saveCampaign(this.slot, next);
      void requestPersistentStorage();
    }

    const fallen = fallenInBattle(this.content, prepared, final).map((u) => u.name);
    const best = mostKills(final.tally);
    const summary = chapterSummary({
      slot: this.slot,
      turns: final.turn,
      par: chapter.par,
      fallen,
      best: best ? { name: next.roster.find((u) => u.id === best.unitId)?.name ?? best.unitId, kills: best.kills } : null,
      casual: next.mode === "casual",
      cheated: final.cheated === true,
      gold: { reward: chapter.gold, total: next.gold ?? 0 },
      ...(chapter.reward ? { item: this.content.data.items[chapter.reward]!.name } : {}),
    });

    const afterSummary = () => {
      if (next.chapterId) this.showWorldMap(next);
      else this.showEnding(next);
    };
    const showSummary = () => this.show(new MessageScene(t("message.chapterComplete", { title: chapter.title }), summary, afterSummary), "keep");

    if (chapter.outro.length > 0) {
      const heading = chapterHeading(this.content, chapter.id);
      // The last chapter's outro already belongs to the ending.
      this.show(new DialogueScene(heading, chapterLines(this.content, chapter.id, "outro", next), this.allies(next), showSummary, chapter.backdrop ?? null), next.chapterId ? "story" : "ending");
    } else {
      showSummary();
    }
  }

  private async skirmishWon(prepared: CampaignState, final: GameState): Promise<void> {
    const skirmish = prepared.skirmish!;
    const next = finishSkirmish(this.content, prepared, final);
    this.campaign = next;
    if (this.slot) await this.saves.saveCampaign(this.slot, next);
    const best = mostKills(final.tally);
    const summary = skirmishSummary({
      slot: this.slot,
      fallen: fallenInBattle(this.content, prepared, final).map((u) => u.name),
      best: best ? { name: next.roster.find((u) => u.id === best.unitId)?.name ?? best.unitId, kills: best.kills } : null,
      casual: next.mode === "casual",
      cheated: final.cheated === true,
      gold: { reward: skirmishReward(prepared, skirmish), total: next.gold ?? 0 },
    });
    this.show(new MessageScene(t("message.skirmishWon", { title: this.content.chapters[skirmish.at]!.title }), summary, () => this.showWorldMap(next)), "keep");
  }

  /** The final chapter's outro, then the epilogue. */
  private showFinale(campaign: CampaignState): void {
    const chapter = this.content.chapters[lastChapter(this.content, campaign)]!;
    this.show(
      new DialogueScene(chapterHeading(this.content, chapter.id), chapterLines(this.content, chapter.id, "outro", campaign), this.allies(campaign), () => this.showEnding(campaign), chapter.backdrop ?? null),
      "ending",
    );
  }

  /** After the final chapter: one page per surviving character, then the end. */
  private showEnding(campaign: CampaignState): void {
    const pages = endingPages(this.content, campaign);
    const page = (i: number): void => {
      const p = pages[i]!;
      const last = i === pages.length - 1;
      this.show(new MessageScene(p.title, p.text, () => (last ? void this.showTitle() : page(i + 1))), "ending");
    };
    page(0);
  }
}

/** Generic menu blips for scenes that don't make their own sounds. */
function menuSound(b: Button): Sfx {
  if (b === "a" || b === "start") return "select";
  if (b === "b") return "cancel";
  return "cursor";
}

/** A short name for the scene on screen (the end-to-end tests' view of the game). */
function sceneName(s: Scene | null): string {
  if (!s) return "none";
  const names: Array<[new (...args: never[]) => Scene, string]> = [
    [BattleScene, "battle"],
    [DialogueScene, "dialogue"],
    [PrepScene, "prep"],
    [TitleScene, "title"],
    [SlotScene, "slots"],
    [BackupScene, "backup"],
    [HelpScene, "help"],
    [CreditsScene, "credits"],
    [ModeScene, "mode"],
    [OptionsScene, "options"],
    [MessageScene, "message"],
    [WorldMapScene, "world"],
    [ExtrasScene, "extras"],
    [FinishedScene, "finished"],
  ];
  return names.find(([type]) => s instanceof type)?.[1] ?? "other";
}
