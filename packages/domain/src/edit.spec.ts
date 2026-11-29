import { describe, expect, it } from 'vitest';

import { emptyConfig, type EventConfig, type KidsDraw } from './config.js';
import {
  addDraw,
  addExclusion,
  addHousehold,
  addPerson,
  removeHousehold,
  removePerson,
  setUnit,
  toggleKid,
  toggleParticipant,
  updatePerson,
} from './edit.js';
import { integrityIssues } from './validate.js';

const pipe = (...edits: Array<(config: EventConfig) => EventConfig>): EventConfig =>
  edits.reduce((config, edit) => edit(config), emptyConfig());

const base = () =>
  pipe(
    addHousehold('Casa Ríos', 'h1'),
    addHousehold('Casa Soto', 'h2'),
    addPerson({ name: 'Ana', householdId: 'h1', kind: 'adult' }, 'ana'),
    addPerson({ name: 'Luis', householdId: 'h1', kind: 'adult' }, 'luis'),
    addPerson({ name: 'Marta', householdId: 'h1', kind: 'kid' }, 'marta'),
    addPerson({ name: 'Pedro', householdId: 'h2', kind: 'adult' }, 'pedro'),
    addDraw('classic', 'd1'),
    addDraw('kids', 'd2'),
  );

const kids = (config: EventConfig): KidsDraw => config.draws[1] as KidsDraw;

describe('edits', () => {
  it('sets defaults from kind: adults give, households buy together, kids receive', () => {
    const config = base();
    expect(config.draws[0]).toMatchObject({
      name: 'Sorteo de adultos',
      participants: ['ana', 'luis', 'pedro'],
    });
    expect(kids(config)).toMatchObject({ units: [['ana', 'luis'], ['pedro']], kids: ['marta'] });

    // People added after the draws join them the same way.
    const later = pipe(
      () => config,
      addPerson({ name: 'Laura', householdId: 'h2', kind: 'adult' }, 'laura'),
      addPerson({ name: 'Nora', householdId: 'h2', kind: 'kid' }, 'nora'),
    );
    expect(later.draws[0]).toMatchObject({ participants: ['ana', 'luis', 'pedro', 'laura'] });
    expect(kids(later)).toMatchObject({
      units: [
        ['ana', 'luis'],
        ['pedro', 'laura'],
      ],
      kids: ['marta', 'nora'],
    });
  });

  it('re-applies the defaults when a kind changes', () => {
    const config = updatePerson('marta', { kind: 'adult' })(base());
    expect(config.draws[0]).toMatchObject({ participants: ['ana', 'luis', 'pedro', 'marta'] });
    expect(kids(config)).toMatchObject({ units: [['ana', 'luis', 'marta'], ['pedro']], kids: [] });
  });

  it('removes a person from everything', () => {
    const config = pipe(() => base(), addExclusion('ana', 'pedro', true), removePerson('pedro'));
    expect(config.exclusions).toEqual([]);
    expect(config.draws[0]).toMatchObject({ participants: ['ana', 'luis'] });
    expect(kids(config).units).toEqual([['ana', 'luis']]);
    expect(integrityIssues(config)).toEqual([]);
    const gone = removeHousehold('h1')(config);
    expect(gone.people).toEqual([]);
    expect(gone.households.map((household) => household.id)).toEqual(['h2']);
  });

  it('moves givers between units and keeps givers and kids apart', () => {
    let config = setUnit('d2', 'luis', 'new')(base());
    expect(kids(config).units).toEqual([['ana'], ['pedro'], ['luis']]);
    config = setUnit('d2', 'luis', 1)(config);
    expect(kids(config).units).toEqual([['ana'], ['pedro', 'luis']]);
    config = setUnit('d2', 'ana', 'none')(config);
    expect(kids(config).units).toEqual([['pedro', 'luis']]);
    config = toggleKid('d2', 'pedro')(config);
    expect(kids(config)).toMatchObject({ units: [['luis']], kids: ['marta', 'pedro'] });
    expect(integrityIssues(config)).toEqual([]);
  });

  it('keeps participants in the config order and merges duplicate exclusions', () => {
    let config = toggleParticipant('d1', 'ana')(base());
    expect(config.draws[0]).toMatchObject({ participants: ['luis', 'pedro'] });
    config = toggleParticipant('d1', 'ana')(config);
    expect(config.draws[0]).toMatchObject({ participants: ['ana', 'luis', 'pedro'] });
    config = pipe(
      () => config,
      addExclusion('ana', 'pedro', false, 'x1'),
      addExclusion('ana', 'pedro', true, 'x2'),
    );
    expect(config.exclusions).toEqual([{ id: 'x1', from: 'ana', to: 'pedro', twoWay: true }]);
    expect(addExclusion('ana', 'ana', false)(config)).toBe(config);
  });

  it('names a second draw of a flavour apart from the first', () => {
    expect(addDraw('classic', 'd3')(base()).draws[2]?.name).toBe('Sorteo de adultos 2');
  });
});
