import data from './accuracy.json';

export type Accuracy = {
  source: string;
  model_version: string;
  run_on: string;
  n_test: number;
  per_class_min: number;
  per_class_max: number;
  headline: string;
  top1: number;
  top1_ci95: number[];
  top3: number;
  prior_weighted_top1: number;
  coverage: number;
  selective_accuracy: number;
};

export const ACCURACY: Accuracy | null = data;

export function percent(share: number) {
  return `${(share * 100).toFixed(1)}%`;
}

export function count(value: number) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
