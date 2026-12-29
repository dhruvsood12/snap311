import { execFileSync } from 'node:child_process';

const START = `
  import { readFileSync } from 'node:fs';
  import { mock } from 'node:test';
  const os = process.argv[1];
  const { appModule, stubModule } = await import('./scripts/appModules.mjs');
  const { screen: phone } = await import('./scripts/renderApp.mjs');
  const base = globalThis.__appStubs['react-native'];
  base.Platform.OS = os;
  base.Platform.select = (choices) => (os in choices ? choices[os] : choices.default);
  const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {});
  const tell = (answer) => process.stdout.write(JSON.stringify(answer), () => process.exit(0));
`;

export const PHONES = [
  ['ios', 'Menlo'],
  ['android', 'monospace'],
];

export function asPhone(os, script) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', START + script, os], { cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out.trim().split('\n').at(-1));
}

const decode = (text) => text.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function treeOf(html) {
  const root = { children: [] };
  const open = [root];
  for (const [, close, , attributes, alone, text] of html.matchAll(/<(\/)?([a-z]+)((?: [\w-]+="[^"]*")*)(\/)?>|([^<]+)/g)) {
    if (text !== undefined) {
      open.at(-1).children.push({ text: decode(text), children: [] });
    } else if (close) {
      open.pop();
    } else {
      const at = Object.fromEntries([...attributes.matchAll(/ data-([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, decode(value)]));
      const node = { ...at, style: at.style ? JSON.parse(at.style) : {}, slop: at.slop ? JSON.parse(at.slop) : null, children: [] };
      open.at(-1).children.push(node);
      if (!alone) {
        open.push(node);
      }
    }
  }
  return root.children;
}

export const wordsOf = (node) => (node.text ?? node.children.map(wordsOf).join(' ')).replace(/\s+/g, ' ').trim();

export const every = (nodes) => nodes.flatMap((node) => [node, ...every(node.children)]);
