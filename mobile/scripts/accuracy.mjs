import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MOBILE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE = join(MOBILE, '..', 'reports', 'final_eval.json');
export const TARGET = join(MOBILE, 'src', 'accuracy.json');

function share(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`final_eval.json: ${name} is not a share between 0 and 1`);
  }
  return value;
}

function text(value, name) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`final_eval.json: ${name} is missing`);
  }
  return value;
}

export function parseReport(raw) {
  return JSON.parse(raw.replace(/([:[,]\s*)(?:NaN|-?Infinity)(?=\s*[,\]}])/g, '$1null'));
}

export function headline(report) {
  if (report.post_hoc !== false) {
    throw new Error('final_eval.json: the app shows only the pre-registered run (post_hoc false)');
  }
  const block = report[report.headline];
  if (!block || !block.ci95 || !block.selective || !block.per_class) {
    throw new Error(`final_eval.json: no "${report.headline}" block with ci95, selective and per_class`);
  }
  if (!Array.isArray(block.ci95.top1) || block.ci95.top1.length !== 2) {
    throw new Error('final_eval.json: ci95.top1 is not a [low, high] pair');
  }
  if (!Number.isInteger(report.n_test) || report.n_test <= 0) {
    throw new Error('final_eval.json: n_test is not a positive integer');
  }
  const support = Object.values(block.per_class).map((row) => row.support);
  if (support.length === 0 || !support.every((value) => Number.isInteger(value) && value > 0)) {
    throw new Error('final_eval.json: per_class support is not a positive integer for every class');
  }
  return {
    source: 'reports/final_eval.json',
    model_version: text(report.model_version, 'model_version'),
    run_on: text(report.when, 'when').slice(0, 10),
    n_test: report.n_test,
    per_class_min: Math.min(...support),
    per_class_max: Math.max(...support),
    headline: report.headline,
    top1: share(block.top1, 'top1'),
    top1_ci95: block.ci95.top1.map((value, index) => share(value, `ci95.top1[${index}]`)),
    top3: share(block.top3, 'top3'),
    prior_weighted_top1: share(block.prior_weighted_top1, 'prior_weighted_top1'),
    coverage: share(block.selective.coverage, 'selective.coverage'),
    selective_accuracy: share(block.selective.selective_accuracy, 'selective.selective_accuracy'),
  };
}

export function expected(source = SOURCE) {
  return existsSync(source) ? headline(parseReport(readFileSync(source, 'utf8'))) : null;
}

function current(target) {
  try {
    return JSON.parse(readFileSync(target, 'utf8'));
  } catch {
    throw new Error('src/accuracy.json is not valid JSON, so it was left as it is');
  }
}

export function update(source = SOURCE, target = TARGET) {
  const value = expected(source);
  if (value === null && existsSync(target) && current(target) !== null) {
    throw new Error('reports/final_eval.json does not exist, so src/accuracy.json keeps its numbers');
  }
  writeFileSync(target, serialize(value));
  return value;
}

export function serialize(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const value = update();
    console.log(
      value
        ? `wrote src/accuracy.json from reports/final_eval.json (${value.model_version}, n ${value.n_test})`
        : 'wrote src/accuracy.json as null: reports/final_eval.json does not exist yet',
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
