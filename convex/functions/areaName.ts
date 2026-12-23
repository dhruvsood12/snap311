export const AREA_NAME = /^(?! )(?=.*[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF])[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF .,'&()/:\-]{1,60}(?<! )$/;

export function cleanAreaName(text: unknown): string | null {
  if (typeof text !== 'string') {
    return null;
  }
  const name = text.normalize('NFC').replace(/\u2019/g, "'").replace(/ +/g, ' ');
  return AREA_NAME.test(name) ? name : null;
}
