import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { StepRefused, fakeDatabase, supabaseExports, type Row } from './helpers/fakeDatabase.ts';

/**
 * DealGuard: what happens to an order's money, from the payment arriving to the seller being paid
 * or the buyer having it back. The stand-in Anbarr Pay below writes down every movement, so a
 * payment made twice fails these tests. The locked steps are simplified here; the real ones are
 * SQL (supabase/migrations/20261222090000_order_flow.sql).
 */

const orderOf = (id: string) => db.tables.orders.find((row) => row.id === id)!;
const linesOf = (id: string) => db.tables.order_items.filter((row) => row.order_id === id);
const isOpen = (line: Row) => line.fulfillment_status !== 'cancelled';

function cancelWhole(order: Row, by: string) {
  const held = order.escrow_status === 'held';
  const amount = held ? order.total_sle - order.refunded_amount : 0;
  Object.assign(order, { order_status: 'cancelled', cancelled_by: by });
  if (held) Object.assign(order, { refunded_amount: order.total_sle, refund_due: true });
  for (const line of linesOf(order.id)) line.fulfillment_status = 'cancelled';
  return { refundDue: held, amount };
}

const db = fakeDatabase(
  {},
  {
    unique: { scheduled_sends: ['job', 'key'] },
    steps: {
      cancel_order: ({ p_order_id, p_cancelled_by }) => {
        const order = orderOf(p_order_id);
        if (order.order_status === 'cancelled') throw new StepRefused('ALREADY_CANCELLED');
        if (linesOf(p_order_id).some((line) => isOpen(line) && line.fulfillment_status !== 'placed')) throw new StepRefused('ALREADY_PROCESSED');
        return cancelWhole(order, p_cancelled_by);
      },
      decline_order_lines: ({ p_order_id, p_seller_ids }) => {
        const order = orderOf(p_order_id);
        const mine = linesOf(p_order_id).filter((line) => p_seller_ids.includes(line.store_id) && isOpen(line));
        const amount = mine.reduce((sum, line) => sum + line.quantity * line.unit_price_sle, 0);
        if (mine.length === linesOf(p_order_id).filter(isOpen).length) return { orderCancelled: true, ...cancelWhole(order, 'seller') };
        for (const line of mine) line.fulfillment_status = 'cancelled';
        const held = order.escrow_status === 'held';
        if (held) Object.assign(order, { refunded_amount: order.refunded_amount + amount, refund_due: true });
        return { orderCancelled: false, refundDue: held, amount };
      },
      confirm_delivery: ({ p_order_id, p_confirmed_by, p_used_key }) => {
        const order = orderOf(p_order_id);
        if (order.order_status === 'cancelled') throw new StepRefused('ALREADY_CANCELLED');
        const first = order.order_status !== 'delivered';
        Object.assign(order, { order_status: 'delivered', delivery_confirmed_by: p_confirmed_by });
        if (first) order.delivered_at = new Date(clock).toISOString();
        if (p_used_key) order.delivery_key_used_at = new Date(clock).toISOString();
        return { complete: true, orderStatus: 'delivered', first };
      },
      open_dispute: ({ p_order_id, p_buyer_id, p_reason }) => {
        const order = orderOf(p_order_id);
        db.tables.disputes.push({ id: `dis-${p_order_id}`, order_id: p_order_id, opened_by: p_buyer_id, reason: p_reason, status: 'open', opened_from: order.order_status });
        order.order_status = 'disputed';
      },
      // The real step is SQL (supabase/migrations/20261226160000_buyer_refund_undelivered.sql).
      refund_undelivered_order: ({ p_order_id, p_buyer_id, p_wait_minutes }) => {
        const order = orderOf(p_order_id);
        if (order.buyer_id !== p_buyer_id) throw new StepRefused('NOT_THE_BUYER');
        if (order.order_status === 'cancelled') throw new StepRefused('ALREADY_CANCELLED');
        if (order.order_status === 'disputed') throw new StepRefused('IN_DISPUTE');
        if (['delivered', 'completed'].includes(order.order_status) || order.delivery_key_used_at) throw new StepRefused('ALREADY_DELIVERED');
        if (order.payment_method !== 'anbarr') throw new StepRefused('PAY_ON_DELIVERY');
        if (order.escrow_status === 'released') throw new StepRefused('ALREADY_RELEASED');
        if (order.escrow_status !== 'held') throw new StepRefused('NOT_HELD');
        if (linesOf(p_order_id).some((row) => row.fulfillment_status === 'delivered')) throw new StepRefused('PART_DELIVERED');
        const since = Date.parse(order.escrow_held_at ?? order.created_at);
        if (since + p_wait_minutes * 60_000 > clock) throw new StepRefused('TOO_SOON');
        const { amount } = cancelWhole(order, 'buyer');
        order.cancel_reason = 'not_delivered';
        return { amount, from: 'held' };
      },
      order_status_from_lines: ({ p_order_id }) => (linesOf(p_order_id).every((line) => line.fulfillment_status === 'delivered') ? 'delivered' : 'in_transit'),
      close_dispute: ({ p_dispute_id, p_dispute_status, p_order_status, p_escrow_status, p_refund_amount }) => {
        const dispute = db.tables.disputes.find((row) => row.id === p_dispute_id)!;
        if (dispute.status !== 'open') throw new StepRefused('DISPUTE_ALREADY_CLOSED');
        dispute.status = p_dispute_status;
        Object.assign(orderOf(dispute.order_id), {
          order_status: p_order_status,
          ...(p_escrow_status ? { escrow_status: p_escrow_status } : {}),
          ...(p_refund_amount === null ? {} : { refunded_amount: p_refund_amount }),
        });
      },
    },
  },
);
mock.module(new URL('../server/supabase.ts', import.meta.url).href, { namedExports: supabaseExports(db.client) });

const { AnbarrPayError } = await import('../server/anbarrPay.ts');
const { memoryPaymentStore } = await import('../server/payments.ts');
const { OrderFlowError, createOrderFlow } = await import('../server/orderFlow.ts');
const { AUTO_RELEASE_AFTER_MS } = await import('../server/dealGuard.ts');
const { findDeliveryKeyInText } = await import('../server/escrow.ts');
const { useSellerNudgeChannel } = await import('../server/sellerNudges.ts');

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
let clock = 0;
/** Money at Anbarr Pay, in minor units. */
let bank: Record<string, { amount: number; refunded: number; status: string; hold: string | null }>;
let moves: string[];
/** 'down': nothing gets through. 'lost': the money moves but the answer never comes back. */
let line: 'up' | 'down' | 'lost';

const say = (id: string) => {
  const { amount, refunded, status, hold } = bank[id];
  return { id, status, amount_minor: amount, refunded_minor: refunded, escrow: true, escrow_status: hold };
};
async function ask(id: string, work: () => void = () => {}) {
  const unreachable = () => new AnbarrPayError('unreachable', 503, 'Anbarr Pay is not responding right now.');
  if (line === 'down') throw unreachable();
  work();
  if (line === 'lost') throw unreachable();
  return say(id);
}
const gateway: any = {
  getCheckout: (id: string) => ask(id),
  cancelCheckout: (id: string) =>
    ask(id, () => {
      if (bank[id].status !== 'created') throw new AnbarrPayError('already paid', 400, 'x');
      bank[id].status = 'expired';
    }),
  releaseCheckout: (id: string) =>
    ask(id, () => {
      if (bank[id].hold === 'released') return;
      assert.equal(bank[id].hold, 'held', 'only held money can be paid out');
      moves.push(`release ${bank[id].amount - bank[id].refunded}`);
      bank[id].hold = 'released';
    }),
  refundCheckout: (id: string, amount: number, total: number) =>
    ask(id, () => {
      if (bank[id].refunded === total) return; // the same request again
      assert.ok(bank[id].refunded + amount <= bank[id].amount, 'more goes back than was paid');
      moves.push(`refund ${amount}`);
      bank[id].refunded += amount;
      if (bank[id].refunded < bank[id].amount) return;
      // Once paid out, a refund comes from ABU's own Anbarr Pay balance, and the hold stays released.
      Object.assign(bank[id], { status: 'refunded', hold: bank[id].hold === 'held' ? 'refunded' : bank[id].hold });
    }),
};
let payments: ReturnType<typeof memoryPaymentStore>;
let receipts: string[];
let receiptKeys: Array<string | undefined>;
let emailed: string[];
let packEmails: Array<{ owner: string; number: number; total: number; to: string }>;
let sellerNudges: Array<{ kind: string; ownerId: string }>;
let flow: ReturnType<typeof createOrderFlow>;
/** What the shop promises: up to 4 hours in central Freetown, up to 72 in the farthest district. */
const transitTimeOf = (id: string | null) =>
  (({ 'freetown-central': 'Same-Day (2–4 hrs)', far: '48–72 hrs' }) as Record<string, string>)[id ?? ''];

const inbox = (user: string) => db.tables.notifications.filter((row) => row.user_id === user);
const refused = (code: string) => (error: unknown) => error instanceof OrderFlowError && error.code === code;
const quietErrors = mock.method(console, 'error', () => {});

beforeEach(() => {
  clock = Date.parse('2026-12-20T10:00:00Z');
  line = 'up';
  bank = {};
  moves = [];
  receipts = [];
  receiptKeys = [];
  emailed = [];
  packEmails = [];
  sellerNudges = [];
  useSellerNudgeChannel(async (alert) => {
    sellerNudges.push({ kind: alert.kind, ownerId: alert.ownerId });
  });
  payments = memoryPaymentStore((orderId, status) => Object.assign(orderOf(orderId), { payment_status: status }));
  Object.assign(db.tables, {
    orders: [], order_items: [], notifications: [], escrow_audit_log: [], disputes: [], seller_wallet_credits: [], order_payments: [], scheduled_sends: [],
    store_submissions: ['a', 'b'].map((name) => ({
      id: name, kind: 'store', status: 'approved', owner_id: `seller-${name}`, owner_email: `${name}@example.com`, name: `Store ${name}`, created_store_id: `store-${name}`,
    })),
  });
  db.broken.clear();
  flow = createOrderFlow({ gateway, payments, now: () => clock, sendReceipt: async (id, extras) => { receipts.push(id); receiptKeys.push(extras?.deliveryKey); },
    emailSellers: async (_id, sales) => emailed.push(...sales.map(({ seller }) => seller.ownerId)),
    emailPackReminder: async (sale) =>
      packEmails.push({ owner: sale.seller.ownerId, number: sale.reminderNumber, total: sale.totalReminders, to: sale.seller.email }),
    packReminderMinutes: [30, 90, 24 * 60], transitTimeOf });
});

/** An order for 100 from store a and 60 from store b, with 15 delivery. */
async function placed(overrides: Row = {}) {
  db.tables.orders.push({
    id: 'ord', kind: 'goods', buyer_id: 'buyer', tracking_number: 'ABU-SL-ABCD-2345', destination_id: 'freetown-central', order_status: 'placed',
    payment_method: 'anbarr', payment_status: 'awaiting_payment', subtotal_sle: 160, total_sle: 175, refunded_amount: 0, refund_due: false,
    escrow_hold_id: null, escrow_status: null, created_at: new Date(clock).toISOString(), ...overrides,
  });
  db.tables.order_items.push(
    { order_id: 'ord', store_id: 'store-a', title: 'Clay pot', quantity: 2, unit_price_sle: 50, fulfillment_status: 'placed' },
    { order_id: 'ord', store_id: 'store-b', title: 'Lamp', quantity: 1, unit_price_sle: 60, fulfillment_status: 'placed' },
  );
  if (orderOf('ord').payment_method === 'cash') return;
  bank.chk = { amount: 17500, refunded: 0, status: 'created', hold: null };
  await payments.insert({
    orderId: 'ord', attempt: 1, checkoutId: 'chk', method: 'anbarr', phone: '', amountMinor: 17500, status: 'awaiting_payment',
    payerInstruction: null, failureReason: null, updatedAt: new Date(clock).toISOString(),
  });
}
const buyerPays = () => Object.assign(bank.chk, { status: 'succeeded', hold: 'held' });
async function paid() {
  await placed();
  buyerPays();
  await flow.settle('ord', 0);
  db.tables.notifications = db.tables.notifications.filter((row) => row.type === 'payment_secured');
}
function sent() {
  orderOf('ord').order_status = 'in_transit';
  for (const row of linesOf('ord')) row.fulfillment_status = 'dispatched';
}
function arrived(by = 'rider') {
  sent();
  for (const row of linesOf('ord')) row.fulfillment_status = 'delivered';
  Object.assign(orderOf('ord'), { order_status: 'delivered', delivered_at: new Date(clock).toISOString(), delivery_confirmed_by: by });
}

test('a payment that arrives is held once, the buyer gets the key and the sellers pack', async () => {
  await placed();
  assert.equal((await flow.settle('ord', 0))?.status, 'awaiting_payment');
  assert.equal(orderOf('ord').escrow_status, null, 'nothing is held before the money is there');
  assert.deepEqual([db.tables.notifications, receipts, emailed], [[], [], []], 'and nobody is told about it');
  buyerPays();
  await flow.settle('ord', 0);
  const order = orderOf('ord');
  assert.deepEqual([order.escrow_status, order.escrow_hold_id, order.payment_status], ['held', 'anbarr:chk', 'paid']);

  const [message] = inbox('buyer');
  const key = findDeliveryKeyInText(message.body, order.delivery_key_salt, order.delivery_key_hash);
  assert.match(String(key), /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal(JSON.stringify(order).includes(key!), false, 'the order keeps no readable copy');
  assert.match(message.body, /SLE 175/);
  assert.deepEqual([...inbox('seller-a'), ...inbox('seller-b')].map((row) => row.title), Array(2).fill('Payment received. Pack the order'));
  assert.equal(inbox('seller-a')[0].body.includes(key!), false, 'the seller never reads the key');
  assert.deepEqual(emailed.sort(), ['seller-a', 'seller-b'], 'their email waits for the money too');
  assert.deepEqual(receipts, ['ord']);
  assert.deepEqual(receiptKeys, [key], 'the confirmation email carries the same key');

  // The same news again (a webhook sent twice, another screen asking) changes nothing.
  const before = JSON.stringify(db.tables);
  await flow.secure((await payments.latest('ord'))!);
  await flow.settle('ord', 0);
  assert.equal(JSON.stringify(db.tables), before);
  assert.deepEqual(moves, []);
});

test('money for an order that is already cancelled goes straight back', async () => {
  await placed({ order_status: 'cancelled' });
  buyerPays();
  await flow.settle('ord', 0);
  assert.deepEqual(moves, ['refund 17500']);
  assert.equal(orderOf('ord').escrow_status, 'refunded');
  assert.match(inbox('buyer').at(-1)!.body, /SLE 175 .* back in your Anbarr Pay wallet/);
  assert.equal(inbox('seller-a').length, 0, 'no seller is told to pack it');
});

test('a part turned down while the buyer was paying the old total goes back', async () => {
  await placed();
  linesOf('ord')[1].fulfillment_status = 'cancelled';
  Object.assign(orderOf('ord'), { total_sle: 115, subtotal_sle: 100 });
  buyerPays();
  await flow.settle('ord', 0);
  assert.deepEqual(moves, ['refund 6000']);
  assert.deepEqual([orderOf('ord').escrow_status, orderOf('ord').refunded_amount, orderOf('ord').refund_due], ['held', 60, false]);
});

test('a payment marked paid but never recorded as held is repaired, with money that is really held', async () => {
  await placed();
  buyerPays();
  db.broken.add('orders'); // the database failed half way through the first news
  await assert.rejects(flow.settle('ord', 0));
  db.broken.clear();
  assert.deepEqual([orderOf('ord').payment_status, orderOf('ord').escrow_hold_id], ['paid', null]);
  bank.chk.hold = null;
  await flow.settle('ord');
  assert.equal(orderOf('ord').escrow_hold_id, null, 'Anbarr Pay holds nothing, so nothing is written as held');
  bank.chk.hold = 'held';
  await flow.settle('ord');
  assert.equal(orderOf('ord').escrow_status, 'held');
});

test('only the buyer can cancel, confirm, report or read the key', async () => {
  await paid();
  for (const someone of ['seller-a', 'stranger']) {
    await assert.rejects(flow.cancelOrder('ord', someone), refused('ORDER_NOT_FOUND'));
    await assert.rejects(flow.confirmDelivery('ord', { by: 'customer', actorId: someone }), refused('ORDER_NOT_FOUND'));
    await assert.rejects(flow.reportProblem('ord', someone, 'It never came'), refused('ORDER_NOT_FOUND'));
    await assert.rejects(flow.deliveryKey('ord', someone), refused('NOT_THE_BUYER'));
  }
  assert.deepEqual([orderOf('ord').order_status, moves.length], ['placed', 0]);
});

test('cancelling gives everything back, and only until a seller has started', async () => {
  await paid();
  assert.deepEqual(await flow.cancelOrder('ord', 'buyer'), { refund: 'returned', amountSLE: 175, paymentMethod: 'anbarr' });
  assert.deepEqual(moves, ['refund 17500']);
  assert.deepEqual([orderOf('ord').order_status, orderOf('ord').payment_status, orderOf('ord').refund_due], ['cancelled', 'refunded', false]);
  assert.equal(inbox('seller-a').at(-1)!.title, 'Order cancelled');
  await assert.rejects(flow.cancelOrder('ord', 'buyer'), refused('ALREADY_CANCELLED'));

  db.tables.orders = [];
  db.tables.order_items = [];
  payments.records.length = 0;
  await paid();
  linesOf('ord')[0].fulfillment_status = 'packed';
  await assert.rejects(flow.cancelOrder('ord', 'buyer'), refused('ALREADY_PROCESSED'));
  assert.deepEqual(moves, ['refund 17500'], 'nothing more moved');
});

test('cancelling an order nobody paid closes its payment, so it can no longer be paid', async () => {
  await placed();
  assert.equal((await flow.cancelOrder('ord', 'buyer')).refund, 'none');
  assert.equal(bank.chk.status, 'expired');
  assert.match(inbox('buyer')[0].body, /Nothing was charged/);
  assert.deepEqual(inbox('seller-a'), [], 'its sellers never heard of it');
});

test('with Anbarr Pay unreachable the refund stays owed, and the sweep gives it back once', async () => {
  await paid();
  line = 'down';
  assert.equal((await flow.cancelOrder('ord', 'buyer')).refund, 'pending');
  assert.deepEqual([orderOf('ord').order_status, orderOf('ord').refund_due, orderOf('ord').refunded_amount], ['cancelled', true, 175]);
  assert.equal((await flow.sweep()).refunded, 0);

  // The money moves but the answer is lost: the next try finds it done and moves nothing more.
  line = 'lost';
  await flow.sweep();
  line = 'up';
  assert.equal((await flow.sweep()).refunded, 1);
  assert.deepEqual(moves, ['refund 17500']);
  assert.equal(orderOf('ord').refund_due, false);
  assert.equal((await flow.sweep()).refunded, 0);
  assert.equal(inbox('buyer').filter((row) => row.type === 'order_refunded').length, 1);
});

test('two servers never work on the same refund, and one that stopped half way is taken over', async () => {
  await paid();
  Object.assign(orderOf('ord'), { refund_due: true, refunded_amount: 60, refund_started_at: new Date(clock).toISOString() });
  assert.equal(await flow.payBack('ord'), 'pending');
  assert.deepEqual(moves, []);
  clock += 3 * 60 * 1000;
  assert.equal(await flow.payBack('ord'), 'returned');
  assert.deepEqual(moves, ['refund 6000']);
  assert.equal(orderOf('ord').escrow_status, 'held', 'a part refund leaves the rest held');
});

test('one seller turning down their part gives back that part only', async () => {
  await paid();
  const result = await flow.declineOrder('ord', ['store-b'], { id: 'seller-b' }, { reason: 'Broken in the shop' });
  assert.deepEqual([result.refund, result.amountSLE, result.orderCancelled], ['returned', 60, false]);
  assert.deepEqual(moves, ['refund 6000']);
  assert.match(inbox('buyer').find((row) => row.type === 'order_cancelled')!.body, /1 × Lamp: Broken in the shop\. SLE 60 is going back to you/);
  await assert.rejects(flow.declineOrder('ord', ['store-c'], {}, { reason: 'x' }), refused('ORDER_NOT_FOUND'));
  assert.deepEqual(await flow.declineOrder('ord', ['store-a'], { id: 'seller-a' }, { reason: 'Sold out' }), {
    refund: 'returned', amountSLE: 115, paymentMethod: 'anbarr', orderCancelled: true,
  });
  assert.equal(bank.chk.refunded, 17500, 'with nothing left, the delivery fee goes back too');
});

test('the buyer’s word or their key pays the sellers; the rider’s word alone does not', async () => {
  await paid();
  sent();
  assert.equal((await flow.confirmDelivery('ord', { by: 'rider' })).escrow, 'none');
  assert.deepEqual(moves, []);
  db.tables.seller_wallet_credits = [
    { order_id: 'ord', seller_id: 'store-a', amount_sle: 100 },
    { order_id: 'ord', seller_id: 'store-b', amount_sle: 60 },
  ];
  assert.equal((await flow.confirmDelivery('ord', { by: 'customer', actorId: 'buyer' })).escrow, 'released');
  assert.deepEqual(moves, ['release 17500']);
  assert.match(inbox('seller-b').at(-1)!.body, /SLE 60 for 1 × Lamp is in your ABU wallet/);
  assert.equal((await flow.release('ord', {})), 'none', 'it is paid out once');

  Object.assign(orderOf('ord'), { order_status: 'in_transit', escrow_status: 'held', delivery_key_used_at: null });
  bank.chk.hold = 'held';
  assert.equal((await flow.confirmDelivery('ord', { by: 'rider', usedKey: true })).escrow, 'released');
});

test('a parcel nobody confirmed is paid for after three days, and a failed payment is tried again', async () => {
  await paid();
  arrived();
  clock += AUTO_RELEASE_AFTER_MS - 1000;
  assert.equal((await flow.sweep()).released, 0);
  assert.equal(orderOf('ord').escrow_status, 'held');
  clock += 1000;
  line = 'down';
  assert.equal((await flow.sweep()).failed > 0, true);
  assert.equal(orderOf('ord').escrow_status, 'held');
  line = 'lost';
  await flow.sweep();
  line = 'up';
  assert.equal((await flow.sweep()).released, 1);
  assert.deepEqual(moves, ['release 17500']);
  assert.equal(db.tables.escrow_audit_log.at(-1)!.event_type, 'auto_release');
});

test('what a seller turned down goes back before the rest is paid out', async () => {
  await paid();
  arrived('customer');
  Object.assign(orderOf('ord'), { refund_due: true, refunded_amount: 60 });
  await flow.sweep();
  assert.deepEqual(moves, ['refund 6000', 'release 11500']);
});

async function reported() {
  await paid();
  arrived();
  await flow.reportProblem('ord', 'buyer', 'The pot is broken');
  assert.equal(orderOf('ord').order_status, 'disputed');
}
const decide = (input: Partial<Parameters<typeof flow.closeDispute>[1]>) =>
  flow.closeDispute('dis-ord', { action: 'resolve', resolution: 'We saw the photos.', refundSLE: null, outsideAbu: false, ...input }, { id: 'staff', role: 'admin' });

test('a report keeps the money where it is until support decides', async () => {
  await reported();
  assert.match(inbox('buyer').at(-1)!.body, /not paid until it is settled/);
  assert.match(inbox('seller-a').at(-1)!.body, /The pot is broken/);
  clock += 30 * DAY;
  await flow.sweep();
  assert.deepEqual(moves, []);

  assert.deepEqual(await decide({}), { orderId: 'ord', refundedSLE: 175, released: false, held: false, orderStatus: 'refunded' });
  assert.deepEqual(moves, ['refund 17500']);
  await assert.rejects(decide({}), refused('DISPUTE_CLOSED'));
});

test('support can give back a part, and the sellers get the rest', async () => {
  await reported();
  const closed = await decide({ refundSLE: 25 });
  assert.deepEqual([closed.refundedSLE, closed.released, closed.orderStatus], [25, true, 'completed']);
  assert.deepEqual(moves, ['refund 2500', 'release 15000']);
  assert.match(inbox('seller-a').at(-1)!.body, /SLE 25 went back to the buyer/);
});

test('closing without a refund pays for a parcel that arrived, and only then', async () => {
  await reported();
  assert.equal((await decide({ action: 'dismiss' })).orderStatus, 'completed');
  assert.deepEqual(moves, ['release 17500']);

  db.tables.orders = [];
  db.tables.order_items = [];
  db.tables.disputes = [];
  payments.records.length = 0;
  await paid();
  sent();
  await flow.reportProblem('ord', 'buyer', 'It is late');
  const closed = await decide({ action: 'dismiss' });
  assert.deepEqual([closed.orderStatus, closed.held, closed.released], ['in_transit', true, false]);
  assert.equal(moves.length, 1, 'the parcel is still on its way, so nobody was paid');
});

test('a decision that could not move the money leaves the report open, and trying again finishes it', async () => {
  await reported();
  line = 'down';
  await assert.rejects(decide({}));
  assert.equal(db.tables.disputes[0].status, 'open');
  line = 'up';
  db.broken.add('close_dispute'); // the money moved, but the report could not be closed
  await assert.rejects(decide({ refundSLE: 25 }));
  db.broken.clear();
  assert.deepEqual([db.tables.disputes[0].status, orderOf('ord').refunded_amount], ['open', 0]);
  const closed = await decide({ refundSLE: 25 });
  assert.deepEqual([closed.refundedSLE, closed.orderStatus], [25, 'completed']);
  assert.deepEqual(moves, ['refund 2500', 'release 15000'], 'nothing moved a second time');
  assert.equal(orderOf('ord').refunded_amount, 25);
});

test('support may change the decision after one that stopped half way', async () => {
  await reported();
  db.broken.add('close_dispute');
  await assert.rejects(decide({ refundSLE: 25 }));
  db.broken.clear();
  const closed = await decide({});
  assert.deepEqual([closed.refundedSLE, closed.orderStatus], [175, 'refunded']);
  assert.deepEqual(moves, ['refund 2500', 'release 15000', 'refund 15000'], 'only what was missing');
});

test('money that already went back is counted even when the report is then closed without a refund', async () => {
  await reported();
  db.broken.add('close_dispute');
  await assert.rejects(decide({ refundSLE: 25 }));
  db.broken.clear();
  assert.equal((await decide({ action: 'dismiss' })).refundedSLE, 25);
  assert.equal(orderOf('ord').refunded_amount, 25, 'so the sellers are credited with what is left');
});

test('the key can be read again, and is replaced only if its message never arrived', async () => {
  await paid();
  const { deliveryKey } = await flow.deliveryKey('ord', 'buyer');
  assert.equal((await flow.deliveryKey('ord', 'buyer')).deliveryKey, deliveryKey);
  assert.ok(inbox('buyer')[0].body.includes(deliveryKey));
  db.tables.notifications = [];
  const replaced = await flow.deliveryKey('ord', 'buyer');
  assert.notEqual(replaced.deliveryKey, deliveryKey);
  assert.equal((await flow.deliveryKey('ord', 'buyer')).deliveryKey, replaced.deliveryKey);
  db.tables.notifications = [];
  arrived();
  await assert.rejects(flow.deliveryKey('ord', 'buyer'), refused('NO_DELIVERY_KEY'));
});

test('an order nobody paid for is closed after 45 minutes, but not under a buyer who is paying', async () => {
  await placed();
  clock += 45 * MINUTE - 1000;
  assert.equal((await flow.sweep()).expired, 0);
  clock += 2000;
  await payments.update('chk', { updatedAt: new Date(clock).toISOString() });
  assert.equal((await flow.sweep()).expired, 0, 'they opened the payment a moment ago');
  clock += 11 * MINUTE;
  line = 'down';
  assert.equal((await flow.sweep()).expired, 0, 'Anbarr Pay cannot say whether it was paid');
  line = 'up';
  assert.equal((await flow.sweep()).expired, 1);
  assert.equal(orderOf('ord').cancelled_by, 'system');
  assert.match(inbox('buyer')[0].body, /not paid for within 45 minutes/);
  assert.deepEqual(inbox('seller-a'), [], 'its sellers never heard of it');
});

test('the wait for an unpaid order follows its setting', async () => {
  flow = createOrderFlow({ gateway, payments, now: () => clock, unpaidGoodsMinutes: 120 });
  await placed();
  clock += 100 * MINUTE;
  assert.equal((await flow.sweep()).expired, 0);
  clock += 21 * MINUTE;
  assert.equal((await flow.sweep()).expired, 1);
  assert.match(inbox('buyer')[0].body, /not paid for within 2 hours/);
});

test('a payment made in the last second is kept, not closed', async () => {
  await placed();
  clock += DAY + 2 * 60 * 60 * 1000;
  buyerPays();
  assert.equal((await flow.sweep()).expired, 0);
  assert.deepEqual([orderOf('ord').order_status, orderOf('ord').escrow_status], ['placed', 'held']);
});

/** Sweeps at this many minutes after the order was paid, stamping new messages with the test's clock. */
async function sweepAtMinute(minutes: number, start = Date.parse('2026-12-20T10:00:00Z')) {
  clock = start + minutes * MINUTE;
  const known = db.tables.notifications.length;
  const { reminded } = await flow.sweep();
  for (const row of db.tables.notifications.slice(known)) row.created_at = new Date(clock).toISOString();
  return reminded;
}

test('a seller who has not packed is nudged at 30 and 90 minutes and after a day, and then the buyer can choose', async () => {
  await paid();
  assert.equal(await sweepAtMinute(20), 0);
  assert.equal(await sweepAtMinute(31), 1);
  assert.deepEqual([inbox('seller-a').length, inbox('seller-b').length], [1, 1]);
  assert.equal(await sweepAtMinute(40), 0, 'not twice for the same nudge');
  linesOf('ord')[1].fulfillment_status = 'packed';
  assert.equal(await sweepAtMinute(91), 1);
  assert.equal(inbox('buyer').some((row) => row.type === 'system'), false);
  assert.equal(await sweepAtMinute(6 * 60), 0);
  assert.equal(await sweepAtMinute(24 * 60 + 1), 1);
  assert.match(inbox('buyer').at(-1)!.body, /cancel it and get your money back/);
  assert.equal(await sweepAtMinute(3 * 24 * 60), 0);
  assert.equal(inbox('seller-a').length, 3);
  assert.equal(inbox('seller-b').length, 1, 'a seller who has packed is left alone');
  assert.deepEqual(
    packEmails.map(({ owner, number, total }) => `${owner} ${number}/${total}`),
    ['seller-a 1/3', 'seller-b 1/3', 'seller-a 2/3', 'seller-a 3/3'],
    'each nudge is emailed as well',
  );
  assert.equal(packEmails[0].to, 'a@example.com');
  assert.deepEqual(
    sellerNudges.filter((alert) => alert.kind === 'pack_reminder').map((alert) => alert.ownerId),
    ['seller-a', 'seller-b', 'seller-a', 'seller-a'],
    'and handed to the faster seller channel when one is plugged in',
  );
});

test('the wait for a nudge counts from the payment, not from placing the order', async () => {
  await placed();
  clock += 25 * MINUTE;
  buyerPays();
  await flow.settle('ord', 0);
  db.tables.notifications = db.tables.notifications.filter((row) => row.type === 'payment_secured');
  assert.equal(await sweepAtMinute(40), 0, 'paid 15 minutes ago');
  assert.equal(await sweepAtMinute(56), 1, 'paid 31 minutes ago');
});

test('two sweeps at the same moment send a nudge once', async () => {
  await paid();
  clock = Date.parse('2026-12-20T10:00:00Z') + 31 * MINUTE;
  await Promise.all([flow.sweep(), flow.sweep(), flow.sweep()]);
  assert.equal(inbox('seller-a').length, 1);
  assert.equal(packEmails.filter((mail) => mail.owner === 'seller-a').length, 1);
});

test('nudges that are late never arrive in a burst', async () => {
  await paid();
  assert.equal(await sweepAtMinute(3 * 24 * 60), 1, 'the first one goes');
  assert.equal(await sweepAtMinute(3 * 24 * 60 + 5), 0, 'the next one waits the gap between them');
  assert.equal(await sweepAtMinute(3 * 24 * 60 + 61), 1);
  assert.equal(await sweepAtMinute(3 * 24 * 60 + 66), 0);
});

test('a nudge with no faster seller channel still goes by inbox and email', async () => {
  useSellerNudgeChannel(null);
  await paid();
  assert.equal(await sweepAtMinute(31), 1);
  assert.equal(inbox('seller-a').length, 1);
  assert.equal(packEmails.length, 2);
  assert.equal(sellerNudges.length, 0);
});

test('a message that cannot be sent never undoes what happened to the order', async () => {
  await paid();
  db.broken.add('notifications');
  assert.equal((await flow.cancelOrder('ord', 'buyer')).refund, 'returned');
  assert.equal(orderOf('ord').order_status, 'cancelled');
  assert.ok(quietErrors.mock.callCount() > 0, 'and it is written in the log');
});

test('the buyer gets everything back for a parcel that never came, but only after its promised time', async () => {
  await paid();
  sent();
  clock += 239 * 60_000;
  await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused('TOO_SOON'));
  await assert.rejects(flow.refundUndelivered('ord', 'seller-a'), refused('ORDER_NOT_FOUND'));
  clock += 60_000;
  const result = await flow.refundUndelivered('ord', 'buyer');
  assert.deepEqual([result.refund, result.amountSLE], ['returned', 175]);
  assert.deepEqual(moves, ['refund 17500']);
  const order = orderOf('ord');
  assert.deepEqual([order.order_status, order.cancel_reason, order.escrow_status, order.refund_due], ['cancelled', 'not_delivered', 'refunded', false]);
  assert.ok(linesOf('ord').every((row) => row.fulfillment_status === 'cancelled'));
  for (const seller of ['seller-a', 'seller-b']) {
    const [news] = inbox(seller);
    assert.equal(news.title, 'Order refunded: not delivered in time');
    assert.match(news.body, /Do not hand it over/);
  }
  assert.match(inbox('buyer').at(-1)!.body, /had not arrived.*turn it down/);

  // A second tap, or the same request from another screen, moves no more money.
  assert.equal((await flow.refundUndelivered('ord', 'buyer')).refund, 'returned');
  assert.deepEqual(moves, ['refund 17500']);
  // Nor does the daily sweep pay the seller for it later.
  clock += 4 * DAY;
  await flow.sweep();
  assert.deepEqual(moves, ['refund 17500']);
  // And a rider who still turns up cannot mark it delivered.
  await assert.rejects(flow.confirmDelivery('ord', { by: 'rider', usedKey: true }), refused('ALREADY_CANCELLED'));
  assert.deepEqual(moves, ['refund 17500']);
});

test('the wait counts from the payment, not from placing the order', async () => {
  await placed();
  clock += 3 * 60 * 60_000; // the buyer paid three hours after ordering
  buyerPays();
  await flow.settle('ord', 0);
  clock += 239 * 60_000;
  await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused('TOO_SOON'));
  clock += 60_000;
  assert.equal((await flow.refundUndelivered('ord', 'buyer')).refund, 'returned');
});

test('a parcel for a far district cannot be refunded while it may still be on its way', async () => {
  await paid();
  orderOf('ord').destination_id = 'far';
  sent();
  for (const hours of [2, 22, 47]) {
    clock += hours * 60 * MINUTE; // 2, 24 and 71 hours after paying
    await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused('TOO_SOON'));
  }
  assert.deepEqual([moves, orderOf('ord').order_status], [[], 'in_transit']);
  clock += 60 * MINUTE;
  assert.equal((await flow.refundUndelivered('ord', 'buyer')).refund, 'returned');
  assert.deepEqual(moves, ['refund 17500']);
});

test('a place with no readable promise waits three days', async () => {
  await paid();
  orderOf('ord').destination_id = 'somewhere-else';
  clock += 3 * DAY - MINUTE;
  await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused('TOO_SOON'));
  clock += MINUTE;
  assert.equal((await flow.refundUndelivered('ord', 'buyer')).refund, 'returned');
});

test('the promised time starts again when the parcel leaves the seller', async () => {
  await paid();
  clock += 3 * 60 * MINUTE;
  sent();
  orderOf('ord').dispatched_at = new Date(clock).toISOString();
  clock += 239 * MINUTE; // almost seven hours after paying, but not yet four on the road
  await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused('TOO_SOON'));
  clock += MINUTE;
  assert.equal((await flow.refundUndelivered('ord', 'buyer')).refund, 'returned');
  assert.deepEqual(moves, ['refund 17500']);
});

test('a seller who never sends the parcel cannot keep the buyer waiting', async () => {
  await paid();
  orderOf('ord').order_status = 'packed';
  clock += 240 * MINUTE;
  assert.equal((await flow.refundUndelivered('ord', 'buyer')).refund, 'returned');
});

test('no refund once the delivery code was given and confirmed: the seller keeps the payment', async () => {
  await paid();
  clock += 3 * 60 * 60_000;
  arrived();
  await flow.confirmDelivery('ord', { by: 'rider', usedKey: true });
  await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused('ALREADY_DELIVERED'));
  assert.deepEqual(moves, ['release 17500']);
});

for (const [name, change, code] of [
  ['the key was given, even before the status changed', () => { orderOf('ord').delivery_key_used_at = new Date(clock).toISOString(); }, 'ALREADY_DELIVERED'],
  ['the money was already paid out', () => { orderOf('ord').escrow_status = 'released'; }, 'ALREADY_RELEASED'],
  ['one seller already handed over their part', () => { linesOf('ord')[0].fulfillment_status = 'delivered'; }, 'PART_DELIVERED'],
  ['the buyer reported a problem', () => { orderOf('ord').order_status = 'disputed'; }, 'IN_DISPUTE'],
] as const) {
  test(`no refund once ${name}`, async () => {
    await paid();
    clock += 3 * 60 * 60_000;
    change();
    await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused(code));
    assert.deepEqual([moves, orderOf('ord').cancel_reason], [[], undefined]);
  });
}

test('no refund for Pay on Delivery: nothing was paid', async () => {
  await placed({ payment_method: 'cash' });
  clock += 3 * 60 * 60_000;
  await assert.rejects(flow.refundUndelivered('ord', 'buyer'), refused('PAY_ON_DELIVERY'));
  assert.deepEqual(moves, []);
});
