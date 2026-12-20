import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TRADE_CATEGORIES,
  hasErrors,
  hasRealRating,
  internationalPhone,
  validateArtisan,
  validateBooking,
} from '../src/lib/serviceForms.ts';
import { arrowStep, clampPosition, parseStoredPosition, settleToSide } from '../src/lib/floatingButton.ts';

/**
 * The two services forms, booking an artisan and registering as one, are checked by the same
 * rules on the screen and in the API. The assistant's floating button is kept on screen.
 */

const goodBooking = { customerName: 'Aminata Kamara', customerPhone: '076 123 456', location: '15 Main Motor Road, Congo Cross' };

test('a complete booking passes, in any common way of writing the number', () => {
  for (const customerPhone of ['076 123 456', '76123456', '+232 76 123 456', '0023276123456']) {
    assert.deepEqual(validateBooking({ ...goodBooking, customerPhone }), {}, customerPhone);
  }
});

test('a booking names what is missing or wrong, field by field', () => {
  const errors = validateBooking({ customerName: ' ', customerPhone: '076 12', location: 'Bo' });
  assert.deepEqual(Object.keys(errors).sort(), ['customerName', 'customerPhone', 'location']);
  assert.match(errors.customerPhone!, /8-digit Sierra Leone/);
  assert.match(validateBooking({ ...goodBooking, customerPhone: '' }).customerPhone!, /Enter a mobile number/);
  // Outside Sierra Leone the example comes from that country.
  assert.match(validateBooking({ ...goodBooking, customerPhone: '123' }, 'GH').customerPhone!, /24 123 4567/);
  assert.equal(hasErrors(errors), true);
  assert.equal(hasErrors({}), false);
});

const goodArtisan = {
  title: 'Solar wiring and inverter repair',
  providerName: 'Ibrahim Sesay',
  phone: '088 123 456',
  calloutFee: '100',
  experienceYears: '',
  description: 'I install and repair solar panels and inverters around Freetown.',
};

test('a complete artisan registration passes, with or without years of experience', () => {
  assert.deepEqual(validateArtisan(goodArtisan), {});
  assert.deepEqual(validateArtisan({ ...goodArtisan, experienceYears: '0' }), {});
  assert.deepEqual(validateArtisan({ ...goodArtisan, experienceYears: '12' }), {});
});

test('an artisan registration refuses a bad fee, years, number, title or description', () => {
  const errors = validateArtisan({
    title: 'Fix',
    providerName: 'I',
    phone: '12',
    calloutFee: '5',
    experienceYears: '2.5',
    description: 'Good',
  });
  assert.deepEqual(Object.keys(errors).sort(), ['calloutFee', 'description', 'experienceYears', 'phone', 'providerName', 'title']);
  assert.match(errors.calloutFee!, /at least 10/);
  assert.match(errors.experienceYears!, /0 to 60/);
  assert.ok(validateArtisan({ ...goodArtisan, calloutFee: '' }).calloutFee);
  assert.ok(validateArtisan({ ...goodArtisan, calloutFee: 'abc' }).calloutFee);
  assert.ok(validateArtisan({ ...goodArtisan, experienceYears: '61' }).experienceYears);
});

test('numbers are written in full for calling, and stay empty when there is none', () => {
  assert.equal(internationalPhone('076 123 456'), '+23276123456');
  assert.equal(internationalPhone('+232 88 123 456'), '+23288123456');
  assert.equal(internationalPhone(''), '');
});

test('only a listing with jobs done through ABU shows a rating', () => {
  assert.equal(hasRealRating({ rating: 5, completedJobs: 0 }), false);
  assert.equal(hasRealRating({ rating: 0, completedJobs: 0 }), false);
  assert.equal(hasRealRating({ rating: 4.6, completedJobs: 12 }), true);
});

test('every trade in the form is a trade the shop knows, listed once', () => {
  assert.equal(new Set(TRADE_CATEGORIES).size, TRADE_CATEGORIES.length);
  assert.ok(TRADE_CATEGORIES.includes('Carpentry & Masonry'));
  assert.equal(TRADE_CATEGORIES[0], 'Solar & Inverter Technician');
});

const phone = { width: 375, height: 812, w: 52, h: 52, margin: 12, top: 72, reservedBottom: 64 };

test('the assistant button always stays on screen, below the header and off the phone menu bar', () => {
  assert.deepEqual(clampPosition({ x: 100, y: 300 }, phone), { x: 100, y: 300 });
  // Dragged past the left, top, right and bottom edges.
  assert.deepEqual(clampPosition({ x: -40, y: 0 }, phone), { x: 12, y: 72 });
  assert.deepEqual(clampPosition({ x: 9999, y: 9999 }, phone), { x: 375 - 52 - 12, y: 812 - 52 - 12 - 64 });
  // A window smaller than the button still gives a place.
  assert.deepEqual(clampPosition({ x: 50, y: 50 }, { ...phone, width: 40, height: 40, reservedBottom: 0 }), { x: 12, y: 72 });
});

test('after a drag it settles against the side it was let go on', () => {
  assert.deepEqual(settleToSide(100, 300, phone), { x: 12, y: 300 });
  assert.deepEqual(settleToSide(300, 300, phone), { x: 375 - 52 - 12, y: 300 });
  assert.deepEqual(settleToSide(300, 2000, phone), { x: 375 - 52 - 12, y: 812 - 52 - 12 - 64 });
});

test('a saved place is read back, and anything else is ignored', () => {
  assert.deepEqual(parseStoredPosition('{"x":20,"y":140}'), { x: 20, y: 140 });
  for (const raw of [null, '', 'nonsense', '{"x":"a","y":1}', '{"x":1}', 'null']) {
    assert.equal(parseStoredPosition(raw), null, String(raw));
  }
});

test('the arrow keys move it, further with Shift, and other keys do nothing', () => {
  assert.deepEqual(arrowStep('ArrowUp', false), { x: 0, y: -16 });
  assert.deepEqual(arrowStep('ArrowLeft', true), { x: -48, y: 0 });
  assert.equal(arrowStep('Enter', false), null);
});
