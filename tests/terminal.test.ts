/**
 * Invariant tests for the terminal engine.
 *
 * The whole rendering model rests on one promise: every line handed to the
 * terminal is exactly as many visible columns wide as the viewport, with no
 * escape sequence left open at the end of it. Break that and the box art tears,
 * colour bleeds down the screen, or xterm wraps a row and shunts the layout
 * down by one for the rest of the session.
 *
 * These tests hammer that invariant across the frame renderer and every effect,
 * at viewport sizes from absurdly small to large.
 *
 *   pnpm test
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { width, stripAnsi, makeRng, wrap, truncate, exact } from '../src/terminal/ansi';
import { buildFs, normalizePath, resolvePath, listDir } from '../src/terminal/fs';
import { renderFrame, renderBlocks, renderPlain, bodyHeight } from '../src/terminal/render';
import { initialState, reduce } from '../src/terminal/engine';
import { createKeyStream, parseKeys } from '../src/terminal/keys';
import { EFFECTS } from '../src/terminal/effects';
import { COMMANDS, completeInput, runCommand } from '../src/terminal/commands';
import { renderBanner } from '../src/terminal/banner';
import { themeByName, THEMES } from '../src/terminal/theme';
import type { FsNode, EngineState } from '../src/terminal/types';

const theme = themeByName('mohith');

/** A stand-in tree. Real content needs Vite's import.meta.glob, which node has not got. */
function fixture(): FsNode {
  return buildFs({
    name: '',
    kind: 'dir',
    path: '/',
    title: 'root',
    children: [
      {
        name: 'README.md',
        kind: 'file',
        path: '',
        title: 'Mohith G',
        summary: 'Product engineer',
        body: [
          { t: 'h', level: 1, text: 'Mohith G' },
          { t: 'p', text: 'Ships any product, with AI in every layer, from DAGs to UI.' },
          { t: 'blank' },
          { t: 'kv', k: 'Location', v: 'Bengaluru, India' },
          { t: 'metric', value: 'First', label: 'engineer at PortfolioPilot' },
          { t: 'tags', items: ['AI', 'TypeScript', 'Python'] },
          { t: 'link', label: 'LinkedIn', href: 'https://www.linkedin.com/in/mohithg' },
          { t: 'code', text: 'curl mohithg.com' },
          { t: 'quote', text: 'A long quotation that will certainly need wrapping at narrow widths.' },
          { t: 'rule' },
          { t: 'li', text: 'A list item long enough to wrap more than once at a narrow column width.' },
          { t: 'h', level: 2, text: 'Section' },
          { t: 'h', level: 3, text: 'Subsection' },
        ],
      },
      {
        name: 'work',
        kind: 'dir',
        path: '',
        title: 'Work',
        summary: 'Case studies',
        children: [
          { name: 'pp.md', kind: 'file', path: '', title: 'PortfolioPilot', body: [{ t: 'p', text: 'x' }] },
          { name: 'ia.md', kind: 'file', path: '', title: 'IntuitionAI', body: [{ t: 'p', text: 'y' }] },
        ],
      },
      { name: '.hidden', kind: 'dir', path: '', title: 'hidden', children: [] },
    ],
  });
}

/** Sizes chosen to catch the usual suspects: too small, odd, exact boundary, big. */
const VIEWPORTS = [
  { cols: 20, rows: 6 },
  { cols: 1, rows: 1 },
  { cols: 40, rows: 10 },
  { cols: 71, rows: 24 },
  { cols: 72, rows: 24 },
  { cols: 80, rows: 24 },
  { cols: 120, rows: 40 },
  { cols: 300, rows: 100 },
];

function assertLines(lines: string[], cols: number, label: string): void {
  for (const [i, line] of lines.entries()) {
    assert.equal(
      width(line),
      cols,
      `${label}: line ${i} is ${width(line)} columns, expected ${cols}\n  ${JSON.stringify(stripAnsi(line))}`,
    );
    assert.ok(!/\n|\r/.test(line), `${label}: line ${i} contains a newline`);
  }
}

/* ------------------------------------------------------------------ */

test('ansi: width ignores escapes and counts wide characters', () => {
  assert.equal(width('\x1b[31mabc\x1b[0m'), 3);
  assert.equal(width('abc'), 3);
  // Halfwidth katakana, used by the matrix effect, must count as one column.
  assert.equal(width('ｦｧ'), 2);
  // Full width must count as two, which is why the effect avoids it.
  assert.equal(width('ア'), 2);
});

test('ansi: exact always produces the requested width', () => {
  for (const w of [0, 1, 5, 40]) {
    for (const s of ['', 'x', 'hello world', '\x1b[31mcoloured\x1b[0m', 'ｦｧｨ']) {
      assert.equal(width(exact(s, w)), w, `exact(${JSON.stringify(s)}, ${w})`);
    }
  }
});

test('ansi: wrap never exceeds the column and never loses characters', () => {
  const text = 'the quick brown fox jumps over the lazy dog';
  const longest = Math.max(...text.split(' ').map((w) => w.length));

  for (const w of [1, 3, 10, 40, 200]) {
    const lines = wrap(text, w);
    for (const line of lines) assert.ok(width(line) <= w, `wrap ${w}: "${line}"`);

    // No character is ever dropped, at any width.
    assert.equal(
      lines.join('').replace(/\s+/g, ''),
      text.replace(/\s+/g, ''),
      `wrap ${w} lost characters`,
    );

    // Word boundaries only survive once the column can hold the longest word.
    // Below that, hard-splitting is the correct behaviour.
    if (w >= longest) {
      assert.equal(lines.join(' ').replace(/\s+/g, ' ').trim(), text, `wrap ${w} broke a word`);
    }
  }
});

test('ansi: truncate respects the budget', () => {
  for (const w of [1, 2, 5, 20]) {
    assert.ok(width(truncate('a'.repeat(50), w)) <= w);
  }
});

test('fs: path normalisation handles the shell cases', () => {
  assert.equal(normalizePath('/work', '..'), '/');
  assert.equal(normalizePath('/work', '.'), '/work');
  assert.equal(normalizePath('/', 'work'), '/work');
  assert.equal(normalizePath('/work', '/'), '/');
  assert.equal(normalizePath('/work', '~'), '/');
  assert.equal(normalizePath('/a/b/c', '../../x'), '/a/x');
  assert.equal(normalizePath('/', '../../..'), '/');
});

test('fs: buildFs assigns paths and listDir hides dotfiles', () => {
  const root = fixture();
  assert.equal(resolvePath(root, '/work/pp.md')?.title, 'PortfolioPilot');
  assert.ok(listDir(root).every((n) => !n.name.startsWith('.')));
  assert.ok(listDir(root, true).some((n) => n.name === '.hidden'));
});

test('render: every frame is exactly the viewport size', () => {
  const root = fixture();
  const base = initialState({ now: 0, firstVisit: true, reducedMotion: true });

  const variants: EngineState[] = [
    { ...base, mode: 'tui' },
    { ...base, mode: 'tui', focus: 'content' },
    { ...base, mode: 'tui', focus: 'prompt', input: 'ls -la', cursor: 6 },
    { ...base, mode: 'tui', cwd: '/work', open: null, navIndex: 1 },
    { ...base, mode: 'tui', log: Array.from({ length: 30 }, (_, i) => `log line ${i}`) },
    { ...base, mode: 'tui', contentScroll: 999 },
    { ...base, mode: 'tui', open: null },
  ];

  for (const vp of VIEWPORTS) {
    for (const [i, state] of variants.entries()) {
      const frame = renderFrame(state, root, vp, theme);
      assert.equal(frame.lines.length, vp.rows, `variant ${i} at ${vp.cols}x${vp.rows}: row count`);
      assertLines(frame.lines, vp.cols, `variant ${i} at ${vp.cols}x${vp.rows}`);
      if (frame.cursor) {
        assert.ok(frame.cursor.row >= 1 && frame.cursor.row <= vp.rows, 'cursor row in range');
        assert.ok(frame.cursor.col >= 1 && frame.cursor.col <= vp.cols, 'cursor col in range');
      }
    }
  }
});

test('render: moving the caret changes frame.cursor while the body stays identical', () => {
  // This is the shape of a bug both hosts had: they deduped repaints on the
  // body string alone, so every readline motion (Left, Right, Home, End,
  // Ctrl-A, Ctrl-E) silently skipped the write that positions the caret.
  // Any host that caches a frame MUST include frame.cursor in its key.
  const root = fixture();
  const base: EngineState = {
    ...initialState({ now: 0, firstVisit: true, reducedMotion: true }),
    mode: 'tui',
    focus: 'prompt',
    input: 'theme amber',
  };
  const vp = { cols: 100, rows: 30 };
  const atEnd = renderFrame({ ...base, cursor: 11 }, root, vp, theme);
  const moved = renderFrame({ ...base, cursor: 8 }, root, vp, theme);

  assert.equal(
    atEnd.lines.join('\n'),
    moved.lines.join('\n'),
    'body is expected to be identical; that is precisely why the cursor matters',
  );
  assert.notDeepEqual(atEnd.cursor, moved.cursor, 'frame.cursor must track state.cursor');
});

test('render: every theme renders a clean frame', () => {
  const root = fixture();
  const state: EngineState = { ...initialState({ now: 0, firstVisit: true, reducedMotion: true }), mode: 'tui' };
  for (const name of Object.keys(THEMES)) {
    const frame = renderFrame(state, root, { cols: 80, rows: 24 }, themeByName(name));
    assertLines(frame.lines, 80, `theme ${name}`);
  }
});

test('render: blocks fit the column and bodyHeight agrees with the output', () => {
  const body = resolvePath(fixture(), '/README.md')?.body ?? [];
  for (const w of [10, 24, 40, 80, 200]) {
    const lines = renderBlocks(body, w, theme);
    for (const [i, line] of lines.entries()) {
      assert.ok(width(line) <= w, `block ${i} at ${w}: ${width(line)} columns`);
    }
    assert.equal(bodyHeight(body, w), lines.length, `bodyHeight disagrees at ${w}`);
  }
});

test('render: plain output contains no escape sequences', () => {
  const body = resolvePath(fixture(), '/README.md')?.body ?? [];
  for (const line of renderPlain(body, 60)) {
    assert.equal(line, stripAnsi(line), `escape sequence leaked into plain output: ${JSON.stringify(line)}`);
  }
});

test('banner: renders at the requested width or declines', () => {
  for (const cols of [10, 36, 40, 72, 80, 200]) {
    const lines = renderBanner('MOHITH', { cols, theme });
    if (lines.length === 0) continue;
    assertLines(lines, cols, `banner at ${cols}`);
  }
});

test('effects: every frame is exactly the viewport size, in every theme', () => {
  for (const effect of EFFECTS) {
    for (const vp of [
      { cols: 20, rows: 6 },
      { cols: 80, rows: 24 },
      { cols: 200, rows: 50 },
    ]) {
      const rng = makeRng(42);
      effect.reset?.({ cols: vp.cols, rows: vp.rows, rng });
      for (let frame = 0; frame < 12; frame += 1) {
        const lines = effect.render({ ...vp, t: frame / effect.fps, frame, rng, theme });
        assert.equal(lines.length, vp.rows, `${effect.id} at ${vp.cols}x${vp.rows}: row count`);
        assertLines(lines, vp.cols, `${effect.id} frame ${frame} at ${vp.cols}x${vp.rows}`);
      }
    }
  }
});

test('effects: survive a resize between frames without reset', () => {
  // The browser resizes mid-animation and the driver does not always get to
  // call reset() first. Nothing may throw or emit a short line.
  for (const effect of EFFECTS) {
    const rng = makeRng(7);
    effect.reset?.({ cols: 80, rows: 24, rng });
    effect.render({ cols: 80, rows: 24, t: 0, frame: 0, rng, theme });
    const lines = effect.render({ cols: 37, rows: 11, t: 0.1, frame: 1, rng, theme });
    assert.equal(lines.length, 11, `${effect.id}: row count after resize`);
    assertLines(lines, 37, `${effect.id} after resize`);
  }
});

test('effects: are deterministic for a given seed', () => {
  for (const effect of EFFECTS) {
    const run = () => {
      const rng = makeRng(99);
      effect.reset?.({ cols: 40, rows: 12, rng });
      return effect.render({ cols: 40, rows: 12, t: 0.5, frame: 3, rng, theme });
    };
    assert.deepEqual(run(), run(), `${effect.id} is not deterministic`);
  }
});

test('keys: parses the sequences a terminal actually sends', () => {
  assert.deepEqual(parseKeys('\x1b[A'), [{ name: 'up', ctrl: false }]);
  assert.deepEqual(parseKeys('\x1bOB'), [{ name: 'down', ctrl: false }]);
  assert.deepEqual(parseKeys('\r'), [{ name: 'enter' }]);
  assert.deepEqual(parseKeys('\x7f'), [{ name: 'backspace' }]);
  assert.deepEqual(parseKeys('\x1b'), [{ name: 'esc' }]);
  assert.deepEqual(parseKeys('\x1b[3~'), [{ name: 'delete' }]);
  assert.deepEqual(parseKeys('\x03'), [{ name: 'char', ch: 'c', ctrl: true }]);
  // Several keys arriving in one chunk, which is normal under fast typing.
  assert.equal(parseKeys('ab\x1b[Ac').length, 4);
});

test('keys: a stream reassembles an escape sequence split across two chunks', () => {
  const read = createKeyStream();
  // A tty read boundary can land between the CSI introducer and its final byte.
  assert.deepEqual(read('\x1b['), []);
  assert.deepEqual(read('A'), [{ name: 'up', ctrl: false }]);

  // A lone Escape must still arrive immediately, not wait for a byte that is
  // never coming.
  assert.deepEqual(read('\x1b'), [{ name: 'esc' }]);

  // Ordinary input is unaffected.
  assert.deepEqual(read('hi'), [
    { name: 'char', ch: 'h' },
    { name: 'char', ch: 'i' },
  ]);
});

test('engine: content pane ignores ctrl chords that share a letter with a binding', () => {
  const root = fixture();
  const ctx = { root, viewport: { cols: 80, rows: 24 }, theme };
  const s: EngineState = {
    ...initialState({ now: 0, firstVisit: true, reducedMotion: true }),
    mode: 'tui',
    focus: 'content',
    contentScroll: 3,
  };
  // Ctrl+G must not be read as the plain "g" that jumps to the top.
  const after = reduce(s, { type: 'key', key: { name: 'char', ch: 'g', ctrl: true }, now: 0 }, ctx).state;
  assert.equal(after.contentScroll, 3);
});

test('engine: backspace deletes a whole codepoint, not half an emoji', () => {
  const root = fixture();
  const ctx = { root, viewport: { cols: 80, rows: 24 }, theme };
  let s: EngineState = {
    ...initialState({ now: 0, firstVisit: true, reducedMotion: true }),
    mode: 'tui',
    focus: 'prompt',
    input: 'ls \u{1F600}',
    cursor: 'ls \u{1F600}'.length,
  };
  s = reduce(s, { type: 'key', key: { name: 'backspace' }, now: 0 }, ctx).state;
  assert.equal(s.input, 'ls ');
  assert.equal(s.cursor, 3);
});

test('engine: navigation moves, opens and returns without escaping the tree', () => {
  const root = fixture();
  const ctx = { root, viewport: { cols: 80, rows: 24 }, theme };
  let s: EngineState = { ...initialState({ now: 0, firstVisit: true, reducedMotion: true }), mode: 'tui' };

  // Walk past the end of the list: the selection must clamp, not wrap or crash.
  for (let i = 0; i < 20; i += 1) {
    s = reduce(s, { type: 'key', key: { name: 'down' }, now: 0 }, ctx).state;
  }
  assert.ok(s.navIndex < listDir(root).length, 'navIndex clamped to the listing');

  // Into a directory and back out again.
  s = { ...s, navIndex: listDir(root).findIndex((n) => n.name === 'work') };
  s = reduce(s, { type: 'key', key: { name: 'enter' }, now: 0 }, ctx).state;
  assert.equal(s.cwd, '/work');
  s = reduce(s, { type: 'key', key: { name: 'esc' }, now: 0 }, ctx).state;
  assert.equal(s.cwd, '/');

  // Escaping from the root is a no-op rather than an error.
  s = reduce(s, { type: 'key', key: { name: 'esc' }, now: 0 }, ctx).state;
  assert.equal(s.cwd, '/');
});

test('engine: the prompt edits text the way readline does', () => {
  const root = fixture();
  const ctx = { root, viewport: { cols: 80, rows: 24 }, theme };
  let s: EngineState = {
    ...initialState({ now: 0, firstVisit: true, reducedMotion: true }),
    mode: 'tui',
    focus: 'prompt',
  };

  for (const ch of 'hello') {
    s = reduce(s, { type: 'key', key: { name: 'char', ch }, now: 0 }, ctx).state;
  }
  assert.equal(s.input, 'hello');
  assert.equal(s.cursor, 5);

  s = reduce(s, { type: 'key', key: { name: 'char', ch: 'a', ctrl: true }, now: 0 }, ctx).state;
  assert.equal(s.cursor, 0);
  s = reduce(s, { type: 'key', key: { name: 'char', ch: 'X' }, now: 0 }, ctx).state;
  assert.equal(s.input, 'Xhello');
  s = reduce(s, { type: 'key', key: { name: 'char', ch: 'e', ctrl: true }, now: 0 }, ctx).state;
  s = reduce(s, { type: 'key', key: { name: 'backspace' }, now: 0 }, ctx).state;
  assert.equal(s.input, 'Xhell');
});

test('engine: the screensaver arrives on idle and restores on any key', () => {
  const root = fixture();
  const ctx = { root, viewport: { cols: 80, rows: 24 }, theme };
  let s: EngineState = { ...initialState({ now: 0, firstVisit: true, reducedMotion: false }), mode: 'tui' };

  s = reduce(s, { type: 'tick', now: 1_000 }, ctx).state;
  assert.equal(s.mode, 'tui', 'no screensaver before the idle window elapses');

  s = reduce(s, { type: 'tick', now: 120_000 }, ctx).state;
  assert.equal(s.mode, 'screensaver');
  assert.ok(s.effect, 'screensaver picked an effect');

  s = reduce(s, { type: 'key', key: { name: 'char', ch: 'x' }, now: 130_000 }, ctx).state;
  assert.equal(s.mode, 'tui', 'any key wakes it');
  assert.equal(s.effect, null, 'and puts the effect away');
});

test('engine: the screensaver rotates through its set rather than sticking', () => {
  const root = fixture();
  const ctx = { root, viewport: { cols: 80, rows: 24 }, theme };
  let s: EngineState = { ...initialState({ now: 0, firstVisit: true, reducedMotion: false }), mode: 'tui' };

  // Ticks keep arriving while the screensaver runs; that is what advances it.
  const seen: (string | null)[] = [];
  for (let minute = 2; minute <= 7; minute += 1) {
    s = reduce(s, { type: 'tick', now: minute * 60_000 }, ctx).state;
    seen.push(s.effect);
  }
  assert.equal(s.mode, 'screensaver');
  assert.ok(new Set(seen).size > 1, `screensaver stuck on one effect: ${JSON.stringify(seen)}`);

  // Waking up restores what it interrupted, not the previous screensaver.
  const woken = reduce(s, { type: 'key', key: { name: 'char', ch: 'x' }, now: 500_000 }, ctx).state;
  assert.equal(woken.mode, 'tui');
  assert.equal(woken.effect, null);
  assert.equal(woken.preScreensaver, null);
});

test('engine: reduced motion opts out of the screensaver entirely', () => {
  const root = fixture();
  const ctx = { root, viewport: { cols: 80, rows: 24 }, theme };
  const s: EngineState = { ...initialState({ now: 0, firstVisit: true, reducedMotion: true }), mode: 'tui' };
  assert.equal(reduce(s, { type: 'tick', now: 999_999 }, ctx).state.mode, 'tui');
});

/* ------------------------------------------------------------------ *
 * Commands
 * ------------------------------------------------------------------ */

function cmdCtx(root: FsNode, over: Partial<EngineState> = {}) {
  return {
    state: {
      ...initialState({ now: 0, firstVisit: true, reducedMotion: true }),
      mode: 'tui' as const,
      ...over,
    },
    root,
    viewport: { cols: 100, rows: 30 },
    theme,
    now: 0,
  };
}

test('commands: every registered command runs without throwing', () => {
  const root = fixture();
  // Arguments chosen so each command takes its interesting path, not just its
  // error path.
  const args: Record<string, string> = {
    cd: 'work',
    cat: 'README.md',
    open: 'README.md',
    echo: 'hello',
    help: 'ls',
    ask: '"why should I hire you"',
    theme: 'amber',
    sudo: 'hire mohith',
    find: 'portfolio',
    grep: 'engineer',
    tree: '/',
    man: 'ls',
    rm: '-rf /',
  };

  for (const cmd of COMMANDS) {
    const raw = `${cmd.name}${args[cmd.name] ? ` ${args[cmd.name]}` : ''}`;
    const out = runCommand(raw, cmdCtx(root));
    assert.ok(out && typeof out === 'object', `${cmd.name} returned nothing`);
    for (const [i, line] of (out.lines ?? []).entries()) {
      assert.equal(typeof line, 'string', `${cmd.name} line ${i} is not a string`);
      assert.ok(!/\n|\r/.test(line), `${cmd.name} line ${i} contains a newline`);
    }
  }
});

test('commands: run with no arguments at all, which is what users actually do', () => {
  const root = fixture();
  for (const cmd of COMMANDS) {
    assert.doesNotThrow(() => runCommand(cmd.name, cmdCtx(root)), `${cmd.name} with no args`);
  }
});

test('commands: aliases resolve to the same command', () => {
  const root = fixture();
  for (const cmd of COMMANDS) {
    for (const alias of cmd.aliases ?? []) {
      assert.doesNotThrow(() => runCommand(alias, cmdCtx(root)), `alias ${alias}`);
    }
  }
});

test('commands: ask returns a real answer from the corpus', () => {
  const root = fixture();
  // Exercises the markdown-lite inline parser, which is where a regex bug hid.
  const out = runCommand('ask "why should I hire you as a founding engineer"', cmdCtx(root));
  const text = (out.lines ?? []).map(stripAnsi).join(' ');
  assert.ok(text.length > 200, 'ask produced a substantial answer');
  assert.ok(/founding|engineer/i.test(text), 'ask answered on topic');
});

test('commands: markdown-lite emphasis does not leak literal asterisks', () => {
  const root = fixture();
  const out = runCommand('ask "what is the Dan Abramov tweet story"', cmdCtx(root));
  const text = (out.lines ?? []).map(stripAnsi).join('\n');
  assert.ok(!text.includes('**'), 'bold markers survived into the output');
});

test('commands: an unknown command fails like a shell', () => {
  const root = fixture();
  const out = runCommand('lss', cmdCtx(root));
  const text = (out.lines ?? []).map(stripAnsi).join(' ');
  assert.ok(/not found|command/i.test(text), 'reported the failure');
  assert.ok(/ls/.test(text), 'suggested the near miss');
});

test('commands: cd rejects a path that is not there, and accepts one that is', () => {
  const root = fixture();
  const bad = runCommand('cd nowhere', cmdCtx(root));
  assert.ok(!bad.navigate, 'did not navigate to a missing directory');
  const good = runCommand('cd work', cmdCtx(root));
  assert.equal(good.navigate, '/work');
});

test('commands: effect commands start their effect and stop stops it', () => {
  const root = fixture();
  for (const id of ['fire', 'plasma', 'stars', 'tunnel', 'matrix', 'scroller', 'life']) {
    assert.equal(runCommand(id, cmdCtx(root)).effect, id, `${id} did not start`);
  }
  assert.equal(runCommand('stop', cmdCtx(root)).effect, null);
});

test('commands: tab completion completes commands and paths', () => {
  const root = fixture();
  const cmd = completeInput('neo', cmdCtx(root));
  assert.ok(
    cmd.replacement?.startsWith('neofetch') || cmd.completions.some((c) => c.includes('neofetch')),
    'completed a command name',
  );
  const path = completeInput('cd wo', cmdCtx(root));
  assert.ok(
    path.replacement?.includes('work') || path.completions.some((c) => c.includes('work')),
    'completed a path',
  );
});
