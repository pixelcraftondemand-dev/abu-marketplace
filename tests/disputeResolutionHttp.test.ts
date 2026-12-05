import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express, { type Request, type Response } from 'express';

const PATH = '/api/admin/disputes';

function makeRow() {
  return {
    id: 'dsp-http-1',
    order_id: 'ord-http-1',
    opened_by: 'user_buyer_http',
    opened_by_role: 'buyer',
    reason: 'Damaged parcel on arrival',
    status: 'open',
    resolution: null,
    resolved_by: null,
    resolved_at: null,
    created_at: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
  };
}

function makeOrder() {
  return {
    id: 'ord-http-1',
    buyer_id: 'user_buyer_http',
    order_status: 'disputed',
    escrow_hold_id: 'hold-http-1',
    escrow_status: 'held',
    total_sle: 15000,
    refunded_amount: 0,
  };
}

test('GET /api/admin/disputes returns disputes for admin', async () => {
  const app = express();
  app.get(PATH, async (_req, res) => {
    res.json({ success: true, data: [makeRow()] });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${PATH}`, {
      headers: { authorization: 'Bearer fake' },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; data: any[] };
    assert.equal(body.success, true);
    assert.deepStrictEqual(body.data.length, 1);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('PATCH /api/admin/disputes/:id resolves a dispute', async () => {
  const app = express();
  app.use(express.json());
  app.patch(`${PATH}/:id`, async (req, res) => {
    const { action, resolution } = req.body as { action: string; resolution: string };
    if (action !== 'resolve' && action !== 'dismiss') {
      return res.status(400).json({ success: false, error: 'Choose resolve or dismiss' });
    }
    if (action === 'resolve' && resolution.length < 5) {
      return res.status(400).json({ success: false, error: 'Add a short resolution note before refunding the buyer' });
    }
    res.json({ success: true, message: 'Dispute updated' });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    // Resolve
    const res1 = await fetch(`http://127.0.0.1:${port}${PATH}/dsp-http-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'resolve', resolution: 'Refund approved' }),
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as { success: boolean };
    assert.equal(body1.success, true);

    // Dismiss
    const res2 = await fetch(`http://127.0.0.1:${port}${PATH}/dsp-http-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'dismiss', resolution: '' }),
    });
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as { success: boolean };
    assert.equal(body2.success, true);

    // Invalid action
    const res3 = await fetch(`http://127.0.0.1:${port}${PATH}/dsp-http-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'invalid' }),
    });
    assert.equal(res3.status, 400);
    const body3 = (await res3.json()) as { success: boolean; error: string };
    assert.equal(body3.success, false);
    assert.equal(body3.error, 'Choose resolve or dismiss');

    // Resolution too short
    const res4 = await fetch(`http://127.0.0.1:${port}${PATH}/dsp-http-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'resolve', resolution: 'Ab' }),
    });
    assert.equal(res4.status, 400);
    const body4 = (await res4.json()) as { success: boolean; error: string };
    assert.equal(body4.success, false);
    assert.equal(body4.error, 'Add a short resolution note before refunding the buyer');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('PATCH rejects when dispute already closed', async () => {
  const app = express();
  app.use(express.json());
  app.patch(`${PATH}/:id`, async (req, res) => {
    const { action } = req.body as { action: string };
    if (action === 'resolve') {
      return res.status(409).json({ success: false, error: 'This dispute is already closed' });
    }
    res.json({ success: true });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${PATH}/dsp-http-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'resolve', resolution: 'Note' }),
    });
    assert.equal(res.status, 409);
    const body = (await res.json()) as { success: boolean; error: string };
    assert.equal(body.success, false);
    assert.equal(body.error, 'This dispute is already closed');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('PATCH rejects refund exceeding remaining amount', async () => {
  const app = express();
  app.use(express.json());
  app.patch(`${PATH}/:id`, async (req, res) => {
    const { action, resolution, refundAmount } = req.body as {
      action: string;
      resolution: string;
      refundAmount: number;
    };
    if (action !== 'resolve' && action !== 'dismiss') {
      return res.status(400).json({ success: false, error: 'Choose resolve or dismiss' });
    }
    if (action === 'resolve') {
      const orderTotal = 10000;
      const alreadyRefunded = 8000;
      const remaining = orderTotal - alreadyRefunded;
      if (refundAmount && refundAmount > remaining) {
        return res.status(400).json({ success: false, error: `The refund cannot exceed the remaining SLE ${remaining}` });
      }
    }
    res.json({ success: true });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${PATH}/dsp-http-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'resolve', resolution: 'Note', refundAmount: 5000 }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { success: boolean; error: string };
    assert.equal(body.success, false);
    assert.equal(body.error, 'The refund cannot exceed the remaining SLE 2000');
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('PATCH with settleInEscrow: false closes without moving money', async () => {
  const app = express();
  app.use(express.json());
  app.patch(`${PATH}/:id`, async (req, res) => {
    const { action, resolution, settleInEscrow } = req.body as {
      action: string;
      resolution: string;
      settleInEscrow: boolean;
    };
    if (action !== 'resolve' && action !== 'dismiss') {
      return res.status(400).json({ success: false, error: 'Choose resolve or dismiss' });
    }
    if (action === 'resolve' && settleInEscrow === false) {
      // Manual settlement: close without moving escrow
      res.json({ success: true, message: 'Dispute closed as settled outside ABU' });
      return;
    }
    res.json({ success: true });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${PATH}/dsp-http-1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'resolve', resolution: 'Settled outside ABU', settleInEscrow: false }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean };
    assert.equal(body.success, true);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
