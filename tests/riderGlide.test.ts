import assert from 'node:assert/strict';
import test from 'node:test';
import { distanceKm } from '../src/lib/deliveryLocation.ts';
import { courierEta, formatRoad } from '../src/lib/liveEta.ts';
import { glidePath, headingWest, pointAlong, usableFixes } from '../src/lib/riderGlide.ts';

// Siaka Stevens Street to the corner of Wilberforce Street, then up it.
const start = { lat: 8.4845, lon: -13.234 };
const corner = { lat: 8.4845, lon: -13.232 };
const end = { lat: 8.4885, lon: -13.232 };

test('the rider travels through the corner, not across the houses', () => {
  const path = [start, corner, end];
  const whole = distanceKm(start, corner) + distanceKm(corner, end);
  assert.deepEqual(pointAlong(path, 0), start);
  assert.deepEqual(pointAlong(path, 1), end);
  const atCorner = pointAlong(path, distanceKm(start, corner) / whole);
  assert.ok(distanceKm(atCorner, corner) < 0.001);
  // Steady speed: each tenth of the time covers a tenth of the road.
  for (let i = 1; i <= 10; i += 1) {
    const at = pointAlong(path, i / 10);
    const ridden = at.lat === start.lat ? distanceKm(start, at) : distanceKm(start, corner) + distanceKm(corner, at);
    assert.ok(Math.abs(ridden - (whole * i) / 10) < 0.001, `step ${i}`);
  }
});

test('a lost signal jumps instead of pretending the rider flew', () => {
  assert.deepEqual(glidePath(start, [corner, end]), [start, corner, end]);
  assert.equal(glidePath(start, [{ lat: 8.44, lon: -13.16 }]), null);
  assert.equal(glidePath(start, [start]), null, 'standing still');
  assert.equal(glidePath(start, []), null);
});

test('rough places are left out, unless there is nothing else', () => {
  const fix = (latitude: number, accuracy: number | null) => ({ latitude, longitude: -13.2, accuracy });
  assert.deepEqual(usableFixes([fix(8.1, 10), fix(8.2, 900), fix(8.3, null)]).map((f) => f.latitude), [8.1, 8.3]);
  assert.deepEqual(usableFixes([fix(8.1, 500), fix(8.2, 900)]).map((f) => f.latitude), [8.2]);
  assert.deepEqual(usableFixes([fix(Number.NaN, 5)]), []);
});

test('the rider faces the way they ride', () => {
  assert.equal(headingWest(start, corner), false);
  assert.equal(headingWest(corner, start), true);
  assert.equal(headingWest(corner, end), null, 'straight north keeps the last side');
});

test('with the buyer’s own place, the distance is to their door', () => {
  const far = courierEta({ latitude: start.lat, longitude: start.lon }, end);
  assert.ok(far && far.minutes && far.roadKm > 0.5 && far.roadKm < 1.1, JSON.stringify(far));
  assert.equal(courierEta({ latitude: 8.4881, longitude: -13.232 }, end)?.arriving, true);
  assert.equal(formatRoad(1.2), '1.2 km');
  assert.equal(formatRoad(0.7), '700 m');
  assert.equal(formatRoad(0), '50 m');
});
