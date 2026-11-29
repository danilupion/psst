/**
 * A coarse label for the device that opened an envelope: operating system and browser family, such as
 * "iPhone · Safari". Enough for a participant to tell "that was me" from "that wasn't"; never a version, a model or
 * anything else that would single a device out. The User-Agent itself is not stored.
 */
const SYSTEMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/iPhone|iPod/u, 'iPhone'],
  [/iPad/u, 'iPad'],
  [/Android/u, 'Android'],
  [/CrOS/u, 'ChromeOS'],
  [/Windows/u, 'Windows'],
  [/Macintosh|Mac OS X/u, 'Mac'],
  [/Linux/u, 'Linux'],
];

// Order matters: most browsers also claim to be Safari, and Chrome's relatives also claim to be Chrome.
const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/FBAN|FBAV|FB_IAB/u, 'Facebook'],
  [/Instagram/u, 'Instagram'],
  [/WhatsApp/u, 'WhatsApp'],
  [/EdgA?\/|EdgiOS/u, 'Edge'],
  [/SamsungBrowser/u, 'Samsung Internet'],
  [/OPR\/|OPiOS|Opera/u, 'Opera'],
  [/FxiOS|Firefox\//u, 'Firefox'],
  [/; wv\)/u, 'WebView'],
  [/CriOS|Chrome\/|Chromium\//u, 'Chrome'],
  [/Safari\//u, 'Safari'],
];

const match = (
  agent: string,
  table: ReadonlyArray<readonly [RegExp, string]>,
): string | undefined => table.find(([pattern]) => pattern.test(agent))?.[1];

export const deviceLabel = (userAgent: string | undefined): string => {
  if (!userAgent) {
    return 'Dispositivo desconocido';
  }
  const system = match(userAgent, SYSTEMS) ?? 'Otro sistema';
  const browser = match(userAgent, BROWSERS) ?? 'otro navegador';
  return `${system} · ${browser}`;
};
