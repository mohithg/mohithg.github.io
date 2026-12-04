/**
 * The site, adapted into the virtual filesystem.
 *
 * This module is the single-source-of-truth boundary. Every sentence below is
 * pulled out of src/lib/* or out of MDX frontmatter, so the terminal cannot
 * drift away from the pages it mirrors. The only hand-written strings live in
 * TERMINAL_COPY and README_PROOF at the top of the file, because a shell needs
 * a few lines a web page has no place for.
 *
 * Bundle discipline: the globs import `frontmatter` only. Pulling whole MDX
 * modules would drag 88 compiled essay bodies (roughly 700KB) into the client
 * for the sake of a title and a date.
 */

import { buildFs } from './fs';
import type { Block, FsNode } from './types';
import { SITE } from '../lib/site';
import { CAREER, FLAGSHIPS, type CareerNode } from '../lib/career';
import { BUILD_SURFACES } from '../lib/build';
import { PRESS } from '../lib/press';
import { PILLARS, type Pillar } from '../lib/writing';
import { SUGGESTED_QUESTIONS } from '../lib/qna';
import { LEVELS } from '../lib/ai-native/model';
// Measured at build time by scripts/build-reading-times.mjs. Counting words in
// the browser would mean importing 88 essay bodies to print one number each.
import READING_TIMES from '../lib/reading-times.json';

/** Bump when the tree shape changes. Consumers cache snapshots against it. */
export const CONTENT_VERSION = 'content.v1';

/* ------------------------------------------------------------------ *
 * The only copy in this file that is not derived
 * ------------------------------------------------------------------ */

const TERMINAL_COPY = {
  /** README is what boot leaves on screen, so it earns one line of orientation. */
  readmeHint: 'Everything here is a file. Type help for the commands, ls to look around.',
  /** Listing summaries. FsNode.summary has no equivalent field on the website. */
  summary: {
    stack: 'The surfaces I ship on, and what I shipped on each.',
    resume: 'The one-screen version, for people who are skimming.',
    work: 'Case studies, newest first.',
    writing: 'Essays, filed by pillar.',
    hidden: 'Nothing to see here.',
    easter: 'You went looking.',
    aiNative: 'Six levels, from autocomplete to a company run by agents.',
  },
  /** /ai-native.md. The level names and lines come from the level model. */
  aiNative: {
    intro: 'Each level is a different way of working, and between each pair is a wall of real engineering work. A better model does not move you up; doing that work does.',
    cta: 'Where is your team? Take the 3-minute check.',
  },
  /** /.hidden/easter.md. Reachable only by someone who typed `ls -a`. */
  easter: {
    opening: 'You typed ls -a. Most people do not.',
    questions: 'These are the questions people actually ask me. The chat widget on the site answers them in my own words.',
    signoff: 'If you got this far you should probably just email me.',
  },
} as const;

/**
 * Curation, not copy: which metric from each flagship case study leads the
 * README. The strings still come from the MDX frontmatter, this only picks.
 */
const README_PROOF: readonly { slug: string; metric: number }[] = [
  { slug: 'portfoliopilot', metric: 1 },
  { slug: 'intuition-ai', metric: 0 },
  { slug: 'rippling', metric: 1 },
];

/* ------------------------------------------------------------------ *
 * Frontmatter sources
 * ------------------------------------------------------------------ */

type Metric = { value: string; label: string };

type WorkFrontmatter = {
  title: string;
  tagline: string;
  role: string;
  start: string;
  end: string;
  description: string;
  metrics?: readonly Metric[];
};

type PostFrontmatter = {
  title: string;
  description: string;
  publishDate: string;
  pillar: Pillar['id'];
  slug: string;
};

// Root-absolute patterns, so they resolve from the project root rather than
// from src/terminal/. `import` narrows the glob to the frontmatter export.
const WORK_FM = import.meta.glob<WorkFrontmatter>('/src/pages/work/*.mdx', {
  eager: true,
  import: 'frontmatter',
});

const POST_FM = import.meta.glob<PostFrontmatter>('/src/pages/writing/*.mdx', {
  eager: true,
  import: 'frontmatter',
});

type WorkEntry = { slug: string; fm: WorkFrontmatter };
type PostEntry = { slug: string; fm: PostFrontmatter };

function slugOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.mdx$/, '');
}

// Sorted here rather than at use, so the tree is byte-identical run to run
// regardless of the order the bundler hands the glob back in.
const WORK_ENTRIES: readonly WorkEntry[] = Object.entries(WORK_FM)
  .map(([path, fm]) => ({ slug: slugOf(path), fm }))
  .filter((e) => Boolean(e.fm?.title))
  .sort((a, b) => (a.fm.start === b.fm.start ? a.slug.localeCompare(b.slug) : a.fm.start < b.fm.start ? 1 : -1));

const POST_ENTRIES: readonly PostEntry[] = Object.entries(POST_FM)
  .map(([path, fm]) => ({ slug: slugOf(path), fm }))
  .filter((e) => Boolean(e.fm?.title))
  .sort((a, b) =>
    a.fm.publishDate === b.fm.publishDate
      ? a.slug.localeCompare(b.slug)
      : a.fm.publishDate < b.fm.publishDate
        ? 1
        : -1,
  );

/* ------------------------------------------------------------------ *
 * Formatting
 * ------------------------------------------------------------------ */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2021-06" becomes "Jun 2021". "present" passes straight through. */
function fmtMonth(value: string): string {
  if (value === 'present') return 'present';
  const [year, month] = value.split('-');
  const name = MONTHS[Number(month) - 1];
  return name && year ? `${name} ${year}` : value;
}

function fmtRange(start: string, end: string): string {
  return `${fmtMonth(start)} to ${fmtMonth(end)}`;
}

/**
 * "2026-05-09" becomes "May 9, 2026". Parsed by hand rather than through Date,
 * because Date would make the rendered frame depend on the host timezone and
 * these frames get snapshot-tested.
 */
function fmtDate(value: string): string {
  const [year, month, day] = value.split('-');
  const name = MONTHS[Number(month) - 1];
  return name && year && day ? `${name} ${Number(day)}, ${year}` : value;
}

/* ------------------------------------------------------------------ *
 * Documents
 * ------------------------------------------------------------------ */

const currentRole = (): CareerNode => CAREER.find((c) => c.end === 'present') ?? CAREER[0]!;

const careerNewestFirst = (): CareerNode[] =>
  [...CAREER].sort((a, b) => (a.start === b.start ? a.id.localeCompare(b.id) : a.start < b.start ? 1 : -1));

function readme(): Block[] {
  const now = currentRole();
  const blocks: Block[] = [
    { t: 'h', level: 1, text: SITE.name },
    { t: 'p', text: SITE.tagline },
    { t: 'blank' },
    { t: 'kv', k: 'Now', v: `${now.role} at ${now.company}` },
    { t: 'kv', k: 'Since', v: fmtMonth(now.start) },
    { t: 'kv', k: 'Based', v: SITE.location },
    { t: 'blank' },
    { t: 'rule' },
    { t: 'blank' },
  ];

  for (const pick of README_PROOF) {
    const entry = WORK_ENTRIES.find((e) => e.slug === pick.slug);
    const metrics = entry?.fm.metrics ?? [];
    // Falling back to the first metric means renaming a slug's metrics reorders
    // the README rather than silently emptying it.
    const metric = metrics[pick.metric] ?? metrics[0];
    if (metric) blocks.push({ t: 'metric', value: metric.value, label: metric.label });
  }

  blocks.push(
    { t: 'blank' },
    { t: 'rule' },
    { t: 'blank' },
    { t: 'link', label: SITE.domain, href: SITE.url },
    { t: 'link', label: 'GitHub', href: SITE.github },
    { t: 'link', label: 'LinkedIn', href: SITE.linkedin },
    { t: 'link', label: SITE.email, href: `mailto:${SITE.email}` },
    { t: 'blank' },
    { t: 'p', text: TERMINAL_COPY.readmeHint },
  );

  return blocks;
}

function about(): Block[] {
  const blocks: Block[] = [
    { t: 'h', level: 1, text: 'About' },
    { t: 'p', text: SITE.description },
    { t: 'blank' },
    { t: 'quote', text: SITE.longTagline },
    { t: 'blank' },
    { t: 'h', level: 2, text: 'The arc' },
  ];

  // Oldest first here: the arc only reads as an arc in the direction it happened.
  // A colon splits the dates off because one company name already contains the
  // interpunct, and "a · b · c · d" reads as four fields instead of three.
  for (const node of careerNewestFirst().reverse()) {
    blocks.push({ t: 'li', text: `${fmtRange(node.start, node.end)}: ${node.company}, ${node.role}` });
  }

  blocks.push(
    { t: 'blank' },
    { t: 'kv', k: 'Based', v: SITE.location },
    { t: 'blank' },
    { t: 'link', label: 'The long version', href: '/about' },
  );
  return blocks;
}

function stack(): Block[] {
  const blocks: Block[] = [{ t: 'h', level: 1, text: 'What I build' }];

  for (const surface of BUILD_SURFACES) {
    blocks.push({ t: 'blank' }, { t: 'h', level: 2, text: surface.title }, { t: 'p', text: surface.blurb }, { t: 'blank' });
    for (const example of surface.examples) blocks.push({ t: 'li', text: example });
  }

  blocks.push({ t: 'blank' }, { t: 'rule' }, { t: 'blank' }, { t: 'link', label: 'See it on the site', href: '/' });
  return blocks;
}

/** Product name where a company has one, since that is what people recognise. */
function shortName(company: string): string {
  const parts = company.split(' \u00b7 ');
  return (parts.length > 1 ? parts[parts.length - 1] : parts[0]).trim();
}

function career(asOf: string): Block[] {
  const nodes = careerNewestFirst();

  // The chart first, because the shape of eleven years across seven companies
  // is the thing a list cannot show: what overlapped what, and how long the
  // current chapter has run.
  const blocks: Block[] = [
    { t: 'h', level: 1, text: 'Career' },
    { t: 'blank' },
    {
      t: 'timeline',
      spans: nodes.map((c) => ({
        label: shortName(c.company),
        start: c.start,
        end: c.end === 'present' ? asOf : c.end,
        tone: c.end === 'present' ? ('current' as const) : c.flagship ? ('flagship' as const) : ('past' as const),
      })),
    },
    { t: 'blank' },
    { t: 'rule' },
  ];

  nodes.forEach((node, i) => {
    if (i > 0) blocks.push({ t: 'blank' }, { t: 'rule' });
    if (i === 0) blocks.push({ t: 'blank' });
    blocks.push(
      { t: 'blank' },
      { t: 'h', level: 2, text: node.company },
      { t: 'kv', k: 'Role', v: node.role },
      { t: 'kv', k: 'Dates', v: fmtRange(node.start, node.end) },
    );
    if (node.location) blocks.push({ t: 'kv', k: 'Location', v: node.location });
    // Copied, not aliased: buildContent() promises a tree nobody else shares,
    // and node.tags is the live array the rest of the site renders from.
    blocks.push({ t: 'blank' }, { t: 'p', text: node.summary }, { t: 'blank' }, { t: 'tags', items: [...node.tags] });
    if (node.caseStudy) blocks.push({ t: 'link', label: 'Case study', href: node.caseStudy });
    if (node.href) blocks.push({ t: 'link', label: node.company, href: node.href });
  });

  blocks.push({ t: 'blank' }, { t: 'rule' }, { t: 'blank' }, { t: 'link', label: 'The DAG version', href: '/#career' });
  return blocks;
}

function press(): Block[] {
  const blocks: Block[] = [{ t: 'h', level: 1, text: 'Press' }];

  PRESS.forEach((moment, i) => {
    if (i > 0) blocks.push({ t: 'blank' }, { t: 'rule' });
    blocks.push(
      { t: 'blank' },
      { t: 'h', level: 2, text: `${moment.year} · ${moment.title}` },
      { t: 'p', text: moment.description },
    );
    if (moment.source) blocks.push({ t: 'kv', k: 'Source', v: moment.source });
    if (moment.href) blocks.push({ t: 'link', label: moment.source ?? moment.title, href: moment.href });
  });

  return blocks;
}

function contact(): Block[] {
  return [
    { t: 'h', level: 1, text: 'Contact' },
    { t: 'blank' },
    { t: 'link', label: SITE.email, href: `mailto:${SITE.email}` },
    { t: 'link', label: 'GitHub', href: SITE.github },
    { t: 'link', label: 'LinkedIn', href: SITE.linkedin },
    { t: 'link', label: SITE.twitterHandle, href: SITE.twitter },
    { t: 'link', label: 'CodePen', href: SITE.codepen },
    // The blog reference reappears the moment SITE.blogEnabled flips back on.
    ...(SITE.blogEnabled ? [{ t: 'link', label: 'Blog', href: SITE.blog } as Block] : []),
    { t: 'blank' },
    { t: 'kv', k: 'Location', v: SITE.location },
    { t: 'kv', k: 'Timezone', v: SITE.timezone },
    { t: 'blank' },
    { t: 'link', label: 'Contact form', href: '/#contact' },
  ];
}

function resume(): Block[] {
  const nodes = careerNewestFirst();
  const blocks: Block[] = [
    { t: 'h', level: 1, text: SITE.name },
    { t: 'p', text: SITE.tagline },
    { t: 'kv', k: 'Email', v: SITE.email },
    { t: 'kv', k: 'Based', v: SITE.location },
    { t: 'blank' },
    { t: 'h', level: 2, text: 'Experience' },
  ];

  for (const node of nodes) {
    blocks.push({ t: 'li', text: `${fmtRange(node.start, node.end)}: ${node.role}, ${node.company}` });
  }

  blocks.push({ t: 'blank' }, { t: 'h', level: 2, text: 'Selected work' });
  for (const node of FLAGSHIPS) {
    if (node.caseStudy) blocks.push({ t: 'link', label: node.company, href: node.caseStudy });
  }

  // Every tag that appears anywhere in the career, first appearance wins the slot.
  const tags: string[] = [];
  for (const node of nodes) for (const tag of node.tags) if (!tags.includes(tag)) tags.push(tag);

  blocks.push(
    { t: 'blank' },
    { t: 'h', level: 2, text: 'Stack' },
    { t: 'tags', items: tags },
    { t: 'blank' },
    { t: 'rule' },
    { t: 'blank' },
    { t: 'link', label: SITE.domain, href: SITE.url },
  );
  return blocks;
}

function aiNative(): Block[] {
  const blocks: Block[] = [
    { t: 'h', level: 1, text: 'AI-native engineering' },
    { t: 'p', text: SITE.longTagline },
    { t: 'blank' },
    { t: 'p', text: TERMINAL_COPY.aiNative.intro },
    { t: 'blank' },
    { t: 'h', level: 2, text: 'The six levels' },
  ];
  for (const level of LEVELS) blocks.push({ t: 'li', text: `L${level.id} ${level.name}: ${level.line}` });
  blocks.push(
    { t: 'blank' },
    { t: 'rule' },
    { t: 'blank' },
    { t: 'p', text: TERMINAL_COPY.aiNative.cta },
    { t: 'link', label: `${SITE.domain}/ai-native/check`, href: `${SITE.url}/ai-native/check` },
    { t: 'link', label: 'The levels, in full', href: `${SITE.url}/ai-native` },
  );
  return blocks;
}

function easter(): Block[] {
  const blocks: Block[] = [
    { t: 'h', level: 1, text: 'easter.md' },
    { t: 'p', text: TERMINAL_COPY.easter.opening },
    { t: 'blank' },
    { t: 'p', text: TERMINAL_COPY.easter.questions },
    { t: 'blank' },
  ];
  for (const question of SUGGESTED_QUESTIONS) blocks.push({ t: 'li', text: question });
  blocks.push(
    { t: 'blank' },
    { t: 'quote', text: TERMINAL_COPY.easter.signoff },
    { t: 'link', label: SITE.email, href: `mailto:${SITE.email}` },
  );
  return blocks;
}

/* ------------------------------------------------------------------ *
 * Generated directories
 * ------------------------------------------------------------------ */

function workFile(entry: WorkEntry, order: number): FsNode {
  const { slug, fm } = entry;
  const href = `/work/${slug}`;
  const blocks: Block[] = [
    { t: 'h', level: 1, text: fm.title },
    { t: 'p', text: fm.tagline },
    { t: 'blank' },
    { t: 'kv', k: 'Role', v: fm.role },
    { t: 'kv', k: 'Dates', v: fmtRange(fm.start, fm.end) },
    { t: 'blank' },
    { t: 'rule' },
    { t: 'blank' },
  ];

  for (const metric of fm.metrics ?? []) {
    blocks.push({ t: 'metric', value: metric.value, label: metric.label });
  }

  blocks.push({ t: 'blank' }, { t: 'link', label: 'Read the case study', href });

  return {
    name: `${slug}.md`,
    kind: 'file',
    path: '',
    title: fm.title,
    summary: fm.tagline,
    body: blocks,
    href,
    order,
  };
}

function workDir(): FsNode {
  return {
    name: 'work',
    kind: 'dir',
    path: '',
    title: 'Case studies',
    summary: `${WORK_ENTRIES.length} of them. ${TERMINAL_COPY.summary.work}`,
    href: '/#work',
    order: 8,
    children: WORK_ENTRIES.map(workFile),
  };
}

function postFile(entry: PostEntry, order: number): FsNode {
  const { slug, fm } = entry;
  const href = `/writing/${slug}`;
  return {
    name: `${slug}.md`,
    kind: 'file',
    path: '',
    title: fm.title,
    summary: fm.description,
    href,
    order,
    // Frontmatter only. The essay itself lives at href, which is the point.
    body: [
      { t: 'h', level: 1, text: fm.title },
      { t: 'p', text: fm.description },
      { t: 'blank' },
      { t: 'kv', k: 'Published', v: fmtDate(fm.publishDate) },
      { t: 'kv', k: 'Length', v: readingTime(slug) },
      { t: 'blank' },
      { t: 'link', label: 'Read it', href },
    ],
  };
}

/** Measured minutes for a post, falling back to the corpus median. */
function readingTime(slug: string): string {
  const minutes = (READING_TIMES as Record<string, number>)[slug] ?? 6;
  return `${minutes} min read`;
}

function writingDir(): FsNode {
  const pillars = PILLARS.map((pillar, order) => ({ pillar, order }))
    .map(({ pillar, order }) => {
      const posts = POST_ENTRIES.filter((e) => e.fm.pillar === pillar.id);
      return { pillar, order, posts };
    })
    // A pillar with nothing filed under it is a dead directory, so it is dropped.
    .filter((p) => p.posts.length > 0)
    .map(
      ({ pillar, order, posts }): FsNode => ({
        name: pillar.id,
        // /writing renders a section per pillar id, so the anchor is real.
        href: `/writing#${pillar.id}`,
        kind: 'dir',
        path: '',
        title: pillar.title,
        summary: pillar.blurb,
        order,
        children: posts.map(postFile),
      }),
    );

  // Counts as a chart above the listing. Which subjects he keeps returning to
  // is the interesting thing, and a directory listing alone does not show it.
  const tones = ['accent', 'accent2', 'accent3'] as const;
  const counted = pillars
    .map((dir) => ({ label: dir.title ?? dir.name, value: dir.children?.length ?? 0 }))
    .sort((a, b) => b.value - a.value)
    .map((row, i) => ({ ...row, tone: tones[i % tones.length] }));

  return {
    name: 'writing',
    kind: 'dir',
    path: '',
    title: 'Writing',
    summary: `${POST_ENTRIES.length} essays. ${TERMINAL_COPY.summary.writing}`,
    href: '/writing',
    order: 9,
    body: counted.length > 0 ? [{ t: 'bars', rows: counted }] : undefined,
    children: pillars,
  };
}

/* ------------------------------------------------------------------ *
 * The tree
 * ------------------------------------------------------------------ */

/**
 * Build the whole filesystem. Returns a fresh tree every call, already run
 * through buildFs(), so callers can hold it or rebuild it without sharing
 * mutable nodes.
 */
export function buildContent(today?: string): FsNode {
  // 'YYYY-MM'. Passed in because nothing under src/terminal/ reads the clock.
  // Falling back to the newest date the career data knows about keeps a caller
  // that forgets from drawing a chart that stops in the past.
  const asOf =
    today ??
    CAREER.reduce((max, c) => (c.end !== 'present' && c.end > max ? c.end : max), CAREER[0].start);
  const now = currentRole();
  const years = careerNewestFirst().map((c) => c.start.slice(0, 4));

  const root: FsNode = {
    name: '',
    kind: 'dir',
    path: '/',
    title: SITE.name,
    children: [
      {
        name: 'README.md',
        kind: 'file',
        path: '',
        title: SITE.name,
        summary: SITE.tagline,
        body: readme(),
        href: '/',
        order: 0,
      },
      {
        name: 'about.md',
        kind: 'file',
        path: '',
        title: 'About',
        summary: SITE.longTagline,
        body: about(),
        href: '/about',
        order: 1,
      },
      {
        name: 'ai-native.md',
        kind: 'file',
        path: '',
        title: 'AI-native engineering',
        summary: TERMINAL_COPY.summary.aiNative,
        body: aiNative(),
        href: '/ai-native',
        order: 2,
      },
      {
        name: 'stack.md',
        kind: 'file',
        path: '',
        title: 'What I build',
        summary: TERMINAL_COPY.summary.stack,
        body: stack(),
        href: '/',
        order: 3,
      },
      {
        name: 'career.md',
        kind: 'file',
        path: '',
        title: 'Career',
        summary: `${CAREER.length} chapters, ${years[years.length - 1]} to now.`,
        body: career(asOf),
        href: '/#career',
        order: 4,
      },
      {
        name: 'press.md',
        kind: 'file',
        path: '',
        title: 'Press',
        summary: PRESS.map((p) => p.year).join(', '),
        body: press(),
        href: '/',
        order: 5,
      },
      {
        name: 'contact.md',
        kind: 'file',
        path: '',
        title: 'Contact',
        summary: `${SITE.email} · ${SITE.location}`,
        body: contact(),
        href: '/#contact',
        order: 6,
      },
      {
        name: 'resume.md',
        kind: 'file',
        path: '',
        title: `${now.role}, ${now.company}`,
        summary: TERMINAL_COPY.summary.resume,
        body: resume(),
        href: '/about',
        order: 7,
      },
      workDir(),
      writingDir(),
      {
        name: '.hidden',
        kind: 'dir',
        path: '',
        title: 'Hidden',
        summary: TERMINAL_COPY.summary.hidden,
        order: 10,
        children: [
          {
            name: 'easter.md',
            kind: 'file',
            path: '',
            title: 'easter.md',
            summary: TERMINAL_COPY.summary.easter,
            body: easter(),
            order: 0,
          },
        ],
      },
    ],
  };

  return buildFs(root);
}
