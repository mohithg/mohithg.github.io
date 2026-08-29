/**
 * Shared contracts for the terminal portfolio engine.
 *
 * Hard rule for everything under src/terminal/: no DOM APIs, no Node APIs.
 * The engine takes state plus a viewport and returns ANSI strings. That is what
 * lets the identical code run in xterm.js, in a Cloudflare Worker, and in a real
 * TTY over stdout.
 */

export type Viewport = {
  cols: number;
  rows: number;
};

/* ------------------------------------------------------------------ *
 * Virtual filesystem
 * ------------------------------------------------------------------ */

export type FsKind = 'dir' | 'file' | 'link';

/**
 * One renderable chunk of a document. Blocks carry no colour; the renderer
 * applies theme colour at paint time so a single content tree can be themed,
 * stripped to plain text for pipes, or re-rendered at a different width.
 */
export type Block =
  | { t: 'h'; text: string; level: 1 | 2 | 3 }
  | { t: 'p'; text: string }
  | { t: 'li'; text: string }
  | { t: 'kv'; k: string; v: string }
  | { t: 'metric'; value: string; label: string }
  | { t: 'tags'; items: readonly string[] }
  | { t: 'link'; label: string; href: string }
  | { t: 'code'; text: string }
  | { t: 'quote'; text: string }
  | { t: 'rule' }
  | { t: 'blank' }
  /**
   * Data graphics. Like every other block these carry no colour: they name a
   * semantic tone and the renderer resolves it against the active theme.
   * Dates are already absolute, so nothing downstream needs a clock.
   */
  | {
      t: 'timeline';
      spans: readonly {
        label: string;
        /** 'YYYY-MM'. */
        start: string;
        /** 'YYYY-MM'. Already resolved, never 'present'. */
        end: string;
        tone: Tone;
      }[];
    }
  | { t: 'bars'; rows: readonly { label: string; value: number; tone: Tone }[] };

/** Semantic colour roles, resolved against a Theme at paint time. */
export type Tone = 'current' | 'flagship' | 'past' | 'accent' | 'accent2' | 'accent3';

export type Body = readonly Block[];

export type FsNode = {
  /** Filename as it appears in `ls`, e.g. "portfoliopilot.md". */
  name: string;
  kind: FsKind;
  /** Absolute path, e.g. "/work/portfoliopilot.md". Always set by buildFs(). */
  path: string;
  /** Human title shown in the pane header and sidebar. Falls back to name. */
  title?: string;
  /** One-line summary, shown dimmed next to the name in listings. */
  summary?: string;
  /** Rendered document body, for kind 'file'. */
  body?: Body;
  /** External URL, for kind 'link' or a file that also has a web page. */
  href?: string;
  /** Sort key for listings; lower sorts first. Defaults to insertion order. */
  order?: number;
  children?: FsNode[];
};

/* ------------------------------------------------------------------ *
 * Theme
 * ------------------------------------------------------------------ */

export type Theme = {
  name: string;
  /** Hex strings, "#RRGGBB". ansi.ts converts these to truecolor SGR. */
  bg: string;
  fg: string;
  dim: string;
  muted: string;
  accent: string;
  accent2: string;
  accent3: string;
  border: string;
  borderActive: string;
  selBg: string;
  selFg: string;
};

/* ------------------------------------------------------------------ *
 * Effects
 * ------------------------------------------------------------------ */

export type Rng = () => number;

export type EffectCtx = {
  cols: number;
  rows: number;
  /** Seconds since the effect started. */
  t: number;
  /** Frames rendered since the effect started. */
  frame: number;
  /** Seeded, deterministic. Never use Math.random inside an effect. */
  rng: Rng;
  theme: Theme;
};

export type Effect = {
  id: string;
  label: string;
  /** Target frames per second. The driver throttles to this. */
  fps: number;
  /**
   * Return exactly ctx.rows lines, each exactly ctx.cols visible columns wide.
   * Do not emit cursor movement; the driver positions and resets around you.
   */
  render: (ctx: EffectCtx) => string[];
  /** Auto-exit after this many seconds. Omit for run-until-keypress. */
  duration?: number;
  /** Effects that carry frame-to-frame state reset here. */
  reset?: (ctx: Pick<EffectCtx, 'cols' | 'rows' | 'rng'>) => void;
};

/* ------------------------------------------------------------------ *
 * Engine state
 * ------------------------------------------------------------------ */

export type Focus = 'nav' | 'content' | 'prompt';

/** Cell size. The browser host maps these onto an xterm fontSize. */
export type FontSize = 'small' | 'normal' | 'large';

export type Mode = 'boot' | 'tui' | 'effect' | 'screensaver';

export type EngineState = {
  mode: Mode;
  focus: Focus;
  /** Absolute directory path the sidebar is listing. */
  cwd: string;
  /** Absolute path of the file open in the content pane, or null. */
  open: string | null;
  /** Selected index within the current directory listing. */
  navIndex: number;
  /** First visible line of the content pane. */
  contentScroll: number;
  /** Current prompt input buffer. */
  input: string;
  /** Caret index within input. */
  cursor: number;
  history: string[];
  /** -1 means "not browsing history". */
  historyIndex: number;
  /** Prompt output log, newest last. Already ANSI-coloured. */
  log: string[];
  effect: string | null;
  crt: boolean;
  font: FontSize;
  themeName: string;
  reducedMotion: boolean;
  /** Milliseconds timestamp of last keypress, for the idle screensaver. */
  lastInputAt: number;
  /** State the screensaver interrupted, restored on wake. */
  preScreensaver: { mode: Mode; effect: string | null } | null;
};

/* ------------------------------------------------------------------ *
 * Commands
 * ------------------------------------------------------------------ */

export type CommandCtx = {
  state: EngineState;
  /** Filesystem root. */
  root: FsNode;
  viewport: Viewport;
  theme: Theme;
  /** Milliseconds timestamp, injected so commands stay pure and testable. */
  now: number;
};

export type CommandOutput = {
  /** ANSI lines appended to the prompt log. */
  lines?: string[];
  /** Start an effect by id, or null to stop the running one. */
  effect?: string | null;
  /** Absolute path to move the sidebar or content pane to. */
  navigate?: string;
  /** URL to open in a new tab. Ignored outside the browser renderer. */
  openUrl?: string;
  /** Copy this text to the clipboard. Ignored outside the browser renderer. */
  copy?: string;
  clear?: boolean;
  /** Leave the terminal, showing "connection closed". */
  exit?: boolean;
  patch?: Partial<EngineState>;
};

export type Command = {
  name: string;
  aliases?: readonly string[];
  usage: string;
  desc: string;
  /** Easter eggs: runnable, but absent from `help`. */
  hidden?: boolean;
  /** Tab-completion candidates for the final argument. */
  complete?: (partial: string, ctx: CommandCtx) => string[];
  run: (args: string[], raw: string, ctx: CommandCtx) => CommandOutput;
};

/* ------------------------------------------------------------------ *
 * Renderer output
 * ------------------------------------------------------------------ */

/**
 * A composed frame: exactly `rows` lines, each `cols` visible columns wide.
 * Renderers join with \r\n and prefix cursor-home.
 */
export type Frame = {
  lines: string[];
  /** Where to park the hardware cursor, 1-based, or null to hide it. */
  cursor: { row: number; col: number } | null;
};
