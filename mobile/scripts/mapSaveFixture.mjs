import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { appModule } from './appModules.mjs';

export const FIXTURE = new URL('./fixtures/mapSaveBody.json', import.meta.url);

export const FIXTURE_REQUEST_ID = '0123456789abcdef0123456789abcdef';

export const FIXTURE_DRAFT = {
  category: 'pavement_defect',
  display_name: 'Pothole or street pavement damage',
  agency: 'PW - Street and Sewer Repair',
  lat: 37.7651234,
  lng: -122.4194567,
  address: null,
  location_source: 'gps',
  language: 'en',
  title_en: '',
  model_label: 'pavement_defect',
  submitted_label: 'pavement_defect',
  confidence: 0.93,
  chosen_by: 'model',
  agrees_with_classifier: true,
  model_version: 'ens2-siglip2-dinov2-s13',
  city_open_nearby: 2,
};

export async function fixtureText() {
  const { saveBody } = await appModule('mapWrite.ts');
  return `${JSON.stringify(saveBody(FIXTURE_DRAFT, FIXTURE_REQUEST_ID), null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(FIXTURE, await fixtureText());
}
