/** Spanish wording helpers shared by the explanations and the UI. */

/** "y", or "e" before an /i/ sound: "Ana e Isabel", but "Luis y Hierro" (a diphthong keeps "y"). */
const conjunctionBefore = (word: string): string =>
  /^h?[ií](?![aeiouáéíóú])/iu.test(word) ? 'e' : 'y';

/** "Ana", "Ana y Luis", "Ana, Luis e Isabel". */
export const joinNames = (names: readonly string[]): string => {
  if (names.length <= 1) {
    return names[0] ?? '';
  }
  const last = names.at(-1) ?? '';
  return `${names.slice(0, -1).join(', ')} ${conjunctionBefore(last)} ${last}`;
};

/** Two names are the same person's to a reader if they differ only in case, accents or spacing. */
export const nameKey = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLocaleLowerCase('es');

/** "1 persona", "3 personas". */
export const count = (n: number, singular: string, plural: string): string =>
  `${n} ${n === 1 ? singular : plural}`;
