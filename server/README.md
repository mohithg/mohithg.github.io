# server/

Non-browser front ends for the terminal portfolio.

Everything here is a thin transport adapter. The engine, renderer, commands and
effects all live in `src/terminal/` and are shared verbatim with the browser.

## `pnpm terminal`

Runs the TUI in your own terminal. This is the fastest way to work on the
renderer, because you see exactly what an SSH user would see, with no browser
and no bundler in the way.

It reads `dist/terminal.json`, so run `pnpm build` once first. Content discovery
uses Vite's `import.meta.glob` and only exists inside the Astro build, which is
why the content arrives as a JSON bundle rather than a direct import.

## `ssh.ts`

Written, not deployed. There is no free host for a raw TCP listener in 2026, so
`mohithg.com/terminal` is the front door instead. The reasoning and the platform
comparison are in `docs/plans/2026-08-29-terminal-portfolio-design.md`.

It exists so stage 3 is a deploy rather than a rewrite. To bring it up:

```sh
pnpm add ssh2 @types/ssh2
ssh-keygen -t ed25519 -f server/host_key -N ""
pnpm build
pnpm exec esbuild server/ssh.ts --bundle --platform=node --format=esm \
  --packages=external --outfile=dist-server/ssh.mjs
node dist-server/ssh.mjs
ssh -p 2222 anything@localhost
```

`server/ssh.ts` is excluded from `tsconfig.json` because `ssh2` is not an
installed dependency. Put it back in the include list if you wire this up.

Host candidates, cheapest first: Oracle Always Free (genuinely free, but idle
instances stop after seven days of inactivity, which is exactly this traffic
profile), Fly.io at roughly two dollars a month for the dedicated IPv4 that lets
you bind port 22, or any small VPS.
