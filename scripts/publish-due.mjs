/**
 * Publish scheduled posts whose date has come.
 *
 * Drafts live in scheduled/ (outside src/pages, so Astro never routes them)
 * and are listed in scheduled/queue.json. On or after its publishDate a post
 * moves into src/pages/writing/ and its queue entry flips to "published".
 *
 *   node scripts/publish-due.mjs [--date YYYY-MM-DD] [--check]
 *
 * --check validates the queue and changes nothing. Dates are UTC.
 */

import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const QUEUE = 'scheduled/queue.json';
const DRAFTS = 'scheduled';
const LIVE = 'src/pages/writing';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const frontmatterField = (source, field) =>
  source.match(new RegExp(`^${field}:\\s*"?([^"\\n]+)"?\\s*$`, 'm'))?.[1];

export const writingLinks = (source) =>
  [...source.matchAll(/\]\(\/writing\/([a-z0-9-]+)\)/g)].map((m) => m[1]);

export function validate(queue, read) {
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
      errors.push(`${where}: no file ${DRAFTS}/${entry.slug}.mdx`);
      continue;
    }
    if (read.liveExists(entry.slug)) errors.push(`${where}: already exists in ${LIVE}`);
    if (frontmatterField(source, 'publishDate') !== entry.publishDate)
      errors.push(`${where}: front matter publishDate differs from the queue`);
    if (frontmatterField(source, 'slug') !== entry.slug)
      errors.push(`${where}: front matter slug differs from the queue`);
    for (const target of writingLinks(source)) {
      const targetDate = dateOf.get(target);
      const ok = targetDate ? targetDate <= entry.publishDate : read.liveExists(target);
      if (!ok) errors.push(`${where}: links /writing/${target}, which is not live by ${entry.publishDate}`);
    }
  }
  return errors;
}

export const dueSlugs = (queue, date) =>
  queue.filter((e) => e.status === 'scheduled' && e.publishDate <= date).map((e) => e.slug);

export const markPublished = (queue, slugs) =>
  queue.map((e) => (slugs.includes(e.slug) ? { ...e, status: 'published' } : e));

const fsReader = {
  draft: (slug) => {
    const path = join(DRAFTS, `${slug}.mdx`);
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  },
  liveExists: (slug) => existsSync(join(LIVE, `${slug}.mdx`)),
};

function main(argv) {
  const dateArg = argv.indexOf('--date');
  const date = dateArg >= 0 ? argv[dateArg + 1] : new Date().toISOString().slice(0, 10);
  if (!DATE.test(date ?? '')) throw new Error(`--date must be YYYY-MM-DD, got ${date}`);

  const queue = JSON.parse(readFileSync(QUEUE, 'utf8'));
  const errors = validate(queue, fsReader);
  if (errors.length) {
    process.stderr.write(`${errors.join('\n')}\n`);
    process.exit(1);
  }
  const due = dueSlugs(queue, date);
  if (!argv.includes('--check')) {
    for (const slug of due) renameSync(join(DRAFTS, `${slug}.mdx`), join(LIVE, `${slug}.mdx`));
    if (due.length) writeFileSync(QUEUE, `${JSON.stringify(markPublished(queue, due), null, 2)}\n`);
  }
  const next = queue.filter((e) => e.status === 'scheduled' && !due.includes(e.slug)).length;
  process.stdout.write(`${date}: ${due.length} due (${due.join(', ') || 'none'}), ${next} still scheduled\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `published=${due.length}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2));
