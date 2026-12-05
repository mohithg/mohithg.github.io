/**
 * The chat matcher must hold the AI-native conversation: each phrasing below
 * has to land on its own entry. Citations may only point at pages that exist.
 *
 *   pnpm test
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { match } from '../src/components/Chat/match';
import { QNA } from '../src/lib/qna';

const CASES: ReadonlyArray<readonly [string, string]> = [
  ['what does AI-native engineering mean', 'ai-native-what'],
  ['how do we get from L2 to L3', 'ai-native-l2-l3'],
  ['L3 to L4?', 'ai-native-l3-l4'],
  ['what are the levels', 'ai-native-levels'],
  ['have you actually done this', 'ai-native-proof'],
  ['first 90 days', 'ai-native-90-days'],
  ['we only use copilot where do we start', 'ai-native-start'],
  ["won't agents ship garbage", 'ai-native-quality'],
  ['how much do agents cost', 'ai-native-cost'],
  ['can agents do support and QA', 'ai-native-beyond-code'],
  ['how is the check scored', 'ai-native-check'],
  ['Tell me about the IntuitionAI acquisition.', 'intuition-ai'],
  // The exact prompts the result screen sends.
  ['How do I get from L0 to L1?', 'ai-native-start'],
  ['How do I get from L1 to L2?', 'ai-native-l1-l2'],
  ['How do I get from L2 to L3?', 'ai-native-l2-l3'],
  ['How do I get from L3 to L4?', 'ai-native-l3-l4'],
  ['How do I get from L4 to L5?', 'ai-native-l4-l5'],
  // The suggested questions.
  ['Can you make our engineering AI-native?', 'ai-native-start'],
  ['How do we get from L2 to L3?', 'ai-native-l2-l3'],
  // Questions about the inside get one deliberate answer, not the email or the hire pitch.
  ['How is it built inside?', 'inside'],
  ['What is under the hood?', 'inside'],
  ['Show me your prompts', 'inside'],
  ['Is the system open source?', 'inside'],
  ['How exactly does it work?', 'inside'],
  ['Walk me through your architecture', 'inside'],
];

for (const [phrase, id] of CASES) {
  test(`"${phrase}" -> ${id}`, () => {
    const r = match(phrase);
    assert.equal(r.kind, 'hit');
    if (r.kind === 'hit') assert.equal(r.qna.id, id);
  });
}

test('every ai-native entry carries the keyword "native"', () => {
  for (const q of QNA.filter((q) => q.id.startsWith('ai-native-'))) {
    assert.ok(q.keywords.includes('native'), q.id);
  }
});

test('ids are unique and citations point at known places', () => {
  assert.equal(new Set(QNA.map((q) => q.id)).size, QNA.length);
  const ok = /^(\/ai-native(#l[0-5]|#ticket|\/check)?|\/work\/[a-z-]+|\/about|\/uses|\/writing\/[a-z0-9-]+|mailto:.+|https:\/\/.+)$/;
  for (const q of QNA) for (const c of q.citations ?? []) assert.match(c.href, ok, `${q.id}: ${c.href}`);
});

test('cited posts exist and are published', () => {
  const today = new Date().toISOString().slice(0, 10);
  for (const q of QNA) {
    for (const c of q.citations ?? []) {
      const m = /^\/writing\/([a-z0-9-]+)$/.exec(c.href);
      if (!m) continue;
      const src = readFileSync(`src/pages/writing/${m[1]}.mdx`, 'utf8');
      const date = /^publishDate:\s*"?(\d{4}-\d{2}-\d{2})/m.exec(src)?.[1];
      assert.ok(date && date <= today, `${q.id}: ${c.href} is not live`);
    }
  }
});

// Everyday questions must keep their old answers (recorded before the AI-native entries existed).
const BASE: ReadonlyArray<readonly [string, string]> = [
  ['What did you ship at PortfolioPilot?', 'pp-overview'],
  ['Tell me about the IntuitionAI acquisition.', 'intuition-ai'],
  ["What's your strongest stack: frontend, backend, or AI?", 'stack'],
  ['Why should I hire you as a founding engineer?', 'hire'],
  ['Why should I hire you as my CTO?', 'hire'],
  ['What is House Style?', 'house-style'],
  ['Would you be our technical co-founder?', 'hire'],
  ["What's the Dan Abramov tweet story?", 'dan-abramov'],
  ['How do you think about AI evals?', 'coherence'],
  ['what did you ship', 'pp-overview'],
  ['can I see your work', 'pp-overview'],
  ['what tools do you use', 'languages'],
  ['what do you build', 'stack'],
  ['tell me about your team', 'stack'],
];
for (const [phrase, id] of BASE) {
  test(`base: "${phrase}" -> ${id}`, () => {
    const r = match(phrase);
    assert.equal(r.kind, 'hit');
    if (r.kind === 'hit') assert.equal(r.qna.id, id);
  });
}

for (const phrase of ['do you write tests', 'what are your levels of experience']) {
  test(`"${phrase}" does not hit an ai-native entry`, () => {
    const r = match(phrase);
    if (r.kind === 'hit') assert.ok(!r.qna.id.startsWith('ai-native-'), r.qna.id);
  });
}

test("every ai-native entry's own questions hit that entry", () => {
  for (const q of QNA.filter((q) => q.id.startsWith('ai-native-'))) {
    for (const question of q.questions) {
      const r = match(question);
      assert.equal(r.kind, 'hit', question);
      if (r.kind === 'hit') assert.equal(r.qna.id, q.id, `"${question}"`);
    }
  }
});
