import type { ClassicDraw, EventConfig, Exclusion, KidsDraw, Person } from '../config.js';

/**
 * Builds configs for tests from names: `family({ 'Casa Ríos': ['Ana', 'Luis', '*Marta'] })`, where a leading `*`
 * marks a kid. Ids are derived from the order, so they are stable across runs. Fictional names only.
 */
export interface Family {
  config: EventConfig;
  /** A person's id by name. */
  id: (name: string) => string;
  adults: () => string[];
  kids: () => string[];
  classic: (participants?: string[], options?: Partial<ClassicDraw>) => ClassicDraw;
  kidsDraw: (units?: string[][], kids?: string[], options?: Partial<KidsDraw>) => KidsDraw;
  exclude: (from: string, to: string, twoWay?: boolean) => Exclusion;
}

export const family = (households: Record<string, string[]>): Family => {
  const config: EventConfig = { households: [], people: [], exclusions: [], draws: [] };
  Object.entries(households).forEach(([householdName, members], householdIndex) => {
    const householdId = `h${householdIndex + 1}`;
    config.households.push({ id: householdId, name: householdName });
    for (const member of members) {
      const kid = member.startsWith('*');
      config.people.push({
        id: `p${config.people.length + 1}`,
        name: kid ? member.slice(1) : member,
        householdId,
        kind: kid ? 'kid' : 'adult',
      });
    }
  });
  const byName = new Map(config.people.map((person) => [person.name, person]));
  const id = (name: string): string => {
    const person = byName.get(name);
    if (!person) {
      throw new Error(`No ${name} in this family`);
    }
    return person.id;
  };
  const ofKind = (kind: Person['kind']): string[] =>
    config.people.filter((person) => person.kind === kind).map((person) => person.name);
  let counter = 0;
  const nextId = (prefix: string): string => {
    counter += 1;
    return `${prefix}${counter}`;
  };
  return {
    config,
    id,
    adults: () => ofKind('adult'),
    kids: () => ofKind('kid'),
    classic: (participants = ofKind('adult'), options = {}) => ({
      id: nextId('d'),
      name: 'Sorteo de adultos',
      flavour: 'classic',
      participants: participants.map(id),
      singleLoop: false,
      householdRule: true,
      ...options,
    }),
    kidsDraw: (units, kids = ofKind('kid'), options = {}) => ({
      id: nextId('d'),
      name: 'Regalos de los niños',
      flavour: 'kids',
      // By default, each household's adults buy together.
      units:
        units?.map((unit) => unit.map(id)) ??
        config.households
          .map((household) =>
            config.people
              .filter((person) => person.householdId === household.id && person.kind === 'adult')
              .map((person) => person.id),
          )
          .filter((unit) => unit.length > 0),
      kids: kids.map(id),
      householdRule: true,
      ...options,
    }),
    exclude: (from, to, twoWay = false) => ({
      id: nextId('x'),
      from: id(from),
      to: id(to),
      twoWay,
    }),
  };
};
