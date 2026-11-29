import { z } from 'zod';

import { type EventConfig, type EventDetails, eventDetailsSchema, giversOf } from './config.js';
import { type DrawResult } from './matching/draw.js';

/**
 * What one giver's link reveals, once decrypted in their browser: the event, and their assignment in every draw they
 * give in. For a kids draw, also everyone they must coordinate with: whoever else is assigned to the same kid.
 *
 * Built in the organizer's browser right after the draw, encrypted, and never kept anywhere in the clear.
 */
export const payloadSchema = z.object({
  v: z.literal(1),
  event: eventDetailsSchema,
  giver: z.string(),
  assignments: z.array(
    z.discriminatedUnion('flavour', [
      z.object({ draw: z.string(), flavour: z.literal('classic'), receiver: z.string() }),
      z.object({
        draw: z.string(),
        flavour: z.literal('kids'),
        kids: z.array(
          z.object({
            name: z.string(),
            coGivers: z.array(z.object({ name: z.string(), sameUnit: z.boolean() })),
          }),
        ),
      }),
    ]),
  ),
});

export type Assignment = Payload['assignments'][number];
export type Payload = z.infer<typeof payloadSchema>;

export interface GiverPayload {
  giverId: string;
  giverName: string;
  payload: Payload;
}

/**
 * One payload per giver, in the config's order of people: never in an order that follows from the results (a single
 * loop's order would give the chain away to whoever sees the rows' order).
 */
export const buildPayloads = (
  details: EventDetails,
  config: EventConfig,
  results: readonly DrawResult[],
): GiverPayload[] => {
  const names = new Map(config.people.map((person) => [person.id, person.name]));
  const nameOf = (personId: string): string => names.get(personId) ?? '?';
  const order = new Map(config.people.map((person, index) => [person.id, index]));
  const byConfigOrder = (a: string, b: string): number => (order.get(a) ?? 0) - (order.get(b) ?? 0);
  const assignments = new Map<string, Assignment[]>();
  const add = (giver: string, assignment: Assignment): void => {
    assignments.set(giver, [...(assignments.get(giver) ?? []), assignment]);
  };

  for (const draw of config.draws) {
    const result = results.find((candidate) => candidate.drawId === draw.id);
    if (!result) {
      continue;
    }
    if (result.flavour === 'classic') {
      for (const { giver, receiver } of result.pairs) {
        add(giver, { draw: draw.name, flavour: 'classic', receiver: nameOf(receiver) });
      }
      continue;
    }
    const kidsOfUnit = new Map<number, string[]>();
    const unitsOfKid = new Map<string, number[]>();
    for (const { unit, kid } of result.pairs) {
      kidsOfUnit.set(unit, [...(kidsOfUnit.get(unit) ?? []), kid]);
      unitsOfKid.set(kid, [...(unitsOfKid.get(kid) ?? []), unit]);
    }
    result.units.forEach((unit, unitIndex) => {
      const kids = (kidsOfUnit.get(unitIndex) ?? []).toSorted(byConfigOrder);
      for (const member of unit) {
        add(member, {
          draw: draw.name,
          flavour: 'kids',
          kids: kids.map((kid) => {
            const together = (unitsOfKid.get(kid) ?? []).flatMap((other) =>
              (result.units[other] ?? [])
                .filter((person) => person !== member)
                .map((person) => ({ person, sameUnit: other === unitIndex })),
            );
            return {
              name: nameOf(kid),
              coGivers: together
                .toSorted(
                  (a, b) =>
                    Number(b.sameUnit) - Number(a.sameUnit) || byConfigOrder(a.person, b.person),
                )
                .map(({ person, sameUnit }) => ({ name: nameOf(person), sameUnit })),
            };
          }),
        });
      }
    });
  }

  return giversOf(config).map((person) => ({
    giverId: person.id,
    giverName: person.name,
    payload: {
      v: 1,
      event: details,
      giver: person.name,
      assignments: assignments.get(person.id) ?? [],
    },
  }));
};
