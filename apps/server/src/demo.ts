import { toBase64Url } from '@psst/domain/bytes';
import { type EventConfig } from '@psst/domain/config';
import { createHash, randomBytes } from 'node:crypto';

import { type Store } from './store.js';

/**
 * The demo: a fictional family, ready to draw. It creates the event only (people, households, an exclusion and two
 * draws); the draw itself happens where it always does, in the browser, when you press «Sortear».
 */
export const DEMO_CONFIG: EventConfig = {
  households: [
    { id: 'h1', name: 'Casa de Carmen y Andrés' },
    { id: 'h2', name: 'Casa de Elena y Javier' },
    { id: 'h3', name: 'Los abuelos' },
    { id: 'h4', name: 'Piso de Marcos' },
  ],
  people: [
    { id: 'p1', name: 'Carmen', householdId: 'h1', kind: 'adult' },
    { id: 'p2', name: 'Andrés', householdId: 'h1', kind: 'adult' },
    { id: 'p3', name: 'Lucía', householdId: 'h1', kind: 'kid' },
    { id: 'p4', name: 'Mateo', householdId: 'h1', kind: 'kid' },
    { id: 'p5', name: 'Elena', householdId: 'h2', kind: 'adult' },
    { id: 'p6', name: 'Javier', householdId: 'h2', kind: 'adult' },
    { id: 'p7', name: 'Sara', householdId: 'h2', kind: 'kid' },
    { id: 'p8', name: 'Abuela Rosa', householdId: 'h3', kind: 'adult' },
    { id: 'p9', name: 'Abuelo Paco', householdId: 'h3', kind: 'adult' },
    { id: 'p10', name: 'Marcos', householdId: 'h4', kind: 'adult' },
  ],
  exclusions: [{ id: 'x1', from: 'p10', to: 'p8', twoWay: false }],
  draws: [
    {
      id: 'd1',
      name: 'Sorteo de adultos',
      flavour: 'classic',
      participants: ['p1', 'p2', 'p5', 'p6', 'p8', 'p9', 'p10'],
      singleLoop: false,
      householdRule: true,
    },
    {
      id: 'd2',
      name: 'Regalos de los niños',
      flavour: 'kids',
      units: [['p1', 'p2'], ['p5', 'p6'], ['p8', 'p9'], ['p10']],
      kids: ['p3', 'p4', 'p7'],
      householdRule: true,
    },
  ],
};

/** Creates the demo event and returns its admin link's path and fragment. */
export const seedDemo = async (store: Store, now: Date): Promise<string> => {
  const id = toBase64Url(randomBytes(16));
  const token = toBase64Url(randomBytes(32));
  await store.createEvent(
    id,
    {
      name: 'Navidad 2026 familia (demo)',
      date: '2026-12-24',
      budget: '30 €',
      notes: 'Cena en casa de los abuelos. Los regalos se abren después del postre.',
    },
    DEMO_CONFIG,
    createHash('sha256').update(token).digest(),
    now.toISOString(),
  );
  return `/admin/${id}#${token}`;
};
