import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const source = (path) => readFileSync(join(SRC, path), 'utf8');

const APPROVED = [
  {
    title: 'Snap a street problem',
    body: 'Take or choose a photo of something broken on the street. Fixline suggests what kind of problem it is and which city department usually handles it, then writes a report in your language.',
  },
  {
    title: 'You decide what gets sent',
    body: 'Fixline never files a report for you. Read it, then copy it into sf311.org or the SF311 app if you want the city to see it. Fixline is not for emergencies. Call 911 if someone is in danger.',
  },
  {
    title: 'Your photo and location',
    body: "To suggest the problem and write the report, Fixline sends your photo to its server and to Claude, Anthropic's AI. Fixline doesn't save the photo. It uses the photo's location, or your phone's, to find the address and similar reports nearby. If you add a report to the live map, the map keeps the problem type, department, place, an English title and how the decision was made, never the photo.",
  },
];

function store({ seen = () => false, markSeen = () => {} } = {}) {
  const calls = { seen: 0, markSeen: 0 };
  return {
    calls,
    seen: () => {
      calls.seen += 1;
      return seen();
    },
    markSeen: () => {
      calls.markSeen += 1;
      markSeen();
    },
  };
}

test('the welcome copy is exactly the approved text', async () => {
  const { WELCOME_CARDS } = await import('../src/welcome.ts');
  assert.deepEqual(WELCOME_CARDS, APPROVED);
});

test('the welcome copy follows the copy rules', async () => {
  const { WELCOME_CARDS } = await import('../src/welcome.ts');
  for (const card of WELCOME_CARDS) {
    const text = `${card.title} ${card.body}`;
    assert.doesNotMatch(text, /[—–]/, card.title);
    assert.doesNotMatch(text.replace(/911|sf311\.org|SF311/g, ''), /\d/, card.title);
    assert.match(card.body, /Fixline/, card.title);
    assert.doesNotMatch(text, /\bwe\b|\bsubmit|never stores your photo|files? (it|the report|your report) (to|with)/i, card.title);
  }
  assert.match(WELCOME_CARDS[1].body, /never files a report for you/);
  assert.match(WELCOME_CARDS[2].body, /doesn't save the photo/);
});

test('card position is in the heading name', async () => {
  const { welcomeHeadingLabel, welcomePosition } = await import('../src/welcome.ts');
  assert.equal(welcomePosition(0), '1 of 3');
  assert.equal(welcomePosition(2), '3 of 3');
  assert.equal(welcomeHeadingLabel(0), 'Snap a street problem, 1 of 3');
  assert.equal(welcomeHeadingLabel(1), 'You decide what gets sent, 2 of 3');
});

test('the gate shows the welcome once per session when the flag is missing', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const gate = welcomeGate(store());
  assert.equal(gate.shouldShow(), true);
  assert.equal(gate.shouldShow(), false, 'a remounted tabs layout must not push it again');
  assert.equal(gate.shouldShow(), false);
});

test('the gate stays closed when the flag is there', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  assert.equal(welcomeGate(store({ seen: () => true })).shouldShow(), false);
});

test("the gate fails open, once, when the flag can't be read", async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const gate = welcomeGate(
    store({
      seen: () => {
        throw new Error('no document directory');
      },
    }),
  );
  assert.equal(gate.shouldShow(), true);
  assert.equal(gate.shouldShow(), false);
});

test('markSeen writes the flag and swallows a failed write', async () => {
  const { welcomeGate } = await import('../src/welcome.ts');
  const writes = store();
  welcomeGate(writes).markSeen();
  assert.equal(writes.calls.markSeen, 1);
  const broken = welcomeGate(
    store({
      markSeen: () => {
        throw new Error('read-only');
      },
    }),
  );
  assert.doesNotThrow(() => broken.markSeen());
});

test('only welcomeStore.ts reads the flag file', () => {
  const files = readdirSync(SRC, { recursive: true }).filter((path) => /\.tsx?$/.test(path));
  assert.ok(files.length > 20, 'the source walk found too few files');
  const importers = files.filter((path) => /from 'expo-file-system'/.test(source(path))).sort();
  assert.deepEqual(importers, [join('api', 'http.ts'), 'welcomeStore.ts']);
  const code = source('welcomeStore.ts');
  assert.match(code, /new File\(Paths\.document, 'welcome-seen'\)/);
  assert.match(code, /\.exists/);
  assert.match(code, /\.create\(\{ overwrite: true \}\)/);
  assert.match(code, /export const welcome = welcomeGate\(/);
});
