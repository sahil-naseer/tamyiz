// A coupon saved in the browser must never keep showing a price the server will not charge (10 Dec 2026: a deleted
// 90% coupon kept showing ₹43 for a ₹432 e-book in the bag, while the server would charge ₹432).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../server/ssr-env.js';
import { store } from '../src/scripts/store.js';
import { calculateOrderTotal } from '../server/payments.js';

const book = { id: 'b1', cartItemId: 'b1-PDF', productId: 'b1', name: 'Book', price: 432, quantity: 1, isDigital: true };

function withFetch(handler, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => handler(String(url));
  return fn().finally(() => { globalThis.fetch = real; });
}
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

test('coupon refresh: a coupon the server no longer knows is removed and the bag shows the real price', async () => {
  store.showToast = () => {};
  store.cart = [{ ...book }];
  store.coupon = { code: 'OLD90', type: 'percent', value: 90, label: '', minOrder: 0 };
  assert.equal(store.getTotal(), 43);
  await withFetch(() => reply(404, { valid: false }), () => store.revalidateCoupon());
  assert.equal(store.coupon, null);
  assert.equal(store.getTotal(), 432);
  // Same total as the server, which ignores unknown codes.
  assert.equal(calculateOrderTotal([book], 'OLD90', [{ id: 'b1', price: 432, status: 'on-sale' }], {}).total, 432);
});

test('coupon refresh: a changed coupon is updated to the server values', async () => {
  store.showToast = () => {};
  store.cart = [{ ...book }];
  store.coupon = { code: 'READ', type: 'percent', value: 90, label: '', minOrder: 0 };
  await withFetch(() => reply(200, { valid: true, coupon: { code: 'READ', type: 'percent', value: 10, label: '', minOrder: 0 } }),
    () => store.revalidateCoupon());
  assert.equal(store.coupon.value, 10);
  assert.equal(store.getTotal(), 389);
});

test('coupon refresh: network errors and rate limits keep the coupon (the server still decides at checkout)', async () => {
  store.showToast = () => {};
  store.cart = [{ ...book }];
  const kept = { code: 'READ', type: 'percent', value: 10, label: '', minOrder: 0 };
  store.coupon = { ...kept };
  await withFetch(() => reply(429, { valid: false }), () => store.revalidateCoupon());
  assert.deepEqual(store.coupon, kept);
  await withFetch(() => { throw new Error('offline'); }, () => store.revalidateCoupon());
  assert.deepEqual(store.coupon, kept);
  store.coupon = null;
  store.cart = [];
});

test('bag: one copy per e-book, even when an old saved bag has the same book under two variant labels', async () => {
  const { products } = await import('../src/data/products.js');
  store.showToast = () => {};
  store.notify = () => {};
  const p = { id: 'b1', slug: 'b1', name: 'Book', price: 432, available: true, images: [] };
  products.splice(0, products.length, p);
  store.coupon = null;
  store.cart = [{ ...book, cartItemId: 'b1-PDF', variant: 'PDF' }];
  store.addToCart(p, 'Standard', 1, null, null, { quiet: true });
  assert.equal(store.cart.length, 1);
  store.cart = [{ ...book, cartItemId: 'b1-PDF', variant: 'PDF' }, { ...book, cartItemId: 'b1-Standard', variant: 'Standard' }];
  store.pruneUnavailable();
  assert.equal(store.cart.length, 1);
  assert.equal(store.getTotal(), 432);
  products.splice(0, products.length);
  store.cart = [];
});
