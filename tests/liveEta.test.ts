import test from 'node:test';
import assert from 'node:assert/strict';
import {
  courierEta,
  formatAge,
  formatDeliveryWindow,
  formatMinutes,
  isStaleFix,
  scheduleState,
} from '../src/lib/liveEta.ts';
import { DELIVERY_HUB_COORDINATES } from '../src/lib/deliveryLocation.ts';

const central = DELIVERY_HUB_COORDINATES['freetown-central'];

test('a courier at the destination hub is arriving, with no minute count', () => {
  const eta = courierEta({ latitude: central.lat, longitude: central.lon }, 'freetown-central');
  assert.ok(eta);
  assert.equal(eta.arriving, true);
  assert.equal(eta.minutes, null);
});

test('a courier across Freetown gets a city-speed range a few km out', () => {
  // Aberdeen hub to the central hub: about 4 km straight, more by road.
  const west = DELIVERY_HUB_COORDINATES['freetown-west'];
  const eta = courierEta({ latitude: west.lat, longitude: west.lon }, 'freetown-central');
  assert.ok(eta && eta.minutes);
  assert.ok(eta.roadKm > 4 && eta.roadKm < 8, `road km ${eta.roadKm}`);
  assert.ok(eta.minutes.min >= 10 && eta.minutes.max <= 35, JSON.stringify(eta.minutes));
  assert.ok(eta.minutes.max > eta.minutes.min);
});

test('an upcountry run uses highway speed rather than city traffic', () => {
  const bo = DELIVERY_HUB_COORDINATES['bo-city'];
  const eta = courierEta({ latitude: central.lat, longitude: central.lon }, 'bo-city');
  assert.ok(eta && eta.minutes);
  assert.ok(eta.roadKm > 200, `road km ${eta.roadKm}`);
  // ~300 km at 45 km/h is several hours, not the ~17 hours city speed would claim.
  assert.ok(eta.minutes.max < 10 * 60, JSON.stringify(eta.minutes));
  assert.ok(bo);
});

test('unknown destinations or missing fixes give no estimate instead of a wrong one', () => {
  assert.equal(courierEta(null, 'freetown-central'), null);
  assert.equal(courierEta({ latitude: 8.4, longitude: -13.2 }, 'nowhere'), null);
  assert.equal(courierEta({ latitude: Number.NaN, longitude: -13.2 }, 'freetown-central'), null);
});

test('durations and ages read naturally', () => {
  assert.equal(formatMinutes(7), '7 min');
  assert.equal(formatMinutes(60), '1 hr');
  assert.equal(formatMinutes(75), '1 hr 15 min');
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(formatAge('2026-12-08T11:59:40Z', now), 'just now');
  assert.equal(formatAge('2026-12-08T11:56:00Z', now), '4 min ago');
  assert.equal(formatAge('2026-12-08T10:00:00Z', now), '2 hr ago');
  assert.equal(isStaleFix('2026-12-08T11:58:00Z', now), false);
  assert.equal(isStaleFix('2026-12-08T11:50:00Z', now), true);
});

test('the schedule badge says late only after the window closes', () => {
  const eta = { from: '2026-12-08T14:00:00Z', to: '2026-12-08T16:00:00Z' };
  assert.equal(scheduleState(eta, Date.parse('2026-12-08T13:00:00Z')), 'on_time');
  assert.equal(scheduleState(eta, Date.parse('2026-12-08T15:00:00Z')), 'due_soon');
  assert.equal(scheduleState(eta, Date.parse('2026-12-08T16:30:00Z')), 'late');
  assert.equal(scheduleState(null, Date.now()), null);
});

test('a same-day window shows clock times, not two identical dates', () => {
  const now = new Date(2026, 11, 8, 9, 0).getTime();
  const from = new Date(2026, 11, 8, 14, 0).toISOString();
  const to = new Date(2026, 11, 8, 16, 0).toISOString();
  const text = formatDeliveryWindow({ from, to }, now);
  assert.match(text, /^Today, /);
  assert.ok(text.includes('–'));
  const nextDay = formatDeliveryWindow(
    { from: new Date(2026, 11, 9, 9, 0).toISOString(), to: new Date(2026, 11, 9, 11, 0).toISOString() },
    now,
  );
  assert.match(nextDay, /^Tomorrow, /);
});
