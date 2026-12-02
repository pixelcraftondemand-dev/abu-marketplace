import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocationNode } from '../src/types.ts';
import { SIERRA_LEONE_LOCATIONS } from '../src/data/mockData.ts';
import {
  DELIVERY_HUB_COORDINATES,
  distanceKm,
  nearestDeliveryLocation,
} from '../src/lib/deliveryLocation.ts';

function location(id: string): LocationNode {
  const match = SIERRA_LEONE_LOCATIONS.find((entry) => entry.id === id);
  assert.ok(match, `missing location ${id}`);
  return match;
}

test('every delivery location has hub coordinates', () => {
  for (const entry of SIERRA_LEONE_LOCATIONS) {
    assert.ok(DELIVERY_HUB_COORDINATES[entry.id], `no coordinates for ${entry.id}`);
  }
});

test('distance is symmetric and zero for the same point', () => {
  const a = { lat: 8.484, lon: -13.234 };
  const b = { lat: 7.9647, lon: -11.7383 };
  assert.equal(distanceKm(a, a), 0);
  assert.ok(Math.abs(distanceKm(a, b) - distanceKm(b, a)) < 1e-9);
  assert.ok(distanceKm(a, b) > 100 && distanceKm(a, b) < 250);
});

test('a position inside Freetown resolves to the matching Freetown zone', () => {
  // Aberdeen / Lumley
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 8.4855, lon: -13.281 })?.id,
    'freetown-west',
  );
  // Kissy
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 8.482, lon: -13.201 })?.id,
    'freetown-east',
  );
  // City centre
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 8.484, lon: -13.235 })?.id,
    'freetown-central',
  );
});

test('provincial towns resolve to their own province', () => {
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 7.9608, lon: -11.7401 })?.id,
    'bo-city',
  );
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 8.8854, lon: -12.0443 })?.id,
    'makeni',
  );
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 7.8767, lon: -11.19 })?.id,
    'kenema',
  );
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 8.6, lon: -10.97 })?.id,
    'kono',
  );
  assert.equal(
    nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 8.3391, lon: -13.0713 })?.id,
    'waterloo',
  );
});

test('a position far outside the network keeps the default destination', () => {
  // London
  assert.equal(nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 51.5072, lon: -0.1276 }), null);
  // Accra, Ghana
  assert.equal(nearestDeliveryLocation(SIERRA_LEONE_LOCATIONS, { lat: 5.6037, lon: -0.187 }), null);
});

test('locations without known coordinates are skipped', () => {
  const unknown: LocationNode = { ...location('bo-city'), id: 'unknown-zone' };
  assert.equal(
    nearestDeliveryLocation([unknown], { lat: 7.9647, lon: -11.7383 }),
    null,
  );
  assert.equal(
    nearestDeliveryLocation([unknown, ...SIERRA_LEONE_LOCATIONS], { lat: 7.9647, lon: -11.7383 })?.id,
    'bo-city',
  );
});
