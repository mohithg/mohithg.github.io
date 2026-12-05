// Curated Q&A corpus used by the "Chat with my career" widget.
// Answers are written in **first person**. When a visitor opens the chat,
// they're effectively talking to me. The bot greets as a bot but the
// answers themselves are mine.

export type QnA = {
  id: string;
  questions: readonly string[];
  keywords: readonly string[];
  answer: string; // markdown-lite: bold, italics, links
  citations?: readonly { label: string; href: string }[];
};

export const SUGGESTED_QUESTIONS = [
  'What did you ship at PortfolioPilot?',
  'Tell me about the IntuitionAI acquisition.',
  'What\'s your strongest stack: frontend, backend, or AI?',
  'Why should I hire you as a founding engineer?',
  'Can you make our engineering AI-native?',
  'How do we get from L2 to L3?',
] as const;

export const QNA: readonly QnA[] = [
  {
    id: 'pp-overview',
    questions: [
      'What did you ship at PortfolioPilot?',
      'What do you do at PortfolioPilot?',
      'Global Predictions work',
      'Tell me about PortfolioPilot',
    ],
    keywords: ['portfoliopilot', 'pilot', 'global', 'predictions', 'financial', 'advisor', 'first', 'engineer', 'ai', 'currently', 'today', 'now', 'job', 'role', 'sec'],
    answer:
      'I\'m the **first engineer** at PortfolioPilot (Global Predictions), since June 2021. PortfolioPilot is an **SEC-registered AI financial advisor**: a real fiduciary, not a chatbot pretending. I built it ground-up. Underneath is a **hedge-fund-grade quantitative engine** (macro views, multi-model risk and return forecasting, the kind of analysis a private wealth manager runs). On top is the **AI translation layer** I ship: it turns dense statistical output into a few paragraphs of plain English a user can act on. The headline AI moments (one of the first wave of **ChatGPT plugins** in 2023, the GPTs migration, the custom agent runtime today) are real, but the substance underneath them is the engine.',
    citations: [{ label: 'PortfolioPilot case study', href: '/work/portfoliopilot' }],
  },
  {
    id: 'coherence',
    questions: [
      'How do you ship AI advice safely?',
      'How do you keep AI financial advice correct?',
      'Eval / guardrail philosophy',
    ],
    keywords: ['eval', 'evals', 'evaluation', 'guardrail', 'guardrails', 'safe', 'safety', 'correct', 'correctness', 'coherence', 'rubric', 'hallucination', 'hallucinations', 'tests', 'testing'],
    answer:
      'The honest answer is that "evals" are *one* of the things that keep PortfolioPilot\'s advice correct, not the whole story. The bigger discipline is **end-to-end coherence**: every layer of the chain (macro signals → multi-model output → personalized recommendation → AI translation) annotates the *why*, so the chain stays consistent about the same portfolio at the same moment. On top of that, yes, there\'s a serious test bench, and it runs long before anything reaches a user. But evals are the visible part. Coherence is the invisible part, and it\'s what actually ships.',
    citations: [{ label: 'See: PortfolioPilot: a hard problem, solved', href: '/work/portfoliopilot' }],
  },
  {
    id: 'intuition-ai',
    questions: [
      'Tell me about the IntuitionAI acquisition.',
      'How did the IntuitionAI/Domino story go?',
      'Founding engineer story',
    ],
    keywords: ['intuition', 'intuitionai', 'acquisition', 'acquired', 'exit', 'domino', 'datalab', 'data', 'founding', 'monitoring', 'drift', 'mlops', 'ml', 'kafka'],
    answer:
      'I was the **founding engineer at [IntuitionAI](https://intuition.ai)** in 2017, building model monitoring (drift, data-quality, prediction logging) before model monitoring was a category. We shipped a complete system on **Kafka, Python, and React**. The company was acquired by **Domino Data Lab in 2018**. I stayed at Domino for **three years**, working on their core platform (**Scala backend, React frontend**): real-time systems, customer-facing on-call, and an architecture revamp of significant portions of the codebase using a strangler-fig pattern.',
    citations: [{ label: 'IntuitionAI → Domino case study', href: '/work/intuition-ai' }],
  },
  {
    id: 'rippling',
    questions: [
      'What did you do at Rippling?',
      'Rippling work history',
      'YC startup experience',
    ],
    keywords: ['rippling', 'parker', 'conrad', 'codebrahma', 'react', '2016', 'yc', 'hr', 'hris', 'zenefits'],
    answer:
      'In early 2016, through Codebrahma, I built early product surfaces for **Rippling**, Parker Conrad\'s next company after Zenefits, now valued at $13B+. Over a year shipping complex React UI when "production React" was still a sentence that needed a footnote. The work earned a **tweet from Dan Abramov** about the production React coming out of Codebrahma at the time, when senior React tweets were the closest thing the ecosystem had to peer review.',
    citations: [{ label: 'Rippling case study', href: '/work/rippling' }],
  },
  {
    id: 'dan-abramov',
    questions: [
      'What\'s the Dan Abramov tweet story?',
      'Tell me about the React tweet',
    ],
    keywords: ['dan', 'abramov', 'tweet', 'tweeted', 'twitter', 'recognition', 'famous'],
    answer:
      'In 2016, **Dan Abramov** (creator of React, Redux) tweeted about the production React work coming out of **Codebrahma** during the period I was there shipping Rippling. Production React was rare in 2016. Patterns weren\'t settled, hooks were three years away, Redux was a few months old. Anyone shipping non-trivial React was learning by writing. The Codebrahma work got attention because we picked the right patterns and committed to them.',
    citations: [{ label: 'See: Rippling case study', href: '/work/rippling' }],
  },
  {
    id: 'stack',
    questions: [
      'What\'s your strongest stack: frontend, backend, or AI?',
      'What\'s your best layer?',
      'specialty',
      'What do you specialize in',
    ],
    keywords: ['frontend', 'backend', 'fullstack', 'full-stack', 'stack', 'specialty', 'strongest', 'best', 'product', 'engineer', 'specialize', 'specialization', 'role'],
    answer:
      'I\'m a **Product Engineer**, not a specialist. The question I\'m solving is always *"what does the product need next?"* not *"which layer am I in?"* I\'ve shipped at every layer: design → DAGs → frontend (React since 2015) → backend (Python, Node) → DB (Postgres) → infra (K8s, AWS) → AI (LLM agents, evals, RAG). My strongest signal is **judgment under ambiguity**: picking what to build, in what order, with which trade-offs, on a small team where there\'s no one to defer to.',
  },
  {
    id: 'languages',
    questions: [
      'What programming languages do you use?',
      'What languages do you know?',
      'Tech stack',
      'What technologies',
    ],
    keywords: ['language', 'languages', 'programming', 'python', 'typescript', 'javascript', 'react', 'node', 'sql', 'postgres', 'perl', 'scala', 'kafka', 'lambda', 'tech', 'technology', 'technologies', 'framework', 'frameworks'],
    answer:
      'Daily: **Python** (FastAPI, Django, Celery), **TypeScript / React** (since 2015; first React-to-prod earned a Dan Abramov tweet), **SQL** (mostly Postgres). Infra: **AWS, Kubernetes, Docker, Cloudflare**. AI: **Claude, OpenAI, pgvector, custom eval bench**. Across my career I\'ve also shipped **Perl** (AthenaHealth), **AWS Lambda** (Navya, when Lambda was brand new), **Kafka + Python + React** (IntuitionAI), and **Scala + React** (Domino). Full list on [/uses](/uses).',
    citations: [{ label: '/uses', href: '/uses' }],
  },
  {
    id: 'ai-products',
    questions: [
      'What AI products have you shipped?',
      'What kind of AI work have you done?',
      'LLM experience',
      'agent experience',
    ],
    keywords: ['ai', 'llm', 'gpt', 'plugin', 'plugins', 'agent', 'agents', 'rag', 'retrieval', 'chatgpt', 'openai', 'claude', 'anthropic', 'model', 'models', 'native'],
    answer:
      'At PortfolioPilot: I shipped one of the **first ChatGPT plugins** (financial Q&A over portfolio data, early 2023), the **GPTs migration**, and the **custom agent runtime** we run today (tool-calling, streaming UI, ground-truth-citing answers). The AI sits on top of a hedge-fund-grade quant engine; its job is making the engine\'s statistical output legible, not generating analysis itself. At IntuitionAI: model monitoring as a product (drift, data quality, prediction logging), productized for enterprise ML teams. Separately, I build the way engineering teams work with agents, from chat on the side to gated agents and a fleet.',
    citations: [
      { label: 'PortfolioPilot case study', href: '/work/portfoliopilot' },
      { label: 'AI-native engineering', href: '/ai-native' },
    ],
  },
  {
    id: 'react',
    questions: [
      'Tell me about your React work',
      'Frontend experience',
      'How long have you done React?',
    ],
    keywords: ['react', 'frontend', 'ui', 'jsx', 'hooks', 'redux', 'next', 'nextjs', 'remix', 'astro', 'design', 'system', 'component', 'components'],
    answer:
      '**React since 2015**. One of the early production-React engineers in India. My first React-to-production project at **Codebrahma** was **Lendwell** (a US digital mortgage platform), followed by early product surfaces at **Rippling** (now $13B+). The work earned a **Dan Abramov tweet** in 2016. Today I own the entire **PortfolioPilot** product UI as the first engineer there. Comfortable across the modern frontend stack: hooks, server components, Suspense, Tailwind, Astro Islands.',
    citations: [{ label: 'Rippling case study', href: '/work/rippling' }],
  },
  {
    id: 'infra',
    questions: [
      'Do you do DevOps?',
      'Infra and Kubernetes experience',
      'Can you scale things?',
    ],
    keywords: ['devops', 'infra', 'infrastructure', 'kubernetes', 'k8s', 'aws', 'cloud', 'docker', 'scale', 'scaling', 'deploy', 'deployment', 'observability', 'cost', 'sre'],
    answer:
      'Yes. AWS / GCP, **Kubernetes** in production, Docker, Postgres operations, observability (traces, metrics, structured logs), cost-aware architecture. I\'ve stood up greenfield infra (PortfolioPilot, IntuitionAI), inherited and revamped existing infra (Domino), and shipped real-time systems where latency matters. I prefer managed services unless there\'s a strong reason not to.',
  },
  {
    id: 'opensource',
    questions: [
      'Open source contributions',
      'GitHub work',
      'have you contributed to OSS?',
    ],
    keywords: ['open', 'source', 'oss', 'github', 'npm', 'contribute', 'contribution', 'contributions', 'maintainer'],
    answer:
      'Contributions across the **npm ecosystem**, including [handsontable](http://handsontable.com) and a number of smaller libraries published as part of the React era at Codebrahma. My GitHub is at [github.com/mohithg](https://github.com/mohithg). Codepen at [codepen.io/mohithg](https://codepen.io/mohithg).',
    citations: [{ label: 'GitHub', href: 'https://github.com/mohithg' }],
  },
  {
    id: 'hire',
    questions: [
      'Why should I hire you as my CTO?',
      'Why should I hire you as a founding engineer?',
      'Why hire you?',
      'What makes you a good fit?',
      'Should I hire you?',
    ],
    keywords: ['hire', 'hiring', 'founding', 'cto', 'co-founder', 'cofounder', 'fit', 'good', 'available', 'open', 'looking', 'recruit', 'job', 'position', 'opportunity'],
    answer:
      'The short version: I turn engineering teams into AI-native ones, where agents carry whole tickets through the process the company already trusts, and the quality line holds from outside the model. I want to do that as your CTO or technical co-founder. Beyond that, three signals worth weighting: **(1)** I\'ve been the early engineer before: founding engineer at IntuitionAI through acquisition; first engineer at PortfolioPilot for five years and counting, where I built a hedge-fund-grade quant engine ground-up plus the AI surface on top. **(2)** I build the *substance*, not just the demo. The AI products I ship sit on real systems I\'ve architected, not LLM wrappers around someone else\'s engine. **(3)** I span the entire stack with judgment, which is what early-stage teams actually need. I\'m looking for **full-time roles first**: founding engineer, first AI engineer, head of AI or platform engineering, or a staff-plus role owning developer productivity. I take a few advisory engagements on the side.',
    citations: [
      { label: 'AI-native engineering', href: '/ai-native' },
      { label: 'Reach out', href: 'mailto:mohithgm@gmail.com' },
      { label: 'About', href: '/about' },
    ],
  },
  {
    id: 'years',
    questions: [
      'How many years of experience do you have?',
      'How long have you been doing this?',
      'How experienced are you?',
    ],
    keywords: ['year', 'years', 'experience', 'experienced', 'long', 'old', 'seniority', 'senior', 'junior'],
    answer:
      '**11+ years** of professional engineering, since 2014. Started at **AthenaHealth** (Perl), then **Codebrahma** (where I shipped my first production React app and got the Dan Abramov tweet), then **Rippling** via Codebrahma, then **Navya** (AWS Lambda, when Lambda was new), then founding engineer at **IntuitionAI** (Kafka + Python + React, acquired by Domino), three years at **Domino** (Scala + React), then first engineer at **PortfolioPilot** from June 2021.',
  },
  {
    id: 'education',
    questions: [
      'Where did you study?',
      'What\'s your education?',
      'Degree?',
      'Did you go to college?',
    ],
    keywords: ['education', 'study', 'studied', 'degree', 'university', 'college', 'school', 'gold', 'medalist', 'topper', 'student', 'graduate', 'cs', 'computer', 'science'],
    answer:
      'Computer Science, **gold medalist** and **batch topper** at **[Saveetha Engineering College](https://saveetha.ac.in)**, affiliated with **Anna University**.',
  },
  {
    id: 'location',
    questions: [
      'Where do you live?',
      'Where are you based?',
      'Remote?',
      'Timezone',
    ],
    keywords: ['location', 'live', 'lives', 'based', 'where', 'remote', 'bengaluru', 'bangalore', 'india', 'timezone', 'tz', 'travel', 'relocate'],
    answer:
      '**Bengaluru, India**. I\'ve worked remotely with US-based teams since 2018 (Domino, Global Predictions). Comfortable with overlap hours, SF hours when needed.',
  },
  {
    id: 'contact',
    questions: [
      'How do I reach you?',
      'Contact info',
      'How to get in touch',
      'Email',
    ],
    keywords: ['contact', 'reach', 'email', 'message', 'touch', 'linkedin', 'dm', 'phone', 'call'],
    answer:
      'Email is fastest: **mohithgm@gmail.com**. Or DM on [LinkedIn](https://www.linkedin.com/in/mohithg) or [GitHub](https://github.com/mohithg). If it is about your team\'s engineering, take the [AI-native check](/ai-native/check) first and send me the level you get.',
    citations: [
      { label: 'Email me', href: 'mailto:mohithgm@gmail.com' },
      { label: 'Take the check', href: '/ai-native/check' },
    ],
  },
  {
    id: 'compensation',
    questions: [
      'What\'s your salary expectation?',
      'Compensation',
      'How much do you charge?',
      'Rates',
    ],
    keywords: ['salary', 'compensation', 'comp', 'rate', 'rates', 'pay', 'cost', 'expensive', 'cheap', 'budget', 'package', 'equity'],
    answer:
      'Best to discuss directly. I\'m open to a range that reflects 11 years of experience as an AI-native engineering leader who still ships product. Generally biased toward **CTO, co-founder or founding roles with meaningful equity** at AI-forward seed/Series A teams over higher-cash-but-no-equity roles.',
    citations: [{ label: 'Talk to me', href: 'mailto:mohithgm@gmail.com' }],
  },
  {
    id: 'ai-native-what',
    questions: [
      'What does AI-native engineering mean?',
      'What is an AI-native engineering team?',
      'What do you mean by AI-native?',
    ],
    keywords: ['native', 'ai-native', 'engineering', 'mean', 'means', 'meaning', 'definition', 'define'],
    answer:
      'AI-native does not mean everyone has a chat window. It means **agents carry whole tickets**, **your rules hold the quality line from outside the model**, and **people set the rules and handle the exceptions**. I split it into six levels, from autocomplete to agents running work beyond code, and between each pair there is a wall: a piece of engineering work the next level needs. I built this way at my current company, as its first engineer, and I want to build it again on your team.',
    citations: [
      { label: 'AI-native engineering', href: '/ai-native' },
      { label: 'Take the check', href: '/ai-native/check' },
    ],
  },
  {
    id: 'ai-native-levels',
    questions: [
      'What are the six levels of AI-native engineering?',
      'What are the levels?',
      'Walk me through the AI-native ladder',
    ],
    keywords: ['native', 'levels', 'six', 'ladder', 'stages', 'walls', 'maturity'],
    answer:
      'Six levels, each with a wall before the next. **L0 Autocomplete**: AI finishes the line you are typing. **L1 Chat on the side**: engineers paste code into a chat and paste answers back. **L2 Codified**: the team\'s knowledge is written down for agents. **L3 Gated**: agents carry whole tickets, and the rules that matter are enforced outside the model. **L4 Fleet**: many tickets in flight at once, safe from collisions and surviving crashes. **L5 Company OS**: agents also run work beyond code, and people set rules and handle exceptions. Most teams sit at the bottom two and assume the next model will move them. It will not. Ask me about any one wall.',
    citations: [
      { label: 'The six levels', href: '/ai-native' },
      { label: 'Take the check', href: '/ai-native/check' },
    ],
  },
  {
    id: 'ai-native-l1-l2',
    questions: [
      'How do I get from L1 to L2?',
      'How do we get from chat on the side to codified?',
      'What is the wall between L1 and L2?',
    ],
    keywords: ['native', 'l1', 'l2', 'one', 'two', 'codified', 'codify', 'wall', 'written', 'docs', 'conventions'],
    answer:
      'The wall is **write it down once**. At L1 every engineer has their own habits and every session starts from zero, so the team explains the same repo again and again. Past the wall, what the team knows is written down for agents and kept current, because stale knowledge is worse than none. You are through when a new agent session knows how your repo works without being told.',
    citations: [{ label: 'L2 Codified', href: '/ai-native#l2' }],
  },
  {
    id: 'ai-native-l2-l3',
    questions: [
      'How do I get from L2 to L3?',
      'How do we get from codified to gated?',
      'What is the wall between L2 and L3?',
    ],
    keywords: ['native', 'l2', 'l3', 'two', 'three', 'gated', 'gates', 'gate', 'wall', 'rules', 'enforce', 'skip'],
    answer:
      'The wall is **take the rules out of the prompt**. A rule in a prompt is a suggestion, and the agent skips it the moment it is eager or the context is long. I have watched a cheap model sound certain about something wrong. Past the wall, the rules that matter are enforced outside the model, agents carry whole tickets, and the quality line holds without a person re-checking each step. I learned which rules matter by watching each one get skipped.',
    citations: [{ label: 'L3 Gated', href: '/ai-native#l3' }],
  },
  {
    id: 'ai-native-l3-l4',
    questions: [
      'How do I get from L3 to L4?',
      'How do we get from gated to a fleet?',
      'What is the wall between L3 and L4?',
    ],
    keywords: ['native', 'l3', 'l4', 'three', 'four', 'fleet', 'parallel', 'wall', 'many', 'sessions', 'crash', 'collide', 'overnight'],
    answer:
      'The wall is **let the work outlive the session**. Run many sessions without it and a session dies with its state, and two sessions overwrite one branch. Past the wall, many tickets are in flight at once, safe from collisions, and the work survives crashes without anyone watching. You are through when you start many tickets before lunch and nobody babysits a terminal. I found each of those failures the morning after.',
    citations: [
      { label: 'L4 Fleet', href: '/ai-native#l4' },
      { label: 'Running a fleet of coding agents', href: '/writing/running-a-fleet-of-coding-agents' },
    ],
  },
  {
    id: 'ai-native-l4-l5',
    questions: [
      'How do I get from L4 to L5?',
      'How do we get from a fleet to company OS?',
      'What is the wall between L4 and L5?',
    ],
    keywords: ['native', 'l4', 'l5', 'four', 'five', 'company', 'os', 'wall', 'beyond'],
    answer:
      'The wall is **give agents the rest of the company\'s work**. Until then the code moves at agent speed and everything around it still waits for a person. The fix ships in an hour, and the customer hears about it three days later, because the reply sat in someone\'s queue. Past the wall, QA, support triage, experiments and data checks reach an agent first and are held to the same standard as code. At L5, non-engineering work arrives at agents first and at people as decisions.',
    citations: [
      { label: 'L5 Company OS', href: '/ai-native#l5' },
      { label: 'Tool permissions for agents', href: '/writing/agent-tool-permissions' },
    ],
  },
  {
    id: 'ai-native-proof',
    questions: [
      'Have you actually done this?',
      'Have you actually done AI-native engineering?',
      'What is your proof?',
    ],
    keywords: ['native', 'actually', 'done', 'proof', 'evidence', 'prove', 'track', 'record'],
    answer:
      'Yes. I built it, as the first engineer at my current company, and I run it every day. I will not give you numbers. I will give you what went wrong. An agent that sat idle for a day with its work already finished. A PR that merged before QA finished. Two sessions that overwrote one branch. A handoff that reversed a deliberate decision. A cheap model that was confidently wrong. Each of those is now something the system stops. How it stops them is the part I bring to your team, so let\'s talk.',
    citations: [
      { label: 'What I built', href: '/ai-native' },
      { label: 'Running a fleet of coding agents', href: '/writing/running-a-fleet-of-coding-agents' },
    ],
  },
  {
    id: 'ai-native-90-days',
    questions: [
      'What would you do in your first 90 days on our team?',
      'What is your 30-60-90 plan?',
      'How would you roll this out?',
    ],
    keywords: ['native', '90', 'days', 'first', 'plan', '30', '60', 'rollout', 'roadmap', 'month', 'months', 'onboarding'],
    answer:
      'I join as a technical leader who ships product the whole time, not as a side project. **Days 1 to 30, codify**: I ship with agents from the first week, and what the team knows gets written down for agents as I go. By the end, nobody on the team explains the repo to an agent twice. **Days 31 to 60, gate**: the rules your team cares about stop being suggestions. By the end, your reviewers stop finding mistakes a machine could have caught. **Days 61 to 90, parallelise**: agents run side by side, first on my own tickets, then with a few engineers. By the end, a pilot fleet runs on your team, and its engineers come in to finished work.',
    citations: [{ label: 'My first 90 days', href: '/ai-native' }],
  },
  {
    id: 'ai-native-start',
    questions: [
      'We only use Copilot today. Where do we start?',
      'Can you make our engineering AI-native?',
      'How do I get from L0 to L1?',
    ],
    keywords: ['native', 'ai-native', 'start', 'starting', 'copilot', 'autocomplete', 'l0', 'l1', 'zero', 'begin', 'beginning'],
    answer:
      'Start smaller than you think. If you are on autocomplete or a chat window, the first job is to give the AI whole tasks, not lines, and then **record how your repo operates** so every session starts informed. Do not buy a fleet first: gates and parallel agents stand on that. The fastest way to find out where you are is the check. I am looking for full-time roles: founding engineer, first AI engineer, head of AI or platform engineering, or a staff-plus role owning developer productivity. I also take a few advisory engagements.',
    citations: [
      { label: 'Take the check', href: '/ai-native/check' },
      { label: 'AI-native engineering', href: '/ai-native' },
    ],
  },
  {
    id: 'ai-native-quality',
    questions: [
      'Won\'t agents ship garbage?',
      'How do you keep quality when agents produce the code?',
      'How do you trust agent-written code?',
    ],
    keywords: ['native', 'garbage', 'quality', 'trust', 'slop', 'agent', 'agents', 'gates', 'review'],
    answer:
      'They will, if quality depends on the agent behaving. So it does not. The rules that matter are enforced outside the model, where an eager agent cannot argue its way past them, and nothing ships on an agent\'s word that it is done. Agents produce the code. They do not get the last word on it. Every gate I run is there because something got through without it.',
    citations: [{ label: 'L3 Gated', href: '/ai-native#l3' }],
  },
  {
    id: 'ai-native-cost',
    questions: [
      'How much do agents cost to run?',
      'Is running coding agents expensive?',
      'What does an agent fleet cost?',
    ],
    keywords: ['native', 'cost', 'costs', 'spend', 'price', 'pricing', 'expensive', 'tokens', 'bill', 'budget', 'agents', 'money'],
    answer:
      'I will not quote a figure: numbers date fast and send you the wrong way. How I think about it: the waste is the cost. Sessions that re-read the repo because nothing is written down, rework that a gate would have caught, loops nobody is watching. The expensive agent is not the one with the big bill. It is the one that ran all night on the wrong thing. Then I would measure cost per ticket, not per seat, and compare it with what a ticket cost before.',
    citations: [{ label: 'Agent cost control', href: '/writing/agent-cost-control' }],
  },
  {
    id: 'ai-native-beyond-code',
    questions: [
      'Can agents do support and QA, not just code?',
      'How do non-engineering tasks move to agents?',
      'What is L5, agents beyond code?',
    ],
    keywords: ['native', 'support', 'qa', 'beyond', 'code', 'triage', 'experiments', 'data', 'nonengineering', 'non-engineering', 'agents', 'company', 'reach', 'ops'],
    answer:
      'Yes, on the same pattern as code. The agent takes the task first, and a person gets a decision. I have built agents for QA, support triage, product experiments and data checks. What makes it safe is what made code safe: the same standard enforced outside the model, and clear lines for what an agent may do alone and what waits for a person. Skip this and engineering ships at agent speed into a QA queue that still moves at human speed.',
    citations: [{ label: 'L5 Company OS', href: '/ai-native#l5' }],
  },
  {
    id: 'ai-native-check',
    questions: [
      'How is the AI-native check scored?',
      'What does the check measure?',
      'How does the check place my team?',
    ],
    keywords: ['native', 'check', 'scored', 'score', 'scoring', 'assessment', 'quiz', 'dimensions', 'measure', 'results'],
    answer:
      'Twelve scenarios, about three minutes. You get a level, a score for each of six dimensions (knowledge, gates, parallelism, autonomy, reach, control) and three moves to make next. It does not flatter: your weakest dimension caps your level. Nothing you answer leaves the page.',
    citations: [{ label: 'Take the check', href: '/ai-native/check' }],
  },
  {
    id: 'house-style',
    questions: [
      'What is House Style?',
      'What do you mean by House Style?',
    ],
    keywords: ['house', 'style', 'housestyle'],
    answer:
      'House Style is what I call the way I set a team up: agents ship the way **your** company already ships. They work from your tracker, your docs and your conventions, and they go through your CI, your security checks and your review rules. What comes out is a pull request your team would have written, and a person on your team makes the call. Your team doesn\'t learn a new process. The agents learn yours. How I make that hold every time, with nobody watching, is the part I\'d rather show you in person.',
    citations: [
      { label: 'One ticket through your process', href: '/ai-native#ticket' },
      { label: 'Email me', href: 'mailto:mohithgm@gmail.com' },
    ],
  },
  {
    id: 'inside',
    questions: [
      'How does your agent system work inside?',
      'Walk me through the architecture.',
      'Show me your prompts.',
    ],
    keywords: [
      'inside', 'internals', 'internal', 'architecture', 'works', 'mechanism', 'built', 'design', 'setup', 'stack', 'hood',
      'prompt', 'prompts', 'secret', 'details', 'diagram', 'source', 'repo', 'open', 'exactly', 'implementation',
    ],
    answer:
      'I won\'t walk you through the inside here. Every rule in it cost me something: a PR that merged before QA finished, an agent that sat idle for a day with its work already done. Ask me in a room and I\'ll draw it. Email **mohithgm@gmail.com**, or start with [how I think about it](/ai-native).',
    citations: [
      { label: 'Email me', href: 'mailto:mohithgm@gmail.com' },
      { label: 'AI-native engineering', href: '/ai-native' },
    ],
  },
  {
    id: 'about',
    questions: [
      'Who are you?',
      'Tell me about yourself',
      'Quick intro',
    ],
    keywords: ['who', 'about', 'intro', 'introduction', 'background', 'profile', 'overview', 'summary', 'biography', 'bio'],
    answer:
      'I\'m **Mohith G**, an AI-native engineering leader with 11+ years building products at YC-backed startups. Currently the first engineer at **[PortfolioPilot](https://portfoliopilot.com)** (an SEC-registered AI financial advisor), where I built a hedge-fund-grade quant engine ground-up plus the AI translation layer on top. Previously founding engineer at **[IntuitionAI](https://intuition.ai)** (acquired by Domino Data Lab), and shipped early at Rippling and AthenaHealth. I ship the entire stack: design → DAGs → frontend → backend → DB → infra → AI. The full story is on [/about](/about), drawn as a DAG on the home page.',
    citations: [{ label: 'About', href: '/about' }],
  },
];
