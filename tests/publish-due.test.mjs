import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDays, dueSlugs, flag, runsDry, frontmatterField, markPublished, validate, writingLinks } from '../scripts/publish-due.mjs';

const SCRIPT = fileURLToPath(new URL('../scripts/publish-due.mjs', import.meta.url));

const post = (slug, date, body = '') =>
  `---\ntitle: "T"\npublishDate: "${date}"\nslug: ${slug}\n---\n${body}`;

// live is a list of slugs that exist, or a map of slug to content.
const reader = (drafts, live = []) => {
  const liveMap = Array.isArray(live) ? Object.fromEntries(live.map((slug) => [slug, `live ${slug}`])) : live;
  return { draft: (slug) => drafts[slug], live: (slug) => liveMap[slug] };
};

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

test('validate names the configured drafts folder in errors', () => {
  const queue = [entry('gone', '2026-12-05')];
  assert.match(validate(queue, reader({}), { drafts: 'drafts/scheduled' }).join(), /no file drafts\/scheduled\/gone.mdx/);
});

test('validate lets a due post that is already live with identical content pass', () => {
  const src = post('a', '2026-12-03');
  const queue = [entry('a', '2026-12-03')];
  const warnings = [];
  const warn = (w) => warnings.push(w);
  assert.deepEqual(validate(queue, reader({ a: src }, { a: src }), { date: '2026-12-03', warn }), []);
  assert.deepEqual(warnings, []);
  assert.match(validate(queue, reader({ a: src }, { a: src }), { date: '2026-12-02' }).join(), /already exists .* before its date/);
  assert.match(validate(queue, reader({ a: src }, { a: `${src}x` }), { date: '2026-12-02' }).join(), /already exists .* before its date/);
  assert.match(validate(queue, reader({ a: src }, { a: src })).join(), /already exists/);
});

test('validate only warns about a due post that is live with different content', () => {
  const src = post('a', '2026-12-03');
  const queue = [entry('a', '2026-12-03')];
  const warnings = [];
  assert.deepEqual(validate(queue, reader({ a: src }, { a: `${src}edited` }), { date: '2026-12-03', warn: (w) => warnings.push(w) }), []);
  assert.match(warnings.join(), /already live .* with different content; keeping the live file/);
});

test('flag refuses a flag with no value', () => {
  assert.equal(flag(['--date', '2026-12-03'], '--date'), '2026-12-03');
  assert.equal(flag([], '--date'), undefined);
  assert.throws(() => flag(['--date'], '--date'), /--date needs a value/);
  assert.throws(() => flag(['--date', '--check'], '--date'), /--date needs a value/);
});

// End-to-end runs of the CLI against a throwaway site and drafts folder.
function sandbox() {
  const root = mkdtempSync(join(tmpdir(), 'publish-due-'));
  const drafts = join(root, 'drafts', 'scheduled');
  const live = join(root, 'site', 'src', 'pages', 'writing');
  mkdirSync(drafts, { recursive: true });
  mkdirSync(live, { recursive: true });
  writeFileSync(join(live, 'old-post.mdx'), post('old-post', '2026-11-01'));
  writeFileSync(join(drafts, 'a.mdx'), post('a', '2026-12-03', '[o](/writing/old-post)'));
  writeFileSync(join(drafts, 'b.mdx'), post('b', '2026-12-20', '[a](/writing/a)'));
  const queue = [entry('a', '2026-12-03'), entry('b', '2026-12-20')];
  writeFileSync(join(drafts, 'queue.json'), `${JSON.stringify(queue, null, 2)}\n`);
  const run = (args, env = {}) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { cwd: join(root, 'site'), encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  const statuses = () => JSON.parse(readFileSync(join(drafts, 'queue.json'), 'utf8')).map((e) => e.status);
  return { root, drafts, live, run, statuses, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('CLI publishes from a --drafts folder into src/pages/writing', () => {
  const box = sandbox();
  try {
    const check = box.run(['--check', '--drafts', box.drafts, '--date', '2026-12-03']);
    assert.equal(check.status, 0, check.stderr);
    assert.equal(box.statuses().join(), 'scheduled,scheduled');

    const out = box.run(['--drafts', box.drafts, '--date', '2026-12-03']);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /1 due \(a\), 1 still scheduled/);
    assert.equal(existsSync(join(box.drafts, 'a.mdx')), false);
    assert.equal(readFileSync(join(box.live, 'a.mdx'), 'utf8'), post('a', '2026-12-03', '[o](/writing/old-post)'));
    assert.equal(box.statuses().join(), 'published,scheduled');
  } finally {
    box.done();
  }
});

test('CLI reads DRAFTS_DIR when no --drafts flag is given', () => {
  const box = sandbox();
  try {
    const out = box.run(['--date', '2026-12-03'], { DRAFTS_DIR: box.drafts });
    assert.equal(out.status, 0, out.stderr);
    assert.equal(existsSync(join(box.live, 'a.mdx')), true);
  } finally {
    box.done();
  }
});

test('CLI is idempotent when the site got the post but the drafts repo did not', () => {
  const box = sandbox();
  try {
    // State after a run that pushed the site commit, then failed to push the drafts commit.
    writeFileSync(join(box.live, 'a.mdx'), readFileSync(join(box.drafts, 'a.mdx')));
    const out = box.run(['--drafts', box.drafts, '--date', '2026-12-04']);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /1 due \(a, 1 already live\)/);
    assert.equal(existsSync(join(box.drafts, 'a.mdx')), false);
    assert.equal(box.statuses().join(), 'published,scheduled');

    const again = box.run(['--drafts', box.drafts, '--date', '2026-12-04']);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /0 due \(none\)/);
  } finally {
    box.done();
  }
});

test('CLI keeps a due post that was edited after going live, warns and marks it published', () => {
  const box = sandbox();
  try {
    // A run pushed the site but not the drafts repo, then the live post was edited on master.
    writeFileSync(join(box.live, 'a.mdx'), 'edited by hand');
    const out = box.run(['--drafts', box.drafts, '--date', '2026-12-04'], { GITHUB_ACTIONS: 'true' });
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stderr, /::warning::queue entry a: already live .* with different content/);
    assert.match(out.stdout, /1 due \(a, 1 already live\)/);
    assert.equal(readFileSync(join(box.live, 'a.mdx'), 'utf8'), 'edited by hand');
    assert.equal(existsSync(join(box.drafts, 'a.mdx')), false);
    assert.equal(box.statuses().join(), 'published,scheduled');
  } finally {
    box.done();
  }
});

test('CLI refuses a post that is live before its date, whatever its content', () => {
  const box = sandbox();
  try {
    writeFileSync(join(box.live, 'b.mdx'), 'a different post with the same slug');
    const out = box.run(['--check', '--drafts', box.drafts, '--date', '2026-12-04']);
    assert.equal(out.status, 1);
    assert.match(out.stderr, /queue entry b: already exists .* before its date/);
  } finally {
    box.done();
  }
});

test('CLI refuses --date with no value instead of using today', () => {
  const box = sandbox();
  try {
    for (const args of [['--drafts', box.drafts, '--date'], ['--date', '--check', '--drafts', box.drafts]]) {
      const out = box.run(args);
      assert.equal(out.status, 1, args.join(' '));
      assert.match(out.stderr, /--date needs a value/);
    }
    assert.equal(box.statuses().join(), 'scheduled,scheduled');
  } finally {
    box.done();
  }
});

test('CLI names the private drafts repo when the drafts folder is missing', () => {
  const box = sandbox();
  try {
    // The default, ./scheduled, no longer exists in the public site repo.
    const out = box.run(['--check', '--date', '2026-12-03']);
    assert.equal(out.status, 1);
    assert.match(out.stderr, /no drafts queue at scheduled\/queue.json: drafts live in the private site-drafts repo/);
    assert.doesNotMatch(out.stderr, /at Object|ENOENT/);
  } finally {
    box.done();
  }
});

test('CLI --live points the link check and the copy at another site checkout', () => {
  const box = sandbox();
  try {
    const out = box.run(['--check', '--drafts', box.drafts, '--live', box.live, '--date', '2026-12-03'], {});
    assert.equal(out.status, 0, out.stderr);
    // From a folder whose src/pages/writing lacks old-post, the link check fails without --live.
    const other = join(box.root, 'other');
    mkdirSync(join(other, 'src', 'pages', 'writing'), { recursive: true });
    const bare = spawnSync(process.execPath, [SCRIPT, '--check', '--drafts', box.drafts, '--date', '2026-12-03'], { cwd: other, encoding: 'utf8' });
    assert.equal(bare.status, 1);
    assert.match(bare.stderr, /links \/writing\/old-post/);
    const missing = spawnSync(process.execPath, [SCRIPT, '--check', '--drafts', box.drafts, '--date', '2026-12-03'], { cwd: box.root, encoding: 'utf8' });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /no live posts folder at src\/pages\/writing/);
  } finally {
    box.done();
  }
});
