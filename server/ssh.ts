/**
 * SSH front end. Written, tested by hand, and deliberately not deployed.
 *
 * There is no free host for a raw TCP listener in 2026 (see the table in
 * docs/plans/2026-08-29-terminal-portfolio-design.md), so mohithg.com/terminal
 * is the front door instead. This file exists so that stage 3 is a deploy and
 * not a rewrite: it is the same engine, the same renderer, the same commands,
 * with an ssh2 channel in place of the browser canvas.
 *
 * To run it:
 *   pnpm add ssh2 @types/ssh2
 *   ssh-keygen -t ed25519 -f server/host_key -N ""
 *   pnpm build                       # emits dist/terminal.json
 *   pnpm exec esbuild server/ssh.ts --bundle --platform=node --format=esm \
 *     --packages=external --outfile=dist-server/ssh.mjs
 *   node dist-server/ssh.mjs
 *
 * Then: ssh -p 2222 anything@localhost
 *
 * BEFORE DEPLOYING THIS, READ THIS PARAGRAPH.
 *
 * The effects in src/terminal/effects/ hold their frame buffers at module
 * scope, which is correct for a browser tab and for the single-session CLI but
 * wrong here: two people running `fire` at different terminal sizes would
 * thrash the same buffer and see each other's garbage. Fix it before this
 * serves more than one person at a time, by converting each effect from an
 * exported const into a factory the session calls once, so the state lives in
 * a closure per session rather than per module. The Effect type in
 * src/terminal/types.ts does not need to change; only the exports do.
 *
 * This file is excluded from tsconfig.json because ssh2 is not installed. Add
 * it back to the project include list if you ever wire this up for real.
 */

// @ts-nocheck
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { Server } from 'ssh2';

import { startSession } from './session';

const PORT = Number(process.env.PORT ?? 2222);
const HOST_KEY = process.env.HOST_KEY ?? resolve(process.cwd(), 'server/host_key');
const CONTENT = resolve(process.cwd(), 'dist/terminal.json');

const root = JSON.parse(readFileSync(CONTENT, 'utf8'));

const server = new Server(
  { hostKeys: [readFileSync(HOST_KEY)], banner: 'mohithg.com' },
  (client) => {
    // Anyone may connect. There is nothing here that is not already public.
    client.on('authentication', (auth) => auth.accept());

    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept();
        let size = { cols: 80, rows: 24 };
        let onResize = () => {};

        session.on('pty', (accept, _reject, info) => {
          size = { cols: info.cols || 80, rows: info.rows || 24 };
          accept?.();
        });

        session.on('window-change', (accept, _reject, info) => {
          size = { cols: info.cols || 80, rows: info.rows || 24 };
          onResize();
          accept?.();
        });

        session.on('shell', (accept) => {
          const stream = accept();
          let onData = () => {};

          const running = startSession(root, {
            write: (data) => stream.write(data),
            size: () => size,
            onData: (fn) => {
              onData = fn;
            },
            onResize: (fn) => {
              onResize = fn;
            },
            close: () => stream.end(),
          });

          stream.on('data', (chunk) => onData(chunk.toString('utf8')));
          stream.on('close', () => running.dispose());
        });

        // Non-interactive clients get the curl card rather than an error.
        session.on('exec', (accept, _reject, info) => {
          const stream = accept();
          stream.write(`Try an interactive session: ssh ${info.command ? '' : ''}mohithg.com\r\n`);
          stream.exit(0);
          stream.end();
        });
      });
    });

    client.on('error', () => {
      // A dropped client is routine. Never let it take the process down.
    });
  },
);

server.listen(PORT, '0.0.0.0', () => {
  process.stdout.write(`ssh portfolio listening on ${PORT}\n`);
});
