import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dueSlugs, runsDry, frontmatterField, markPublished, validate, writingLinks } from '../scripts/publish-due.mjs';

const post = (slug, date, body = '') =>
  `---\ntitle: "T"\npublishDate: "${date}"\nslug: ${slug}\n---\n${body}`;

const reader = (drafts, live = []) => ({
  draft: (slug) => drafts[slug],
  liveExists: (slug) => live.includes(slug),
});

const entry = (slug, publishDate, status = 'scheduled') => ({ slug, publishDate, status, query: 'q' });

test('frontmatterField reads quoted and bare values', () => {
  const src = post('a-b', '2026-12-04');
  assert.equal(frontmatterField(src, 'publishDate'), '2026-12-04');
  assert.equal(frontmatterField(src, 'slug'), 'a-b');
});

test('writingLinks finds internal links only', () => {
  assert.deepEqual(writingLinks('[x](/writing/a-b) [y](https://e.com/writing/c)'), ['a-b']);
});

test('dueSlugs takes scheduled entries on or before the date', () => {
  const queue = [entry('a', '2026-12-03'), entry('b', '2026-12-04'), entry('c', '2026-12-01', 'published')];
  assert.deepEqual(dueSlugs(queue, '2026-12-03'), ['a']);
  assert.deepEqual(dueSlugs(queue, '2026-12-04'), ['a', 'b']);
});

test('markPublished returns a new queue and leaves the input alone', () => {
  const queue = [entry('a', '2026-12-03')];
  const next = markPublished(queue, ['a']);
  assert.equal(next[0].status, 'published');
  assert.equal(queue[0].status, 'scheduled');
});

test('validate accepts a consistent queue', () => {
  const queue = [entry('a', '2026-12-03'), entry('b', '2026-12-04')];
  const drafts = { a: post('a', '2026-12-03', '[p](/writing/live-one)'), b: post('b', '2026-12-04', '[a](/writing/a)') };
  assert.deepEqual(validate(queue, reader(drafts, ['live-one'])), []);
});

test('validate rejects a link to a post that goes live later', () => {
  const queue = [entry('a', '2026-12-03'), entry('b', '2026-12-04')];
  const drafts = { a: post('a', '2026-12-03', '[b](/writing/b)'), b: post('b', '2026-12-04') };
  assert.match(validate(queue, reader(drafts)).join('\n'), /links \/writing\/b/);
});

test('validate rejects a link to a post that does not exist', () => {
  const queue = [entry('a', '2026-12-03')];
  assert.match(validate(queue, reader({ a: post('a', '2026-12-03', '[x](/writing/nope)') })).join(), /nope/);
});

test('validate rejects date or slug drift, missing files and duplicates', () => {
  const queue = [entry('a', '2026-12-03'), entry('a', '2026-12-03'), entry('gone', '2026-12-05'), entry('d', '2026-12-06')];
  const errors = validate(queue, reader({ a: post('a', '2026-12-09'), d: post('other', '2026-12-06') })).join('\n');
  assert.match(errors, /duplicate slug/);
  assert.match(errors, /publishDate differs/);
  assert.match(errors, /no file scheduled\/gone.mdx/);
  assert.match(errors, /slug differs/);
});

test('validate rejects a draft whose slug is already live', () => {
  const queue = [entry('a', '2026-12-03')];
  assert.match(validate(queue, reader({ a: post('a', '2026-12-03') }, ['a'])).join(), /already exists/);
});

test('addDays crosses month and year ends', () => {
  assert.equal(addDays('2026-12-28', 7), '2027-01-04');
});

test('runsDry is true only when nothing is scheduled a week or more out', () => {
  const queue = [entry('a', '2026-12-10'), entry('b', '2026-12-20', 'published')];
  assert.equal(runsDry(queue, '2026-12-04'), true);
  assert.equal(runsDry([...queue, entry('c', '2026-12-11')], '2026-12-04'), false);
});
