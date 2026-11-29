import { describe, expect, it } from 'vitest';

import { eventConfigSchema, eventDetailsSchema, isIsoDate } from './config.js';
import { joinNames, nameKey } from './names.js';
import { family } from './testing/family.js';
import { integrityIssues, readinessIssues } from './validate.js';

describe('integrityIssues', () => {
  it('accepts a consistent config', () => {
    const f = family({ 'Casa Ríos': ['Ana', 'Luis', '*Marta'], 'Casa Soto': ['Pedro'] });
    f.config.draws.push(f.classic(), f.kidsDraw());
    f.config.exclusions.push(f.exclude('Ana', 'Pedro'));
    expect(integrityIssues(f.config)).toEqual([]);
    expect(eventConfigSchema.safeParse(f.config).success).toBe(true);
  });

  it('refuses dangling references and people twice in a draw', () => {
    const f = family({ 'Casa Ríos': ['Ana', 'Luis', '*Marta'], 'Casa Soto': ['Pedro'] });
    f.config.draws.push(f.kidsDraw([['Ana', 'Luis'], ['Luis']]));
    f.config.exclusions.push({ id: 'x', from: 'nobody', to: f.id('Ana'), twoWay: false });
    f.config.people.push({ id: 'p9', name: 'Lola', householdId: 'h9', kind: 'adult' });
    expect(integrityIssues(f.config).map((issue) => issue.message)).toEqual([
      'Lola está en un hogar que no existe.',
      'Una exclusión menciona a alguien que ya no está en el evento.',
      'En «Regalos de los niños», cada persona puede estar en un solo grupo, y quien regala no puede estar también entre los niños.',
    ]);
  });
});

describe('readinessIssues', () => {
  it('asks for distinct names, enough participants and a draw', () => {
    const f = family({ 'Casa Ríos': ['Ana', 'ana'], 'Casa Soto': ['Pedro'] });
    expect(readinessIssues(f.config).map((issue) => issue.message)).toEqual([
      'Añade al menos un sorteo.',
      'Hay dos personas que se llaman «Ana»: ponles nombres distintos para que nadie se confunda.',
    ]);
    f.config.draws.push(f.classic(['Pedro']));
    expect(readinessIssues(f.config).map((issue) => issue.message)).toContain(
      '«Sorteo de adultos» necesita al menos 2 participantes.',
    );
  });
});

describe('details', () => {
  it('trims, empties optional fields to null, and checks dates', () => {
    expect(
      eventDetailsSchema.parse({ name: '  Navidad ', date: '2026-12-24', budget: ' ', notes: '' }),
    ).toEqual({
      name: 'Navidad',
      date: '2026-12-24',
      budget: null,
      notes: null,
    });
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(
      eventDetailsSchema.safeParse({ name: '', date: null, budget: null, notes: null }).success,
    ).toBe(false);
  });
});

describe('names', () => {
  it('joins names the Spanish way', () => {
    expect(joinNames([])).toBe('');
    expect(joinNames(['Ana'])).toBe('Ana');
    expect(joinNames(['Ana', 'Luis'])).toBe('Ana y Luis');
    expect(joinNames(['Ana', 'Luis', 'Isabel'])).toBe('Ana, Luis e Isabel');
    expect(joinNames(['Ana', 'Íñigo'])).toBe('Ana e Íñigo');
    expect(joinNames(['Ana', 'Hilario'])).toBe('Ana e Hilario');
    expect(joinNames(['Ana', 'Iago'])).toBe('Ana y Iago');
  });

  it('treats case, accents and spacing as the same name', () => {
    expect(nameKey(' Sofía  López ')).toBe(nameKey('sofia lopez'));
    expect(nameKey('Ana')).not.toBe(nameKey('Anna'));
  });
});
