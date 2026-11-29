/** Dates and counts, the Spanish way. */
const day = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const time = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });
const long = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const short = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "29 nov 18:02", in the viewer's time zone. */
export const moment = (iso: string): string => {
  const date = new Date(iso);
  return `${day.format(date).replace('.', '')} ${time.format(date)}`;
};

/** "jueves, 24 de diciembre de 2026" for a YYYY-MM-DD date. */
export const longDate = (isoDate: string): string => long.format(new Date(`${isoDate}T00:00:00Z`));

/** "24 de diciembre de 2026". */
export const shortDate = (isoDate: string): string =>
  short.format(new Date(`${isoDate}T00:00:00Z`));

export const times = (n: number): string => (n === 1 ? '1 vez' : `${n} veces`);
