import { DIMENSIONS, type DimensionId, type LevelId } from './model';
import type { Result } from './score';

export interface Move {
  dimension: DimensionId;
  text: string;
  /** A live post in the move's dimension; none while nothing in it is published. */
  href?: string;
}

/** A link per dimension to a live post, resolved at build time (see live.ts). */
export type MoveLinks = Readonly<Partial<Record<DimensionId, string>>>;

/** The first move for a team at each level of each dimension. */
export const MOVES: Record<DimensionId, Record<LevelId, string>> = {
  knowledge: {
    0: 'Get to where an agent can take a whole task. Whatever you find yourself explaining to it is knowledge your team never wrote down.',
    1: 'Write it down once. Whatever your engineers keep pasting into chats belongs where every session can read it.',
    2: 'Get the rules your agents break most out of the prompt. Written rules get read; rules outside the model get obeyed.',
    3: 'Get to where what an agent learned on Monday still helps on Friday. One of mine once acted on a fact that had stopped being true.',
    4: 'Get to where the next agent you start does not have to be a coding agent. What the rest of the company knows deserves the same care as the repo.',
    5: 'Hold the line by pruning. Knowledge nobody uses, and facts that stopped being true, cost more than they save.',
  },
  gates: {
    0: "Get to where an agent's mistake costs you minutes, not a morning of review. I used to find mine in the diff.",
    1: "Stop being the first check. If you are the first one to read an agent's work closely, you are the gate.",
    2: 'Take the rules that matter out of the prompt. Rules in prompts get ignored the moment an agent is in a hurry.',
    3: 'Make "done" mean done. An agent\'s word that the work is finished should never be the last word.',
    4: 'Hold the agents that do not write code to the same standard. A reply or a number should not go out on trust any more than a PR does.',
    5: 'Hold the line as the rules change. A rule that has never said no is not proof your agents behave.',
  },
  parallelism: {
    0: 'Get one agent through one real ticket, start to pull request. Until one works, more will not.',
    1: 'Stop pasting. Get to where an agent makes the edits itself, in a place of its own.',
    2: "Make sure no agent can break another agent's work. Isolation is cheaper than discipline.",
    3: 'Take yourself out of the terminals. Your engineers should be reviewing results, not keeping sessions moving.',
    4: 'Get to where the fleet works the night shift, and a crash at 2 a.m. costs you nothing you knew at midnight.',
    5: 'Hold the line against the failures only a fleet has: two sessions on one branch, work nobody owns, work that stalls with nobody noticing.',
  },
  autonomy: {
    0: 'Let an agent run one task end to end while you do something else. Pick a task where a wrong answer is cheap.',
    1: 'Get to where a dead conversation costs you a restart, not the afternoon.',
    2: 'Stop being the alarm clock. A team that starts every morning on whatever broke overnight is still the bottleneck.',
    3: 'Get to where a stall or a crash is noticed and recovered, not found the next morning. I once watched a fresh session undo a decision the last one made on purpose.',
    4: 'Get to where a broken main costs your team minutes, not a morning.',
    5: 'Hold the line on status. I once acted on a green that had gone red an hour earlier.',
  },
  reach: {
    0: 'Pick the non-coding chore your engineers complain about most, usually testing a pull request by hand, and give an agent the first pass.',
    1: 'Get that work out of a chat window, so it runs the same way whoever starts it.',
    2: 'Give the agent the first pass and a person the second. It triages and drafts; someone reads and sends.',
    3: 'Close one loop end to end. A support report should become a fix with nobody carrying it between teams.',
    4: "Give agents the rest of the company's work. What already works for QA can work for data and experiments.",
    5: 'Hold the line on the quiet closes. The one that worries me is the ticket an agent closed correctly for the wrong reason.',
  },
  control: {
    0: 'Before you hand an agent its first task, decide what it may do without asking and what it may never do.',
    1: 'Draw a clear line between what an agent may change freely and what it may not. Copying commands out of a chat is not a control.',
    2: 'Take "ask first" out of the rules file. An agent you trust to ask will one day not ask.',
    3: 'Make a yes cheap. An agent waiting on me all night is a night of work I did not get.',
    4: 'Decide which calls are an agent\'s and which are a person\'s, and write it down before the agents find the gaps for you.',
    5: 'Hold the line on scope. The day an agent does more than it was allowed, you want to find out from a log, not from a customer.',
  },
};

const floorLevel = (score: number) => Math.min(5, Math.max(0, Math.floor(score))) as LevelId;

/** One move for each of the three weakest dimensions; ties go by fixed order. */
export function nextMoves(result: Result, links: MoveLinks): Move[] {
  const weakest = DIMENSIONS.map((d) => d.id)
    .sort((a, b) => result.dims[a] - result.dims[b])
    .slice(0, 3);
  return weakest.map((dimension) => {
    const text = MOVES[dimension][floorLevel(result.dims[dimension])];
    const href = links[dimension];
    return href ? { dimension, text, href } : { dimension, text };
  });
}
