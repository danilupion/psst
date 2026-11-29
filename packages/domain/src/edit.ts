import type {
  ClassicDraw,
  Draw,
  EventConfig,
  Exclusion,
  Household,
  KidsDraw,
  Kind,
  Person,
} from './config.js';

import { randomId } from './bytes.js';
import { nameKey } from './names.js';

/**
 * Edits to a config, as the organizer's page makes them. Each returns a new config and keeps it consistent: removing
 * a person removes them from every exclusion and draw. A person's kind only sets defaults: adults join the classic
 * draws and their household's unit in the kids draws; kids join the kids draws as receivers.
 */
type Edit = (config: EventConfig) => EventConfig;

const mapDraws = (config: EventConfig, map: (draw: Draw) => Draw): EventConfig => ({
  ...config,
  draws: config.draws.map(map),
});

const withoutPersonInDraw = (draw: Draw, personId: string): Draw =>
  draw.flavour === 'classic'
    ? { ...draw, participants: draw.participants.filter((id) => id !== personId) }
    : {
        ...draw,
        units: draw.units
          .map((unit) => unit.filter((id) => id !== personId))
          .filter((unit) => unit.length > 0),
        kids: draw.kids.filter((id) => id !== personId),
      };

/** Adds `person` to `draw` the way their kind suggests. */
const withDefaults = (config: EventConfig, draw: Draw, person: Person): Draw => {
  if (draw.flavour === 'classic') {
    return person.kind === 'adult' && !draw.participants.includes(person.id)
      ? { ...draw, participants: [...draw.participants, person.id] }
      : draw;
  }
  if (person.kind === 'kid') {
    return draw.kids.includes(person.id) ? draw : { ...draw, kids: [...draw.kids, person.id] };
  }
  if (draw.units.some((unit) => unit.includes(person.id))) {
    return draw;
  }
  const householdOf = new Map(config.people.map((other) => [other.id, other.householdId]));
  const home = draw.units.findIndex(
    (unit) =>
      unit.length > 0 && unit.every((member) => householdOf.get(member) === person.householdId),
  );
  return home === -1
    ? { ...draw, units: [...draw.units, [person.id]] }
    : {
        ...draw,
        units: draw.units.map((unit, index) => (index === home ? [...unit, person.id] : unit)),
      };
};

export const addHousehold =
  (name: string, id = randomId()): Edit =>
  (config) => ({ ...config, households: [...config.households, { id, name }] });

export const renameHousehold =
  (householdId: string, name: string): Edit =>
  (config) => ({
    ...config,
    households: config.households.map((household): Household =>
      household.id === householdId ? { ...household, name } : household,
    ),
  });

export const removePerson =
  (personId: string): Edit =>
  (config) => ({
    ...config,
    people: config.people.filter((person) => person.id !== personId),
    exclusions: config.exclusions.filter(
      (exclusion) => exclusion.from !== personId && exclusion.to !== personId,
    ),
    draws: config.draws.map((draw) => withoutPersonInDraw(draw, personId)),
  });

export const removeHousehold =
  (householdId: string): Edit =>
  (config) => {
    const emptied = config.people
      .filter((person) => person.householdId === householdId)
      .reduce((next, person) => removePerson(person.id)(next), config);
    return {
      ...emptied,
      households: emptied.households.filter((household) => household.id !== householdId),
    };
  };

export const addPerson =
  (fields: { name: string; householdId: string; kind: Kind }, id = randomId()): Edit =>
  (config) => {
    const person: Person = { id, ...fields };
    const next = { ...config, people: [...config.people, person] };
    return mapDraws(next, (draw) => withDefaults(next, draw, person));
  };

export const updatePerson =
  (personId: string, patch: Partial<Pick<Person, 'householdId' | 'kind' | 'name'>>): Edit =>
  (config) => {
    const before = config.people.find((person) => person.id === personId);
    if (!before) {
      return config;
    }
    const after: Person = { ...before, ...patch };
    const next = {
      ...config,
      people: config.people.map((person) => (person.id === personId ? after : person)),
    };
    // A new kind re-applies the defaults for that person.
    return after.kind === before.kind
      ? next
      : mapDraws(next, (draw) => withDefaults(next, withoutPersonInDraw(draw, personId), after));
  };

export const addExclusion =
  (from: string, to: string, twoWay: boolean, id = randomId()): Edit =>
  (config) => {
    if (from === to) {
      return config;
    }
    const same = (exclusion: Exclusion): boolean =>
      (exclusion.from === from && exclusion.to === to) ||
      (exclusion.twoWay && exclusion.from === to && exclusion.to === from);
    const existing = config.exclusions.find(same);
    if (existing) {
      return {
        ...config,
        exclusions: config.exclusions.map((exclusion) =>
          exclusion === existing ? { ...exclusion, twoWay: exclusion.twoWay || twoWay } : exclusion,
        ),
      };
    }
    return { ...config, exclusions: [...config.exclusions, { id, from, to, twoWay }] };
  };

export const removeExclusion =
  (exclusionId: string): Edit =>
  (config) => ({
    ...config,
    exclusions: config.exclusions.filter((exclusion) => exclusion.id !== exclusionId),
  });

const uniqueName = (config: EventConfig, base: string): string => {
  const taken = new Set(config.draws.map((draw) => nameKey(draw.name)));
  if (!taken.has(nameKey(base))) {
    return base;
  }
  let number = 2;
  while (taken.has(nameKey(`${base} ${number}`))) {
    number += 1;
  }
  return `${base} ${number}`;
};

/** A new draw with the defaults its flavour suggests: every adult in a classic draw; households as units for kids. */
export const newDraw = (config: EventConfig, flavour: Draw['flavour'], id = randomId()): Draw => {
  if (flavour === 'classic') {
    const draw: ClassicDraw = {
      id,
      name: uniqueName(config, 'Sorteo de adultos'),
      flavour,
      participants: config.people
        .filter((person) => person.kind === 'adult')
        .map((person) => person.id),
      singleLoop: false,
      householdRule: true,
    };
    return draw;
  }
  const draw: KidsDraw = {
    id,
    name: uniqueName(config, 'Regalos de los niños'),
    flavour,
    units: config.households
      .map((household) =>
        config.people
          .filter((person) => person.householdId === household.id && person.kind === 'adult')
          .map((person) => person.id),
      )
      .filter((unit) => unit.length > 0),
    kids: config.people.filter((person) => person.kind === 'kid').map((person) => person.id),
    householdRule: true,
  };
  return draw;
};

export const addDraw =
  (flavour: Draw['flavour'], id = randomId()): Edit =>
  (config) => ({ ...config, draws: [...config.draws, newDraw(config, flavour, id)] });

export const updateDraw =
  (
    drawId: string,
    patch: Partial<Pick<ClassicDraw, 'householdRule' | 'name' | 'singleLoop'>>,
  ): Edit =>
  (config) =>
    mapDraws(config, (draw) => {
      if (draw.id !== drawId) {
        return draw;
      }
      const { singleLoop, ...common } = patch;
      return draw.flavour === 'classic' && singleLoop !== undefined
        ? { ...draw, ...common, singleLoop }
        : { ...draw, ...common };
    });

export const removeDraw =
  (drawId: string): Edit =>
  (config) => ({ ...config, draws: config.draws.filter((draw) => draw.id !== drawId) });

export const toggleParticipant =
  (drawId: string, personId: string): Edit =>
  (config) =>
    mapDraws(config, (draw) => {
      if (draw.id !== drawId || draw.flavour !== 'classic') {
        return draw;
      }
      const ordered = config.people.map((person) => person.id);
      const participants = draw.participants.includes(personId)
        ? draw.participants.filter((id) => id !== personId)
        : ordered.filter((id) => id === personId || draw.participants.includes(id));
      return { ...draw, participants };
    });

/**
 * Who `personId` gives with in a kids draw: an existing unit (by index), a unit of their own ('new'), or nobody
 * ('none': they don't give in this draw). A giver is never also a kid of the same draw.
 */
export const setUnit =
  (drawId: string, personId: string, target: number | 'new' | 'none'): Edit =>
  (config) =>
    mapDraws(config, (draw) => {
      if (draw.id !== drawId || draw.flavour !== 'kids') {
        return draw;
      }
      const goal = typeof target === 'number' ? target : -1;
      const units = draw.units.map((unit, index) =>
        index === goal
          ? unit.includes(personId)
            ? unit
            : [...unit, personId]
          : unit.filter((id) => id !== personId),
      );
      if (target === 'new') {
        units.push([personId]);
      }
      return {
        ...draw,
        units: units.filter((unit) => unit.length > 0),
        kids: draw.kids.filter((id) => id !== personId),
      };
    });

export const toggleKid =
  (drawId: string, personId: string): Edit =>
  (config) =>
    mapDraws(config, (draw) => {
      if (draw.id !== drawId || draw.flavour !== 'kids') {
        return draw;
      }
      if (draw.kids.includes(personId)) {
        return { ...draw, kids: draw.kids.filter((id) => id !== personId) };
      }
      const ordered = config.people.map((person) => person.id);
      return {
        ...draw,
        units: draw.units
          .map((unit) => unit.filter((id) => id !== personId))
          .filter((unit) => unit.length > 0),
        kids: ordered.filter((id) => id === personId || draw.kids.includes(id)),
      };
    });
