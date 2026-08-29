/**
 * Completeness of the built curl card.
 *
 * The card packs derived content into fixed-height boxes, so the failure mode
 * is not a crash: it is a section quietly rendering four of six items because a
 * line budget was sized for one-line blurbs and the blurbs became two. That is
 * exactly what happened once, and nothing caught it except reading the output.
 *
 * These assertions run against dist/, so they need a build first. They skip
 * rather than fail when dist is absent, so `pnpm test` still works on a clean
 * checkout.
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const CARD = 'dist/curl.plain.txt';
const ANSI_CARD = 'dist/curl.txt';
const skip = !existsSync(CARD) && { skip: 'no dist/, run pnpm build first' };

/** Companies and surfaces, read from the same modules the card derives from. */
function sources() {
  const career = readFileSync('src/lib/career.ts', 'utf8');
  const build = readFileSync('src/lib/build.ts', 'utf8');
  const companies = [...career.matchAll(/^\s*company:\s*'([^']+)'/gm)].map((m) => m[1]);
  const surfaces = [...build.matchAll(/^\s*title:\s*'([^']+)'/gm)].map((m) =>
    m[1].replace(/\\'/g, "'"),
  );
  return { companies, surfaces };
}

test('card: lists every career chapter', skip || {}, () => {
  const card = readFileSync(CARD, 'utf8');
  const { companies } = sources();
  assert.ok(companies.length >= 7, 'sanity: parsed the career file');
  for (const company of companies) {
    // The timeline labels each row with the product name where there is one,
    // because that is what a reader recognises: "PortfolioPilot", not
    // "Global Predictions". Accept either half of a two-part company line.
    const parts = company.split(' · ').map((x) => x.trim());
    assert.ok(
      parts.some((part) => card.includes(part)),
      `EXPERIENCE box is missing "${company}"`,
    );
  }
});

test('card: lists every build surface', skip || {}, () => {
  const card = readFileSync(CARD, 'utf8');
  const { surfaces } = sources();
  assert.ok(surfaces.length >= 6, 'sanity: parsed the build file');
  for (const surface of surfaces) {
    assert.ok(card.includes(surface), `WHAT I BUILD box is missing "${surface}"`);
  }
});

test('card: no line is cut mid-word without saying so', skip || {}, () => {
  const card = readFileSync(CARD, 'utf8');
  for (const line of card.split('\n')) {
    // A line ending in a partial word is the truncation bug. An explicit
    // ellipsis is a deliberate edit and is allowed.
    const text = line.replace(/^[│|]\s?/, '').replace(/\s*[│|]\s*$/, '').trimEnd();
    assert.ok(
      !/\b[a-z]{1,3}…$/.test(text),
      `line looks cut mid-word: ${JSON.stringify(text)}`,
    );
  }
});

test('card: every line is exactly 76 columns, and the plain one has no escapes', skip || {}, () => {
  for (const file of [CARD, ANSI_CARD]) {
    if (!existsSync(file)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    for (const [i, line] of lines.entries()) {
      if (i === lines.length - 1 && line === '') continue;
      const visible = [...line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')].length;
      assert.equal(visible, 76, `${file} line ${i + 1} is ${visible} columns`);
    }
  }
  const plain = readFileSync(CARD, 'utf8');
  assert.equal(plain.indexOf('\x1b'), -1, 'the plain card must contain no escape sequences');
});

test('card: states the real essay count, not the number of topics shown', skip || {}, () => {
  const card = readFileSync(CARD, 'utf8');
  const m = /(\d+) essays across/.exec(card);
  assert.ok(m, 'the writing box should state an essay count');
  const claimed = Number(m[1]);
  const actual = Object.keys(JSON.parse(readFileSync('src/lib/reading-times.json', 'utf8'))).length;
  assert.equal(claimed, actual, `card claims ${claimed} essays, the repo has ${actual}`);
});
