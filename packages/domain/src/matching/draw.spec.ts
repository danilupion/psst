import { describe, expect, it } from 'vitest';

import { seededRng } from '../random.js';
import { family } from '../testing/family.js';
import { isSingleCycle } from './classic.js';
import { type ClassicResult, type KidsResult, runDraw, runEvent } from './draw.js';

const big = () =>
  family({
    'Casa Ríos': ['Ana', 'Luis', '*Marta', '*Pablo'],
    'Casa Soto': ['Pedro', 'Laura', '*Nora'],
    'Casa Vela': ['Sofía', 'Íñigo'],
    'Piso de Abel': ['Abel'],
  });

describe('runDraw: classic', () => {
  it('never gives within a household, nor against an exclusion, across many draws', () => {
    const f = big();
    f.config.exclusions.push(f.exclude('Ana', 'Pedro'), f.exclude('Sofía', 'Laura', true));
    const draw = f.classic();
    f.config.draws.push(draw);
    const householdOf = new Map(f.config.people.map((person) => [person.id, person.householdId]));
    for (let seed = 1; seed <= 2_000; seed += 1) {
      const outcome = runDraw(f.config, draw, seededRng(seed));
      if (!outcome.ok) {
        throw new Error(outcome.problem.summary);
      }
      const { pairs } = outcome.result as ClassicResult;
      expect(pairs).toHaveLength(7);
      expect(new Set(pairs.map((pair) => pair.receiver)).size).toBe(7);
      for (const { giver, receiver } of pairs) {
        expect(householdOf.get(giver)).not.toBe(householdOf.get(receiver));
        expect([giver, receiver]).not.toEqual([f.id('Ana'), f.id('Pedro')]);
        expect([giver, receiver]).not.toEqual([f.id('Sofía'), f.id('Laura')]);
        expect([giver, receiver]).not.toEqual([f.id('Laura'), f.id('Sofía')]);
      }
    }
  });

  it('makes one chain with «Una sola cadena»', () => {
    const f = big();
    const draw = f.classic(undefined, { singleLoop: true });
    for (let seed = 1; seed <= 500; seed += 1) {
      const outcome = runDraw(f.config, draw, seededRng(seed));
      if (!outcome.ok) {
        throw new Error(outcome.problem.summary);
      }
      const { pairs } = outcome.result as ClassicResult;
      const index = new Map(draw.participants.map((id, position) => [id, position]));
      const receivers = Array<number>(pairs.length).fill(-1);
      for (const { giver, receiver } of pairs) {
        receivers[index.get(giver) ?? 0] = index.get(receiver) ?? 0;
      }
      expect(isSingleCycle(receivers)).toBe(true);
    }
  });

  it('names who has nobody to give to', () => {
    const f = family({ 'Casa Ríos': ['Ana', 'Luis'], 'Casa Soto': ['Pedro'] });
    f.config.exclusions.push(f.exclude('Pedro', 'Ana'), f.exclude('Pedro', 'Luis'));
    const outcome = runDraw(f.config, f.classic(), seededRng(1));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.problem.summary).toBe('No se puede hacer «Sorteo de adultos».');
      expect(outcome.problem.details).toContain(
        'Pedro no tiene a nadie a quien regalar: el resto de participantes son de su hogar o están excluidos.',
      );
    }
  });

  it('names who nobody can give to', () => {
    const f = family({ 'Casa Ríos': ['Ana', 'Luis'], 'Casa Soto': ['Pedro', 'Laura'] });
    f.config.exclusions.push(f.exclude('Pedro', 'Ana'), f.exclude('Laura', 'Ana'));
    const outcome = runDraw(f.config, f.classic(), seededRng(1));
    expect(!outcome.ok && outcome.problem.details).toContain('Nadie puede regalar a Ana.');
  });

  it('explains a household with more than half the participants', () => {
    const f = family({ 'Casa Ríos': ['Ana', 'Luis', 'Marta'], 'Casa Soto': ['Pedro'] });
    const outcome = runDraw(f.config, f.classic(), seededRng(1));
    expect(!outcome.ok && outcome.problem.details).toEqual([
      'El hogar «Casa Ríos» tiene 3 de los 4 participantes: como nadie regala a alguien de su hogar, no hay bastantes personas de fuera para todos.',
    ]);
  });

  it('says the exclusions are too tight, with candidate counts, when nobody is stuck on their own', () => {
    // Four people, everyone can give and be given to, but Ana and Luis can only give to Pedro.
    const f = family({ Ana: ['Ana'], Luis: ['Luis'], Pedro: ['Pedro'], Laura: ['Laura'] });
    f.config.exclusions.push(
      f.exclude('Ana', 'Luis'),
      f.exclude('Ana', 'Laura'),
      f.exclude('Luis', 'Ana'),
      f.exclude('Luis', 'Laura'),
    );
    const outcome = runDraw(f.config, f.classic(), seededRng(1));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.problem.summary).toBe(
        'Las exclusiones de «Sorteo de adultos» son demasiado estrictas: no hay ninguna combinación posible.',
      );
      expect(outcome.problem.details).toEqual([
        'Ana: puede regalar a 1 persona.',
        'Luis: puede regalar a 1 persona.',
        'Pedro: puede regalar a 3 personas.',
        'Laura: puede regalar a 3 personas.',
      ]);
    }
  });

  it('explains a single loop that cannot close, and that the draw works without it', () => {
    // Two couples in different homes, each pair excluded from the other pair but one way round: only swaps remain.
    const f = family({ A: ['Ana'], B: ['Luis'], C: ['Pedro'], D: ['Laura'] });
    f.config.exclusions.push(
      f.exclude('Ana', 'Pedro', true),
      f.exclude('Ana', 'Laura', true),
      f.exclude('Luis', 'Pedro', true),
      f.exclude('Luis', 'Laura', true),
    );
    const loop = runDraw(f.config, f.classic(undefined, { singleLoop: true }), seededRng(1));
    expect(loop.ok).toBe(false);
    if (!loop.ok) {
      expect(loop.problem.summary).toBe(
        'No se puede hacer «Sorteo de adultos» en una sola cadena.',
      );
      expect(loop.problem.details[0]).toMatch(/no pueden enlazar con el resto de la cadena/u);
    }
    expect(runDraw(f.config, f.classic(), seededRng(1)).ok).toBe(true);
  });
});

describe('runDraw: kids', () => {
  it('never gives parents their own kids, and balances the kids', () => {
    const f = big();
    const draw = f.kidsDraw();
    // Units: Ana+Luis, Pedro+Laura, Sofía+Íñigo, Abel. Kids: Marta, Pablo (Ríos), Nora (Soto).
    expect(draw.units).toHaveLength(4);
    const householdOf = new Map(f.config.people.map((person) => [person.id, person.householdId]));
    for (let seed = 1; seed <= 2_000; seed += 1) {
      const outcome = runDraw(f.config, draw, seededRng(seed));
      if (!outcome.ok) {
        throw new Error(outcome.problem.summary);
      }
      const { pairs, units } = outcome.result as KidsResult;
      expect(pairs).toHaveLength(4);
      const perKid = draw.kids.map((kid) => pairs.filter((pair) => pair.kid === kid).length);
      expect(Math.max(...perKid) - Math.min(...perKid)).toBeLessThanOrEqual(1);
      for (const { unit, kid } of pairs) {
        for (const member of units[unit] ?? []) {
          expect(householdOf.get(member)).not.toBe(householdOf.get(kid));
        }
      }
    }
  });

  it('names a unit that can give to no kid, and a kid nobody can give to', () => {
    const f = family({ 'Casa Ríos': ['Ana', 'Luis', '*Marta'], 'Casa Soto': ['Pedro', '*Nora'] });
    f.config.exclusions.push(f.exclude('Pedro', 'Marta'));
    const outcome = runDraw(f.config, f.kidsDraw(), seededRng(1));
    expect(!outcome.ok && outcome.problem.details).toEqual([
      'Pedro no puede regalar a ninguno de los niños: son de su hogar o están excluidos.',
      // Marta's parents can't (household rule) and Pedro is excluded.
      'Nadie puede regalar a Marta.',
    ]);
  });

  it('explains when a unit cannot get its share of kids', () => {
    // 1 unit, 3 kids: the unit gets all three, but is excluded from one.
    const f = family({ 'Casa Ríos': ['Ana', 'Luis'], 'Casa Soto': ['*Marta', '*Nora', '*Pablo'] });
    f.config.exclusions.push(f.exclude('Luis', 'Pablo'));
    const outcome = runDraw(f.config, f.kidsDraw(), seededRng(1));
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.problem.details).toEqual(['Nadie puede regalar a Pablo.']);
    }
    const two = family({
      'Casa Ríos': ['Ana', 'Luis'],
      'Casa Soto': ['Pedro'],
      'Casa Vela': ['*Marta', '*Nora', '*Pablo', '*Lola'],
    });
    two.config.exclusions.push(
      two.exclude('Pedro', 'Marta'),
      two.exclude('Pedro', 'Nora'),
      two.exclude('Pedro', 'Pablo'),
    );
    const short = runDraw(two.config, two.kidsDraw(), seededRng(1));
    expect(!short.ok && short.problem.details).toEqual([
      'Pedro solo puede regalar a 1 niño, pero a cada grupo le tocan al menos 2.',
    ]);
  });
});

describe('runEvent', () => {
  it('runs every draw, or reports the config issues first', () => {
    const f = big();
    f.config.draws.push(f.classic(), f.kidsDraw());
    const outcome = runEvent(f.config, seededRng(1));
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.results.map((result) => result.flavour)).toEqual(['classic', 'kids']);
    }
    const empty = family({ 'Casa Ríos': ['Ana'] });
    expect(runEvent(empty.config, seededRng(1))).toEqual({
      ok: false,
      issues: ['Añade al menos un sorteo.'],
      problems: [],
    });
  });
});
