import { SITE } from './site';

/** One identity for every page's structured data, so search engines and
 *  answer engines tie the home page, /about, the articles and the profiles
 *  in `sameAs` to the same person. */
export const PERSON_ID = `${SITE.url}/#person`;
export const WEBSITE_ID = `${SITE.url}/#website`;

/** A stable, unhashed photo URL. Name searches surface it in image results
 *  and knowledge panels, which want the same URL every time. */
export const PERSON_IMAGE = `${SITE.url}/mohith-g.jpg`;

/** The build writes files (`build.format: 'file'`), so `Astro.url.pathname`
 *  ends in `.html`. The sitemap and every internal link use the clean URL,
 *  and the canonical has to agree with them. */
export function canonicalFor(pathname: string): string {
  const clean = pathname.replace(/\.html$/, '').replace(/\/index$/, '/').replace(/(.)\/$/, '$1');
  return new URL(clean || '/', SITE.url).toString();
}

export const personRef = { '@type': 'Person', '@id': PERSON_ID, name: SITE.name, url: SITE.url } as const;

export const person = {
  '@type': 'Person',
  '@id': PERSON_ID,
  name: SITE.name,
  alternateName: ['Mohith', 'mohithg'],
  givenName: 'Mohith',
  url: SITE.url,
  mainEntityOfPage: SITE.url,
  image: PERSON_IMAGE,
  jobTitle: 'AI-native engineering leader',
  homeLocation: { '@type': 'Place', name: SITE.location },
  worksFor: {
    '@type': 'Organization',
    name: 'Global Predictions (PortfolioPilot)',
    url: 'https://portfoliopilot.com',
  },
  alumniOf: [
    { '@type': 'Organization', name: 'Domino Data Lab', url: 'https://dominodatalab.com' },
    { '@type': 'Organization', name: 'IntuitionAI', url: 'https://intuition.ai' },
    { '@type': 'Organization', name: 'Rippling', url: 'https://rippling.com' },
    { '@type': 'Organization', name: 'AthenaHealth', url: 'https://www.athenahealth.com/' },
    {
      '@type': 'CollegeOrUniversity',
      name: 'Saveetha Engineering College',
      url: 'https://saveetha.ac.in',
      sameAs: 'https://en.wikipedia.org/wiki/Anna_University',
    },
  ],
  email: `mailto:${SITE.email}`,
  sameAs: [SITE.linkedin, SITE.github, SITE.twitter, 'https://x.com/mohithgm', SITE.codepen, ...(SITE.blogEnabled ? [SITE.blog] : [])],
  knowsAbout: [
    'AI-native engineering',
    'Coding agents',
    'Agent orchestration',
    'Artificial Intelligence',
    'Large Language Models',
    'Eval systems',
    'Model monitoring',
    'Quantitative finance',
    'Full-stack engineering',
    'React',
    'Python',
    'TypeScript',
    'Distributed systems',
    'Real-time systems',
    'Kubernetes',
    'AWS',
  ],
  description: SITE.description,
};

export const website = {
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  name: SITE.name,
  alternateName: ['Mohith G', 'Mohith', 'mohithg', 'mohithg.com'],
  url: SITE.url,
  inLanguage: 'en',
  author: { '@id': PERSON_ID },
  publisher: { '@id': PERSON_ID },
};
