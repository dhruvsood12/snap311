import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STACK_SCALE, textScale } from '../src/textScale.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const flat = (text) => text.replace(/\s+/g, ' ');
const number = (text, pattern, what) => {
  const found = text.match(pattern);
  assert.ok(found, `${what} not found`);
  return Number(found[1]);
};

export function tabBarHeight(fontScale, bottomInset) {
  const bar = flat(readFileSync(join(SRC, 'components', 'TabBar.tsx'), 'utf8'));
  assert.match(bar, /const iconSize = Math\.round\(24 \* textScale\(fontScale, CHROME_FONT_SCALE\)\);/);
  assert.match(bar, /<View style=\{\[styles\.dock, \{ paddingBottom: insets\.bottom, backgroundColor: [^}]*\}\]\}>/);
  const tab = bar.match(/ tab: \{([^}]*)\}/)?.[1] ?? '';
  const content =
    2 * number(tab, /paddingVertical: (\d+)/, 'tab paddingVertical') +
    Math.round(24 * textScale(fontScale, 2)) +
    number(tab, /gap: (\d+)/, 'tab gap') +
    number(bar, / text: \{[^}]*lineHeight: (\d+)/, 'tab text lineHeight') * Math.min(Math.max(fontScale, 1), 2);
  return (
    number(bar, /dock: \{[^}]*paddingTop: (\d+)/, 'dock paddingTop') +
    2 * number(bar, /tabs: \{[^}]*padding: (\d+)/, 'tabs padding') +
    Math.max(number(tab, /minHeight: (\d+)/, 'tab minHeight'), content) +
    number(bar, /capsule: \{[^}]*marginBottom: (\d+)/, 'capsule marginBottom') +
    bottomInset
  );
}

export function closedSummaryHeight(fontScale) {
  const map = flat(readFileSync(join(SRC, 'app', '(tabs)', 'map.tsx'), 'utf8'));
  const theme = flat(readFileSync(join(SRC, 'theme.ts'), 'utf8'));
  const styles = map.slice(map.indexOf('StyleSheet.create('));
  const entry = (name) => styles.match(new RegExp(` ${name}: \\{([^}]*)\\}`))?.[1] ?? '';
  const scale = Math.min(Math.max(fontScale, 1), 2);
  const summary = entry('summary');
  const head = entry('summaryHead');
  const target = number(entry('toggle'), /minHeight: (\d+)/, 'Map/List minHeight');
  const heading = number(theme, /category: \{[^}]*lineHeight: (\d+)/, 'category lineHeight') * scale;
  const headFlow = Math.max(heading, target) + 2 * number(head, /marginVertical: (-?\d+)/, 'summaryHead marginVertical');
  const totals = number(entry('totals'), /lineHeight: (\d+)/, 'totals lineHeight') * scale;
  const toggle = Math.max(48, number(entry('keyText'), /lineHeight: (\d+)/, 'keyText lineHeight') * scale);
  const line = textScale(fontScale) >= STACK_SCALE ? totals + toggle : Math.max(totals, toggle);
  return 2 * number(summary, /paddingVertical: (\d+)/, 'summary paddingVertical') + 2 + headFlow + number(summary, /gap: (\d+)/, 'summary gap') + line;
}
