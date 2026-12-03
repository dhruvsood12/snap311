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

export function headline(report) {
  if (report.post_hoc !== false) {
    throw new Error('final_eval.json: the app shows only the pre-registered run (post_hoc false)');
  }
  const block = report[report.headline];
  if (!block || !block.ci95 || !block.selective) {
    throw new Error(`final_eval.json: no "${report.headline}" block with ci95 and selective`);
  }
  if (!Array.isArray(block.ci95.top1) || block.ci95.top1.length !== 2) {
    throw new Error('final_eval.json: ci95.top1 is not a [low, high] pair');
  }
  if (!Number.isInteger(report.n_test) || report.n_test <= 0) {
    throw new Error('final_eval.json: n_test is not a positive integer');
  }
  return {
    source: 'reports/final_eval.json',
    model_version: String(report.model_version),
    run_on: String(report.when).slice(0, 10),
    n_test: report.n_test,
    headline: report.headline,
    top1: share(block.top1, 'top1'),
    top1_ci95: block.ci95.top1.map((value, index) => share(value, `ci95.top1[${index}]`)),
    top3: share(block.top3, 'top3'),
    coverage: share(block.selective.coverage, 'selective.coverage'),
    selective_accuracy: share(block.selective.selective_accuracy, 'selective.selective_accuracy'),
  };
}

export function expected() {
  return existsSync(SOURCE) ? headline(JSON.parse(readFileSync(SOURCE, 'utf8'))) : null;
}

export function serialize(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const value = expected();
  writeFileSync(TARGET, serialize(value));
  console.log(
    value
      ? `wrote src/accuracy.json from reports/final_eval.json (${value.model_version}, n ${value.n_test})`
      : 'wrote src/accuracy.json as null: reports/final_eval.json does not exist yet',
  );
}
