import { fromBase64Url, fromUtf8, isBase64UrlOf, randomBytes, toBase64Url, utf8 } from './bytes.js';
import { type Payload, payloadSchema } from './payload.js';

/**
 * Envelopes: one giver's payload, encrypted in the organizer's browser with WebCrypto under a fresh random 256-bit
 * AES-GCM key. The server gets the envelope id, the IV and the ciphertext; the key travels only in the link's
 * fragment (https://host/s/<id>#<key>), which browsers never send to a server.
 *
 * - Every envelope of a draw is padded to the same length (whole blocks), so ciphertext sizes don't tell a long name
 *   from a short one.
 * - The envelope id is the associated data: a ciphertext only opens under its own id, so it can't be passed off as
 *   another envelope's.
 */
export const ENVELOPE_ID_BYTES = 16;
export const KEY_BYTES = 32;
export const IV_BYTES = 12;
export const PAD_BLOCK = 512;
/** Past this a payload is no family's: refuse rather than send it. */
export const MAX_PLAINTEXT_BYTES = 32 * 1024;
const TAG_BYTES = 16;
export const MAX_CIPHERTEXT_BYTES = MAX_PLAINTEXT_BYTES + TAG_BYTES;

export interface SealedEnvelope {
  envelopeId: string;
  /** The link's fragment: never sent to the server. */
  key: string;
  iv: string;
  ciphertext: string;
}

export class EnvelopeError extends Error {
  constructor(readonly reason: 'malformed' | 'undecryptable') {
    super(
      reason === 'malformed' ? 'Malformed envelope' : 'The envelope does not open with this key',
    );
  }
}

export const isEnvelopeId = (value: string): boolean => isBase64UrlOf(value, ENVELOPE_ID_BYTES);
export const isEnvelopeKey = (value: string): boolean => isBase64UrlOf(value, KEY_BYTES);
export const isIv = (value: string): boolean => isBase64UrlOf(value, IV_BYTES);

const associatedData = (envelopeId: string): Uint8Array<ArrayBuffer> =>
  utf8(`amigo-invisible/envelope/v1/${envelopeId}`);

const aesKey = (raw: Uint8Array<ArrayBuffer>, usage: 'decrypt' | 'encrypt'): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [usage]);

/** The common plaintext length for a set of payloads: the longest, rounded up to whole blocks. */
export const paddedLength = (plaintexts: readonly Uint8Array[]): number => {
  const longest = Math.max(0, ...plaintexts.map((plaintext) => plaintext.length));
  return Math.max(PAD_BLOCK, Math.ceil(longest / PAD_BLOCK) * PAD_BLOCK);
};

/** JSON, then spaces up to `length`: JSON.parse ignores trailing whitespace, so no length prefix is needed. */
export const encodePayload = (payload: Payload, length: number): Uint8Array<ArrayBuffer> => {
  const json = utf8(JSON.stringify(payload));
  if (json.length > length || length > MAX_PLAINTEXT_BYTES) {
    throw new Error('Payload too large');
  }
  const padded = new Uint8Array(length).fill(0x20);
  padded.set(json);
  return padded;
};

const seal = async (plaintext: Uint8Array<ArrayBuffer>): Promise<SealedEnvelope> => {
  const envelopeId = toBase64Url(randomBytes(ENVELOPE_ID_BYTES));
  const raw = randomBytes(KEY_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await aesKey(raw, 'encrypt');
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: associatedData(envelopeId) },
    key,
    plaintext,
  );
  return {
    envelopeId,
    key: toBase64Url(raw),
    iv: toBase64Url(iv),
    ciphertext: toBase64Url(new Uint8Array(ciphertext)),
  };
};

/** Seals every payload of a draw, all padded to the same length. Same order as `payloads`. */
export const sealPayloads = async (payloads: readonly Payload[]): Promise<SealedEnvelope[]> => {
  const length = paddedLength(payloads.map((payload) => utf8(JSON.stringify(payload))));
  return Promise.all(payloads.map((payload) => seal(encodePayload(payload, length))));
};

export const openEnvelope = async ({
  envelopeId,
  key,
  iv,
  ciphertext,
}: Omit<SealedEnvelope, 'key'> & { key: string }): Promise<Payload> => {
  if (!isEnvelopeId(envelopeId) || !isEnvelopeKey(key) || !isIv(iv)) {
    throw new EnvelopeError('malformed');
  }
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64Url(ciphertext);
  } catch {
    throw new EnvelopeError('malformed');
  }
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64Url(iv), additionalData: associatedData(envelopeId) },
      await aesKey(fromBase64Url(key), 'decrypt'),
      bytes,
    );
  } catch {
    throw new EnvelopeError('undecryptable');
  }
  try {
    return payloadSchema.parse(JSON.parse(fromUtf8(new Uint8Array(plaintext))));
  } catch {
    throw new EnvelopeError('malformed');
  }
};

/** A giver's link. The key goes in the fragment, which never leaves the browser. */
export const envelopeLink = (origin: string, envelopeId: string, key: string): string =>
  `${origin}/s/${envelopeId}#${key}`;
