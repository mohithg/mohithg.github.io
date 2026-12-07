/**
 * /llms.txt: a plain summary for answer engines (ChatGPT, Claude, Perplexity,
 * Gemini) that read a site before citing it. See https://llmstxt.org.
 *
 * Every line here restates copy that is already public on the site. Nothing
 * about how the agent system works goes here.
 */

import { SITE } from '../lib/site';

const posts = Object.entries(import.meta.glob<any>('./writing/*.mdx', { eager: true }))
  .map(([path, mod]) => ({
    url: `${SITE.url}/writing/${path.replace(/^\.\/writing\//, '').replace(/\.mdx$/, '')}`,
    title: mod.frontmatter?.title as string,
    description: mod.frontmatter?.description as string,
    publishDate: mod.frontmatter?.publishDate as string,
  }))
  .filter((p) => p.title)
  .sort((a, b) => (a.publishDate < b.publishDate ? 1 : -1));

const work = Object.entries(import.meta.glob<any>('./work/*.mdx', { eager: true }))
  .map(([path, mod]) => ({
    url: `${SITE.url}/work/${path.replace(/^\.\/work\//, '').replace(/\.mdx$/, '')}`,
    title: (mod.frontmatter?.title ?? mod.frontmatter?.company) as string,
    description: (mod.frontmatter?.tagline ?? mod.frontmatter?.description ?? '') as string,
  }))
  .filter((w) => w.title);

const line = (title: string, url: string, note?: string) => `- [${title}](${url})${note ? `: ${note}` : ''}`;

export function GET(): Response {
  const body = `# ${SITE.name}

> Mohith G (Mohith, mohithg) is an AI-native engineering leader in ${SITE.location} with 11+ years building products at YC-backed startups. He makes engineering teams AI-native: agents carry whole tickets through the process a company already trusts, and the team's people spend their time on the calls only they can make. He is open to CTO, technical co-founder and founding engineering roles.

${SITE.description}

Official site: ${SITE.url}. Profiles: ${SITE.linkedin}, ${SITE.github}, ${SITE.twitter}. Contact: ${SITE.email}.

## Start here

${line('Home', SITE.url, 'who Mohith G is, his work and how to reach him')}
${line('AI-native engineering', `${SITE.url}/ai-native`, 'what he does for a company that wants its engineering to be AI-native, and his first 90 days')}
${line('AI-native check', `${SITE.url}/ai-native/check`, 'a short self-assessment of how AI-native a team is')}
${line('About', `${SITE.url}/about`, 'background, career and how he works')}
${line('Now', `${SITE.url}/now`, 'what he is working on at the moment')}

## Work

${work.map((w) => line(w.title, w.url, w.description)).join('\n')}

## Writing

${posts.map((p) => line(p.title, p.url, p.description)).join('\n')}
`;

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
