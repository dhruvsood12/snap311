import assert from 'node:assert/strict';
import test from 'node:test';
import {
  abstainText,
  classificationText,
  classifyFailedText,
  emergencyText,
  locationFailedText,
  locationFoundText,
  mapErrorText,
  mapSavedText,
  matchesText,
  photoAddedText,
  plusOneDoneText,
  plusOneErrorLabel,
  plusOneFailedText,
  reportFailedText,
  reportWrittenText,
} from '../src/a11yText.ts';

test('classification names the category, whole percent and agency', () => {
  assert.equal(
    classificationText('Damaged sidewalk', 0.81, 'SF Public Works'),
    'Damaged sidewalk, 81 percent confident. Routed to SF Public Works.',
  );
});

test('classification rounds confidence to a whole percent', () => {
  assert.match(classificationText('Pothole', 0.805, 'SF Public Works'), /, 81 percent confident/);
  assert.match(classificationText('Pothole', 0.8049, 'SF Public Works'), /, 80 percent confident/);
  assert.match(classificationText('Pothole', 1, 'SF Public Works'), /, 100 percent confident/);
});

test('classification omits routing when there is no agency', () => {
  assert.equal(classificationText('Graffiti', 0.5, null), 'Graffiti, 50 percent confident.');
});

test('abstain asks the resident to choose', () => {
  assert.equal(abstainText(), "The model isn't sure. Choose the closest category.");
});

test('classification failure distinguishes a timeout', () => {
  assert.equal(classifyFailedText(false), "Couldn't identify this photo. Your photo, location and note are still here.");
  assert.equal(classifyFailedText(true), 'Classification timed out. Your photo, location and note are still here.');
});

test('report written names a non-English language only', () => {
  assert.equal(reportWrittenText('English'), 'Your report is ready.');
  assert.equal(reportWrittenText('Spanish'), 'Your report is ready, in Spanish.');
});

test('report failure keeps the resident reassured', () => {
  assert.equal(reportFailedText(), "Couldn't write the report. Your photo, category and choices are kept.");
});

test('emergency text leads with the action', () => {
  assert.equal(emergencyText(), 'Possible emergency. This looks dangerous. Call 911.');
});

test('map messages', () => {
  assert.equal(mapSavedText(), 'Added to the live map.');
  assert.equal(mapErrorText(), "Couldn't reach the live map.");
});

test('plus one messages', () => {
  assert.equal(plusOneDoneText(), 'Plus one added.');
  assert.equal(plusOneFailedText(), 'Plus one failed. Retry plus one.');
  assert.equal(plusOneErrorLabel(), 'Plus one failed. Retry plus one');
});

test('photo and location messages', () => {
  assert.equal(photoAddedText(), 'Photo added.');
  assert.equal(locationFoundText(), 'Location found.');
  assert.equal(locationFoundText('3601 Lyon St'), 'Location found: 3601 Lyon St.');
  assert.equal(locationFailedText(false), "Couldn't find your location. Type the street address instead.");
  assert.equal(locationFailedText(true), 'Location access is off. Type the street address instead.');
});

test('address matches are counted', () => {
  assert.equal(matchesText(0), 'No match found. You can send the address as text.');
  assert.equal(matchesText(1), '1 match found.');
  assert.equal(matchesText(3), '3 matches found.');
});

test('no announcement text uses an em dash or the old product name', () => {
  const all = [
    classificationText('A', 0.5, 'B'),
    classifyFailedText(true),
    reportWrittenText('Spanish'),
    reportFailedText(),
    emergencyText(),
    mapSavedText(),
    mapErrorText(),
    plusOneDoneText(),
    plusOneFailedText(),
    locationFailedText(true),
    matchesText(0),
  ].join(' ');
  assert.doesNotMatch(all, /—|Snap311/);
});
