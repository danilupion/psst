import type { FastifyReply } from 'fastify';

/**
 * Response headers. Pages: a strict CSP (scripts, styles, fonts and connections from this origin only: no inline
 * script, no third party), and no Referer ever, so the page's URL goes nowhere. The API: data, never a page.
 */
export const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const API_CSP = "default-src 'none'; frame-ancestors 'none'";

const COMMON: Readonly<Record<string, string>> = {
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  // Browsers ignore it over plain http (local runs); behind the HTTPS proxy it pins https.
  'strict-transport-security': 'max-age=31536000',
  // Links are private: nothing here is for search engines.
  'x-robots-tag': 'noindex, nofollow',
};

export const commonHeaders = (reply: FastifyReply): FastifyReply => reply.headers(COMMON);
