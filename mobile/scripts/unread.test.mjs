import assert from 'node:assert/strict';
import test from 'node:test';
import { appModule } from './appModules.mjs';
import { PLACES, contract, everything, json, open, opened, placeBody } from './elsewhereScreen.mjs';

const LISTED = contract('jurisdictions/ca_generic.json').places;
const contacts = (place) => [place.takes ? null : place.web, place.phone, place.app].filter(Boolean);
const UNREAD = LISTED.filter((place) => contacts(place).length > 0);

const where = (place) => {
  const city = place.kind === 'city';
  return { kind: city ? 'ca_city' : 'ca_unincorporated', name: place.name, county: city ? 'Somewhere' : place.name };
};

const fromAnOldServer = (place, more = {}) => {
  const named = where(place);
  const body = placeBody(named);
  return { ...body, filing: { name: body.filing.name, url: place.web, phone: place.phone, app: place.app, verified_on: place.verified_on, ...more } };
};

test('the plan for every listed place drops an unread link, and every phone number and app name, whatever a server sends', async () => {
  const { filingPlan } = await appModule('filing.ts');
  assert.ok(UNREAD.length > 0);
  for (const place of LISTED) {
    const body = fromAnOldServer(place, { phone_label: 'City Hall' });
    const plan = filingPlan(body.jurisdiction, body.filing, null);
    assert.deepEqual([plan.url, plan.phone, plan.phoneLabel, plan.tel, plan.app], [null, null, null, null, null], `${place.kind} ${place.name}`);
  }
});

test('Result shows none of the unread links, phone numbers or apps, for every place that has one, even from an older server that sends them', async (t) => {
  for (const place of UNREAD) {
    await t.test(`${place.kind} ${place.name}`, async (one) => {
      const screen = await open(one, PLACES.Fresno.point, () => json(fromAnOldServer(place)));
      const name = place.kind === 'city' ? place.name : `${place.name} County`;
      assert.ok(screen.text().includes(`Routed to ${name} `), screen.text());
      for (const value of contacts(place)) {
        assert.ok(!everything(screen).some((line) => line.includes(value)), value);
      }
      assert.ok(!screen.names().some((label) => /^(Open|Call) /.test(label)), JSON.stringify(screen.names()));
      assert.deepEqual(opened, []);
    });
  }
});
