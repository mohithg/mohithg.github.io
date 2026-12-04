/**
 * Publish scheduled posts whose date has come.
 *
 * Drafts live outside src/pages, so Astro never routes them: in the private
 * site-drafts repo's scheduled/ (checked out next to the site by the publish
 * workflow), or in ./scheduled by default. They are listed in queue.json in
 * that folder. On or after its publishDate a post is copied into
 * src/pages/writing/, its draft is removed and its queue entry flips to
 * "published".
 *
 *   node scripts/publish-due.mjs [--date YYYY-MM-DD] [--check] [--drafts DIR] [--live DIR]
 *
 * --drafts defaults to $DRAFTS_DIR, then "scheduled"; --live defaults to
 * $LIVE_DIR, then "src/pages/writing". --check validates the queue and changes
 * nothing. Dates are UTC. It also reports runs_dry=true when nothing is
 * scheduled a week or more out.
 *
 * Publishing is idempotent: a due post already live with identical content
 * (a run that pushed the site but not the drafts repo) is only marked
 * published and its draft removed. A due post already live with different
 * content (the live post was edited after such a run) is handled the same way,
 * with a warning: the live file is never overwritten, the draft stays in the
 * drafts repo's history, and the rest of the queue keeps publishing. A post
 * live before its date is still an error, so a slug collision is caught when
 * the draft is queued.
 */

import { appendFileSync, copyFileSync, existsSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DEFAULT_DRAFTS = 'scheduled';
const DEFAULT_LIVE = 'src/pages/writing';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const frontmatterField = (source, field) =>
  source.match(new RegExp(`^${field}:\\s*"?([^"\\n]+)"?\\s*$`, 'm'))?.[1];

export const writingLinks = (source) =>
  [...source.matchAll(/\]\(\/writing\/([a-z0-9-]+)\)/g)].map((m) => m[1]);

// read.draft(slug) and read.live(slug) return the file's content, or undefined when it is absent.
// date, when given, lets a due post that is already live pass: silently when the content is
// identical, through warn() when it differs.
export function validate(queue, read, { drafts = DEFAULT_DRAFTS, live = DEFAULT_LIVE, date, warn = () => {} } = {}) {
  const errors = [];
  const dateOf = new Map(queue.map((e) => [e.slug, e.publishDate]));
  const seen = new Set();
  for (const entry of queue) {
    const where = `queue entry ${entry.slug}`;
    if (seen.has(entry.slug)) errors.push(`${where}: duplicate slug`);
    seen.add(entry.slug);
    if (!DATE.test(entry.publishDate ?? '')) errors.push(`${where}: bad publishDate`);
    if (!entry.query) errors.push(`${where}: missing target query`);
    if (!['scheduled', 'published'].includes(entry.status)) errors.push(`${where}: bad status`);
    if (entry.status !== 'scheduled') continue;

    const source = read.draft(entry.slug);
    if (source === undefined) {
      errors.push(`${where}: no file ${drafts}/${entry.slug}.mdx`);
      continue;
    }
    const liveSource = read.live(entry.slug);
    if (liveSource !== undefined) {
      const due = Boolean(date) && entry.publishDate <= date;
      if (!due) errors.push(`${where}: already exists in ${live} before its date`);
      else if (liveSource !== source)
        warn(`${where}: already live in ${live} with different content; keeping the live file and marking it published`);
    }
    if (frontmatterField(source, 'publishDate') !== entry.publishDate)
      errors.push(`${where}: front matter publishDate differs from the queue`);
    if (frontmatterField(source, 'slug') !== entry.slug)
      errors.push(`${where}: front matter slug differs from the queue`);
    for (const target of writingLinks(source)) {
      const targetDate = dateOf.get(target);
      const ok = targetDate ? targetDate <= entry.publishDate : read.live(target) !== undefined;
      if (!ok) errors.push(`${where}: links /writing/${target}, which is not live by ${entry.publishDate}`);
    }
  }
  return errors;
}

export const dueSlugs = (queue, date) =>
  queue.filter((e) => e.status === 'scheduled' && e.publishDate <= date).map((e) => e.slug);

export const addDays = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

export const runsDry = (queue, date, days = 7) =>
  !queue.some((e) => e.status === 'scheduled' && e.publishDate >= addDays(date, days));

export const markPublished = (queue, slugs) =>
  queue.map((e) => (slugs.includes(e.slug) ? { ...e, status: 'published' } : e));

const readIfExists = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);

export const fsReader = (drafts, live) => ({
  draft: (slug) => readIfExists(join(drafts, `${slug}.mdx`)),
  live: (slug) => readIfExists(join(live, `${slug}.mdx`)),
});

// A flag given with no value (last argument, or followed by another flag) is an error, never a silent default.
export const flag = (argv, name) => {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
};

const isDir = (path) => existsSync(path) && statSync(path).isDirectory();

function main(argv, env) {
  const date = flag(argv, '--date') ?? new Date().toISOString().slice(0, 10);
  if (!DATE.test(date)) throw new Error(`--date must be YYYY-MM-DD, got ${date}`);
  const drafts = flag(argv, '--drafts') || env.DRAFTS_DIR || DEFAULT_DRAFTS;
  const live = flag(argv, '--live') || env.LIVE_DIR || DEFAULT_LIVE;
  const queueFile = join(drafts, 'queue.json');
  if (!isDir(drafts) || !existsSync(queueFile))
    throw new Error(`no drafts queue at ${queueFile}: drafts live in the private site-drafts repo, so pass --drafts <clone>/scheduled or set DRAFTS_DIR`);
  if (!isDir(live)) throw new Error(`no live posts folder at ${live}: pass --live or set LIVE_DIR`);

  const queue = JSON.parse(readFileSync(queueFile, 'utf8'));
  const read = fsReader(drafts, live);
  const warnings = [];
  const errors = validate(queue, read, { drafts, live, date, warn: (w) => warnings.push(w) });
  for (const w of warnings) process.stderr.write(`${env.GITHUB_ACTIONS ? '::warning::' : 'warning: '}${w}\n`);
  if (errors.length) {
    process.stderr.write(`${errors.join('\n')}\n`);
    process.exit(1);
  }
  const due = dueSlugs(queue, date);
  const alreadyLive = due.filter((slug) => read.live(slug) !== undefined);
  if (!argv.includes('--check')) {
    for (const slug of due) {
      const draftFile = join(drafts, `${slug}.mdx`);
      if (!alreadyLive.includes(slug)) copyFileSync(draftFile, join(live, `${slug}.mdx`));
      unlinkSync(draftFile);
    }
    if (due.length) writeFileSync(queueFile, `${JSON.stringify(markPublished(queue, due), null, 2)}\n`);
  }
  const next = queue.filter((e) => e.status === 'scheduled' && !due.includes(e.slug)).length;
  const dry = runsDry(queue, date);
  const already = alreadyLive.length ? `, ${alreadyLive.length} already live` : '';
  process.stdout.write(`${date}: ${due.length} due (${due.join(', ') || 'none'}${already}), ${next} still scheduled${dry ? ', runs dry within 7 days' : ''}\n`);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `published=${due.length}\nruns_dry=${dry}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    main(process.argv.slice(2), process.env);
  } catch (err) {
    process.stderr.write(`publish-due: ${err.message}\n`);
    process.exit(1);
  }
}
