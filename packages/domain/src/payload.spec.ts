import { describe, expect, it } from 'vitest';

import { giversOf, receiveOnlyOf } from './config.js';
import { type KidsResult, runEvent } from './matching/draw.js';
import { buildPayloads } from './payload.js';
import { seededRng } from './random.js';
import { family } from './testing/family.js';

const details = { name: 'Navidad 2026 familia', date: '2026-12-24', budget: '30 €', notes: null };

describe('buildPayloads', () => {
  it('gives each kid-draw giver the kid and everyone else assigned to that kid', () => {
    const f = family({
      'Casa Ríos': ['Ana', 'Luis', '*Marta'],
      'Casa Soto': ['Pedro', 'Laura', '*Nora'],
      'Casa Vela': ['Sofía'],
    });
    // Ana+Luis and Sofía give to Nora; Pedro+Laura to Marta (fixed by hand, to check the co-givers).
    const draw = f.kidsDraw([['Ana', 'Luis'], ['Pedro', 'Laura'], ['Sofía']]);
    f.config.draws.push(draw);
    const result: KidsResult = {
      flavour: 'kids',
      drawId: draw.id,
      units: draw.units,
      pairs: [
        { unit: 0, kid: f.id('Nora') },
        { unit: 1, kid: f.id('Marta') },
        { unit: 2, kid: f.id('Nora') },
      ],
    };
    const payloads = buildPayloads(details, f.config, [result]);
    expect(payloads.map((payload) => payload.giverName)).toEqual([
      'Ana',
      'Luis',
      'Pedro',
      'Laura',
      'Sofía',
    ]);
    const ana = payloads[0]?.payload;
    expect(ana).toEqual({
      v: 1,
      event: details,
      giver: 'Ana',
      assignments: [
        {
          draw: 'Regalos de los niños',
          flavour: 'kids',
          kids: [
            {
              name: 'Nora',
              coGivers: [
                { name: 'Luis', sameUnit: true },
                { name: 'Sofía', sameUnit: false },
              ],
            },
          ],
        },
      ],
    });
    const sofia = payloads[4]?.payload.assignments[0];
    expect(sofia).toEqual({
      draw: 'Regalos de los niños',
      flavour: 'kids',
      kids: [
        {
          name: 'Nora',
          coGivers: [
            { name: 'Ana', sameUnit: false },
            { name: 'Luis', sameUnit: false },
          ],
        },
      ],
    });
  });

  it('puts every draw a person gives in into their one payload, and leaves out who only receives', () => {
    const f = family({
      'Casa Ríos': ['Ana', 'Luis', '*Marta'],
      'Casa Soto': ['Pedro', 'Laura', '*Nora'],
    });
    f.config.draws.push(f.classic(), f.kidsDraw());
    const outcome = runEvent(f.config, seededRng(3));
    if (!outcome.ok) {
      throw new Error('Possible');
    }
    const payloads = buildPayloads(details, f.config, outcome.results);
    expect(payloads.map((payload) => payload.giverName)).toEqual(['Ana', 'Luis', 'Pedro', 'Laura']);
    expect(giversOf(f.config).map((person) => person.name)).toEqual([
      'Ana',
      'Luis',
      'Pedro',
      'Laura',
    ]);
    expect(receiveOnlyOf(f.config).map((person) => person.name)).toEqual(['Marta', 'Nora']);
    for (const { payload } of payloads) {
      expect(payload.assignments.map((assignment) => assignment.flavour)).toEqual([
        'classic',
        'kids',
      ]);
    }
  });

  it('keeps the config order of people, whatever the draw', () => {
    const f = family({ A: ['Ana'], B: ['Luis'], C: ['Pedro'], D: ['Laura'], E: ['Sofía'] });
    f.config.draws.push(f.classic(undefined, { singleLoop: true }));
    for (let seed = 1; seed <= 20; seed += 1) {
      const outcome = runEvent(f.config, seededRng(seed));
      if (!outcome.ok) {
        throw new Error('Possible');
      }
      expect(
        buildPayloads(details, f.config, outcome.results).map((payload) => payload.giverName),
      ).toEqual(['Ana', 'Luis', 'Pedro', 'Laura', 'Sofía']);
    }
  });
});
