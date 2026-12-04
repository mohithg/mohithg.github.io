/**
 * Level badge and check CTA on series posts. Reads dist/, skips without it.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const L4 = 'dist/writing/why-agents-cant-just-chat.html';
const NONE = 'dist/writing/agent-evals.html';
const skip = !existsSync(L4) && { skip: 'no dist/, run pnpm build first' };

test('badge: an L4 series post shows its level and the check CTA', skip || {}, () => {
  const html = readFileSync(L4, 'utf8');
  assert.ok(html.includes('L4 move · Fleet'), 'missing level badge');
  assert.ok(html.includes('href="/ai-native#l4"'), 'badge should link to its level panel');
  assert.ok(html.includes('/ai-native/check'), 'missing check CTA');
});

test('badge: a post without a level has neither', skip || {}, () => {
  if (!existsSync(NONE)) return;
  const html = readFileSync(NONE, 'utf8');
  assert.ok(!html.includes(' move · '), 'unexpected level badge');
  assert.ok(!html.includes('/ai-native/check'), 'unexpected check CTA');
});
