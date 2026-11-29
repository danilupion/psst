import { type Draw, type EventConfig, giversOfDraw, receiversOfDraw } from './config.js';
import { nameKey } from './names.js';

/**
 * Checks on a config, in two kinds:
 *
 * - integrity: references that must hold for the config to make sense at all (a person's household exists, a draw
 *   names only people of the event, nobody is twice in a draw). The server refuses to store a config with any.
 * - readiness: what still stands between the config and a draw (a draw with one participant, two people with the
 *   same name). Normal while editing; the draw button waits until there are none.
 *
 * Messages are in Spanish, for the organizer.
 */
export interface Issue {
  /** The draw the issue is about, or undefined for the event as a whole. */
  drawId?: string;
  message: string;
}

const duplicates = (ids: readonly string[]): boolean => new Set(ids).size !== ids.length;

export const integrityIssues = (config: EventConfig): Issue[] => {
  const issues: Issue[] = [];
  const households = new Set(config.households.map((household) => household.id));
  const people = new Set(config.people.map((person) => person.id));

  if (duplicates(config.households.map((household) => household.id))) {
    issues.push({ message: 'Hay hogares repetidos.' });
  }
  if (duplicates(config.people.map((person) => person.id))) {
    issues.push({ message: 'Hay personas repetidas.' });
  }
  if (duplicates(config.draws.map((draw) => draw.id))) {
    issues.push({ message: 'Hay sorteos repetidos.' });
  }
  if (duplicates(config.exclusions.map((exclusion) => exclusion.id))) {
    issues.push({ message: 'Hay exclusiones repetidas.' });
  }
  for (const person of config.people) {
    if (!households.has(person.householdId)) {
      issues.push({ message: `${person.name} está en un hogar que no existe.` });
    }
  }
  for (const exclusion of config.exclusions) {
    if (!people.has(exclusion.from) || !people.has(exclusion.to)) {
      issues.push({ message: 'Una exclusión menciona a alguien que ya no está en el evento.' });
    } else if (exclusion.from === exclusion.to) {
      issues.push({ message: 'Una exclusión no puede ser de una persona consigo misma.' });
    }
  }
  for (const draw of config.draws) {
    const everyone = [...giversOfDraw(draw), ...(draw.flavour === 'kids' ? draw.kids : [])];
    if (everyone.some((personId) => !people.has(personId))) {
      issues.push({
        drawId: draw.id,
        message: `«${draw.name}» menciona a alguien que ya no está en el evento.`,
      });
    }
    if (duplicates(everyone)) {
      issues.push({
        drawId: draw.id,
        message:
          draw.flavour === 'kids'
            ? `En «${draw.name}», cada persona puede estar en un solo grupo, y quien regala no puede estar también entre los niños.`
            : `En «${draw.name}» hay participantes repetidos.`,
      });
    }
  }
  return issues;
};

const drawReadiness = (draw: Draw): Issue[] => {
  if (draw.flavour === 'classic') {
    return draw.participants.length < 2
      ? [{ drawId: draw.id, message: `«${draw.name}» necesita al menos 2 participantes.` }]
      : [];
  }
  const issues: Issue[] = [];
  if (draw.units.length === 0) {
    issues.push({
      drawId: draw.id,
      message: `«${draw.name}» necesita al menos una persona que regale.`,
    });
  }
  if (draw.kids.length === 0) {
    issues.push({
      drawId: draw.id,
      message: `«${draw.name}» necesita al menos un niño que reciba.`,
    });
  }
  return issues;
};

export const readinessIssues = (config: EventConfig): Issue[] => {
  const issues: Issue[] = [];
  if (config.draws.length === 0) {
    issues.push({ message: 'Añade al menos un sorteo.' });
  }

  // Results show names, so two people called the same would be confused with each other.
  const seen = new Map<string, string>();
  const reported = new Set<string>();
  for (const person of config.people) {
    const key = nameKey(person.name);
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, person.name);
    } else if (!reported.has(key)) {
      reported.add(key);
      issues.push({
        message: `Hay dos personas que se llaman «${first}»: ponles nombres distintos para que nadie se confunda.`,
      });
    }
  }

  const drawNames = new Set<string>();
  for (const draw of config.draws) {
    const key = nameKey(draw.name);
    if (drawNames.has(key)) {
      issues.push({ drawId: draw.id, message: `Hay dos sorteos que se llaman «${draw.name}».` });
    }
    drawNames.add(key);
    issues.push(...drawReadiness(draw));
  }

  const inSomeDraw = new Set(
    config.draws.flatMap((draw) => [...giversOfDraw(draw), ...receiversOfDraw(draw)]),
  );
  if (config.draws.length > 0 && inSomeDraw.size === 0) {
    issues.push({ message: 'Ningún sorteo tiene participantes.' });
  }
  return issues;
};
