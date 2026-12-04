export const MAP_TEXT_LIMIT = 200;

export function clipForMap(text: string) {
  return text.slice(0, MAP_TEXT_LIMIT).replace(/[\uD800-\uDBFF]$/, '');
}
