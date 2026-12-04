import type { DimensionId, LevelId } from './model';

export interface Answer {
  text: string;
  level: LevelId;
}

export interface Question {
  id: string;
  dimension: DimensionId;
  prompt: string;
  answers: readonly [Answer, Answer, Answer, Answer];
}

/**
 * Two questions per dimension, in dimension order. Every question has one L0
 * and one L5 answer, and a dimension's two questions cover L0 to L5 between
 * them. Answer order is fixed and deliberately not sorted by level.
 */
export const QUESTIONS: readonly Question[] = [
  {
    id: 'knowledge-new-session',
    dimension: 'knowledge',
    prompt: 'A new agent session starts in a part of your codebase it has never seen. How does it learn how things are done there?',
    answers: [
      { text: 'Whoever started it pastes in the files and explains the conventions again.', level: 1 },
      { text: 'It starts out knowing the area, including what changed there this morning.', level: 4 },
      { text: 'Nobody starts one. Engineers learn that area from whoever wrote it, and the editor just suggests the next line.', level: 0 },
      { text: 'It knows the area the way the agents outside engineering do, and what it learns reaches them too.', level: 5 },
    ],
  },
  {
    id: 'knowledge-repeat-mistake',
    dimension: 'knowledge',
    prompt: 'An agent makes a mistake that a reviewer already corrected last month. What happens?',
    answers: [
      { text: 'The correction is written down, so someone tells the agent to reread it and tightens the wording.', level: 2 },
      { text: 'The reviewer writes the same comment again, since the first one is buried in a merged pull request nobody rereads.', level: 0 },
      { text: 'No agent in the company can repeat it. Nobody here remembers the last time a reviewer wrote the same comment twice.', level: 5 },
      { text: 'It does not get as far as a reviewer. Someone made sure of that the first time.', level: 3 },
    ],
  },
  {
    id: 'gates-before-review',
    dimension: 'gates',
    prompt: 'An agent has finished a ticket. Before a person sees the pull request, what has already happened?',
    answers: [
      { text: 'Nothing. The author pasted the code in from a chat, and the reviewer is the first one to read it closely.', level: 1 },
      { text: 'It is already in the shape a reviewer would have asked for, and nobody had to lift a finger.', level: 4 },
      { text: 'Agents do not finish tickets here. An engineer wrote it and ran the tests locally.', level: 0 },
      { text: 'It is ready for review, and agents have already drafted the release note and briefed support.', level: 5 },
    ],
  },
  {
    id: 'gates-skipped-rule',
    dimension: 'gates',
    prompt: 'Your team has a rule every change must follow. An agent is in a hurry and skips it. What stops it?',
    answers: [
      { text: 'It cannot, any more than the agents drafting customer replies or running data checks can skip theirs.', level: 5 },
      { text: 'The rules file states it, and the agent follows it until a long session pushes it out of mind.', level: 2 },
      { text: 'Nothing. The rule is a habit some of your engineers have, and suggestions in the editor know nothing about it.', level: 0 },
      { text: 'Nothing it can argue with. The rule is enforced outside the agent, so skipping it is not an option.', level: 3 },
    ],
  },
  {
    id: 'parallelism-monday',
    dimension: 'parallelism',
    prompt: 'It is Monday morning and a stack of tickets is ready to go. How do they get started?',
    answers: [
      { text: 'An engineer points one agent at one ticket, watches it work in the terminal, then starts the next.', level: 2 },
      { text: 'Engineers each pick one at standup and write the code themselves, with the editor completing lines.', level: 0 },
      { text: 'Agents filed most of them overnight from support and QA, and each already has a session working on it.', level: 5 },
      { text: 'Each engineer runs a few agents in separate checkouts and tabs between the terminals to keep them moving.', level: 3 },
    ],
  },
  {
    id: 'parallelism-limit',
    dimension: 'parallelism',
    prompt: 'One of your engineers wants to run more agents at once. What gets in the way first?',
    answers: [
      { text: 'The machine. Nobody has to keep the sessions moving, so memory runs out before the engineer does.', level: 4 },
      { text: 'Supply of work. The fleet clears tickets as fast as the support, QA and data agents can file them.', level: 5 },
      { text: 'The copying. Each chat needs code pasted in and answers pasted back out, so two conversations is about the ceiling.', level: 1 },
      { text: 'Typing speed. Faster completions only help the one person at the keyboard.', level: 0 },
    ],
  },
  {
    id: 'autonomy-red-main',
    dimension: 'autonomy',
    prompt: 'A test breaks your main branch in the middle of the night. What happens next?',
    answers: [
      { text: 'In the morning someone starts an agent on it, and its fix goes through the same gates as any other.', level: 3 },
      { text: 'The first engineer online sees the red build and fixes it before standup.', level: 0 },
      { text: 'CI posts the failure to a channel, and in the morning someone starts an agent on it with the log pasted in.', level: 2 },
      { text: 'It is green again before anyone wakes up, and the morning starts on new work.', level: 5 },
    ],
  },
  {
    id: 'autonomy-dead-session',
    dimension: 'autonomy',
    prompt: 'An agent is deep into a long task when its process dies. What happens?',
    answers: [
      { text: 'The chat is gone, so the engineer opens a new one and spends a while pasting the files and the context back in.', level: 1 },
      { text: 'It comes back and carries on, the same as the agents running QA and release checks beside it.', level: 5 },
      { text: 'Nobody has to notice. It is back and working again before anyone looks.', level: 4 },
      { text: 'Nothing runs long enough to die. The longest thing AI does for your engineers is suggest a few lines.', level: 0 },
    ],
  },
  {
    id: 'reach-support-bug',
    dimension: 'reach',
    prompt: 'A user reports a bug through support. Who touches it first?',
    answers: [
      { text: 'Support, who paste the report into a chat tool to help word the reply, then escalate it the usual way.', level: 1 },
      { text: 'An agent, which triages it and drafts a reply that a person reads and sends.', level: 3 },
      { text: 'Support, who reply by hand and escalate to an engineer through the ticket tracker if it looks real.', level: 0 },
      { text: 'An agent, which reproduces it and files a ticket that a coding agent picks up.', level: 5 },
    ],
  },
  {
    id: 'reach-wrong-number',
    dimension: 'reach',
    prompt: 'A number on the company dashboard is wrong. How does anyone find out?',
    answers: [
      { text: 'An agent runs the data checks, traces the break to the change that caused it and opens the fix.', level: 5 },
      { text: 'Someone says it looks off in a meeting, and an analyst spends the afternoon working out which query broke.', level: 0 },
      { text: 'A scheduled agent check flags the break, with the query that shows it, before anyone opens the dashboard.', level: 4 },
      { text: 'Someone spots it, and an analyst investigates with an agent that knows the schema.', level: 2 },
    ],
  },
  {
    id: 'control-irreversible',
    dimension: 'control',
    prompt: 'An agent is about to do something that cannot be undone: email customers, run a migration, publish. What happens?',
    answers: [
      { text: 'It cannot go ahead until a person approves that specific action.', level: 3 },
      { text: 'It prints the command, and whoever is in the chat reads it, decides, and runs it from their own terminal.', level: 1 },
      { text: 'Nobody is asked each time. What it may do alone was decided in advance, and anything else does not happen.', level: 5 },
      { text: 'It cannot. A person writes the email or runs the migration, usually after asking around in a channel first.', level: 0 },
    ],
  },
  {
    id: 'control-product-call',
    dimension: 'control',
    prompt: 'An agent hits a product decision it cannot settle from the code. How does it get an answer?',
    answers: [
      { text: 'There is no agent to ask. The engineer guesses, or walks over to the product manager, and notes it in the pull request.', level: 0 },
      { text: 'It gets its answer quickly, and the rest of the work kept moving.', level: 4 },
      { text: 'The rules file tells it to stop and ask, so it waits in its terminal until someone looks at that tab.', level: 2 },
      { text: 'It rarely has to ask. When it does, the question reaches someone who can answer it, engineer or not.', level: 5 },
    ],
  },
];
