import { type EventConfig, type EventDetails } from './config.js';
import { sealPayloads } from './envelope.js';
import { type Problem, runEvent } from './matching/draw.js';
import { buildPayloads } from './payload.js';
import { type Rng } from './random.js';

/**
 * The whole draw as the organizer's browser runs it: match, build each giver's payload, encrypt each. What comes out
 * holds no mapping in the clear: per giver, a sealed envelope and the key for their link. The results and the
 * payloads exist only inside this function and are gone once it returns.
 */
export interface SealedGiver {
  giverId: string;
  giverName: string;
  envelopeId: string;
  /** Goes in the link's fragment only; never uploaded. */
  key: string;
  iv: string;
  ciphertext: string;
}

export type SealOutcome =
  | { ok: false; issues: string[]; problems: Array<{ drawId: string; problem: Problem }> }
  | { ok: true; givers: SealedGiver[] };

export const drawAndSeal = async (
  details: EventDetails,
  config: EventConfig,
  rng: Rng,
): Promise<SealOutcome> => {
  const outcome = runEvent(config, rng);
  if (!outcome.ok) {
    return outcome;
  }
  const payloads = buildPayloads(details, config, outcome.results);
  const sealed = await sealPayloads(payloads.map(({ payload }) => payload));
  return {
    ok: true,
    givers: payloads.map(({ giverId, giverName }, index) => {
      const envelope = sealed[index];
      if (!envelope) {
        throw new Error('Missing envelope');
      }
      return { giverId, giverName, ...envelope };
    }),
  };
};

/** What the server gets per giver: everything but the key. */
export const uploadOf = ({ key: _key, ...upload }: SealedGiver): Omit<SealedGiver, 'key'> => upload;
