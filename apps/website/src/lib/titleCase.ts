/** Display place names consistently without changing stored values. */
export function titleCasePlace(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase()
    .replace(/(^|[\s'’.-])([\p{L}\p{N}])/gu, (_match, separator: string, letter: string) => `${separator}${letter.toLocaleUpperCase()}`);
}
