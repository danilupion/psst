import { isIP } from 'node:net';

/**
 * The address a request is rate-limited by, in memory only: never stored, never logged. Behind a proxy
 * (TRUST_PROXY), the last X-Forwarded-For entry, the one the proxy adds; never an earlier one, which a client can
 * write. Otherwise, or without a valid entry, the connection's own address.
 */
export const visitorAddress = (
  forwardedFor: string | string[] | undefined,
  socketAddress: string | undefined,
  trustProxy: boolean,
): string => {
  if (trustProxy) {
    const header = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
    const last = header
      ?.split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== '')
      .at(-1);
    if (last !== undefined && isIP(last) !== 0) {
      return last;
    }
  }
  return socketAddress !== undefined && isIP(socketAddress) !== 0 ? socketAddress : 'unknown';
};
