/**
 * Bytes and their base64url text (RFC 4648 §5, no padding): envelope ids, keys, IVs and ciphertexts travel as this,
 * in URLs and JSON. btoa/atob rather than Uint8Array.fromBase64, which older phones lack.
 */
const BASE64URL = /^[\w-]*$/u;

export const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
};

export const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => {
  if (!BASE64URL.test(text) || text.length % 4 === 1) {
    throw new Error('Not base64url');
  }
  const padded = text
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .padEnd(Math.ceil(text.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

/** The base64url length of `bytes` bytes, unpadded. */
export const base64UrlLength = (bytes: number): number => Math.ceil((bytes * 4) / 3);

/** Whether `text` is the base64url form of exactly `bytes` bytes. */
export const isBase64UrlOf = (text: string, bytes: number): boolean => {
  if (text.length !== base64UrlLength(bytes) || !BASE64URL.test(text)) {
    return false;
  }
  try {
    return fromBase64Url(text).length === bytes;
  } catch {
    return false;
  }
};

export const randomBytes = (length: number): Uint8Array<ArrayBuffer> =>
  crypto.getRandomValues(new Uint8Array(length));

/** A random id for the config's own records (people, households, draws): not a secret, only unique. */
export const randomId = (): string => toBase64Url(randomBytes(9));

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export const utf8 = (text: string): Uint8Array<ArrayBuffer> => encoder.encode(text);
export const fromUtf8 = (bytes: Uint8Array): string => decoder.decode(bytes);
