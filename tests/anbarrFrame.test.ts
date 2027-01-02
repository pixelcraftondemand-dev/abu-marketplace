import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AnbarrFrame } from '../src/components/OnlinePayment.tsx';

/** Anbarr Pay's checkout inside ABU's page: what the frame can do for the buyer, and what it cannot. */
const frame = renderToStaticMarkup(
  React.createElement(AnbarrFrame, { src: 'https://anbarrpay.com/embed/checkout/CHK-1', onSettled() {}, onClose() {} }),
);
const attribute = (name: string) => frame.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '';

test('a buyer who adds money can dial the code, or copy it, without leaving the checkout', () => {
  assert.ok(attribute('sandbox').split(' ').includes('allow-top-navigation-to-custom-protocols'), 'dial');
  assert.match(attribute('allow'), /(^|;\s*)clipboard-write(;|$)/, 'copy');
  assert.match(attribute('allow'), /(^|;\s*)publickey-credentials-get(;|$)/, 'fingerprint');
});

test('the frame stays inside the page', () => {
  const can = attribute('sandbox').split(' ');
  for (const never of ['allow-top-navigation', 'allow-top-navigation-by-user-activation', 'allow-popups', 'allow-modals', 'allow-downloads']) {
    assert.ok(!can.includes(never), never);
  }
});
