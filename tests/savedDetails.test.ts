import assert from 'node:assert/strict';
import test from 'node:test';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const { prefillFor, rememberDetails, loadSavedDetails } = await import('../src/lib/savedDetails.ts');

test('a signed-in person starts with their account name and number', () => {
  store.clear();
  assert.deepEqual(prefillFor({ id: 'user_a', name: 'Aminata Kamara', whatsappNumber: '076123456', email: 'a@example.com' }), {
    name: 'Aminata Kamara', phone: '076123456', address: '', landmark: '', email: 'a@example.com',
  });
});

test('details used last time come back, for that account only', () => {
  store.clear();
  rememberDetails('user_a', { name: ' Aminata K ', phone: '077000111', address: '12 Wilkinson Road', landmark: '' });
  const next = prefillFor({ id: 'user_a', name: 'Aminata Kamara' });
  assert.equal(next.name, 'Aminata K');
  assert.equal(next.phone, '077000111');
  assert.equal(next.address, '12 Wilkinson Road');
  assert.deepEqual(prefillFor({ id: 'user_b', name: 'Musa' }).address, '');
  // Empty boxes never wipe what was saved before.
  rememberDetails('user_a', { address: '' });
  assert.equal(loadSavedDetails('user_a').address, '12 Wilkinson Road');
});

test('signed-out visitors get nothing from storage', () => {
  store.clear();
  rememberDetails(undefined, { name: 'Guest' });
  assert.equal(store.size, 0);
  assert.equal(prefillFor(null).name, '');
});
