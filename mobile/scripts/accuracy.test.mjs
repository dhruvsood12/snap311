import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SOURCE, TARGET, expected, headline, serialize } from './accuracy.mjs';

const REPORTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'reports');
const VAL = JSON.parse(
  readFileSync(join(REPORTS, 'val_ens-siglip2-square-lpft-default-s13+dinov2-square-lpft-default-s13.json'), 'utf8'),
);

function report(overrides = {}) {
  return {
    model_version: 'shape-fixture',
    when: '2026-12-02T09:30:00',
    post_hoc: false,
    n_test: VAL.n,
    headline: 'without_geo_prior',
    without_geo_prior: VAL,
    ...overrides,
  };
}

test('reads the headline block of a summarize() result', () => {
  assert.deepEqual(headline(report()), {
    source: 'reports/final_eval.json',
    model_version: 'shape-fixture',
    run_on: '2026-12-02',
    n_test: VAL.n,
    headline: 'without_geo_prior',
    top1: VAL.top1,
    top1_ci95: VAL.ci95.top1,
    top3: VAL.top3,
    coverage: VAL.selective.coverage,
    selective_accuracy: VAL.selective.selective_accuracy,
  });
});

test('follows the headline field to the block it names', () => {
  const other = { ...VAL, top1: 0.5 };
  const value = headline(report({ headline: 'with_geo_prior', with_geo_prior: other }));
  assert.equal(value.headline, 'with_geo_prior');
  assert.equal(value.top1, 0.5);
});

test('refuses post-hoc runs and malformed blocks', () => {
  assert.throws(() => headline(report({ post_hoc: true })), /pre-registered/);
  assert.throws(() => headline(report({ post_hoc: undefined })), /pre-registered/);
  assert.throws(() => headline(report({ headline: 'with_geo_prior' })), /no "with_geo_prior" block/);
  assert.throws(() => headline(report({ without_geo_prior: { ...VAL, top1: 1.2 } })), /top1/);
  assert.throws(() => headline(report({ without_geo_prior: { ...VAL, ci95: { ...VAL.ci95, top1: [0.7] } } })), /pair/);
  assert.throws(() => headline(report({ n_test: 0 })), /n_test/);
});

test('src/accuracy.json matches reports/final_eval.json', (t) => {
  const current = readFileSync(TARGET, 'utf8');
  if (current === serialize(null)) {
    if (existsSync(SOURCE)) {
      t.diagnostic('reports/final_eval.json exists but the app still shows no numbers: run npm run accuracy');
    }
    return;
  }
  assert.ok(existsSync(SOURCE), 'src/accuracy.json has numbers but reports/final_eval.json does not exist');
  assert.equal(current, serialize(expected()), 'src/accuracy.json differs from reports/final_eval.json: run npm run accuracy');
});
