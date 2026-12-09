import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SOURCE, TARGET, expected, headline, parseReport, serialize, update } from './accuracy.mjs';

const BLOCK = {
  n: 60,
  top1: 0.75,
  top3: 0.9,
  prior_weighted_top1: 0.7,
  ci95: { top1: [0.7, 0.8], top3: [0.85, 0.95] },
  selective: {
    threshold: 0.78,
    coverage: 0.6,
    n_covered: 36,
    n_correct: 33,
    selective_accuracy: 0.9166,
    selective_accuracy_lower95: 0.8,
  },
  per_class: {
    pothole: { precision: 0.8, recall: 0.7, f1: 0.75, support: 19 },
    graffiti: { precision: 0.7, recall: 0.8, f1: 0.75, support: 21 },
    streetlight: { precision: 0.75, recall: 0.75, f1: 0.75, support: 20 },
  },
};

function report(overrides = {}) {
  return {
    model_version: 'shape-fixture',
    when: '2026-12-02T09:30:00',
    post_hoc: false,
    n_test: 60,
    headline: 'without_geo_prior',
    without_geo_prior: BLOCK,
    ...overrides,
  };
}

test('reads the headline block of a summarize() result', () => {
  assert.deepEqual(headline(report()), {
    source: 'reports/final_eval.json',
    model_version: 'shape-fixture',
    run_on: '2026-12-02',
    n_test: 60,
    per_class_min: 19,
    per_class_max: 21,
    headline: 'without_geo_prior',
    top1: 0.75,
    top1_ci95: [0.7, 0.8],
    top3: 0.9,
    prior_weighted_top1: 0.7,
    coverage: 0.6,
    selective_accuracy: 0.9166,
  });
});

test('follows the headline field to the block it names', () => {
  const value = headline(report({ headline: 'with_geo_prior', with_geo_prior: { ...BLOCK, top1: 0.5 } }));
  assert.equal(value.headline, 'with_geo_prior');
  assert.equal(value.top1, 0.5);
});

test('refuses post-hoc runs and malformed blocks', () => {
  assert.throws(() => headline(report({ post_hoc: true })), /pre-registered/);
  assert.throws(() => headline(report({ post_hoc: undefined })), /pre-registered/);
  assert.throws(() => headline(report({ headline: 'with_geo_prior' })), /no "with_geo_prior" block/);
  assert.throws(() => headline(report({ without_geo_prior: { ...BLOCK, top1: 1.2 } })), /top1/);
  assert.throws(() => headline(report({ without_geo_prior: { ...BLOCK, prior_weighted_top1: undefined } })), /prior_weighted/);
  assert.throws(() => headline(report({ without_geo_prior: { ...BLOCK, ci95: { top1: [0.7] } } })), /pair/);
  assert.throws(() => headline(report({ without_geo_prior: { ...BLOCK, per_class: {} } })), /support/);
  assert.throws(() => headline(report({ n_test: 0 })), /n_test/);
  assert.throws(() => headline(report({ model_version: undefined })), /model_version/);
  assert.throws(() => headline(report({ when: '' })), /when/);
});

test('reads the bare NaN and Infinity that Python writes, without touching strings', () => {
  const parsed = parseReport('{"a": NaN, "b": [1, -Infinity], "c": "NaN, Infinity", "d": {"e": Infinity}}');
  assert.deepEqual(parsed, { a: null, b: [1, null], c: 'NaN, Infinity', d: { e: null } });
  const raw = JSON.stringify(report({ without_geo_prior: { ...BLOCK, selective: { ...BLOCK.selective, selective_accuracy: 'X' } } }));
  assert.throws(() => headline(parseReport(raw.replace('"X"', 'NaN'))), /selective_accuracy/);
});

test('src/accuracy.json matches reports/final_eval.json', () => {
  const current = JSON.parse(readFileSync(TARGET, 'utf8'));
  if (current === null) {
    assert.ok(!existsSync(SOURCE), 'src/accuracy.json is null but reports/final_eval.json exists: run npm run accuracy');
    return;
  }
  assert.ok(existsSync(SOURCE), 'src/accuracy.json has numbers but reports/final_eval.json does not exist');
  assert.deepEqual(current, expected(), 'src/accuracy.json differs from reports/final_eval.json: run npm run accuracy');
  assert.equal(readFileSync(TARGET, 'utf8'), serialize(current), 'src/accuracy.json is not in npm run accuracy format');
});

function scratch(run) {
  const dir = mkdtempSync(join(tmpdir(), 'accuracy-'));
  try {
    run(join(dir, 'final_eval.json'), join(dir, 'accuracy.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('npm run accuracy never writes null over numbers when reports/final_eval.json is missing', () => {
  scratch((source, target) => {
    const numbers = serialize(headline(report()));
    writeFileSync(target, numbers);
    assert.throws(() => update(source, target), /final_eval\.json does not exist/);
    assert.equal(readFileSync(target, 'utf8'), numbers);
  });
});

test('npm run accuracy names src/accuracy.json when it is not valid JSON, and leaves it alone', () => {
  scratch((source, target) => {
    writeFileSync(target, '<<<<<<< HEAD\n');
    assert.throws(() => update(source, target), /src\/accuracy\.json is not valid JSON/);
    assert.equal(readFileSync(target, 'utf8'), '<<<<<<< HEAD\n');
  });
});

test('npm run accuracy writes null when there is no report and no numbers yet', () => {
  scratch((source, target) => {
    assert.equal(update(source, target), null);
    assert.equal(readFileSync(target, 'utf8'), 'null\n');
    assert.equal(update(source, target), null);
  });
});

test('npm run accuracy writes the report numbers over null', () => {
  scratch((source, target) => {
    writeFileSync(target, 'null\n');
    writeFileSync(source, JSON.stringify(report()));
    assert.deepEqual(update(source, target), headline(report()));
    assert.equal(readFileSync(target, 'utf8'), serialize(headline(report())));
  });
});
