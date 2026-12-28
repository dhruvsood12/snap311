import assert from 'node:assert/strict';
import { shownText } from './renderApp.mjs';

export const LINK = 'In danger? Call 911';
export const BACK = 'Back. Result';

const controls = (html) => [...html.matchAll(/<div(?: data-label="([^"]*)")?(?: data-role="([^"]*)")?[^>]*data-minh="(\d+)"[^>]*>/g)].map((match) => ({ label: match[1], role: match[2], height: Number(match[3]), at: match.index }));

export function assertLinkInBar(html, why = '') {
  assert.equal(shownText(html).split(LINK).length - 1, 1, `${why}: the 911 link is on the screen once`);
  const page = html.lastIndexOf('<div', html.indexOf('data-scroll="true"'));
  assert.ok(page > 0, `${why}: the page scrolls`);
  const bar = html.slice(0, page);
  assert.equal(shownText(bar), `Result ${LINK}`, `${why}: it stands in the bar at the top, which doesn't scroll`);
  const [back, link, ...others] = controls(bar);
  assert.deepEqual([back.label, link.role, link.label, others], [BACK, 'link', undefined, []], `${why}: right after Back, named by its text, and nothing else to press up there`);
  assert.equal(shownText(bar.slice(link.at)), LINK, why);
  assert.ok(link.height >= 44, why);
}
