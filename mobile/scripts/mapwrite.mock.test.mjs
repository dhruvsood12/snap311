import assert from 'node:assert/strict';
import test from 'node:test';
import { appModule, fixture, stubModule } from './appModules.mjs';
import { labels, renderApp, shownText } from './renderApp.mjs';

const types = await appModule('api/types.ts');
const called = [];
const noServer = new Proxy({}, { get: (_, name) => () => called.push(String(name)) });
stubModule('../api', { ...types, api: noServer, usingMock: true });

const texts = await appModule('a11yText.ts');

const DRAFT = {
  category: 'graffiti',
  display_name: 'Graffiti',
  agency: 'PW - Graffiti',
  lat: 37.7651234,
  lng: -122.4194567,
  address: null,
  location_source: 'photo',
  language: 'en',
  title_en: '',
  model_label: 'graffiti',
  confidence: 0.81,
  chosen_by: 'model',
  agrees_with_classifier: true,
  model_version: 'mock',
};

test('with a map address but no API address, Add to map is not offered and the app says plainly why', async () => {
  const html = await renderApp('components/AddToMap.tsx', 'AddToMap', { draft: DRAFT, state: 'idle', heard: false, run: null, onState() {}, onHeard() {}, say() {} });
  assert.ok(!labels(html).some((label) => /add to map/i.test(label)), 'no Add to map button');
  assert.equal(shownText(html), texts.mapNeedsServerText());
  assert.deepEqual(called, []);
});

test('with a map address but no API address, the place card offers no +1 and says plainly why', async () => {
  const { readPlaces } = await appModule('mapPlace.ts');
  const [place] = readPlaces(fixture('mapClusters.public.json').clusters);
  const html = await renderApp('components/ClusterCard.tsx', 'ClusterCard', { cluster: place, reportId: place.id, focusKey: 1, onClose() {} });
  assert.ok(!labels(html).some((label) => /\+1|plus one/i.test(label)), 'no +1 button');
  assert.ok(shownText(html).includes(texts.plusOneNeedsServerText()));
  assert.ok(labels(html).includes('Report it too'), 'the rest of the card is unchanged');
  assert.deepEqual(called, []);
});

test('the mock API never pretends a map write went through', async () => {
  const { mockApi } = await appModule('api/mock.ts');
  const { saveProblem, plusOneProblem } = await appModule('mapSave.ts');
  const save = await mockApi.mapSave({}).then(() => null, (error) => error);
  const confirm = await mockApi.mapConfirm({ id: 'x', request_id: '0'.repeat(32) }).then(() => null, (error) => error);
  assert.ok(save instanceof types.MapWriteError && confirm instanceof types.MapWriteError);
  assert.equal(saveProblem(save), 'failed');
  assert.equal(plusOneProblem(confirm), 'error');
});
