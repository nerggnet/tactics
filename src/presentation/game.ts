// Top-level flow: title → slot → (intro → preparations → battle → outro → save)* → the end.
// Owns the campaign, the save slot in use and the current scene.

import type { Container } from "pixi.js";
import { createBattle } from "../content/battle";
import {
  campaignAt,
  chapterNumber,
  deployedUnits,
  deploySlotCount,
  finishChapter,
  newCampaign,
  prepareChapter,
  type CampaignState,
} from "../content/campaign";
import type { GameContent } from "../content/load";
import type { GameState } from "../engine/types";
import { SaveError, type SlotId } from "../platform/saveFormat";
import type { Saves } from "../platform/saves";
import { BattleScene } from "./battleScene";
import { DialogueScene } from "./dialogueScene";
import type { Input } from "./input";
import { MessageScene, SlotScene, TitleScene } from "./menuScenes";
import { PrepScene } from "./prepScene";
import type { Scene } from "./scene";

export type GameOptions = {
  /** Fixed RNG seed for every battle (reproducible runs); random when undefined. */
  readonly seed?: number;
  /** Jump straight into this chapter without saving (development). */
  readonly startChapter?: string;
};

export class Game {
  private scene: Scene | null = null;
  /** The campaign as it was at the start of the current chapter. */
  private campaign: CampaignState | null = null;
  /** Where progress is saved; null for unsaved (development) runs. */
  private slot: SlotId | null = null;

  constructor(
    private readonly stage: Container,
    private readonly input: Input,
    private readonly content: GameContent,
    private readonly saves: Saves,
    private readonly options: GameOptions = {},
  ) {}

  start(): void {
    if (this.options.startChapter) {
      this.slot = null;
      this.playChapter(campaignAt(this.content, this.options.startChapter));
    } else {
      void this.showTitle();
    }
  }

  update(dtMs: number): void {
    this.input.update(dtMs);
    const buttons = this.input.drain();
    this.scene?.update(dtMs, buttons);
  }

  private show(scene: Scene): void {
    if (this.scene) {
      this.stage.removeChild(this.scene.root);
      this.scene.root.destroy({ children: true });
    }
    this.scene = scene;
    this.stage.addChild(scene.root);
  }

  /** Runs an async step; any error ends on a message screen instead of a frozen game. */
  private run(step: () => Promise<void>): void {
    step().catch((e: unknown) => {
      console.error(e);
      const message = e instanceof SaveError ? `The save could not be loaded: ${e.message}` : String(e);
      this.show(new MessageScene("Something went wrong", message, () => void this.showTitle()));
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
      notice = `A suspended chapter could not be loaded and was discarded (${e instanceof Error ? e.message : String(e)}).`;
      await this.saves.clearSuspend();
    }
    const canContinue = slots.some((s) => s.state === "ok");
    this.show(
      new TitleScene({ canResume, canContinue, ...(notice ? { notice } : {}) }, (choice) => {
        if (choice === "resume") this.run(() => this.resume());
        else this.run(() => this.pickSlot(choice === "new" ? "new" : "continue"));
      }),
    );
  }

  private async pickSlot(purpose: "new" | "continue"): Promise<void> {
    const slots = await this.saves.slots();
    this.show(
      new SlotScene(
        this.content,
        purpose,
        slots,
        (slot) => this.run(() => (purpose === "new" ? this.newGame(slot) : this.continueGame(slot))),
        () => void this.showTitle(),
      ),
    );
  }

  private async newGame(slot: SlotId): Promise<void> {
    this.slot = slot;
    const campaign = newCampaign(this.content);
    await this.saves.saveCampaign(slot, campaign);
    this.playChapter(campaign);
  }

  private async continueGame(slot: SlotId): Promise<void> {
    const save = await this.saves.loadCampaign(slot);
    if (!save) return this.showTitle();
    this.slot = slot;
    if (!save.campaign.chapterId) {
      this.show(new MessageScene("Campaign complete", "This story has been played to the end. Start a new game to play again.", () => void this.showTitle()));
      return;
    }
    this.playChapter(save.campaign);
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

  private playChapter(campaign: CampaignState, withIntro = true): void {
    this.campaign = campaign;
    const prepared = prepareChapter(this.content, campaign);
    const chapter = this.content.chapters[prepared.chapterId!]!;
    const slots = deploySlotCount(this.content, chapter.id);
    const fight = (p: CampaignState) => this.showBattle(p, createBattle(this.content, p, this.options.seed));
    const begin = () =>
      this.show(new PrepScene(this.content, prepared, slots, deployedUnits(prepared, slots).map((u) => u.id), fight));
    if (withIntro && chapter.intro.length > 0) {
      const heading = `Chapter ${chapterNumber(this.content, chapter.id)}: ${chapter.title}`;
      this.show(new DialogueScene(heading, chapter.intro, this.allies(prepared), begin));
    } else {
      begin();
    }
  }

  private showBattle(prepared: CampaignState, battle: GameState): void {
    const chapterId = prepared.chapterId!;
    this.show(
      new BattleScene(this.content, chapterId, battle, {
        onVictory: (final) => this.run(() => this.chapterWon(prepared, final)),
        onDefeat: () => this.playChapter(this.campaign!, false),
        onSuspend: this.slot
          ? (state) =>
              this.run(async () => {
                await this.saves.suspend(this.slot, this.campaign!, prepared, state);
                await this.showTitle();
              })
          : null,
      }),
    );
  }

  private async chapterWon(prepared: CampaignState, final: GameState): Promise<void> {
    const chapter = this.content.chapters[prepared.chapterId!]!;
    const next = finishChapter(this.content, prepared, final);
    this.campaign = next;
    if (this.slot) await this.saves.saveCampaign(this.slot, next);

    const fallen = next.roster.filter((u) => u.diedIn === chapter.id).map((u) => u.name);
    const summary = [
      this.slot ? `Progress saved to slot ${this.slot.slice(-1)}.` : "Progress is not saved in this run.",
      fallen.length > 0 ? `Fallen: ${fallen.join(", ")}.` : "Everyone made it through.",
    ].join("\n");

    const afterSummary = () => {
      if (next.chapterId) this.playChapter(next);
      else this.show(new MessageScene("The End", "Thank you for playing! The story continues in a future chapter.", () => void this.showTitle()));
    };
    const showSummary = () => this.show(new MessageScene(`${chapter.title}: complete`, summary, afterSummary));

    if (chapter.outro.length > 0) {
      const heading = `Chapter ${chapterNumber(this.content, chapter.id)}: ${chapter.title}`;
      this.show(new DialogueScene(heading, chapter.outro, this.allies(next), showSummary));
    } else {
      showSummary();
    }
  }
}
