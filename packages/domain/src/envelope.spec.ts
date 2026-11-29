import { describe, expect, it } from 'vitest';

import { fromBase64Url, isBase64UrlOf, randomBytes, toBase64Url } from './bytes.js';
import {
  ENVELOPE_ID_BYTES,
  EnvelopeError,
  envelopeLink,
  isEnvelopeKey,
  IV_BYTES,
  KEY_BYTES,
  openEnvelope,
  PAD_BLOCK,
  sealPayloads,
} from './envelope.js';
import { type Payload } from './payload.js';
import { cryptoRng } from './random.js';
import { drawAndSeal, uploadOf } from './seal.js';
import { family } from './testing/family.js';

const payload = (giver: string, receiver: string): Payload => ({
  v: 1,
  event: {
    name: 'Navidad 2026 familia',
    date: '2026-12-24',
    budget: '30 €',
    notes: 'Cena en casa de la abuela',
  },
  giver,
  assignments: [{ draw: 'Sorteo de adultos', flavour: 'classic', receiver }],
});

describe('base64url', () => {
  it('round-trips any bytes, without padding or URL-unsafe characters', () => {
    for (let length = 0; length < 70; length += 1) {
      const bytes = randomBytes(length);
      const text = toBase64Url(bytes);
      expect(text).toMatch(/^[\w-]*$/u);
      expect(fromBase64Url(text)).toEqual(bytes);
    }
    expect(() => fromBase64Url('abc+')).toThrow();
    expect(() => fromBase64Url('a')).toThrow();
    expect(isBase64UrlOf(toBase64Url(randomBytes(16)), 16)).toBe(true);
    expect(isBase64UrlOf(toBase64Url(randomBytes(15)), 16)).toBe(false);
  });
});

describe('envelopes', () => {
  it('round-trips a payload through encryption with the key from the link', async () => {
    const [sealed] = await sealPayloads([payload('Ana', 'Luis')]);
    if (!sealed) {
      throw new Error('Sealed');
    }
    expect(fromBase64Url(sealed.envelopeId)).toHaveLength(ENVELOPE_ID_BYTES);
    expect(fromBase64Url(sealed.key)).toHaveLength(KEY_BYTES);
    expect(fromBase64Url(sealed.iv)).toHaveLength(IV_BYTES);
    expect(isEnvelopeKey(sealed.key)).toBe(true);
    await expect(openEnvelope(sealed)).resolves.toEqual(payload('Ana', 'Luis'));
    const link = envelopeLink('https://amigo.example.test', sealed.envelopeId, sealed.key);
    expect(link).toBe(`https://amigo.example.test/s/${sealed.envelopeId}#${sealed.key}`);
  });

  it('keeps names out of the ciphertext, and pads every envelope of a draw to the same length', async () => {
    const sealed = await sealPayloads([
      payload('Ana', 'Bo'),
      payload('Bo', 'Maximiliano de la Concepción'),
      payload('Maximiliano de la Concepción', 'Ana'),
    ]);
    const lengths = new Set(sealed.map((envelope) => fromBase64Url(envelope.ciphertext).length));
    expect(lengths.size).toBe(1);
    const [length] = lengths;
    // A whole number of blocks, plus the 16-byte GCM tag.
    expect(((length ?? 0) - 16) % PAD_BLOCK).toBe(0);
    for (const envelope of sealed) {
      const raw = new TextDecoder('latin1').decode(fromBase64Url(envelope.ciphertext));
      expect(raw).not.toContain('Maximiliano');
      expect(envelope.ciphertext).not.toContain('Ana');
    }
    // Every envelope has its own key, IV and id.
    expect(new Set(sealed.map((envelope) => envelope.key)).size).toBe(3);
    expect(new Set(sealed.map((envelope) => envelope.iv)).size).toBe(3);
    expect(new Set(sealed.map((envelope) => envelope.envelopeId)).size).toBe(3);
  });

  it('refuses a tampered ciphertext, a wrong key, and a ciphertext moved to another envelope', async () => {
    const [first, second] = await sealPayloads([payload('Ana', 'Luis'), payload('Luis', 'Ana')]);
    if (!first || !second) {
      throw new Error('Sealed');
    }
    const bytes = fromBase64Url(first.ciphertext);
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    await expect(openEnvelope({ ...first, ciphertext: toBase64Url(bytes) })).rejects.toThrow(
      EnvelopeError,
    );
    await expect(openEnvelope({ ...first, key: second.key })).rejects.toMatchObject({
      reason: 'undecryptable',
    });
    // The server swapping two envelopes' contents: the id is bound in, so neither opens.
    await expect(
      openEnvelope({ ...second, ciphertext: first.ciphertext, iv: first.iv, key: first.key }),
    ).rejects.toMatchObject({ reason: 'undecryptable' });
    await expect(openEnvelope({ ...first, key: 'short' })).rejects.toMatchObject({
      reason: 'malformed',
    });
  });

  it('seals a whole event without uploading any key', async () => {
    const f = family({ 'Casa Ríos': ['Ana', 'Luis'], 'Casa Soto': ['Pedro', 'Laura'] });
    f.config.draws.push(f.classic());
    const details = { name: 'Navidad', date: null, budget: null, notes: null };
    const outcome = await drawAndSeal(details, f.config, cryptoRng());
    if (!outcome.ok) {
      throw new Error('Possible');
    }
    expect(outcome.givers.map((giver) => giver.giverName)).toEqual([
      'Ana',
      'Luis',
      'Pedro',
      'Laura',
    ]);
    for (const giver of outcome.givers) {
      const upload = uploadOf(giver);
      expect(upload).not.toHaveProperty('key');
      expect(JSON.stringify(upload)).not.toContain(giver.key);
      const opened = await openEnvelope(giver);
      expect(opened.giver).toBe(giver.giverName);
      const [assignment] = opened.assignments;
      expect(assignment?.flavour === 'classic' && ['Ana', 'Luis', 'Pedro', 'Laura']).toContain(
        assignment?.flavour === 'classic' ? assignment.receiver : '',
      );
    }
  });
});
