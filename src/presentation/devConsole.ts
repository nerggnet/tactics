// The ":" developer console (enable it in Options): a command line over the bottom of the screen with an output
// log. Press ":" to open it, Enter to run a command, Esc to close; ↑/↓ recall earlier
// commands and Tab completes command names. The commands are in commands.ts.

import { completions, runCommand, type ConsoleHost } from "./commands";

const STYLE = `
.devconsole { position: fixed; left: 0; right: 0; bottom: 0; max-height: 45%; display: flex; flex-direction: column;
  background: rgba(8, 12, 36, 0.94); border-top: 2px solid #f0c43c; color: #e8ecff; font: 13px/1.35 ui-monospace, Menlo, monospace;
  z-index: 20; box-sizing: border-box; padding: 6px 10px 8px; }
.devconsole.hidden { display: none; }
.devconsole .log { overflow-y: auto; white-space: pre-wrap; margin-bottom: 4px; }
.devconsole .log .cmd { color: #f0c43c; }
.devconsole .log .dim { color: #8890b8; }
.devconsole .line { display: flex; gap: 6px; align-items: center; }
.devconsole .prompt { color: #f0c43c; font-weight: bold; }
.devconsole input { flex: 1; background: transparent; border: none; outline: none; color: #fff; font: inherit; padding: 0; }
`;

const MAX_LOG = 300;

export class DevConsole {
  private readonly root = document.createElement("div");
  private readonly log = document.createElement("div");
  private readonly field = document.createElement("input");
  private readonly history: string[] = [];
  private historyIndex = 0;

  constructor(
    private readonly host: ConsoleHost,
    /** Whether the console may open (Options → Developer console). */
    private readonly enabled: () => boolean,
  ) {
    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.appendChild(style);

    this.root.className = "devconsole hidden";
    this.log.className = "log";
    const line = document.createElement("div");
    line.className = "line";
    const prompt = document.createElement("span");
    prompt.className = "prompt";
    prompt.textContent = ":";
    this.field.spellcheck = false;
    this.field.autocomplete = "off";
    this.field.setAttribute("aria-label", "Console command");
    line.append(prompt, this.field);
    this.root.append(this.log, line);
    document.body.appendChild(this.root);
    this.print(["Developer console — type 'help' for the commands, Esc to close."], "dim");

    window.addEventListener("keydown", (e) => {
      if (this.isOpen && !this.enabled()) this.close();
      if (e.key === ":" && !this.isOpen && this.enabled() && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        this.open();
      }
    });
    this.field.addEventListener("keydown", (e) => this.onKey(e));
  }

  get isOpen(): boolean {
    return !this.root.classList.contains("hidden");
  }

  open(): void {
    this.root.classList.remove("hidden");
    this.field.value = "";
    this.historyIndex = this.history.length;
    this.field.focus();
    this.log.scrollTop = this.log.scrollHeight;
  }

  close(): void {
    this.root.classList.add("hidden");
    this.field.blur();
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      this.close();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const text = this.field.value.trim();
      this.field.value = "";
      if (!text) return;
      this.history.push(text);
      this.historyIndex = this.history.length;
      if (text === "clear") {
        this.log.textContent = "";
        return;
      }
      this.print([`:${text}`], "cmd");
      this.print(runCommand(this.host, text));
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      if (this.history.length === 0) return;
      this.historyIndex = Math.max(0, Math.min(this.history.length, this.historyIndex + (e.key === "ArrowUp" ? -1 : 1)));
      this.field.value = this.history[this.historyIndex] ?? "";
    } else if (e.key === "Tab") {
      e.preventDefault();
      const [word = "", ...rest] = this.field.value.split(" ");
      if (rest.length > 0) return;
      const options = completions(word);
      if (options.length === 1) this.field.value = `${options[0]} `;
      else if (options.length > 1) this.print([options.join("  ")], "dim");
    }
  }

  private print(lines: readonly string[], cls?: string): void {
    for (const text of lines) {
      const div = document.createElement("div");
      if (cls) div.className = cls;
      div.textContent = text;
      this.log.appendChild(div);
    }
    while (this.log.childElementCount > MAX_LOG) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }
}
