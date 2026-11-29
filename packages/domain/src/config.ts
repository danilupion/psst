import { z } from 'zod';

/**
 * An event's details and its config: who takes part, where they live, who must not give to whom, and the draws. This
 * is what the server stores (events.config_json) so the organizer can edit and draw again. It never holds a result.
 */
export const LIMITS = {
  eventName: 80,
  budget: 40,
  notes: 1000,
  name: 40,
  people: 100,
  households: 100,
  exclusions: 300,
  draws: 8,
} as const;

const ID = /^[\w-]{1,32}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** A calendar date as YYYY-MM-DD, checked for being a real day. */
export const isIsoDate = (value: string): boolean => {
  if (!DATE.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const id = z.string().regex(ID);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === '' ? null : value));

export const eventDetailsSchema = z.object({
  name: text(LIMITS.eventName),
  date: z.string().refine(isIsoDate).nullable(),
  budget: optionalText(LIMITS.budget),
  notes: optionalText(LIMITS.notes),
});

export const householdSchema = z.object({ id, name: text(LIMITS.name) });

export const personSchema = z.object({
  id,
  name: text(LIMITS.name),
  householdId: id,
  kind: z.enum(['adult', 'kid']),
});

export const exclusionSchema = z.object({ id, from: id, to: id, twoWay: z.boolean() });

export const classicDrawSchema = z.object({
  id,
  name: text(LIMITS.name),
  flavour: z.literal('classic'),
  participants: z.array(id).max(LIMITS.people),
  singleLoop: z.boolean(),
  householdRule: z.boolean(),
});

export const kidsDrawSchema = z.object({
  id,
  name: text(LIMITS.name),
  flavour: z.literal('kids'),
  /** Giver units: people who buy together. Each unit is one giver for the balancing. */
  units: z.array(z.array(id).min(1).max(LIMITS.people)).max(LIMITS.people),
  kids: z.array(id).max(LIMITS.people),
  householdRule: z.boolean(),
});

export const drawSchema = z.discriminatedUnion('flavour', [classicDrawSchema, kidsDrawSchema]);

export const eventConfigSchema = z.object({
  households: z.array(householdSchema).max(LIMITS.households),
  people: z.array(personSchema).max(LIMITS.people),
  exclusions: z.array(exclusionSchema).max(LIMITS.exclusions),
  draws: z.array(drawSchema).max(LIMITS.draws),
});

export type ClassicDraw = z.infer<typeof classicDrawSchema>;
export type Draw = z.infer<typeof drawSchema>;
export type EventConfig = z.infer<typeof eventConfigSchema>;
export type EventDetails = z.infer<typeof eventDetailsSchema>;
export type Exclusion = z.infer<typeof exclusionSchema>;
export type Household = z.infer<typeof householdSchema>;
export type KidsDraw = z.infer<typeof kidsDrawSchema>;
export type Kind = Person['kind'];
export type Person = z.infer<typeof personSchema>;

export const emptyConfig = (): EventConfig => ({
  households: [],
  people: [],
  exclusions: [],
  draws: [],
});

/** Everyone who gives in a draw: a classic draw's participants, a kids draw's unit members. */
export const giversOfDraw = (draw: Draw): string[] =>
  draw.flavour === 'classic' ? draw.participants : draw.units.flat();

/** Everyone who receives in a draw. */
export const receiversOfDraw = (draw: Draw): string[] =>
  draw.flavour === 'classic' ? draw.participants : draw.kids;

/**
 * Everyone who gives in at least one draw, in the config's order of people (never in a result's order): each of them
 * gets one link for the whole event.
 */
export const giversOf = (config: EventConfig): Person[] => {
  const giving = new Set(config.draws.flatMap(giversOfDraw));
  return config.people.filter((person) => giving.has(person.id));
};

/** People who only receive (small kids, say): they get no link. */
export const receiveOnlyOf = (config: EventConfig): Person[] => {
  const giving = new Set(config.draws.flatMap(giversOfDraw));
  const receiving = new Set(config.draws.flatMap(receiversOfDraw));
  return config.people.filter((person) => receiving.has(person.id) && !giving.has(person.id));
};
