// The proof cards on /ai-native: a headline, a claim and the failure behind it.
// A card links to a live post in its dimension when there is one; the page
// resolves that at build time (liveCardLinks in live.ts).
import type { DimensionId } from './model';

export interface ProofItem {
  /** A headline, a few words at most. */
  title: string;
  /** One sentence that claims the outcome without explaining the mechanism. */
  claim: string;
  /** The failure it prevents. */
  prevents: string;
  /** The dimension it belongs to, which picks the live post it links to. */
  dimension: DimensionId;
}

export const PROOF: readonly ProofItem[] = [
  {
    title: 'Knowledge written for agents',
    claim: 'A new session starts informed instead of guessing.',
    prevents: 'Explaining the repo again in every session, and a handoff that quietly reversed a deliberate decision.',
    dimension: 'knowledge',
  },
  {
    title: 'Gates outside the model',
    claim: 'A rule your team set once still holds on the agent\'s worst day.',
    prevents: 'Rules in prompts that get skipped the moment the agent is eager or the context is long.',
    dimension: 'gates',
  },
  {
    title: 'Quality that holds',
    claim: 'By the time I read a diff, the obvious mistakes are gone.',
    prevents: 'A cheap model that was confidently wrong, and a fluent answer nobody questioned.',
    dimension: 'gates',
  },
  {
    title: 'Done that means done',
    claim: 'When an agent says a ticket is finished, it is.',
    prevents: 'A confident "done" that is not, and the afternoon a reviewer loses finding out.',
    dimension: 'autonomy',
  },
  {
    title: 'A fleet that recovers',
    claim: 'Many tickets run at once, and the work survives the night without anyone watching it.',
    prevents: 'Babysitting terminals, and two sessions quietly overwriting one branch.',
    dimension: 'parallelism',
  },
  {
    title: 'Agents beyond code',
    claim: 'QA, support, experiments and data checks reach an agent first, and a person gets a decision.',
    prevents: 'Engineering moving at agent speed while everything around it still waits in a human queue.',
    dimension: 'reach',
  },
];
