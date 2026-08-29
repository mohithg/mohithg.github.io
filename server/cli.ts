/**
 * Run the terminal portfolio in your own terminal.
 *
 *   pnpm terminal
 *
 * This is the development loop, and it is also the proof that the engine is
 * genuinely transport-independent: the exact same code path serves the browser
 * at mohithg.com/terminal and an SSH session in server/ssh.ts.
 *
 * Content comes from dist/terminal.json, which the site build emits. The engine
 * cannot read the .mdx files directly here, because that discovery uses Vite's
 * import.meta.glob and only exists inside the Astro build.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';

import { startSession, type Transport } from './session';
import type { FsNode } from '../src/terminal/types';

const CONTENT = resolve(process.cwd(), 'dist/terminal.json');

function loadContent(): FsNode {
  try {
    return JSON.parse(readFileSync(CONTENT, 'utf8')) as FsNode;
  } catch {
    process.stderr.write(
      `Could not read ${CONTENT}.\nRun "pnpm build" once so the content bundle exists, then try again.\n`,
    );
    process.exit(1);
  }
}

function main(): void {
  const root = loadContent();
  const { stdin, stdout } = process;

  if (!stdin.isTTY) {
    process.stderr.write('This needs an interactive terminal. Try "curl mohithg.com" instead.\n');
    process.exit(1);
  }

  let onData: (data: string) => void = () => {};
  let onResize: () => void = () => {};

  const transport: Transport = {
    write: (data) => void stdout.write(data),
    size: () => ({ cols: stdout.columns || 80, rows: stdout.rows || 24 }),
    onData: (fn) => {
      onData = fn;
    },
    onResize: (fn) => {
      onResize = fn;
    },
    close: () => {
      stdin.setRawMode?.(false);
      stdin.pause();
      process.exit(0);
    },
  };

  const session = startSession(root, transport);

  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  stdin.on('data', (chunk: string) => onData(chunk));
  stdout.on('resize', () => onResize());

  const bail = () => {
    session.dispose();
    stdin.setRawMode?.(false);
    process.exit(0);
  };
  process.on('SIGINT', bail);
  process.on('SIGTERM', bail);
}

main();
