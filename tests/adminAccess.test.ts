import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSessionRole, verifiedEmailOf } from '../server/supabase.ts';
import { isAdmin } from '../server/storeSubmissions.ts';

test('a Clerk admin grant survives the buyer profile created on first load', () => {
  // clerk_profiles.role defaults to 'buyer', so preferring it would silently lock an
  // operator out of the review queue after their first signed-in request.
  assert.equal(resolveSessionRole('admin', 'buyer'), 'admin');
});

test('a profile admin grant survives buyer Clerk metadata', () => {
  assert.equal(resolveSessionRole('buyer', 'admin'), 'admin');
});

test('a logistics grant is preserved from either source', () => {
  assert.equal(resolveSessionRole('logistics_agent', 'buyer'), 'logistics_agent');
  assert.equal(resolveSessionRole(undefined, 'logistics_agent'), 'logistics_agent');
});

test('ordinary roles are taken from the profile, then metadata, then buyer', () => {
  assert.equal(resolveSessionRole('buyer', 'merchant'), 'merchant');
  assert.equal(resolveSessionRole('merchant', undefined), 'merchant');
  assert.equal(resolveSessionRole(undefined, undefined), 'buyer');
  assert.equal(resolveSessionRole(42, null), 'buyer');
});

test('ADMIN_EMAIL from older deployments still grants access', () => {
  const saved = { emails: process.env.ADMIN_EMAILS, email: process.env.ADMIN_EMAIL };
  delete process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAIL = 'operator@example.com';
  try {
    assert.equal(isAdmin({ id: 'u1', email: 'operator@example.com', role: 'buyer' }), true);
    assert.equal(isAdmin({ id: 'u2', email: 'stranger@example.com', role: 'buyer' }), false);
    assert.equal(isAdmin({ id: 'u3', email: 'operator@example.com', role: 'admin' }), true);
  } finally {
    if (saved.emails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = saved.emails;
    if (saved.email === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = saved.email;
  }
});

const address = (id: string, emailAddress: string, status: string | null) => ({ id, emailAddress, verification: status ? { status } : null });

test('only an address the account has verified counts as its email', () => {
  const owner = 'fouadbabasiekamara@gmail.com';
  // Someone who signed up with a phone number types the owner's address into their account and
  // never enters Clerk's code: that must not reach the admin allow-list.
  const typedOnly = { primaryEmailAddressId: null, emailAddresses: [address('e1', owner, 'unverified')] };
  assert.equal(verifiedEmailOf(typedOnly), null);
  assert.equal(isAdmin({ id: 'u1', email: verifiedEmailOf(typedOnly) }), false);
  // The same with no verification record at all.
  assert.equal(verifiedEmailOf({ primaryEmailAddressId: 'e1', emailAddresses: [address('e1', owner, null)] }), null);
});

test('the verified primary address wins, then any other verified address', () => {
  const both = {
    primaryEmailAddressId: 'e2',
    emailAddresses: [address('e1', 'old@example.com', 'verified'), address('e2', 'main@example.com', 'verified')],
  };
  assert.equal(verifiedEmailOf(both), 'main@example.com');
  const primaryUnverified = {
    primaryEmailAddressId: 'e2',
    emailAddresses: [address('e1', 'old@example.com', 'verified'), address('e2', 'new@example.com', 'unverified')],
  };
  assert.equal(verifiedEmailOf(primaryUnverified), 'old@example.com');
  assert.equal(verifiedEmailOf({ primaryEmailAddressId: null, emailAddresses: [] }), null);
  assert.equal(verifiedEmailOf({}), null);
});
