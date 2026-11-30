import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasDeliveryErrors,
  normalizeSierraLeonePhone,
  validateDeliveryDetails,
} from '../src/lib/checkoutValidation.ts';

const complete = {
  recipientName: 'Aminata Bangura',
  phone: '076 123 456',
  streetAddress: '24 Campbell Street, Brookfields',
  landmark: 'Near Youyi Building',
};

test('complete delivery details pass', () => {
  assert.deepEqual(validateDeliveryDetails(complete), {});
  assert.equal(hasDeliveryErrors(validateDeliveryDetails(complete)), false);
});

test('blank delivery details are rejected', () => {
  const errors = validateDeliveryDetails({
    recipientName: '   ',
    phone: '',
    streetAddress: '',
    landmark: '',
  });
  assert.ok(errors.recipientName);
  assert.ok(errors.phone);
  assert.ok(errors.streetAddress);
  assert.ok(errors.landmark);
  assert.equal(hasDeliveryErrors(errors), true);
});

test('an invalid phone number is rejected', () => {
  assert.ok(validateDeliveryDetails({ ...complete, phone: '12345' }).phone);
  assert.ok(validateDeliveryDetails({ ...complete, phone: 'not a number' }).phone);
});

test('Sierra Leone numbers are accepted in local and international formats', () => {
  for (const phone of ['076123456', '76123456', '+232 76 123 456', '23276123456']) {
    assert.deepEqual(validateDeliveryDetails({ ...complete, phone }), {}, phone);
  }
});

test('phone normalization strips the country code and leading zero', () => {
  assert.equal(normalizeSierraLeonePhone('+232 76 123 456'), '76123456');
  assert.equal(normalizeSierraLeonePhone('076-123-456'), '76123456');
});
