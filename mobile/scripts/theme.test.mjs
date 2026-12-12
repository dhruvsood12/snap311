import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');

function luminance(hex) {
  const channels = [1, 3, 5]
    .map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const tokens = await import('../src/tokens.ts');
const SCHEMES = ['light', 'dark'];

test('every token is a six-digit hex colour, except the scrim, in both themes', () => {
  for (const scheme of SCHEMES) {
    for (const [name, value] of Object.entries(tokens.TOKENS[scheme])) {
      if (name === 'scrim') {
        assert.match(value, /^rgba\(/);
        continue;
      }
      assert.match(value, /^#[0-9A-F]{6}$/, `${scheme}.${name} = ${value}`);
    }
  }
  assert.deepEqual(Object.keys(tokens.TOKENS.light).sort(), Object.keys(tokens.TOKENS.dark).sort(), 'both themes define the same tokens');
});

test('text tokens reach 4.5:1 on every surface they sit on, in both themes (WCAG 1.4.3)', () => {
  const failures = [];
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    for (const fg of tokens.CONTRAST_TEXT) {
      for (const bg of tokens.CONTRAST_GROUNDS) {
        const ratio = contrast(t[fg], t[bg]);
        if (ratio < 4.5) failures.push(`${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
      }
    }
    for (const [fg, bg] of tokens.CONTRAST_ON) {
      const ratio = contrast(t[fg], t[bg]);
      if (ratio < 4.5) failures.push(`${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('UI parts and agency colours reach 3:1 against the surfaces they sit on, in both themes (WCAG 1.4.11)', () => {
  const failures = [];
  for (const scheme of SCHEMES) {
    const t = tokens.TOKENS[scheme];
    for (const fg of tokens.CONTRAST_UI) {
      for (const bg of tokens.CONTRAST_UI_GROUNDS) {
        const ratio = contrast(t[fg], t[bg]);
        if (ratio < 3) failures.push(`${scheme}: ${fg} on ${bg} = ${ratio.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('the pair lists cover every text, fill and agency token, so a new token cannot skip the check', () => {
  const t = tokens.TOKENS.dark;
  const checked = new Set([
    ...tokens.CONTRAST_TEXT,
    ...tokens.CONTRAST_GROUNDS,
    ...tokens.CONTRAST_ON.flat(),
    ...tokens.CONTRAST_UI,
    ...tokens.CONTRAST_UI_GROUNDS,
  ]);
  const roles = new Set(['background', 'fill', 'muted', 'faint', 'rule', 'warning', 'warningSoft']);
  const exempt = new Set(['border', 'scrim']);
  const unchecked = Object.keys(t).filter((name) => !checked.has(name) && !roles.has(name) && !exempt.has(name));
  assert.deepEqual(unchecked, [], 'border is a decorative hairline and the scrim is a translucent overlay; everything else is checked');
});

test('the theme follows the phone: app.json is automatic and the hook reads the system scheme, dark first', () => {
  const app = JSON.parse(readFileSync(join(SRC, '..', 'app.json'), 'utf8'));
  assert.equal(app.expo.userInterfaceStyle, 'automatic');
  const theme = source('theme.ts').replace(/\s+/g, ' ');
  assert.match(theme, /export function useTheme\(\): Theme \{ return THEMES\[schemeOf\(useColorScheme\(\)\)\]; \}/);
  assert.match(theme, /export function schemeOf\(system: string \| null \| undefined\): Scheme \{ return system === 'light' \? 'light' : 'dark'; \}/);
});
