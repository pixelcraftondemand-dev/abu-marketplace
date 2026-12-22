import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MerchantHubModal } from '../src/components/MerchantHubModal.tsx';

/** The seller's screen as it first opens, before ABU has answered what this person already sells. */
type Tab = NonNullable<React.ComponentProps<typeof MerchantHubModal>['initialTab']>;

const currentUser = { id: 'user_test', name: 'Test Merchant', provider: 'clerk', isVerified: true, role: 'buyer', joinedAt: 'Nov 2026' } as const;

const open = (initialTab: Tab) =>
  renderToStaticMarkup(React.createElement(MerchantHubModal, { isOpen: true, onClose() {}, onListingChanged() {}, initialTab, currentUser }))
    .replace(/<svg[\s\S]*?<\/svg>/g, '')
    .replace(/<[^>]+>/g, '|')
    .replace(/\|+/g, '|');

test('selling one item and offering a service each open on their own form', () => {
  assert.match(open('single_product'), /\|Create Store\|List Product\|Offer Service\|My listings\|/);
  assert.match(open('single_product'), /Item Title \*.*Item Photo.*Price in SLE \*.*Stock available \*/);
  assert.match(open('service'), /Trade Profession \*.*Consultation &amp; Diagnostic Fee \(SLE\) \*.*Send for review/);
});

test('nobody is shown the form for a new store before ABU knows whether they have one', () => {
  for (const tab of ['store', 'dashboard'] as const) {
    assert.match(open(tab), /Loading your store…/, tab);
    assert.doesNotMatch(open(tab), /Store Name|Create Store/, tab);
  }
});

test('a closed screen shows nothing', () => {
  assert.equal(renderToStaticMarkup(React.createElement(MerchantHubModal, { isOpen: false, onClose() {}, onListingChanged() {} })), '');
});
