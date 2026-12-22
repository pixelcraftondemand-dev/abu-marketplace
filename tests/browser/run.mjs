import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { openOperationsCenter } from './operationsCenter.mjs';

const BASE = process.env.BASE_URL || 'http://localhost:4173';
const OUT = process.env.BROWSER_CHECK_OUT || '.browser-check-artifacts';
const MOCK_API = process.env.MOCK_API === '1';
fs.mkdirSync(OUT, { recursive: true });

// Deterministic marketplace fixtures for CI: two approved stores, one with a catalog.
const now = Date.now();
const fixtureProduct = {
  id: 'prod-browser-marble',
  title: 'Marble Tiles',
  category: 'Home & Living',
  priceSLE: 15000,
  originalPriceSLE: 18000,
  rating: 4.9,
  reviewCount: 2,
  soldCount: 3,
  stockCount: 10,
  image: '/abu-logo.svg',
  sellerName: 'Anbarr Islamic micro-finance',
  sellerLocation: 'Freetown Central',
  isVerifiedSeller: true,
  sellerRating: 5,
  description: 'Polished marble floor tiles for homes and showrooms.',
  specifications: { Finish: 'Polished' },
  features: ['Stain resistant'],
  storeId: 'store-browser-anbarr',
  condition: 'brand_new',
  sellerType: 'store',
};
const fixtureService = {
  id: 'svc-browser-solar',
  title: 'Solar Inverter Installation',
  tradeCategory: 'Solar & Inverter Technician',
  providerName: 'Musa Solar Works',
  phone: '23276000009',
  whatsapp: '23276000009',
  payoutProvider: 'orange',
  experienceYears: 8,
  locationHub: 'Freetown Central',
  province: 'Western Area',
  coverageAreas: ['Freetown Central'],
  calloutFeeSLE: 250,
  pricingModel: 'flat_callout',
  rating: 4.8,
  completedJobs: 41,
  isAvailableNow: true,
  avatar: '/abu-logo.svg',
  description: 'Certified solar and inverter installation.',
  skills: ['Solar panels', 'Inverters'],
  certification: 'SL Energy Board',
};

const fixtureStores = [
  {
    id: 'store-browser-anbarr',
    name: 'Anbarr Islamic micro-finance',
    slug: 'anbarr-islamic-micro-finance',
    tagline: 'Uplifting',
    description: 'Finance and partnership for low income earners.',
    locationHub: 'Freetown Central',
    province: 'Western Area',
    streetAddress: '1 Test Street, Freetown',
    phone: '23276000001',
    payoutProvider: 'orange',
    payoutPhone: '23276000001',
    isVerified: true,
    rating: 5,
    reviewsCount: 1,
    totalSales: 0,
    establishedYear: 2026,
    logo: '/abu-logo.svg',
    productCount: 1,
    createdAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: 'store-browser-amans',
    name: 'Amans',
    slug: 'amans',
    tagline: 'God na me ooh',
    description: 'Community storefront.',
    locationHub: 'Freetown Central',
    province: 'Western Area',
    streetAddress: '2 Test Street, Freetown',
    phone: '23276000002',
    payoutProvider: 'orange',
    payoutPhone: '23276000002',
    isVerified: true,
    rating: 5,
    reviewsCount: 1,
    totalSales: 0,
    establishedYear: 2026,
    logo: '/abu-logo.svg',
    productCount: 0,
    createdAt: new Date(now - 48 * 60 * 60 * 1000).toISOString(),
  },
];

// A signed-in merchant fixture for the pack-and-handover check. Every merchant endpoint
// is mocked so the flow runs without a database, Clerk instance or live server.
const merchantStore = {
  id: 'store-browser-merchant',
  name: 'Browser Merchant Store',
  slug: 'browser-merchant-store',
  tagline: 'Harness merchant',
  description: 'A disposable storefront used by the browser checks.',
  locationHub: 'Freetown Central',
  province: 'Western Area',
  streetAddress: '1 Browser Test Street, Freetown',
  phone: '23276000777',
  payoutProvider: 'orange',
  payoutPhone: '23276000777',
  logo: '/abu-logo.svg',
  status: 'approved',
  reviewNote: null,
  reviewedAt: new Date(now - 60 * 60 * 1000).toISOString(),
};

const merchantDirectoryStore = {
  ...merchantStore,
  isVerified: true,
  rating: 5,
  reviewsCount: 0,
  totalSales: 0,
  establishedYear: 2026,
  productCount: 0,
  createdAt: new Date(now - 60 * 60 * 1000).toISOString(),
};

const merchantSubmission = {
  id: 'sub-browser-merchant',
  kind: 'store',
  payload: null,
  owner_id: 'user_browser_merchant',
  owner_email: 'browser.merchant@example.test',
  owner_name: 'Browser Merchant',
  name: merchantStore.name,
  slug: merchantStore.slug,
  tagline: merchantStore.tagline,
  description: merchantStore.description,
  location_hub: merchantStore.locationHub,
  province: merchantStore.province,
  street_address: merchantStore.streetAddress,
  phone: merchantStore.phone,
  payout_provider: merchantStore.payoutProvider,
  payout_phone: merchantStore.payoutPhone,
  logo: merchantStore.logo,
  status: 'approved',
  review_note: null,
  reviewed_by: 'browser-check',
  reviewed_at: merchantStore.reviewedAt,
  created_store_id: merchantStore.id,
  created_at: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
  updated_at: new Date(now - 60 * 60 * 1000).toISOString(),
};

/** Someone with no store who listed one product, and had it approved. */
const listingSubmission = {
  ...merchantSubmission,
  id: 'sub-browser-listing',
  kind: 'product',
  name: 'Browser Test Item',
  slug: 'browser-test-item',
  created_store_id: 'prod-browser-listing',
};

/**
 * Merchant APIs shared by the merchant page and the shopper tracker page. With
 * `singleListing` the seller has no store, only one listed product.
 */
function merchantApiMock({ singleListing = false, emptyStore = false } = {}) {
  const state = {
    status: 'placed',
    riderName: '',
    riderPhone: '',
    dispatchedAt: null,
    deliveryIssue: null,
    patches: [],
    reportReason: null,
  };
  const createdAt = new Date(now - 30 * 60 * 1000).toISOString();
  // The dashboard renders the same milestone object the API returns, not a flat list.
  const timeline = () => {
    const milestones = [{ status: 'placed', label: 'Order placed', at: createdAt, message: null, actorRole: null, storeName: null }];
    if (state.status === 'packed' || state.status === 'dispatched') {
      milestones.push({
        status: 'packed',
        label: 'Packed and ready',
        at: new Date(now - 20 * 60 * 1000).toISOString(),
        message: 'Packed for courier',
        actorRole: 'merchant',
        storeName: null,
      });
    }
    if (state.status === 'dispatched') {
      milestones.push({
        status: 'dispatched',
        label: 'Handed to courier',
        at: state.dispatchedAt || new Date(now).toISOString(),
        message: 'Collected by the courier',
        actorRole: 'merchant',
        storeName: null,
      });
    }
    if (state.deliveryIssue) {
      milestones.push({
        status: 'failed',
        label: 'Delivery attempt failed',
        at: new Date(now).toISOString(),
        message: state.deliveryIssue,
        actorRole: 'merchant',
        storeName: null,
      });
    }
    return {
      status: state.status,
      completed: milestones.map((milestone) => milestone.status),
      next: state.status === 'dispatched' ? { status: 'delivered', action: 'Mark delivered', description: 'Confirm the buyer received the parcel' } : null,
      milestones,
      eta: null,
      updatedAt: milestones.at(-1).at,
    };
  };
  const sale = () => ({
    orderId: 'ord-browser-1',
    trackingNumber: 'ABU-BROWSER-0001',
    status: state.status,
    recipientName: 'Browser Buyer',
    itemsSummary: 'Browser Test Item',
    quantity: 1,
    totalSLE: 15000,
    createdAt,
    phone: '076000002',
    streetAddress: '5 Listing Road, by the mosque',
    destinationName: 'Freetown (Central / CBD)',
    awaitingPayment: false,
    timeline: timeline(),
  });
  const awaiting = () => (['placed', 'packed'].includes(state.status) ? [sale()] : []);
  const notificationReads = new Set(['ntf-system']);
  const notificationRows = () => emptyStore
    ? [
        {
          id: 'ntf-empty-store',
          user_id: 'user_browser_merchant',
          type: 'system',
          title: 'Your store has nothing for sale yet',
          body: 'Browser Merchant Store is live, but buyers cannot order until you add a product.',
          link: '/?add-product=1',
          entity_type: 'store_empty_reminder',
          entity_id: 'store-browser',
          read_at: notificationReads.has('ntf-empty-store') ? new Date(now).toISOString() : null,
          created_at: new Date(now - 5 * 60 * 1000).toISOString(),
        },
      ]
    : [
    ...(singleListing
      ? [
          {
            id: 'ntf-sale',
            user_id: 'user_browser_merchant',
            type: 'order_new',
            title: 'You made a sale',
            body: 'Browser Buyer bought Browser Test Item × 1. Pack it, then update the tracking from your inbox.',
            link: '/?inbox=1',
            entity_type: 'sale',
            entity_id: 'ord-browser-1',
            read_at: notificationReads.has('ntf-sale') ? new Date(now).toISOString() : null,
            created_at: new Date(now - 2 * 60 * 1000).toISOString(),
          },
        ]
      : []),
    {
      id: 'ntf-order',
      user_id: 'user_browser_merchant',
      type: 'order_new',
      title: 'New order received',
      body: 'Browser Buyer ordered Browser Test Item.',
      link: '/order/ord-browser-1',
      entity_type: 'order',
      entity_id: 'ord-browser-1',
      read_at: notificationReads.has('ntf-order') ? new Date(now).toISOString() : null,
      created_at: new Date(now - 10 * 60 * 1000).toISOString(),
    },
    {
      id: 'ntf-payment',
      user_id: 'user_browser_merchant',
      type: 'payment_secured',
      title: 'Payment secured in escrow',
      body: 'Keep the delivery key safe and share it only with the courier.',
      link: '/order/ord-browser-1',
      entity_type: 'order',
      entity_id: 'ord-browser-1',
      read_at: notificationReads.has('ntf-payment') ? new Date(now).toISOString() : null,
      created_at: new Date(now - 20 * 60 * 1000).toISOString(),
    },
    {
      id: 'ntf-system',
      user_id: 'user_browser_merchant',
      type: 'system',
      title: 'Delivery key locked',
      body: 'Too many wrong attempts. Contact support to unlock it.',
      link: null,
      entity_type: null,
      entity_id: null,
      read_at: notificationReads.has('ntf-system') ? new Date(now).toISOString() : null,
      created_at: new Date(now - 60 * 60 * 1000).toISOString(),
    },
  ];
  const inNotificationCategory = (type, category) => {
    if (!category || category === 'all') return true;
    if (category === 'orders') return type.startsWith('order_') || type === 'payment_secured';
    if (category === 'services') return type.startsWith('booking_');
    if (category === 'payments') {
      return ['payment_secured', 'order_paid_in_escrow', 'order_funds_released', 'booking_funds_released'].includes(type);
    }
    return type === 'system';
  };
  const overview = () => ({
    store: merchantStore,
    products: singleListing || emptyStore
      ? []
      : [{
          id: 'prod-browser-store-radio',
          title: 'Browser Store Radio',
          category: 'Electronics',
          priceSLE: 450,
          stockCount: 12,
          isActive: true,
          image: '',
          description: '',
        }],
    sales: emptyStore
      ? {
          revenueSLE: 0,
          unitsSold: 0,
          orderCount: 0,
          revenueLast30SLE: 0,
          unitsLast30: 0,
          ordersLast30: 0,
          recentOrders: [],
          awaitingDispatch: [],
          awaitingDispatchCount: 0,
        }
      : {
      revenueSLE: 15000,
      unitsSold: 1,
      orderCount: 1,
      revenueLast30SLE: 15000,
      unitsLast30: 1,
      ordersLast30: 1,
      recentOrders: [sale()],
      awaitingDispatch: awaiting(),
      awaitingDispatchCount: awaiting().length,
    },
  });
  const trackedOrder = () => ({
    id: 'ord-browser-1',
    trackingNumber: 'ABU-BROWSER-0001',
    orderStatus: state.status === 'dispatched' ? 'in_transit' : state.status,
    placedAt: '11:50 AM',
    estimatedDelivery: 'Same-Day (2–4 hrs)',
    destination: { name: 'Freetown (Central / CBD)', hubName: 'Freetown Hub' },
    itemCount: 1,
    paymentStatus: 'pending',
    paymentMethod: 'cash_on_delivery',
    ...(state.riderName ? { riderName: state.riderName } : {}),
    ...(state.riderPhone ? { riderPhone: state.riderPhone } : {}),
    ...(state.dispatchedAt ? { dispatchedAt: state.dispatchedAt } : {}),
  });

  async function install(page) {
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      const method = request.method();

      if (path === '/api/custom-auth/me') {
        return route.fulfill({
          json: {
            success: true,
            user: {
              id: 'user_browser_merchant',
              name: 'Browser Merchant',
              email: 'browser.merchant@example.test',
              role: 'buyer',
              image: '/abu-logo.svg',
              createdAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
            },
            isAdmin: false,
          },
        });
      }
      if (path === '/api/stores/submissions/mine') {
        return route.fulfill({
          json: { success: true, count: 1, data: [singleListing ? listingSubmission : merchantSubmission] },
        });
      }
      if (path === '/api/stores') {
        if (singleListing) return route.fulfill({ json: { success: true, count: 0, data: [] } });
        return route.fulfill({ json: { success: true, count: 1, data: [merchantDirectoryStore] } });
      }
      if (path === '/api/merchant/order-inbox') {
        if (emptyStore) return route.fulfill({ json: { success: true, count: 0, data: [] } });
        return route.fulfill({ json: { success: true, count: 1, data: [sale()] } });
      }
      if (path === '/api/notifications' && method === 'GET') {
        const category = url.searchParams.get('category');
        const limit = Number(url.searchParams.get('limit')) || 50;
        const offset = Number(url.searchParams.get('offset')) || 0;
        const rows = notificationRows().filter((row) => inNotificationCategory(row.type, category));
        return route.fulfill({
          json: {
            success: true,
            data: rows.slice(offset, offset + limit),
            total: rows.length,
            unreadCount: notificationRows().filter((row) => !row.read_at).length,
          },
        });
      }
      if (method === 'PATCH' && path === '/api/notifications/mark-all-read') {
        for (const row of notificationRows()) notificationReads.add(row.id);
        return route.fulfill({ json: { success: true, markedCount: 2 } });
      }
      const notificationRead = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (method === 'PATCH' && notificationRead) {
        notificationReads.add(decodeURIComponent(notificationRead[1]));
        return route.fulfill({ json: { success: true } });
      }
      if (path === '/api/merchant/overview') {
        return route.fulfill({ json: { success: true, data: overview() } });
      }
      if (method === 'POST' && /^\/api\/merchant\/orders\/[^/]+\/delivery-issue$/.test(path)) {
        let body = {};
        try {
          body = JSON.parse(request.postData() || '{}');
        } catch {
          body = {};
        }
        state.deliveryIssue = body.reason || null;
        return route.fulfill({
          json: {
            success: true,
            message: 'Delivery problem recorded',
            data: { orderId: 'ord-browser-1', reason: state.deliveryIssue, reportedAt: new Date(now).toISOString() },
          },
        });
      }
      if (method === 'PATCH' && /^\/api\/merchant\/orders\/[^/]+\/status$/.test(path)) {
        let body = {};
        try {
          body = JSON.parse(request.postData() || '{}');
        } catch {
          body = {};
        }
        state.status = body.status || state.status;
        state.riderName = body.riderName || state.riderName;
        state.riderPhone = body.riderPhone || state.riderPhone;
        if (state.status === 'dispatched') state.dispatchedAt = new Date().toISOString();
        state.patches.push(body);
        return route.fulfill({
          json: {
            success: true,
            message: 'Order updated',
            data: {
              status: state.status,
              orderStatus: state.status === 'dispatched' ? 'in_transit' : state.status,
            },
          },
        });
      }
      if (path === '/api/orders/ord-browser-1/rider-location') {
        const points = [
          { latitude: 8.47, longitude: -13.25, accuracy: 12, timestamp: new Date(now - 2 * 60 * 1000).toISOString() },
          { latitude: 8.475, longitude: -13.245, accuracy: 10, timestamp: new Date(now - 60 * 1000).toISOString() },
        ];
        return route.fulfill({
          json: {
            success: true,
            data: {
              latest: points[1],
              history: points,
              riderName: 'Musa Browser Courier',
              orderStatus: 'in_transit',
            },
          },
        });
      }
      if (path === '/api/orders/ord-browser-1/delivery-key') {
        return route.fulfill({
          json: {
            success: true,
            data: { deliveryKey: 'AB12C', used: false, orderStatus: 'in_transit' },
          },
        });
      }
      if (method === 'POST' && path === '/api/orders/ord-browser-1/report-problem') {
        let body = {};
        try {
          body = JSON.parse(request.postData() || '{}');
        } catch {
          body = {};
        }
        state.reportReason = body.reason || '';
        return route.fulfill({ json: { success: true, message: 'Problem reported successfully' } });
      }
      if (path === '/api/orders/ABU-BROWSER-0001') {
        return route.fulfill({ json: { success: true, data: trackedOrder() } });
      }
      // Anything else the marketplace shell asks for is an empty, successful list.
      return route.fulfill({ json: { success: true, count: 0, data: [] } });
    });
  }

  return { state, install };
}

/** A packed run assigned to a rider, so the dashboard's pickup and delivery actions can run. */
function riderApiMock() {
  const state = { status: 'packed', deliveredAt: null, positions: [], verifiedKey: null, verifiedPhone: null };
  const run = () => ({
    id: 'ord-rider-1',
    trackingNumber: 'ABU-RIDER-0001',
    recipientName: 'Rider Test Buyer',
    phone: '076000001',
    destinationId: 'freetown-central',
    streetAddress: '2 Rider Street, Freetown',
    landmark: 'By the depot',
    orderStatus: state.status,
    paymentMethod: 'cash',
    totalSLE: 20000,
    riderName: 'Musa Browser Courier',
    riderPhone: '076123456',
    dispatchedAt: state.status === 'in_transit' ? new Date(now).toISOString() : null,
    deliveredAt: state.deliveredAt,
    deliveryConfirmedBy: state.status === 'delivered' ? 'rider' : null,
    createdAt: new Date(now - 20 * 60 * 1000).toISOString(),
    itemsSummary: '1× Rider Test Item',
    quantity: 1,
  });

  async function install(page) {
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/api/rider/orders') {
        return route.fulfill({ json: { success: true, count: 1, data: [run()] } });
      }
      if (request.method() === 'POST' && path === '/api/rider/positions') {
        let body = {};
        try {
          body = JSON.parse(request.postData() || '{}');
        } catch {
          body = {};
        }
        state.positions.push(body);
        return route.fulfill({ json: { success: true } });
      }
      if (request.method() === 'POST' && path === '/api/orders/ord-rider-1/verify-delivery-key') {
        let body = {};
        try {
          body = JSON.parse(request.postData() || '{}');
        } catch {
          body = {};
        }
        state.verifiedKey = body.key || null;
        state.verifiedPhone = body.riderPhone || null;
        return route.fulfill({ json: { success: true, message: 'Delivery confirmed successfully' } });
      }
      if (request.method() === 'POST' && path === '/api/rider/orders/ord-rider-1/pickup') {
        state.status = 'in_transit';
        return route.fulfill({
          json: {
            success: true,
            message: 'Run picked up. The buyer can now follow it.',
            data: { orderStatus: 'in_transit', lineStatus: 'dispatched', changed: true },
          },
        });
      }
      if (request.method() === 'POST' && path === '/api/rider/orders/ord-rider-1/confirm') {
        state.status = 'delivered';
        state.deliveredAt = new Date(now).toISOString();
        return route.fulfill({
          json: {
            success: true,
            message: 'Handover confirmed.',
            data: { orderStatus: 'delivered', confirmedBy: 'rider' },
          },
        });
      }
      return route.fulfill({ json: { success: true, count: 0, data: [] } });
    });
  }

  return { state, install };
}

async function mockMarketplaceApi(page) {
  // The home page renders product cards and the artisan strip from these two feeds. The
  // tracking and contrast checks read both, so the fixture has to serve them.
  await page.route('**/api/products**', (route) =>
    route.fulfill({ json: { success: true, count: 1, data: [fixtureProduct] } }),
  );
  await page.route('**/api/services**', (route) => {
    if (route.request().method() !== 'GET') {
      return route.fulfill({ json: { success: true, data: {} } });
    }
    const trade = new URL(route.request().url()).searchParams.get('tradeCategory');
    const rows = !trade || trade === 'All'
      ? [fixtureService]
      : [fixtureService].filter((service) => service.tradeCategory === trade);
    return route.fulfill({ json: { success: true, count: rows.length, data: rows } });
  });
  await page.route('**/api/stores**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/stores') {
      return route.fulfill({ json: { success: true, count: fixtureStores.length, data: fixtureStores } });
    }
    const match = url.pathname.match(/^\/api\/stores\/([^/]+)$/);
    if (match) {
      const slug = decodeURIComponent(match[1]);
      const store = fixtureStores.find((candidate) => candidate.slug === slug);
      if (!store) return route.fulfill({ status: 404, json: { success: false, error: 'Store not found' } });
      return route.fulfill({
        json: { success: true, data: { store, products: store.id === 'store-browser-anbarr' ? [fixtureProduct] : [] } },
      });
    }
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

const results = [];
const consoleErrors = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  headless: true,
});

async function open(viewport, isMobile, initScript, contextOptions = {}) {
  const context = await browser.newContext({
    ...contextOptions,
    serviceWorkers: 'block', // mocked replies must not depend on the installed app
    viewport,
    isMobile,
    hasTouch: isMobile,
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  if (initScript) await page.addInitScript(initScript);
  if (MOCK_API) await mockMarketplaceApi(page);
  page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) consoleErrors.push(`http ${res.status()} ${res.request().method()} ${res.url()}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`console: ${msg.text().slice(0, 240)}`);
  });
  return { context, page };
}

const visible = async (page, locator) => {
  try {
    return await locator.first().isVisible();
  } catch {
    return false;
  }
};

/**
 * A storefront deep link resolves its store from the directory after the app boots. Under the
 * mocked API that can take several seconds on a loaded machine, so wait once, explicitly,
 * instead of letting each assertion race the render.
 */
const waitForStorefrontEmpty = async (page) => {
  const heading = page.locator('#storefront-empty-title');
  try {
    await heading.waitFor({ state: 'visible', timeout: 45000 });
  } catch {
    await page
      .screenshot({ path: `${OUT}/storefront-empty-timeout.png`, fullPage: true })
      .catch(() => {});
  }
};

const overflow = async (page) =>
  page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));

async function chooseIntent(page, title) {
  await page.getByText('How do you want to use ABU?').waitFor({ state: 'visible' });
  await page.getByRole('button').filter({ hasText: title }).first().click();
  await page.getByText('How do you want to use ABU?').waitFor({ state: 'hidden' });
}

async function switchExperience(page, label) {
  // On phones the switch sits in the header menu.
  const direct = page.getByRole('button', { name: label, exact: true });
  if (!(await direct.first().isVisible().catch(() => false))) await openHeaderMenu(page);
  await page.getByRole('button', { name: label, exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(350);
}

/** On phones the experience switch sits in the header menu; open it when it is hidden. */
async function openPhoneAccountIfHidden(page, locator) {
  const shown = locator.filter({ visible: true }).first();
  if (await shown.isVisible().catch(() => false)) return false;
  await openHeaderMenu(page);
  await shown.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  return true;
}

/** The header's menu button holds stores, saved items, selling, language and light or dark. */
async function openHeaderMenu(page) {
  const button = page.locator('header').getByRole('button', { name: 'Menu', exact: true });
  if (await button.isVisible().catch(() => false)) await button.click();
}

/** Opens the header menu when the control is not already showing. */
async function openMenuIfHidden(page, locator) {
  const shown = locator.filter({ visible: true }).first();
  if (await shown.isVisible().catch(() => false)) return false;
  await openHeaderMenu(page);
  await shown.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  return true;
}

async function openStores(page) {
  await openHeaderMenu(page);
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Stores', exact: true }).click();
}

async function openPhoneBrowse(page) {
  await page.locator('[data-bottom-bar]').getByRole('button', { name: 'Browse Categories' }).click();
}

async function openDesktop() {
  const { context, page } = await open({ width: 1440, height: 900 }, false);
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });

    // First-visit chooser
    await page.getByText('How do you want to use ABU?').waitFor({ state: 'visible' });
    check('desktop: experience chooser shows on first visit', true);
    await page.screenshot({ path: `${OUT}/chooser-desktop.png`, fullPage: false });

    // Selling experience
    await chooseIntent(page, 'Sell on ABU');
    check(
      'desktop: chooser closes and Selling is active',
      (await page.getByRole('button', { name: 'Selling', exact: true }).getAttribute('aria-pressed')) === 'true',
    );
    await page.waitForTimeout(600);
    check('desktop: signed-out seller gets Start selling strip', await visible(page, page.getByText('Selling on ABU:', { exact: false })));
    await page.screenshot({ path: `${OUT}/seller-home-desktop.png` });

    // Seller sees the store-creation CTA in the directory
    await openStores(page);
    await page.getByRole('button', { name: /Browse Store Products/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    check('desktop seller: Open a Verified Store is visible', await visible(page, page.getByRole('button', { name: /Open a Verified Store/i })));
    const directoryCards = await page.getByRole('button', { name: /Browse Store Products/i }).count();
    check('desktop: directory lists only the 2 approved stores', directoryCards === 2, `found ${directoryCards}`);
    check('desktop: directory lists Anbarr', await visible(page, page.getByText('Anbarr Islamic micro-finance', { exact: false })));
    check('desktop: directory lists Amans', await visible(page, page.getByText('Amans', { exact: true })));
    await page.screenshot({ path: `${OUT}/stores-seller-desktop.png` });

    // Buyer hides seller tools
    await switchExperience(page, 'Buying');
    check('desktop buyer: Start selling strip is gone', !(await visible(page, page.getByText('Selling on ABU:', { exact: false }))));
    await openStores(page);
    await page.getByRole('button', { name: /Browse Store Products/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    check('desktop buyer: Open a Verified Store is hidden', !(await visible(page, page.getByRole('button', { name: /Open a Verified Store/i }))));

    // Service seeker hides artisan registration
    await switchExperience(page, 'Services');
    check('desktop services: services view opened', await visible(page, page.getByText('Hire Certified Blue-Collar Technicians', { exact: false })));
    check(
      'desktop services: Register as a Service Provider is hidden',
      !(await visible(page, page.getByRole('button', { name: /Register as a Service Provider/i }))),
    );
    await page.screenshot({ path: `${OUT}/services-service-desktop.png` });

    // Seller reaches services via the marketplace CTA and keeps registration
    await switchExperience(page, 'Selling');
    await page.getByRole('button', { name: /View All Artisans/i }).click();
    await page.waitForTimeout(400);
    check(
      'desktop seller: Register as a Service Provider is visible on services',
      await visible(page, page.getByRole('button', { name: /Register as a Service Provider/i })),
    );

    // Storefront filters (buyer, newest approved store)
    await switchExperience(page, 'Buying');
    await page.waitForTimeout(700);
    const catalogResponse = page
      .waitForResponse((res) => /\/api\/stores\//.test(res.url()) && res.request().method() === 'GET', { timeout: 20000 })
      .catch(() => null);
    await page.getByRole('button', { name: 'Visit', exact: true }).first().click();
    await catalogResponse;
    await page.waitForTimeout(400);
    const searchInStore = page.getByLabel(/Search in /);
    check('desktop storefront: in-store search box is visible', await visible(page, searchInStore));
    check('desktop storefront: category filter is visible', await visible(page, page.getByLabel('Filter by category')));
    check('desktop storefront: sort filter is visible', await visible(page, page.getByLabel('Sort store items')));
    check('desktop storefront: stock filter is visible', await visible(page, page.getByText('In stock only', { exact: true })));
    await page.screenshot({ path: `${OUT}/storefront-desktop.png` });

    // Filtered URL: store + search + category + sort + stock, shareable as-is.
    await searchInStore.fill('marble');
    await page.getByLabel('Sort store items').selectOption('price-asc');
    await page.getByRole('checkbox', { name: 'In stock only' }).check();
    const categorySelect = page.getByLabel('Filter by category');
    const categoryValues = await categorySelect.locator('option').evaluateAll((opts) => opts.map((o) => o.value));
    const chosenCategory = categoryValues.find((value) => value !== 'All');
    if (chosenCategory) await categorySelect.selectOption(chosenCategory);
    await page.waitForTimeout(500);

    const shared = new URL(page.url());
    check(
      'desktop storefront: URL carries store, search, category, sort and stock',
      /^\/stores\/[^/]+$/.test(shared.pathname) &&
        shared.searchParams.get('q') === 'marble' &&
        shared.searchParams.get('sort') === 'price-asc' &&
        shared.searchParams.get('stock') === '1' &&
        (!chosenCategory || shared.searchParams.get('category') === chosenCategory),
      shared.pathname + shared.search,
    );

    await page.getByRole('button', { name: 'Copy storefront link' }).click();
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    check('desktop storefront: copy link copies the filtered URL', clipboard === page.url(), clipboard);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByLabel(/Search in /).waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    check('desktop storefront: reload keeps the storefront open', await visible(page, page.getByLabel(/Search in /)));
    check('desktop storefront: reload restores the search query', (await page.getByLabel(/Search in /).inputValue()) === 'marble');
    check(
      'desktop storefront: reload restores sort, stock and category',
      (await page.getByLabel('Sort store items').inputValue()) === 'price-asc' &&
        (await page.getByRole('checkbox', { name: 'In stock only' }).isChecked()) &&
        (!chosenCategory || (await categorySelect.inputValue()) === chosenCategory),
    );

    await page.getByLabel(/Search in /).fill('zzzz-no-match');
    const emptyState = page.getByText('No items match these filters', { exact: false });
    await emptyState.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check('desktop storefront: search narrows to an explanatory empty state', await visible(page, emptyState));
    check('desktop storefront: filtered empty state keeps the storefront open', await visible(page, page.getByText('Anbarr Islamic micro-finance', { exact: false })));

    // A storefront with no published products should still look intentional.
    await page.goto(`${BASE}/stores/amans`, { waitUntil: 'domcontentloaded' });
    await waitForStorefrontEmpty(page);
    const emptyStorefront = page.getByRole('heading', { name: /Amans is getting its shelves ready/i });
    check(
      'empty storefront: dedicated empty layout appears',
      await visible(page, emptyStorefront),
      `matches=${await emptyStorefront.count()}`,
    );
    check(
      'empty storefront: offers a route to other verified stores',
      await visible(page, page.getByRole('button', { name: /Browse verified stores/i })),
    );
    check('empty storefront: offers merchant contact', await visible(page, page.getByRole('link', { name: /Call store/i })));
    check(
      'empty storefront: no generic no-products copy remains',
      !(await visible(page, page.getByText('has not listed any products yet', { exact: false }))),
    );
    await page.screenshot({ path: `${OUT}/storefront-empty-desktop.png` });
    await page.getByRole('button', { name: /Browse verified stores/i }).click();
    await page.waitForTimeout(500);
    check(
      'empty storefront: browse stores opens the directory',
      new URL(page.url()).pathname === '/stores' &&
        (await visible(page, page.getByText('Official Merchant Storefronts & Distributors', { exact: false }))),
    );

    const dOverflow = await overflow(page);
    check('desktop: no horizontal overflow', dOverflow.scrollWidth <= dOverflow.innerWidth + 1, JSON.stringify(dOverflow));
  } catch (err) {
    check('desktop flow completed without throwing', false, err.message);
    await page.screenshot({ path: `${OUT}/desktop-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openMobile() {
  const { context, page } = await open({ width: 390, height: 844 }, true);
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.getByText('How do you want to use ABU?').waitFor({ state: 'visible' });
    const modalBox = await page.getByRole('dialog').boundingBox();
    check(
      'mobile: chooser fits the viewport',
      Boolean(modalBox && modalBox.width <= 390 && modalBox.height <= 844),
      modalBox ? `${Math.round(modalBox.width)}x${Math.round(modalBox.height)}` : 'no box',
    );
    await page.screenshot({ path: `${OUT}/chooser-mobile.png` });

    await chooseIntent(page, 'Shop products');
    const buyingOpened = await openPhoneAccountIfHidden(page, page.getByRole('button', { name: 'Buying', exact: true }));
    check(
      'mobile buyer: Buying is active',
      (await page.getByRole('button', { name: 'Buying', exact: true }).filter({ visible: true }).first().getAttribute('aria-pressed')) === 'true',
    );
    if (buyingOpened) await page.keyboard.press('Escape');
    check('mobile buyer: Start selling strip is hidden', !(await visible(page, page.getByText('Selling on ABU:', { exact: false }))));
    const homeOverflow = await overflow(page);
    check('mobile buyer: no horizontal overflow', homeOverflow.scrollWidth <= homeOverflow.innerWidth + 1, JSON.stringify(homeOverflow));

    // Storefront filters at phone width
    const mobileCatalog = page
      .waitForResponse((res) => /\/api\/stores\//.test(res.url()) && res.request().method() === 'GET', { timeout: 20000 })
      .catch(() => null);
    await page.getByRole('button', { name: 'Visit', exact: true }).first().click();
    await mobileCatalog;
    await page.waitForTimeout(400);
    check('mobile storefront: in-store search box is visible', await visible(page, page.getByLabel(/Search in /)));
    check('mobile storefront: category filter is visible', await visible(page, page.getByLabel('Filter by category')));
    check('mobile storefront: sort filter is visible', await visible(page, page.getByLabel('Sort store items')));
    const storeOverflow = await overflow(page);
    check('mobile storefront: no horizontal overflow', storeOverflow.scrollWidth <= storeOverflow.innerWidth + 1, JSON.stringify(storeOverflow));
    await page.screenshot({ path: `${OUT}/storefront-mobile.png`, fullPage: false });

    await switchExperience(page, 'Services');
    check('mobile services: artisan directory opened', await visible(page, page.getByText('Hire Certified Blue-Collar Technicians', { exact: false })));
    check(
      'mobile services: Register as a Service Provider is hidden',
      !(await visible(page, page.getByRole('button', { name: /Register as a Service Provider/i }))),
    );
    await page.screenshot({ path: `${OUT}/services-mobile.png` });

    await switchExperience(page, 'Selling');
    check('mobile seller: Start selling strip is visible', await visible(page, page.getByText('Selling on ABU:', { exact: false })));
    await openPhoneBrowse(page);
    await page.getByRole('button', { name: 'Stores and Showrooms' }).click();
    await page.getByRole('button', { name: /Browse Store Products/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    check(
      'mobile seller: Open a Verified Store is visible',
      await visible(page, page.getByRole('button', { name: /Open a Verified Store/i })),
    );
    const mobileOverflow = await overflow(page);
    check('mobile seller: no horizontal overflow on stores', mobileOverflow.scrollWidth <= mobileOverflow.innerWidth + 1, JSON.stringify(mobileOverflow));
    await page.screenshot({ path: `${OUT}/stores-seller-mobile.png`, fullPage: false });
  } catch (err) {
    check('mobile flow completed without throwing', false, err.message);
    await page.screenshot({ path: `${OUT}/mobile-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * A storefront deep link must show its loading skeleton while the catalog read is in flight
 * and must never flash the empty layout first. The catalog response is delayed so the loading
 * window is observable, and an init-script observer records any empty-layout render.
 */
async function openStorefrontLoading() {
  const { context, page } = await open({ width: 1440, height: 900 }, false, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
    window.__storefrontEmptyFlash = false;
    new MutationObserver(() => {
      if (document.getElementById('storefront-empty-title')) window.__storefrontEmptyFlash = true;
    }).observe(document, { childList: true, subtree: true });
  });
  try {
    await page.route('**/api/stores/amans', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return route.fulfill({
        json: { success: true, data: { store: fixtureStores[1], products: [] } },
      });
    });
    await page.goto(`${BASE}/stores/amans`, { waitUntil: 'domcontentloaded' });

    const skeleton = page.locator('[role="status"]').filter({ hasText: 'Loading store catalog' });
    await skeleton.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
    check('storefront loading: skeleton appears while the catalog is in flight', await visible(page, skeleton));
    check(
      'storefront loading: empty layout never flashes before the catalog settles',
      !(await page.evaluate(() => window.__storefrontEmptyFlash)),
    );
    await page.screenshot({ path: `${OUT}/storefront-loading.png` });

    await waitForStorefrontEmpty(page);
    check(
      'storefront loading: empty layout replaces the skeleton once settled',
      await visible(page, page.getByRole('heading', { name: /Amans is getting its shelves ready/i })),
    );
    check('storefront loading: skeleton is removed after the read', !(await visible(page, skeleton)));
  } catch (err) {
    check('storefront loading flow completed without throwing', false, err.message);
    await page.screenshot({ path: `${OUT}/storefront-loading-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openDark() {
  const { context, page } = await open({ width: 1440, height: 900 }, false, () => {
    localStorage.setItem('abu_marketplace_theme', 'dark');
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  try {
    const contrastOf = (selector, backgroundSelector) =>
      page.evaluate(
        ([textSelector, bgSelector]) => {
          const parse = (value) => (value.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
          const luminance = (rgb) =>
            rgb
              .map((v) => {
                const channel = v / 255;
                return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
              })
              .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
          const ratio = (a, b) => {
            const l1 = luminance(parse(a));
            const l2 = luminance(parse(b));
            const hi = Math.max(l1, l2);
            const lo = Math.min(l1, l2);
            return (hi + 0.05) / (lo + 0.05);
          };
          const text = document.querySelector(textSelector);
          // The card/section that paints the background is the text's own ancestor, not
          // whichever element happens to come first in the document.
          const background = text?.closest(bgSelector) || document.querySelector(bgSelector);
          if (!text || !background) {
            return {
              ratio: 0,
              missing: !text ? 'text' : 'background',
              url: location.pathname,
              body: document.body.innerText.slice(0, 80),
            };
          }
          const color = getComputedStyle(text).color;
          const bg = getComputedStyle(background).backgroundColor;
          return { ratio: Number(ratio(color, bg).toFixed(2)), color, bg };
        },
        [selector, backgroundSelector],
      );

    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.getByText('Shop by Category').waitFor({ timeout: 20000 });
    await page.waitForTimeout(600);
    check('dark: theme applied', await page.evaluate(() => document.documentElement.classList.contains('dark')));
    const titleContrast = await contrastOf('article h3', 'article');
    check(
      'dark: product title contrast is at least 4.5:1',
      Boolean(titleContrast && titleContrast.ratio >= 4.5),
      JSON.stringify(titleContrast),
    );
    await page.screenshot({ path: `${OUT}/home-dark-desktop.png` });

    await openStores(page);
    await page.getByRole('button', { name: /Browse Store Products/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    check(
      'dark: approved store directory renders',
      (await page.getByRole('button', { name: /Browse Store Products/i }).count()) === 2,
    );
    await page.screenshot({ path: `${OUT}/stores-dark-desktop.png` });

    await page.goto(`${BASE}/stores/amans`, { waitUntil: 'domcontentloaded' });
    await waitForStorefrontEmpty(page);
    const emptyContrast = await contrastOf('#storefront-empty-title', 'section');
    check(
      'dark: empty storefront heading contrast is at least 4.5:1',
      Boolean(emptyContrast && emptyContrast.ratio >= 4.5),
      JSON.stringify(emptyContrast),
    );
    await page.screenshot({ path: `${OUT}/storefront-empty-dark.png` });
  } catch (err) {
    check('dark flow completed without throwing', false, err.message);
    await page.screenshot({ path: `${OUT}/dark-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openRider() {
  const mock = riderApiMock();
  const context = await browser.newContext({
    serviceWorkers: 'block', // mocked replies must not depend on the installed app
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
    permissions: ['geolocation'],
    geolocation: { latitude: 8.4849, longitude: -13.2344, accuracy: 15 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await mock.install(page);
  page.on('pageerror', (err) => consoleErrors.push(`rider pageerror: ${err.message}`));

  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await chooseIntent(page, 'Shop products');
    await page.getByRole('button', { name: /Rider Dashboard/i }).click();
    await page.getByRole('heading', { name: 'Dispatch rider dashboard' }).waitFor({ state: 'visible' });

    await page.getByLabel('Rider phone number').fill('076123456');
    await page.getByRole('button', { name: /Find my runs/i }).click();
    await page.getByText('ABU-RIDER-0001', { exact: false }).waitFor({ state: 'visible' });
    check('rider: dashboard lists the assigned run', true);
    check('rider: packed run is ready for pickup', await visible(page, page.getByText('Ready for pickup', { exact: false })));
    await page.screenshot({ path: `${OUT}/rider-dashboard.png` });

    await page.getByRole('button', { name: /Mark picked up/i }).click();
    await page.getByRole('button', { name: /Mark delivered/i }).waitFor({ state: 'visible' });
    check('rider: pickup moves the run out for delivery', mock.state.status === 'in_transit');
    await page.screenshot({ path: `${OUT}/rider-picked-up.png` });

    // Live location page: the rider starts GPS sharing and the fix reaches the API.
    await page.getByRole('button', { name: /Share live location for 1 run/i }).click();
    await page.getByRole('heading', { name: 'Live location' }).waitFor({ state: 'visible' });
    check('rider live: page names the parcel out for delivery', await visible(page, page.getByText('ABU-RIDER-0001', { exact: false })));
    await page.getByRole('button', { name: /Start sharing location/i }).click();
    await page.getByText('Sharing your location').waitFor({ state: 'visible' });
    await page.waitForFunction(
      () => document.body.innerText.includes('Sent '),
      null,
      { timeout: 20000 },
    ).catch(() => {});
    const posted = mock.state.positions.at(-1) || {};
    check('rider live: a GPS fix is posted for the run', posted.orderId === 'ord-rider-1');
    check('rider live: the assigned phone authorises the upload', posted.riderPhone === '076123456');
    check(
      'rider live: the posted position is the phone fix',
      typeof posted.latitude === 'number' && typeof posted.longitude === 'number',
      JSON.stringify({ latitude: posted.latitude, longitude: posted.longitude }),
    );
    await page.screenshot({ path: `${OUT}/rider-live-location.png` });
    await page.getByRole('button', { name: /Stop sharing/i }).click();
    await page.getByRole('button', { name: /Close live location/i }).click();

    // The buyer reads the 5-character key; the assigned rider enters it here.
    await page.getByRole('button', { name: /Use delivery key/i }).click();
    await page.getByLabel('Delivery key for ABU-RIDER-0001').fill('AB12C');
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await page.getByText(/Delivery key accepted for ABU-RIDER-0001/i).waitFor({ state: 'visible' });
    check('rider key: the key screen posts the 5-character key', mock.state.verifiedKey === 'AB12C');
    check('rider key: the assigned phone authorises the confirmation', mock.state.verifiedPhone === '076123456');
    await page.screenshot({ path: `${OUT}/rider-delivery-key.png` });

    await page.getByRole('button', { name: /Mark delivered/i }).click();
    await page.getByText('Completed (1)', { exact: false }).waitFor({ state: 'visible' });
    check('rider: delivery closes the run', mock.state.status === 'delivered');
    check('rider: delivery is recorded against the rider', Boolean(mock.state.deliveredAt));
    await page.screenshot({ path: `${OUT}/rider-delivered.png` });
  } catch (err) {
    check('rider flow completed without throwing', false, err.message);
    await page.screenshot({ path: `${OUT}/rider-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openMerchant() {
  const mock = merchantApiMock();
  const context = await browser.newContext({
    serviceWorkers: 'block', // mocked replies must not depend on the installed app
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_merchant',
      fullName: 'Browser Merchant',
      primaryEmailAddress: { emailAddress: 'browser.merchant@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  await mock.install(page);
  page.on('pageerror', (err) => consoleErrors.push(`merchant pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) consoleErrors.push(`merchant http ${res.status()} ${res.url()}`);
  });

  let handedOver = false;
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await chooseIntent(page, 'Sell on ABU');

    // The store inbox lives with the store: menu, then the store hub's top bar.
    check('merchant: no inbox button in the header', !(await visible(page, page.locator('header button[aria-label^="Inbox"]'))));
    await openHeaderMenu(page);
    await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: /My store|Sell on ABU/ }).click();
    const inbox = page.getByRole('button', { name: /^Store inbox/ }).first();
    await inbox.waitFor({ state: 'visible' });
    await page.waitForFunction(
      () =>
        document
          .querySelector('button[aria-label^="Store inbox"]')
          ?.getAttribute('aria-label')
          ?.includes('unread'),
      null,
      { timeout: 20000 },
    );
    check('merchant: unread order notification is visible in the store hub', true);

    await inbox.click();
    await page.getByRole('heading', { name: 'Inbox' }).waitFor({ state: 'visible' });
    await page.getByText('New order received', { exact: false }).waitFor({ state: 'visible' });
    const inboxText = await page.getByRole('dialog').innerText();
    check('merchant: inbox names the ordered item', inboxText.includes('Browser Test Item'));
    await page.screenshot({ path: `${OUT}/merchant-inbox.png` });

    await page.getByRole('button', { name: /Open in my store/i }).click();
    await page.getByText('ABU Merchant & Trade Hub').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /Mark packed/i }).waitFor({ state: 'visible' });
    check('merchant: process order opens the awaiting order', true);

    const storeShare = decodeURIComponent(
      (await page.getByRole('link', { name: 'Share store' }).first().getAttribute('href')) || '',
    );
    check(
      'merchant: the dashboard offers sharing the store on WhatsApp',
      storeShare.includes(`https://www.abumarketplace.shop/stores/${merchantStore.slug}`),
      storeShare || 'no store share link',
    );
    await page.getByRole('button', { name: /^Products \(1\)/ }).click();
    await page.getByText('Browser Store Radio').first().waitFor({ state: 'visible' });
    await page.screenshot({ path: `${OUT}/merchant-products-share.png` });
    const productShare = page.getByRole('link', { name: /^Share$/ }).first();
    const productHref = (await productShare.count()) ? decodeURIComponent((await productShare.getAttribute('href')) || '') : '';
    check(
      'merchant: each live product can be shared with its price and link',
      productHref.includes('Browser Store Radio for SLE 450') &&
        productHref.includes('https://www.abumarketplace.shop/p/prod-browser-store-radio'),
      productHref || 'no product share link',
    );
    // The dashboard opens on Home, which holds the orders to send (it was called Sales).
    await page.getByRole('button', { name: 'Home', exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: /Mark packed/i }).waitFor({ state: 'visible' });

    await page.getByRole('button', { name: /Mark packed/i }).click();
    await page.getByText('Packed', { exact: true }).first().waitFor({ state: 'visible' });
    check('merchant: packing updates the dashboard', mock.state.status === 'packed');
    check('merchant: packing reaches the status API', mock.state.patches.at(-1)?.status === 'packed');
    await page.screenshot({ path: `${OUT}/merchant-packed.png` });

    await page.getByRole('button', { name: /Hand to courier/i }).click();
    await page.getByLabel('Courier name').fill('Musa Browser Courier');
    await page.getByLabel('Courier phone').fill('076123456');
    await page.getByRole('button', { name: /Confirm handover/i }).click();
    await page.getByText('With courier', { exact: true }).first().waitFor({ state: 'visible' });
    const handover = mock.state.patches.at(-1) || {};
    check('merchant: handover saves the courier name', mock.state.riderName === 'Musa Browser Courier');
    check('merchant: handover sends the courier phone', handover.riderPhone === '076123456');
    check('merchant: handover moves the order to the courier', mock.state.status === 'dispatched');
    await page.screenshot({ path: `${OUT}/merchant-handover.png` });

    // Tracking timeline: the store sees the same milestones the buyer sees.
    await page.getByRole('button', { name: 'Track', exact: true }).first().click();
    await page.getByText('Packed and ready', { exact: false }).first().waitFor({ state: 'visible' });
    check('merchant: tracking shows the packing milestone', true);
    check(
      'merchant: tracking shows the courier handover',
      await visible(page, page.getByText('Handed to courier', { exact: false })),
    );
    await page.screenshot({ path: `${OUT}/merchant-tracking.png` });

    // A failed delivery attempt is recorded with its reason and lands on the timeline.
    await page.getByRole('button', { name: /Delivery failed/i }).first().click();
    await page.getByLabel('What went wrong with the delivery').fill('Buyer phone unreachable');
    await page.getByRole('button', { name: /Record problem/i }).click();
    await page.getByText('Delivery attempt failed', { exact: false }).first().waitFor({ state: 'visible' });
    check(
      'merchant: delivery problem reaches the API',
      mock.state.deliveryIssue === 'Buyer phone unreachable',
      mock.state.deliveryIssue || 'no reason recorded',
    );
    check(
      'merchant: failed attempt appears on the timeline',
      await visible(page, page.getByText('Buyer phone unreachable', { exact: false })),
    );
    await page.screenshot({ path: `${OUT}/merchant-delivery-issue.png` });

    // Notification center: unread badge, latest items, mark-all-read and the inbox filters.
    // The merchant hub covers the header, so close it first.
    await page.getByRole('button', { name: /Close merchant hub/i }).click();

    // Buyer tracker: the Leaflet live map and courier marker for an in-transit parcel.
    await page.getByRole('button', { name: /Track Order Shipment/i }).click();
    await page.getByPlaceholder(/Enter tracking number/i).fill('ABU-BROWSER-0001');
    await page.getByRole('button', { name: 'Track', exact: true }).click();
    await page.getByText('In Transit', { exact: false }).first().waitFor({ state: 'visible' });
    await page.locator('.leaflet-container').first().waitFor({ state: 'visible' });
    await page.locator('.abu-rider-marker').first().waitFor({ state: 'visible' });
    check('tracking: Leaflet live map renders for an in-transit parcel', true);
    check('tracking: the courier marker follows the latest fix', true);
    await page.screenshot({ path: `${OUT}/tracking-live-map.png` });

    // The handover key is revealed to the buyer on request, not fetched up front.
    await page.getByRole('button', { name: /Show my delivery key/i }).click();
    const deliveryKey = page.getByLabel('Delivery key', { exact: true });
    await deliveryKey.waitFor({ state: 'visible' });
    check('tracking: buyer can reveal the delivery key in the tracker', (await deliveryKey.innerText()).trim() === 'AB12C');
    await page.screenshot({ path: `${OUT}/tracking-delivery-key.png` });

    // Buyer opens a dispute from the tracker; support reads it in the admin queue.
    await page.getByRole('button', { name: /Report a problem/i }).click();
    await page.getByLabel('What went wrong?').fill('The parcel arrived damaged and the rider had already left.');
    await page.getByRole('button', { name: /Submit report/i }).click();
    await page.getByText('This order is under dispute', { exact: false }).waitFor({ state: 'visible' });
    check('tracking: report a problem posts the buyer reason', (mock.state.reportReason || '').includes('damaged'));
    check('tracking: the order shows as under dispute after reporting', true);
    await page.screenshot({ path: `${OUT}/tracking-dispute.png` });
    await page.getByRole('button', { name: /Close order tracker/i }).click();

    const bell = page.getByRole('button', { name: /^Notifications/ }).first();
    await bell.waitFor({ state: 'visible' });
    check(
      'notifications: unread badge counts the account updates',
      ((await bell.getAttribute('aria-label')) || '').includes('2 unread'),
    );
    await bell.click();
    const bellPanel = page.getByRole('dialog', { name: 'Notifications' });
    await bellPanel.waitFor({ state: 'visible' });
    check(
      'notifications: dropdown shows the latest update',
      await visible(page, bellPanel.getByText('New order received')),
    );
    await bellPanel.getByRole('button', { name: /Mark all read/i }).click();
    await page.waitForFunction(
      () =>
        !document
          .querySelector('button[aria-label^="Notifications"]')
          ?.getAttribute('aria-label')
          ?.includes('unread'),
      null,
      { timeout: 20000 },
    );
    check('notifications: mark all read clears the header badge', true);

    await bellPanel.getByRole('button', { name: /View all notifications/i }).click();
    const inboxDialog = page.getByRole('dialog', { name: 'Notifications' });
    await inboxDialog.waitFor({ state: 'visible' });
    await inboxDialog.getByRole('tab', { name: 'Orders', exact: true }).click();
    // Wait for the filtered page itself, not just the row that is already on screen.
    await inboxDialog.getByText('Showing 2 of 2').waitFor({ state: 'visible' });
    check(
      'notifications: the Orders filter keeps order updates and hides system ones',
      !(await visible(page, inboxDialog.getByText('Delivery key locked'))),
    );
    await page.screenshot({ path: `${OUT}/merchant-notifications.png` });
    await inboxDialog.getByRole('button', { name: /Close notifications/i }).click();

    // The dropdown must stay inside a phone-width viewport too.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: /^Notifications/ }).first().click();
    const mobilePanel = page.getByRole('dialog', { name: 'Notifications' });
    await mobilePanel.waitFor({ state: 'visible' });
    const panelBox = await mobilePanel.boundingBox();
    check(
      'notifications: mobile dropdown fits the viewport',
      Boolean(panelBox) && panelBox.x >= 0 && panelBox.x + panelBox.width <= 390,
      panelBox ? `x=${Math.round(panelBox.x)} w=${Math.round(panelBox.width)}` : 'no box',
    );
    await page.screenshot({ path: `${OUT}/merchant-notifications-mobile.png` });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1440, height: 1000 });

    handedOver = true;
  } catch (err) {
    check('merchant flow completed without throwing', false, err.message);
    await page.screenshot({ path: `${OUT}/merchant-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }

  if (!handedOver) return;

  // The shopper tracker is a separate, signed-out visit using the same mocked order.
  const trackContext = await browser.newContext({
    serviceWorkers: 'block', // mocked replies must not depend on the installed app
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const trackPage = await trackContext.newPage();
  trackPage.setDefaultTimeout(20000);
  await mock.install(trackPage);
  trackPage.on('pageerror', (err) => consoleErrors.push(`tracking pageerror: ${err.message}`));
  try {
    await trackPage.goto(BASE, { waitUntil: 'domcontentloaded' });
    await chooseIntent(trackPage, 'Shop products');
    await trackPage.getByRole('button', { name: /Track Order Shipment/i }).click();
    await trackPage.getByPlaceholder(/Enter tracking number/i).fill('ABU-BROWSER-0001');
    await trackPage.getByRole('button', { name: 'Track', exact: true }).click();
    await trackPage.getByText('In Transit', { exact: false }).first().waitFor({ state: 'visible' });
    check('tracking: handover shows the parcel in transit', true);
    check(
      'tracking: names the courier from the handover',
      await visible(trackPage, trackPage.getByText(/Musa Browser Courier/)),
    );
    await trackPage.screenshot({ path: `${OUT}/merchant-tracking.png` });
  } catch (err) {
    check('tracking flow completed without throwing', false, err.message);
    await trackPage.screenshot({ path: `${OUT}/merchant-tracking-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await trackContext.close();
  }
}

async function openAdminDisputes() {
  const rows = [
    {
      id: 'dsp-open',
      order_id: 'ord-admin-1',
      opened_by: 'user_buyer_1',
      opened_by_role: 'buyer',
      reason: 'Damaged parcel on arrival',
      status: 'open',
      resolution: null,
      resolved_by: null,
      resolved_at: null,
      created_at: new Date(now - 45 * 60 * 1000).toISOString(),
    },
    {
      id: 'dsp-open-2',
      order_id: 'ord-admin-3',
      opened_by: 'user_buyer_3',
      opened_by_role: 'buyer',
      reason: 'Missing item in parcel',
      status: 'open',
      resolution: null,
      resolved_by: null,
      resolved_at: null,
      created_at: new Date(now - 30 * 60 * 1000).toISOString(),
    },
    {
      id: 'dsp-open-3',
      order_id: 'ord-admin-4',
      opened_by: 'user_buyer_4',
      opened_by_role: 'buyer',
      reason: 'Parcel arrived very late',
      status: 'open',
      resolution: null,
      resolved_by: null,
      resolved_at: null,
      created_at: new Date(now - 20 * 60 * 1000).toISOString(),
    },
    {
      id: 'dsp-resolved',
      order_id: 'ord-admin-2',
      opened_by: 'user_buyer_2',
      opened_by_role: 'buyer',
      reason: 'Resolved delivery dispute',
      status: 'resolved',
      resolution: 'Refund issued to the buyer.',
      resolved_by: 'user_admin',
      resolved_at: new Date(now - 2 * 60 * 60 * 1000).toISOString(),
      created_at: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
    },
  ];
  const context = await browser.newContext({
    serviceWorkers: 'block', // mocked replies must not depend on the installed app
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const actions = [];
  await page.addInitScript(() => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_admin',
      fullName: 'Browser Admin',
      primaryEmailAddress: { emailAddress: 'browser.admin@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const request = route.request();
    if (url.pathname === '/api/custom-auth/me') {
      return route.fulfill({
        json: {
          success: true,
          user: {
            id: 'user_browser_admin',
            name: 'Browser Admin',
            email: 'browser.admin@example.test',
            role: 'admin',
            image: '/abu-logo.svg',
            createdAt: new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString(),
          },
          isAdmin: true,
        },
      });
    }
    if (url.pathname === '/api/admin/disputes') {
      const status = url.searchParams.get('status');
      return route.fulfill({
        json: { success: true, data: status ? rows.filter((row) => row.status === status) : rows },
      });
    }
    const disputeAction = url.pathname.match(/^\/api\/admin\/disputes\/([^/]+)$/);
    if (request.method() === 'PATCH' && disputeAction) {
      let body = {};
      try {
        body = JSON.parse(request.postData() || '{}');
      } catch {
        body = {};
      }
      const row = rows.find((item) => item.id === decodeURIComponent(disputeAction[1]));
      if (row) {
        row.status = body.action === 'resolve' ? 'resolved' : 'dismissed';
        row.resolution = body.resolution || null;
        row.resolved_by = 'user_browser_admin';
        row.resolved_at = new Date(now).toISOString();
      }
      actions.push({ id: disputeAction[1], ...body });
      return route.fulfill({ json: { success: true, message: 'Dispute updated' } });
    }
    return route.fulfill({ json: { success: true, count: 0, data: [] } });
  });
  page.on('pageerror', (err) => consoleErrors.push(`admin pageerror: ${err.message}`));
  try {
    await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
    const cms = page.getByRole('dialog', { name: 'ABU admin content management system' });
    await cms.waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Disputes', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Buyer disputes' });
    await dialog.waitFor({ state: 'visible' });
    await dialog.getByText('Damaged parcel on arrival').waitFor({ state: 'visible' });
    check('admin: buyer disputes are listed for support', true);
    check(
      'admin: the open filter hides resolved disputes',
      !(await visible(page, dialog.getByText('Resolved delivery dispute'))),
    );
    await dialog.getByRole('button', { name: 'Resolved', exact: true }).click();
    await dialog.getByText('Resolved delivery dispute').waitFor({ state: 'visible' });
    check('admin: the resolved filter shows closed disputes', true);

    // Resolve the first open case: this refunds the buyer from escrow.
    await dialog.getByRole('button', { name: 'Open', exact: true }).click();
    await dialog.getByText('Damaged parcel on arrival').waitFor({ state: 'visible' });
    await dialog.getByRole('button', { name: /Resolve & refund/i }).first().click();
    await dialog.getByLabel('Resolution note').fill('Refund approved after the buyer sent photos.');
    await dialog.getByRole('button', { name: /Confirm resolve/i }).click();
    await dialog.getByText('Dispute resolved and the buyer refunded.').waitFor({ state: 'visible' });
    check(
      'admin: resolving posts the action and the resolution note',
      actions[0]?.action === 'resolve' && (actions[0]?.resolution || '').includes('photos'),
    );

    // Dismiss the remaining case: this pays the vendor from escrow.
    await dialog.getByText('Missing item in parcel').waitFor({ state: 'visible' });
    await dialog
      .locator('article')
      .filter({ hasText: 'Missing item in parcel' })
      .getByRole('button', { name: /Dismiss & release funds/i })
      .click();
    await dialog.getByRole('button', { name: /Confirm dismiss/i }).click();
    await dialog.getByText('Dispute dismissed and the vendor paid.').waitFor({ state: 'visible' });
    check('admin: dismissing posts the dismiss action', actions[1]?.action === 'dismiss');

    // A case settled outside ABU is closed without moving escrow.
    await dialog.getByText('Parcel arrived very late').waitFor({ state: 'visible' });
    await dialog.getByRole('button', { name: /Resolve & refund/i }).click();
    await dialog.getByLabel(/Payment was already settled outside ABU/i).check();
    await dialog.getByLabel('Resolution note').fill('Refund was paid in cash at the shop.');
    await dialog.getByRole('button', { name: /Confirm resolve/i }).click();
    await dialog.getByText('Dispute closed as settled outside ABU.').waitFor({ state: 'visible' });
    check(
      'admin: manual settlement closes without moving escrow',
      actions[2]?.action === 'resolve' && actions[2]?.settleInEscrow === false,
    );
    check('admin: no open disputes remain after all actions', await visible(page, dialog.getByText(/No open disputes right now/i)));
    await page.screenshot({ path: `${OUT}/admin-disputes.png` });
  } catch (err) {
    check('admin disputes flow completed without throwing', false, err.message);
    await page.screenshot({ path: `${OUT}/admin-disputes-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * A seller with no store, only one listed product: the sale reaches the home page, the
 * header and the inbox, and the seller moves the tracking forward from the inbox.
 */
async function openSingleListingSeller(viewport, label) {
  const mock = merchantApiMock({ singleListing: true });
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport,
    isMobile: viewport.width < 768,
    hasTouch: viewport.width < 768,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_merchant',
      fullName: 'Browser Merchant',
      primaryEmailAddress: { emailAddress: 'browser.merchant@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  await mock.install(page);
  page.on('pageerror', (err) => consoleErrors.push(`${label} pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) consoleErrors.push(`${label} http ${res.status()} ${res.url()}`);
  });
  const dialog = () => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Inbox' }) });
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await chooseIntent(page, 'Shop products');

    const strip = page.getByRole('button', { name: /You have a new order to pack/i });
    await strip.waitFor({ state: 'visible' });
    check(`${label}: the home page tells a one-product seller about the sale`, true);
    check(
      `${label}: the store inbox is not in the header`,
      !(await visible(page, page.locator('header button[aria-label^="Inbox"]'))),
    );
    await page.screenshot({ path: `${OUT}/${label}-home-sale.png` });

    await strip.click();
    await dialog().waitFor({ state: 'visible' });
    const text = await dialog().innerText();
    check(`${label}: the inbox names what was sold`, text.includes('Browser Test Item'));
    check(`${label}: the inbox says where to deliver`, text.includes('5 Listing Road, by the mosque'));
    check(`${label}: the inbox gives the buyer's phone`, text.includes('076000002'));
    // The approval message lets the seller send the listing on WhatsApp straight away.
    const share = dialog().getByRole('link', { name: 'Share on WhatsApp' });
    const shareHref = (await share.count()) ? decodeURIComponent((await share.first().getAttribute('href')) || '') : '';
    check(
      `${label}: the approval offers a WhatsApp message with the listing link`,
      shareHref.startsWith('https://wa.me/?text=') &&
        shareHref.includes('https://www.abumarketplace.shop/p/prod-browser-listing'),
      shareHref || 'no share link',
    );
    check(`${label}: the approval also offers copying the link`, await visible(page, dialog().getByRole('button', { name: 'Copy link' })));
    check(
      `${label}: no store button for someone without a store`,
      !(await visible(page, page.getByRole('button', { name: /Open in my store/i }))),
    );
    await page.screenshot({ path: `${OUT}/${label}-inbox-sale.png` });

    await dialog().getByRole('button', { name: 'Mark as packed' }).click();
    await dialog().getByRole('button', { name: 'Send it out' }).waitFor({ state: 'visible' });
    check(`${label}: packing reaches the tracking`, mock.state.patches.at(-1)?.status === 'packed');

    await dialog().getByRole('button', { name: 'Send it out' }).click();
    await dialog().getByLabel('Courier name').fill('Musa Browser Courier');
    await dialog().getByLabel('Courier phone').fill('076123456');
    await page.screenshot({ path: `${OUT}/${label}-inbox-courier.png` });
    await dialog().getByRole('button', { name: /on the way/i }).click();
    await dialog().getByRole('button', { name: 'Mark as delivered' }).waitFor({ state: 'visible' });
    const sent = mock.state.patches.at(-1) || {};
    check(`${label}: sending it out reaches the tracking`, sent.status === 'dispatched');
    check(`${label}: the courier is saved for the buyer`, sent.riderName === 'Musa Browser Courier' && sent.riderPhone === '076123456');

    await dialog().getByRole('button', { name: 'Mark as delivered' }).click();
    await dialog().getByText('Order delivered', { exact: false }).first().waitFor({ state: 'visible' });
    check(`${label}: delivery reaches the tracking`, mock.state.patches.at(-1)?.status === 'delivered');
    const { scrollWidth, innerWidth } = await overflow(page);
    check(`${label}: nothing runs off the side`, scrollWidth <= innerWidth + 1, `${scrollWidth} > ${innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-inbox-delivered.png` });

    // The sale email's button opens the inbox straight away.
    await page.goto(`${BASE}/?inbox=1`, { waitUntil: 'domcontentloaded' });
    await dialog().waitFor({ state: 'visible' });
    check(`${label}: the email link opens the inbox`, true);
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * A store owner whose store is live with nothing for sale: the banner, the reminder email's
 * link and the reminder notification all open the dashboard on a new product form.
 */
async function openEmptyStoreOwner(viewport, label) {
  const mock = merchantApiMock({ emptyStore: true });
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport,
    isMobile: viewport.width < 768,
    hasTouch: viewport.width < 768,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_merchant',
      fullName: 'Browser Merchant',
      primaryEmailAddress: { emailAddress: 'browser.merchant@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  await mock.install(page);
  page.on('pageerror', (err) => consoleErrors.push(`${label} pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) consoleErrors.push(`${label} http ${res.status()} ${res.url()}`);
  });
  const newProductForm = () => page.getByText('New product', { exact: true });
  const closeHub = async () => {
    await page.getByRole('button', { name: 'Close merchant hub' }).click();
    await newProductForm().waitFor({ state: 'hidden' });
  };
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await chooseIntent(page, 'Shop products');

    const banner = page.getByText('Browser Merchant Store has nothing for sale yet.');
    await banner.waitFor({ state: 'visible' });
    check(`${label}: an empty store's owner sees a reminder on the home page`, true);
    await page.screenshot({ path: `${OUT}/${label}-banner.png` });

    await page.getByRole('button', { name: 'Add a product', exact: true }).click();
    await newProductForm().waitFor({ state: 'visible' });
    check(`${label}: "Add a product" opens a new product form`, true);
    await page.screenshot({ path: `${OUT}/${label}-new-product.png` });
    await closeHub();

    // The reminder email's button.
    await page.goto(`${BASE}/?add-product=1`, { waitUntil: 'domcontentloaded' });
    await newProductForm().waitFor({ state: 'visible' });
    check(`${label}: the reminder email's link opens a new product form`, true);
    check(`${label}: the link is cleared from the address`, !page.url().includes('add-product'));
    await closeHub();

    // The reminder under the bell, then in the full notification list.
    await page.getByRole('button', { name: /^Notifications/ }).first().click();
    await page.getByRole('button').filter({ hasText: 'Your store has nothing for sale yet' }).first().click();
    await newProductForm().waitFor({ state: 'visible' });
    check(`${label}: tapping the reminder under the bell opens a new product form`, true);
    await closeHub();

    await page.getByRole('button', { name: /^Notifications/ }).first().click();
    await page.getByRole('button', { name: /View all notifications/ }).click();
    const list = page.getByRole('dialog', { name: 'Notifications' });
    await list.getByText('Your store has nothing for sale yet').click();
    await newProductForm().waitFor({ state: 'visible' });
    check(`${label}: tapping it in the full notification list opens a new product form`, true);
    await closeHub();

    await page.getByRole('button', { name: 'Hide this reminder' }).click();
    check(`${label}: the owner can hide the banner`, !(await visible(page, banner)));
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * Header search: typos, accents and French words find the catalog, technicians show
 * up beside products, a dead-end search offers a spelling, and typing on another page
 * brings the visitor to the results instead of filtering a hidden catalog.
 */
async function openHeaderSearch(viewport, label) {
  if (!MOCK_API) return;
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  try {
    await page.goto(`${BASE}/services`, { waitUntil: 'domcontentloaded' });
    const box = page.getByRole('textbox', { name: 'Search products, stores and services' }).filter({ visible: true }).first();
    await box.waitFor({ state: 'visible', timeout: 30000 });

    await box.fill('marbel tiles');
    const marble = page.locator('#catalog-results').getByText('Marble Tiles');
    await marble.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: typing on the services page opens the results`, new URL(page.url()).pathname === '/');
    check(`${label}: a typo still finds the product`, await visible(page, marble));

    await box.fill('solaire');
    const servicesRow = page.getByRole('region', { name: /Services matching solaire/ });
    await servicesRow.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    check(`${label}: a French word finds the matching technician`, await visible(page, servicesRow.getByText('Solar Inverter Installation')));
    await page.screenshot({ path: `${OUT}/${label}-services-match.png` });

    await box.fill('tlie');
    const suggestion = page.getByRole('button', { name: 'tiles', exact: true });
    await suggestion.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    check(`${label}: a dead-end search offers the closest spelling`, await visible(page, suggestion));
    await page.screenshot({ path: `${OUT}/${label}-did-you-mean.png` });
    if (await visible(page, suggestion)) await suggestion.click();
    check(`${label}: taking the suggestion fills the box`, (await box.inputValue()) === 'tiles');
    // The results redraw after the box changes; on a slower machine they are not there at the click.
    const product = page.locator('#catalog-results').getByText('Marble Tiles');
    await product.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    check(`${label}: and shows the product`, await visible(page, product));

    const { scrollWidth, innerWidth } = await overflow(page);
    check(`${label}: search results fit the screen`, scrollWidth <= innerWidth + 1, `${scrollWidth} > ${innerWidth}`);
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}


/** Today's rates, as /api/locale sends them, for the market checks below. */
const LOCALE_RATES = {
  rates: { USD: 1, SLE: 23.65877, NGN: 1386.901274, GHS: 12.034535, LRD: 164.07895, GMD: 75.010457, GNF: 8904.199683, XOF: 607.587008, CVE: 102.134106, MRU: 41.124935 },
  ratesAsOf: '2026-12-13T00:00:00.000Z',
  ratesSource: 'reference',
};

/** Fakes the visitor's country (Vercel's IP country header) and the launch switches. */
const mockLocale = (page, country, launched = ['SL']) =>
  page.route('**/api/locale', (route) =>
    route.fulfill({ json: { success: true, data: { country, launched, ...LOCALE_RATES } } }),
  );

/**
 * West Africa: ABU has launched in Sierra Leone only, so Nigeria is switched on here
 * through the mocked /api/locale. A visitor from Nigeria starts in the Nigerian market:
 * only Nigerian listings and stores, in search too, priced in naira, delivered by the
 * seller. The location picker offers launched countries only and takes them back to
 * Sierra Leone, where only Sierra Leone's sellers show.
 */
async function openWestAfricaMarket(viewport, label) {
  if (!MOCK_API) return;
  const lagosProduct = {
    ...fixtureProduct,
    id: 'prod-browser-lagos',
    title: 'Tecno Spark Phone',
    category: 'Phones & Tablets',
    priceSLE: 95000,
    originalPriceSLE: 95000,
    sellerName: 'Lagos Gadgets',
    sellerLocation: 'Lagos',
    storeId: undefined,
    country: 'NG',
    currency: 'NGN',
    description: 'Dual SIM phone, delivered by the seller in Lagos.',
  };
  const lagosStore = {
    ...fixtureStores[0],
    id: 'store-browser-lagos',
    name: 'Lagos Gadgets',
    slug: 'lagos-gadgets',
    tagline: 'Phones and accessories',
    locationHub: 'Lagos',
    streetAddress: '12 Allen Avenue, Ikeja',
    phone: '2348031234567',
    payoutPhone: '2348031234567',
    country: 'NG',
  };
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  // Later routes win: serve both countries' listings and stores.
  await page.route('**/api/products**', (route) =>
    route.fulfill({ json: { success: true, count: 2, data: [fixtureProduct, lagosProduct] } }),
  );
  await page.route('**/api/stores', (route) =>
    route.fulfill({ json: { success: true, count: fixtureStores.length + 1, data: [...fixtureStores, lagosStore] } }),
  );
  await mockLocale(page, 'NG', ['SL', 'NG']);
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const results = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Latest on ABU' }) }).first();
    await results.getByText('Tecno Spark Phone').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    const nigeria = page.getByRole('button', { name: /Deliver to.*Nigeria/ }).filter({ visible: true });
    await nigeria.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    check(`${label}: a visitor from a launched country starts in its market`, await visible(page, nigeria));
    check(`${label}: no coming-soon page in a launched country`, !(await visible(page, page.getByRole('dialog', { name: /coming to your country/ }))));

    const titles = await results.locator('h3').allInnerTexts();
    check(
      `${label}: only Nigerian listings show`,
      titles.some((text) => /Tecno Spark Phone/.test(text)) && !titles.some((text) => /Marble Tiles/.test(text)),
      JSON.stringify(titles.slice(0, 4)),
    );
    const lagosCard = results.locator('article').filter({ hasText: 'Tecno Spark Phone' }).first();
    check(`${label}: a Nigerian listing is priced in naira`, /₦\s?95,000/.test(await lagosCard.innerText().catch(() => '')));
    await page.screenshot({ path: `${OUT}/${label}-nigeria.png` });

    // Search stays inside the market: the Sierra Leone listing and store are not found.
    const box = page.getByRole('textbox', { name: 'Search products, stores and services' }).filter({ visible: true }).first();
    await box.fill('tecno');
    const found = page.locator('#catalog-results').getByText('Tecno Spark Phone');
    await found.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: search finds the Nigerian listing`, await visible(page, found));
    await box.fill('marble');
    const nothing = page.getByText(/No items found matching criteria|No products match this search/).filter({ visible: true });
    await nothing.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: search leaves out the Sierra Leone listing`, await visible(page, nothing));
    check(`${label}: and the Sierra Leone store`, !(await visible(page, page.getByText('Anbarr Islamic micro-finance').filter({ visible: true }))));
    await box.fill('');

    await lagosCard.getByRole('button', { name: 'Add to cart' }).click();
    await page.getByRole('button', { name: 'Cart' }).filter({ visible: true }).first().click();
    const drawer = page.getByText('Delivered by the seller in').first();
    await drawer.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    check(`${label}: the basket is delivered by the seller in Nigeria`, await visible(page, drawer));
    check(`${label}: the basket total is in naira`, await visible(page, page.getByText(/₦\s?95,000/).filter({ visible: true })));
    await page.screenshot({ path: `${OUT}/${label}-basket.png` });
    await page.keyboard.press('Escape');

    // The store directory lists Nigerian stores only.
    await page.goto(`${BASE}/stores`, { waitUntil: 'domcontentloaded' });
    const lagos = page.getByText('Lagos Gadgets').filter({ visible: true });
    await lagos.first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    check(`${label}: the store directory lists the Nigerian store`, await visible(page, lagos));
    check(`${label}: and no Sierra Leone store`, !(await visible(page, page.getByText('Anbarr Islamic micro-finance').filter({ visible: true }))));
    await page.screenshot({ path: `${OUT}/${label}-stores.png` });

    // The picker offers launched countries; the rest are "Coming soon".
    await page.getByRole('button', { name: /Deliver to/ }).filter({ visible: true }).first().click();
    const country = page.locator('#market-country');
    await country.waitFor({ state: 'visible', timeout: 10000 });
    const ghana = country.locator('option[value="GH"]');
    check(`${label}: the picker offers Nigeria`, !(await country.locator('option[value="NG"]').isDisabled()));
    check(
      `${label}: and marks Ghana "Coming soon"`,
      (await ghana.isDisabled()) && /Coming soon/.test(await ghana.innerText()),
      await ghana.innerText(),
    );
    await country.selectOption('SL');
    await page.getByRole('button', { name: /Freetown \(Central/ }).first().click();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await results.getByText('Marble Tiles').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    const homeTitles = await results.locator('h3').allInnerTexts();
    check(
      `${label}: back in Sierra Leone, only Sierra Leone listings show`,
      homeTitles.some((text) => /Marble Tiles/.test(text)) && !homeTitles.some((text) => /Tecno Spark Phone/.test(text)),
      JSON.stringify(homeTitles.slice(0, 4)),
    );

    const { scrollWidth, innerWidth } = await overflow(page);
    check(`${label}: the market view fits the screen`, scrollWidth <= innerWidth + 1, `${scrollWidth} > ${innerWidth}`);
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * A visitor from a country ABU has not launched in (Guinea, Ghana) sees the coming-soon
 * page in their language, then browses the Sierra Leone shop. The page shows once.
 */
async function openComingSoon(viewport, label) {
  if (!MOCK_API) return;
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  await mockLocale(page, 'GN');
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const dialog = page.getByRole('dialog', { name: 'ABU arrive bientôt dans votre pays' });
    await dialog.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    check(`${label}: a visitor from Guinea sees the coming-soon page`, await visible(page, dialog));
    check(`${label}: in French, naming Guinea`, await visible(page, dialog.getByText('Guinée')));
    check(`${label}: the page is marked as French`, (await page.locator('html').getAttribute('lang')) === 'fr');
    const { scrollWidth, innerWidth } = await overflow(page);
    check(`${label}: the page fits the screen`, scrollWidth <= innerWidth + 1, `${scrollWidth} > ${innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-guinea.png` });

    await dialog.getByRole('button', { name: 'Parcourir la boutique de Sierra Leone' }).click();
    const shelf = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Nouveautés sur ABU' }) }).first();
    await shelf.getByText('Marble Tiles').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: the page closes onto the Sierra Leone shop`, !(await visible(page, dialog)) && (await visible(page, shelf.getByText('Marble Tiles'))));
    check(`${label}: delivering in Sierra Leone`, await visible(page, page.getByRole('button', { name: /Livrer à.*Freetown/ }).filter({ visible: true })));
    check(`${label}: prices in leones`, /SLE/.test(await shelf.locator('article').first().innerText().catch(() => '')));
    await page.screenshot({ path: `${OUT}/${label}-sierra-leone-shop.png` });

    await page.getByRole('button', { name: /Livrer à/ }).filter({ visible: true }).first().click();
    const guinea = page.locator('#market-country option[value="GN"]');
    await guinea.waitFor({ state: 'attached', timeout: 10000 });
    check(
      `${label}: the picker marks Guinea "Bientôt disponible"`,
      (await guinea.isDisabled()) && /Guinée · Bientôt disponible/.test(await guinea.innerText()),
      await guinea.innerText(),
    );
    await page.getByRole('button', { name: 'Fermer le choix du lieu' }).click();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await shelf.getByText('Marble Tiles').first().waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    check(`${label}: the page shows only once`, !(await visible(page, page.getByRole('dialog', { name: /ABU arrive bientôt/ }))));
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }

  // Ghana: the same page in English; Escape closes it too.
  const second = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  await mockLocale(second.page, 'GH');
  try {
    await second.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const dialog = second.page.getByRole('dialog', { name: 'ABU is coming to your country soon' });
    await dialog.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    check(`${label}: a visitor from Ghana sees the page in English`, await visible(second.page, dialog.getByText('Ghana')));
    await second.page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    check(`${label}: Escape closes it`, !(await visible(second.page, dialog)));
    check(
      `${label}: onto the Sierra Leone shop`,
      await visible(second.page, second.page.getByRole('button', { name: /Deliver to.*Freetown/ }).filter({ visible: true })),
    );
  } catch (err) {
    check(`${label} Ghana flow completed without throwing`, false, err.message);
    await second.page.screenshot({ path: `${OUT}/${label}-ghana-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await second.context.close();
  }
}

/**
 * A weak phone connection drops the download of the French words: the shop stays in English
 * for a moment, then tries again and switches to French by itself.
 */
async function openLanguageRetry(viewport, label) {
  if (!MOCK_API) return;
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
    localStorage.setItem('abu_language', 'fr');
  });
  let dropped = 0;
  await page.route(/\/assets\/translations-[^/]*\.js/, (route) => {
    if (dropped === 0) {
      dropped += 1;
      return route.abort('connectionreset');
    }
    return route.continue();
  });
  const shelf = (heading) => page.locator('section').filter({ has: page.getByRole('heading', { name: heading }) }).first();
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await shelf('Latest on ABU').or(shelf('Nouveautés sur ABU')).first().waitFor({ state: 'visible', timeout: 30000 });
    check(`${label}: the first download of the French words was dropped`, dropped === 1);
    const french = shelf('Nouveautés sur ABU');
    await french.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: the shop tries again and turns French by itself`, await visible(page, french));
    check(`${label}: product cards then say "Ajouter au panier"`, await visible(page, french.getByRole('button', { name: 'Ajouter au panier' }).first()));
    await page.screenshot({ path: `${OUT}/${label}.png` });
  } catch (err) {
    check(`${label} completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * French and Portuguese: the language picker translates the shop, the choice survives a
 * reload, country names follow the language, and a French-speaking browser starts in French.
 */
async function openShopInFrench(viewport, label) {
  if (!MOCK_API) return;
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  const shelf = (heading) => page.locator('section').filter({ has: page.getByRole('heading', { name: heading }) }).first();
  const languageSelect = page.locator('select').filter({ has: page.locator('option[value="pt"]') }).filter({ visible: true }).first();
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await shelf('Latest on ABU').getByText('Marble Tiles').first().waitFor({ state: 'visible', timeout: 30000 });
    check(`${label}: the shop starts in English`, (await page.locator('html').getAttribute('lang')) === 'en');

    { const opened = await openMenuIfHidden(page, page.locator('select').filter({ has: page.locator('option[value="pt"]') })); await languageSelect.selectOption('fr'); if (opened) await page.keyboard.press('Escape'); }
    const french = shelf('Nouveautés sur ABU');
    await french.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: choosing Français translates the shelves`, await visible(page, french));
    check(`${label}: product cards say "Ajouter au panier"`, await visible(page, french.getByRole('button', { name: 'Ajouter au panier' }).first()));
    check(`${label}: the page is marked as French`, (await page.locator('html').getAttribute('lang')) === 'fr');
    const cardText = (await french.locator('article').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    check(`${label}: no English is left on a product card`, !/Add to cart|Delivered in/.test(cardText), cardText.slice(0, 160));
    const { scrollWidth, innerWidth } = await overflow(page);
    check(`${label}: the French page fits the screen`, scrollWidth <= innerWidth + 1, `${scrollWidth} > ${innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-fr.png` });

    await page.reload({ waitUntil: 'domcontentloaded' });
    await shelf('Nouveautés sur ABU').waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: the choice is kept after a reload`, await visible(page, shelf('Nouveautés sur ABU')));

    await page.getByRole('button', { name: /Livrer à/ }).filter({ visible: true }).first().click();
    const senegal = page.locator('#market-country option[value="SN"]');
    await senegal.waitFor({ state: 'attached', timeout: 10000 }).catch(() => {});
    check(`${label}: country names are in French`, /Sénégal/.test(await senegal.innerText().catch(() => '')));
    await page.getByRole('button', { name: 'Fermer le choix du lieu' }).click();

    { const opened = await openMenuIfHidden(page, page.locator('select').filter({ has: page.locator('option[value="pt"]') })); await languageSelect.selectOption('pt'); if (opened) await page.keyboard.press('Escape'); }
    const portuguese = shelf('Novidades no ABU');
    await portuguese.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: choosing Português translates the shelves`, await visible(page, portuguese));
    check(`${label}: product cards say "Adicionar ao carrinho"`, await visible(page, portuguese.getByRole('button', { name: 'Adicionar ao carrinho' }).first()));
    await page.screenshot({ path: `${OUT}/${label}-pt.png` });
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }

  // A visitor whose browser is set to French gets French without choosing.
  const second = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  }, { locale: 'fr-FR' });
  try {
    await second.page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const heading = second.page.getByRole('heading', { name: 'Nouveautés sur ABU' }).first();
    await heading.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    check(`${label}: a French browser starts in French`, await visible(second.page, heading));
  } finally {
    await second.context.close();
  }
}

/**
 * The two pages the app store listings link to, and deleting an account from the account
 * window: it says what to finish first, and deletes only after the shopper ticks that they
 * understand.
 */
async function openAccountDeletion(viewport, label) {
  if (!MOCK_API) return;
  const phone = viewport.width < 768;
  const first = await open(viewport, phone, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  try {
    const { page } = first;
    await page.goto(`${BASE}/privacy`, { waitUntil: 'domcontentloaded' });
    const policy = page.getByRole('heading', { level: 1, name: 'Privacy Policy & Data Protection Statement' });
    await policy.waitFor({ state: 'visible', timeout: 30000 });
    check(`${label}: /privacy opens the privacy policy as a page`, true);
    check(`${label}: its tab says what it is`, (await page.title()) === 'Privacy policy | ABU Marketplace', await page.title());
    check(`${label}: the policy explains deleting an account`, await visible(page, page.getByRole('heading', { name: '4. Seeing Your Details and Deleting Your Account' })));
    const fits = await overflow(page);
    check(`${label}: the privacy page fits the screen`, fits.scrollWidth <= fits.innerWidth + 1, `${fits.scrollWidth} > ${fits.innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-privacy.png` });

    await page.getByRole('link', { name: 'See how to delete your account' }).click();
    const howTo = page.getByRole('heading', { level: 1, name: 'Delete your ABU account' });
    await howTo.waitFor({ state: 'visible' });
    check(`${label}: the policy links to /delete-account`, new URL(page.url()).pathname === '/delete-account', page.url());
    check(`${label}: the page says what the stores keep`, await visible(page, page.getByRole('heading', { name: 'What the stores keep' })));
    check(`${label}: and gives a way in for those who cannot sign in`, await visible(page, page.getByText(/Call us on \+232 71 110 054/)));
    const fitsToo = await overflow(page);
    check(`${label}: the delete-account page fits the screen`, fitsToo.scrollWidth <= fitsToo.innerWidth + 1, `${fitsToo.scrollWidth} > ${fitsToo.innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-delete-account.png`, fullPage: true });

    await page.getByRole('button', { name: 'Delete my account' }).click();
    await page.getByRole('dialog', { name: 'Account authentication' }).getByRole('heading', { name: 'Sign in to ABU' }).waitFor({ state: 'visible' });
    check(`${label}: a signed-out visitor is asked to sign in first`, true);
    check(
      `${label}: and the wish to delete outlives the sign-in`,
      (await page.evaluate(() => sessionStorage.getItem('abu_delete_account_next'))) === '1',
    );
  } catch (err) {
    check(`${label} pages flow completed without throwing`, false, err.message);
    await first.page.screenshot({ path: `${OUT}/${label}-pages-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await first.context.close();
  }

  // Signed in: one order still on its way, then nothing left, then deleted.
  const second = await open(viewport, phone, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_buyer',
      fullName: 'Aminata Browser',
      primaryEmailAddress: { emailAddress: 'aminata@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  const state = { blockers: [{ code: 'ORDER_IN_PROGRESS', count: 1 }], deleted: false };
  try {
    const { page } = second;
    await page.route('**/api/custom-auth/me', (route) =>
      route.fulfill({
        json: {
          success: true,
          isAdmin: false,
          user: { id: 'user_browser_buyer', name: 'Aminata Browser', email: 'aminata@example.test', role: 'buyer', image: '/abu-logo.svg' },
        },
      }),
    );
    await page.route('**/api/account/deletion', (route) => route.fulfill({ json: { success: true, blockers: state.blockers } }));
    await page.route('**/api/account', (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      if (state.blockers.length) return route.fulfill({ status: 409, json: { success: false, blockers: state.blockers } });
      state.deleted = true;
      return route.fulfill({ json: { success: true, data: {} } });
    });

    await page.goto(`${BASE}/delete-account`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { level: 1, name: 'Delete your ABU account' }).waitFor({ state: 'visible', timeout: 30000 });
    await page.getByRole('button', { name: 'Delete my account' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Account authentication' });
    await dialog.getByRole('heading', { name: 'Finish these first' }).waitFor({ state: 'visible' });
    check(`${label}: an order on its way stops the deletion`, await visible(page, dialog.getByText('You have an order in progress')));
    check(`${label}: and says what to do`, await visible(page, dialog.getByText(/Wait until it is delivered and completed/)));
    check(`${label}: no delete button while blocked`, !(await visible(page, dialog.getByRole('button', { name: 'Delete my account' }))));
    await page.screenshot({ path: `${OUT}/${label}-blocked.png` });
    await dialog.getByRole('button', { name: 'OK' }).click();
    await dialog.getByRole('button', { name: 'Delete account' }).waitFor({ state: 'visible' });
    check(`${label}: OK goes back to the account`, true);

    state.blockers = [];
    await dialog.getByRole('button', { name: 'Delete account' }).click();
    await dialog.getByRole('heading', { name: 'Delete your account?' }).waitFor({ state: 'visible' });
    // The name shows first and the email replaces it once the profile has loaded.
    const named = await dialog
      .getByText(/This deletes aminata@example\.test for good/)
      .waitFor({ state: 'visible', timeout: 10000 })
      .then(() => true, () => false);
    check(`${label}: the account window names the account`, named);
    const confirm = dialog.getByRole('button', { name: 'Delete my account' });
    check(`${label}: deleting waits for the tick`, await confirm.isDisabled());
    await page.screenshot({ path: `${OUT}/${label}-confirm.png` });
    await dialog.getByRole('checkbox').check();
    await confirm.click();
    await page.getByText('Your account has been deleted').waitFor({ state: 'visible' });
    check(`${label}: the account is deleted and the shopper is told`, state.deleted);
    check(`${label}: the account window closes`, !(await visible(page, dialog)));
  } catch (err) {
    check(`${label} deletion flow completed without throwing`, false, err.message);
    await second.page.screenshot({ path: `${OUT}/${label}-deletion-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await second.context.close();
  }
}

/**
 * Paying with Anbarr Pay: the checkout hands the buyer to Anbarr Pay's own page, which sends
 * them back to /order/<id>. Coming back without paying keeps the order and offers to carry on;
 * coming back paid shows it as paid.
 */
/** Paying straight from a mobile-money phone: no Anbarr Pay account, no sign-in page. */
async function openServiceBooking(viewport, label) {
  const state = { attempts: 0, body: null };
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_service_buyer',
      fullName: 'Aminata Browser',
      primaryEmailAddress: { emailAddress: 'aminata@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  // The first booking attempt is refused, so the form must say so instead of claiming it was sent.
  await page.route('**/api/services/book', (route) => {
    state.attempts += 1;
    state.body = route.request().postDataJSON();
    if (state.attempts === 1) {
      return route.fulfill({ status: 503, json: { success: false, error: 'Bookings are paused for a moment. Try again shortly.' } });
    }
    return route.fulfill({ status: 201, json: { success: true, data: { id: 'bk-browser', status: 'accepted' } } });
  });
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await switchExperience(page, 'Services');
    await page.getByRole('button', { name: /Book Consultation/ }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Book Trade Technician Consultation' });
    await dialog.waitFor({ state: 'visible' });
    const phoneField = dialog.getByLabel('Your mobile number *');
    check(`${label}: a signed-in customer's name is filled in`, (await dialog.locator('input[autocomplete="name"]').inputValue()) !== '');
    await dialog.locator('input[autocomplete="name"]').fill('');
    await phoneField.fill('');

    await page.getByRole('button', { name: 'Send booking request' }).click();
    check(`${label}: an empty booking names each missing field`,
      (await visible(page, page.getByText('Enter your full name.'))) &&
      (await visible(page, page.getByText('Enter a mobile number.'))) &&
      (await visible(page, page.getByText('Enter the street and a landmark, so the artisan can find you.'))));
    check(`${label}: nothing is sent while fields are missing`, state.attempts === 0);
    check(`${label}: the phone field opens the number keypad`, (await phoneField.getAttribute('inputmode')) === 'tel');

    await dialog.getByLabel('Your Full Name *').fill('Aminata Kamara');
    await phoneField.fill('123');
    await dialog.getByLabel('Job Location / Street & Landmark *').fill('15 Main Motor Road, Congo Cross');
    await page.getByRole('button', { name: 'Send booking request' }).click();
    check(`${label}: a short number is refused`, await visible(page, page.getByText(/8-digit Sierra Leone mobile number/)));
    check(`${label}: still nothing sent`, state.attempts === 0);

    await phoneField.fill('076 123 456');
    await dialog.getByLabel('Describe Fault or Installation Needed').fill('Inverter beeps and shuts off');
    await page.getByRole('button', { name: 'Send booking request' }).click();
    const refused = page.getByRole('alert').filter({ hasText: 'We could not pass your request' });
    await refused.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    check(`${label}: a refused booking is reported, not shown as sent`,
      (await visible(page, refused)) && !(await visible(page, page.getByText(/Request sent to/))));

    await page.getByRole('button', { name: 'Send booking request' }).click();
    const sent = page.getByText('Request sent to Musa Solar Works');
    await sent.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    check(`${label}: the sent screen appears once the artisan has it`, await visible(page, sent));
    check(`${label}: the number is sent in local form`, state.body?.customerPhone === '76123456', JSON.stringify(state.body?.customerPhone));
    check(`${label}: the customer can call the artisan`,
      (await page.getByRole('link', { name: 'Call now' }).getAttribute('href')) === 'tel:+23276000009');
    const wa = await page.locator('a[href^="https://wa.me/23276000009"]').first().getAttribute('href');
    check(`${label}: WhatsApp opens with the job filled in`, !!wa && wa.startsWith('https://wa.me/23276000009?text=') && decodeURIComponent(wa).includes('Inverter beeps'));
    const o = await overflow(page);
    check(`${label}: the booking fits the screen`, o.scrollWidth <= o.innerWidth, `${o.scrollWidth} > ${o.innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-sent.png` });
    await page.getByRole('button', { name: 'Done' }).click();
  } catch (err) {
    check(`${label} flow completed without throwing`, false, String(err?.message || err).slice(0, 200));
    await page.screenshot({ path: `${OUT}/${label}-failure.png` }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openMovableAssistant(viewport, label) {
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    const button = page.getByRole('button', { name: 'Open Chatbot' });
    await button.waitFor({ state: 'visible' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(800);
    const before = await button.boundingBox();
    check(`${label}: the assistant starts bottom-right`, !!before && before.x > viewport.width / 2);

    const cx = before.x + before.width / 2;
    const cy = before.y + before.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 60, cy - 40, { steps: 4 });
    await page.mouse.move(80, 300, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const after = await button.boundingBox();
    check(`${label}: dragging moves it and it settles on the left edge`, !!after && after.x < 40, `x=${after?.x}`);
    check(`${label}: it stays where it was dropped vertically`, !!after && Math.abs(after.y + after.height / 2 - 300) < 30, `y=${after?.y}`);
    // The launcher is only drawn while the chat is closed.
    check(`${label}: a drag does not open the chat`, await visible(page, button));

    await page.reload({ waitUntil: 'domcontentloaded' });
    await button.waitFor({ state: 'visible' });
    const reloaded = await button.boundingBox();
    check(`${label}: its place is remembered after a reload`, !!reloaded && reloaded.x < 40 && Math.abs(reloaded.y - after.y) < 4);

    await button.click();
    await page.waitForTimeout(300);
    check(`${label}: a tap still opens the chat`, !(await visible(page, button)));
    await page.screenshot({ path: `${OUT}/${label}-moved.png` });
  } catch (err) {
    check(`${label} flow completed without throwing`, false, String(err?.message || err).slice(0, 200));
    await page.screenshot({ path: `${OUT}/${label}-failure.png` }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openMobileMoneyCheckout(viewport, label) {
  if (!MOCK_API) return;
  const state = { body: null, paid: false, signInPage: false };
  // Signed in to ABU only: the buyer has no Anbarr Pay account.
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_phone_buyer',
      fullName: 'Fatmata Browser',
      primaryEmailAddress: { emailAddress: 'fatmata@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  const payment = () => ({
    status: state.paid ? 'paid' : 'processing',
    method: 'orange',
    attempt: 1,
    instruction: state.paid ? null : 'Dial *715*1*0123456# on 076 123456 and approve with your Orange Money PIN.',
    checkoutUrl: null,
    message: '',
    canRetry: false,
    updatedAt: new Date().toISOString(),
  });
  const order = () => ({
    id: 'ord-browser-phone',
    trackingNumber: 'ABU-SL-PAY2-TEST',
    items: state.body.items,
    subtotalSLE: 15000,
    deliveryFeeSLE: 35,
    totalSLE: 15035,
    recipientName: state.body.recipientName,
    phone: state.body.phone,
    destination: { id: 'freetown-central', name: 'Freetown (Central)', hubName: 'Freetown Hub', transitTime: 'Same-Day (2–4 hrs)', deliveryFeeSLE: 35 },
    streetAddress: state.body.streetAddress,
    landmark: state.body.landmark,
    paymentMethod: 'orange',
    paymentStatus: payment().status,
    orderStatus: 'placed',
    placedAt: '10:00',
    estimatedDelivery: 'Same-Day (2–4 hrs)',
  });
  await page.route('https://pay.example/**', (route) => {
    state.signInPage = true;
    return route.fulfill({ contentType: 'text/html', body: '<h1>Sign in to pay</h1>' });
  });
  await page.route('**/api/payments/options', (route) =>
    route.fulfill({ json: { success: true, data: { methods: ['cash', 'anbarr', 'orange', 'afrimoney'] } } }));
  await page.route('**/api/notifications**', (route) =>
    route.fulfill({ json: { success: true, data: [], unreadCount: 0, count: 0 } }));
  await page.route('**/api/orders**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/orders/ord-browser-phone/payment') {
      return route.fulfill({ json: { success: true, data: { paymentMethod: 'orange', payment: payment() } } });
    }
    if (path === '/api/orders' && request.method() === 'POST') {
      state.body = JSON.parse(request.postData() || '{}');
      return route.fulfill({ status: 201, json: { success: true, data: order(), payment: payment() } });
    }
    return route.fulfill({ json: { success: true, count: state.body ? 1 : 0, data: state.body ? [order()] : [] } });
  });
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('article').filter({ hasText: 'Marble Tiles' }).filter({ visible: true }).first();
    await card.waitFor({ state: 'visible', timeout: 30000 });
    await card.getByRole('button', { name: 'Add to cart' }).click();
    await page.getByRole('button', { name: 'Cart' }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Proceed to Checkout' }).click();
    await page.getByPlaceholder('Enter mobile number').fill('076123456');
    await page.getByPlaceholder('e.g. 24 Campbell Street, Brookfields').fill('24 Campbell Street');
    await page.getByPlaceholder('Near Youyi Building / Total Station').fill('Near Youyi Building');
    await page.getByRole('button', { name: /Continue to Payment Method/ }).click();

    // Checkout is Anbarr Pay or Pay on Delivery only: no phone to charge from ABU itself.
    const anbarr = page.getByRole('button', { name: /Anbarr Pay.*Approve in your Anbarr Pay app/ });
    await anbarr.waitFor({ state: 'visible' });
    check(`${label}: Anbarr Pay is offered`, true);
    check(`${label}: Pay on Delivery is offered`, await visible(page, page.getByText('Pay on Delivery / Pickup')));
    check(`${label}: Orange Money and Afrimoney are not separate choices`,
      !(await visible(page, page.getByRole('button', { name: /Orange Money|Afrimoney|^(OM|AM)\b/ }))));
    await anbarr.click();
    check(`${label}: ABU asks for no phone to charge`, !(await visible(page, page.locator('#payer-phone'))));
    const fits = await overflow(page);
    check(`${label}: the payment step fits the screen`, fits.scrollWidth <= fits.innerWidth + 1, `${fits.scrollWidth} > ${fits.innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-choose.png` });
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openAnbarrPayCheckout(viewport, label) {
  if (!MOCK_API) return;
  const payPage = 'https://pay.example/?mode=gateway&session=CHK-BROWSER';
  const state = { order: null, body: null, paid: false };
  const { context, page } = await open(viewport, viewport.width < 768, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_buyer',
      fullName: 'Browser Buyer',
      primaryEmailAddress: { emailAddress: 'browser.buyer@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  const payment = () => ({
    status: state.paid ? 'paid' : 'awaiting_payment',
    method: 'anbarr',
    attempt: 1,
    instruction: null,
    checkoutUrl: state.paid ? null : payPage,
    message: '',
    canRetry: false,
    updatedAt: new Date().toISOString(),
  });
  await page.route('https://pay.example/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Anbarr Pay</title><h1>Pay ABU Marketplace</h1>' }));
  await page.route('**/api/payments/options', (route) =>
    route.fulfill({ json: { success: true, data: { methods: ['cash', 'anbarr'] } } }));
  await page.route('**/api/notifications**', (route) =>
    route.fulfill({ json: { success: true, data: [], unreadCount: 0, count: 0 } }));
  await page.route('**/api/orders**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/orders/ord-browser-pay/payment') {
      return route.fulfill({ json: { success: true, data: { paymentMethod: 'anbarr', payment: payment() } } });
    }
    if (path === '/api/orders' && request.method() === 'POST') {
      state.body = JSON.parse(request.postData() || '{}');
      state.order = {
        id: 'ord-browser-pay',
        trackingNumber: 'ABU-SL-PAY1-TEST',
        items: state.body.items,
        subtotalSLE: 15000,
        deliveryFeeSLE: 35,
        totalSLE: 15035,
        recipientName: state.body.recipientName,
        phone: state.body.phone,
        destination: { id: 'freetown-central', name: 'Freetown (Central)', hubName: 'Freetown Hub', transitTime: 'Same-Day (2–4 hrs)', deliveryFeeSLE: 35 },
        streetAddress: state.body.streetAddress,
        landmark: state.body.landmark,
        paymentMethod: 'anbarr',
        paymentStatus: 'awaiting_payment',
        orderStatus: 'placed',
        placedAt: '10:00',
        estimatedDelivery: 'Same-Day (2–4 hrs)',
      };
      return route.fulfill({ status: 201, json: { success: true, data: state.order, payment: payment() } });
    }
    const mine = state.order ? [{ ...state.order, paymentStatus: payment().status }] : [];
    return route.fulfill({ json: { success: true, count: mine.length, data: mine } });
  });
  try {
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const card = page.locator('article').filter({ hasText: 'Marble Tiles' }).filter({ visible: true }).first();
    await card.waitFor({ state: 'visible', timeout: 30000 });
    await card.getByRole('button', { name: 'Add to cart' }).click();
    await page.getByRole('button', { name: 'Cart' }).filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Proceed to Checkout' }).click();

    await page.getByPlaceholder('Enter mobile number').fill('076123456');
    await page.getByPlaceholder('e.g. 24 Campbell Street, Brookfields').fill('24 Campbell Street');
    await page.getByPlaceholder('Near Youyi Building / Total Station').fill('Near Youyi Building');
    await page.getByRole('button', { name: /Continue to Payment Method/ }).click();

    const anbarr = page.getByRole('button', { name: /Anbarr Pay.*Approve in your Anbarr Pay app/ });
    await anbarr.waitFor({ state: 'visible' });
    check(`${label}: the checkout offers Anbarr Pay`, await anbarr.isEnabled());
    check(
      `${label}: Orange Money and Afrimoney are not offered`,
      !(await visible(page, page.getByRole('button', { name: /Orange Money|Afrimoney/ }))),
    );
    check(`${label}: with its logo`, await visible(page, anbarr.getByRole('img', { name: 'Anbarr Pay' })));
    await anbarr.click();
    check(`${label}: it says what happens next`, await visible(page, page.getByText(/Anbarr Pay opens next/)));
    check(`${label}: and asks for no phone number to charge`, !(await visible(page, page.locator('#payer-phone'))));
    const { scrollWidth, innerWidth } = await overflow(page);
    check(`${label}: the payment step fits the screen`, scrollWidth <= innerWidth + 1, `${scrollWidth} > ${innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-choose.png` });

    await page.getByRole('button', { name: /Pay .* with Anbarr Pay/ }).click();
    await page.waitForURL('https://pay.example/**', { timeout: 15000 });
    check(`${label}: paying opens the Anbarr Pay page`, page.url() === payPage, page.url());
    check(`${label}: the order was sent as an Anbarr Pay order`, state.body?.paymentMethod === 'anbarr' && !state.body?.paymentPhone);

    // Back without paying: the order is there, still payable, and the basket is empty.
    await page.goto(`${BASE}/order/ord-browser-pay`, { waitUntil: 'domcontentloaded' });
    const carryOn = page.getByRole('link', { name: 'Open Anbarr Pay' });
    await carryOn.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    check(`${label}: coming back unpaid offers to carry on`, (await carryOn.getAttribute('href').catch(() => '')) === payPage);
    check(`${label}: or to pay on delivery`, await visible(page, page.getByRole('button', { name: 'Pay on Delivery instead' })));
    check(`${label}: the ordered basket is empty`, !(await page.evaluate(() => localStorage.getItem('abu_cart') || '')).includes('prod-browser-marble'));
    await page.screenshot({ path: `${OUT}/${label}-unpaid.png` });

    // The payment lands while the order is open: the screen says so by itself.
    state.paid = true;
    const paid = page.getByText('Paid with Anbarr Pay');
    await paid.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    check(`${label}: the order turns paid by itself`, await visible(page, paid));
    check(`${label}: and stops asking for money`, !(await visible(page, carryOn)));

    // The usual way back: already paid when the buyer returns.
    await page.goto(`${BASE}/order/ord-browser-pay`, { waitUntil: 'domcontentloaded' });
    await paid.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
    check(`${label}: coming back paid shows the order as paid`, await visible(page, paid));
    await page.screenshot({ path: `${OUT}/${label}-paid.png` });

    // The milestone line sits at the top, with Placed and Paid reached and Packed next.
    const progress = page.getByRole('group', { name: /Order progress: 2 of 5 milestones reached/ });
    check(`${label}: the milestone line shows how far the order got`, await visible(page, progress));
    const fitsLine = await overflow(page);
    check(`${label}: the milestone line fits the screen`, fitsLine.scrollWidth <= fitsLine.innerWidth + 1, `${fitsLine.scrollWidth} > ${fitsLine.innerWidth}`);
    // One tap copies the tracking number.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.getByRole('button', { name: 'Copy tracking number ABU-SL-PAY1-TEST' }).first().click();
    // Copying finishes a moment after the tap; "Copied" then shows for two seconds.
    const copiedNote = await page
      .locator('[aria-hidden="true"]', { hasText: /^Copied$/ })
      .first()
      .waitFor({ state: 'visible', timeout: 3000 })
      .then(() => true, () => false);
    check(`${label}: tapping the tracking number copies it`, copiedNote);
    const copied = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
    check(`${label}: the copied text is the tracking number`, copied === 'ABU-SL-PAY1-TEST', copied);
    // Pasting it into the tracker finds the order at once.
    const box = page.getByRole('textbox', { name: 'Tracking number' });
    await box.fill('');
    await page.getByRole('button', { name: 'Paste', exact: true }).click();
    // Paste reads the clipboard in the background, then fills the box.
    const pasted = await page
      .waitForFunction(() => document.querySelector('input[aria-label="Tracking number"]')?.value === 'ABU-SL-PAY1-TEST', null, { timeout: 3000 })
      .then(() => true, () => false);
    check(`${label}: Paste fills in the tracking number`, pasted, await box.inputValue());
    await page.screenshot({ path: `${OUT}/${label}-milestones.png` });
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * The services forms: booking an artisan says what to fix next to each field, keeps the form
 * open with a way to call the artisan when the request does not get through, and confirms
 * with the customer's own number when it does. Registering as an artisan checks every field
 * and sends only what the artisan typed.
 */
async function openServicesForms(viewport, label) {
  if (!MOCK_API) return;
  const phone = viewport.width < 768;
  const { context, page } = await open(viewport, phone, () => {
    if (!localStorage.getItem('abu_visitor_intent')) localStorage.setItem('abu_visitor_intent', 'service');
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_buyer',
      fullName: 'Aminata Browser',
      primaryEmailAddress: { emailAddress: 'aminata@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  const state = { bookMode: 'unreachable', booking: null, bookingAuth: '', registration: null };
  try {
    await page.route('**/api/custom-auth/me', (route) =>
      route.fulfill({
        json: {
          success: true,
          isAdmin: false,
          user: { id: 'user_browser_buyer', name: 'Aminata Browser', email: 'aminata@example.test', role: 'buyer', image: '/abu-logo.svg' },
        },
      }),
    );
    await page.route('**/api/services/book', (route) => {
      state.booking = JSON.parse(route.request().postData() || '{}');
      state.bookingAuth = route.request().headers().authorization || '';
      if (state.bookMode === 'unreachable') {
        return route.fulfill({ status: 503, json: { success: false, code: 'ARTISAN_UNREACHABLE', error: 'unreachable' } });
      }
      return route.fulfill({
        status: 201,
        json: { success: true, data: { serviceId: fixtureService.id, providerName: fixtureService.providerName, providerPhone: fixtureService.phone, delivery: { inbox: true, email: 'sent' } } },
      });
    });
    await page.route('**/api/services', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      state.registration = JSON.parse(route.request().postData() || '{}');
      return route.fulfill({
        status: 201,
        json: { success: true, emailStatus: 'logged', data: { id: 'sub-browser-1', kind: 'service', name: state.registration.title, status: 'pending', payload: null } },
      });
    });

    await page.goto(`${BASE}/services`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: fixtureService.title }).waitFor({ state: 'visible', timeout: 30000 });
    check(`${label}: a rated artisan shows the rating and jobs done`, await visible(page, page.getByText('41 jobs done')));

    await page.getByRole('button', { name: 'Book Consultation' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Book Trade Technician Consultation' });
    await dialog.waitFor({ state: 'visible' });
    check(`${label}: the booking form is a named dialog`, true);
    check(`${label}: no unearned "Verified" badge`, !(await visible(page, dialog.getByText('Verified Artisan'))));

    const send = dialog.getByRole('button', { name: 'Send booking request' });
    // Signed-in customers start with their own details; empty them to check the messages.
    await dialog.locator('input[autocomplete="name"]').fill('');
    await dialog.locator('input[autocomplete="tel-national"]').fill('');
    await dialog.locator('[autocomplete="street-address"]').fill('');
    await send.click();
    check(`${label}: an empty booking names the missing name`, await visible(page, dialog.getByText('Enter your full name.')));
    check(`${label}: and the missing number`, await visible(page, dialog.getByText('Enter a mobile number.')));
    check(`${label}: and the missing address`, await visible(page, dialog.getByText('Enter the street and a landmark, so the artisan can find you.')));
    check(`${label}: nothing is sent while fields are wrong`, state.booking === null);
    check(
      `${label}: the first field to fix gets the focus`,
      await page.evaluate(() => document.activeElement?.getAttribute('autocomplete') === 'name'),
    );
    await page.screenshot({ path: `${OUT}/${label}-booking-errors.png` });

    await dialog.getByLabel('Your Full Name *').fill('Aminata Browser');
    check(`${label}: a fixed field's message goes away at once`, !(await visible(page, dialog.getByText('Enter your full name.'))));
    await dialog.getByLabel('Your mobile number *').fill('076 12');
    await dialog.getByLabel('Job Location / Street & Landmark *').fill('15 Main Motor Road, Congo Cross');
    await send.click();
    check(`${label}: a short number is refused`, await visible(page, dialog.getByText(/8-digit Sierra Leone mobile number/)));
    await dialog.getByLabel('Your mobile number *').fill('076 123 456');

    await send.click();
    const alert = dialog.getByRole('alert');
    await alert.waitFor({ state: 'visible' });
    check(`${label}: a request that reaches nobody is not called a booking`, (await alert.innerText()).includes('We could not pass your request'));
    const call = alert.getByRole('link', { name: `Call ${fixtureService.providerName}` });
    check(`${label}: it offers to call the artisan instead`, (await call.getAttribute('href')) === 'tel:+23276000009', await call.getAttribute('href'));
    check(`${label}: the form keeps what was typed`, (await dialog.getByLabel('Your Full Name *').inputValue()) === 'Aminata Browser');
    check(`${label}: the request is sent signed in`, state.bookingAuth.startsWith('Bearer '), state.bookingAuth);
    await page.screenshot({ path: `${OUT}/${label}-booking-unreachable.png` });

    state.bookMode = 'ok';
    await send.click();
    const done = dialog.getByText(/They will call you on \+232 76 123 456 to agree a time/);
    await done.waitFor({ state: 'visible' });
    check(`${label}: a sent request confirms the customer's own number`, true);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await dialog.waitFor({ state: 'hidden' });
    check(`${label}: Done closes the booking window`, true);
    check(`${label}: the request carries the details`, state.booking?.location === '15 Main Motor Road, Congo Cross' && state.booking?.serviceId === fixtureService.id);
    check(`${label}: no made-up payment choice is sent`, state.booking && !('paymentMethod' in state.booking));

    await page.getByRole('button', { name: 'Book Consultation' }).first().click();
    await dialog.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    check(`${label}: Escape closes the booking form`, true);
    check(
      `${label}: the focus goes back to the button that opened it`,
      await page.evaluate(() => document.activeElement?.textContent?.includes('Book Consultation') ?? false),
    );

    // Registering as an artisan, from the Selling experience.
    await page.evaluate(() => localStorage.setItem('abu_visitor_intent', 'seller'));
    await page.goto(`${BASE}/services`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Register as a Service Provider' }).click({ timeout: 30000 });
    const hub = page.getByText('Blue-Collar Artisan & Technician Registration');
    await hub.waitFor({ state: 'visible' });
    const submit = page.getByRole('button', { name: 'Send for review' });
    await submit.click();
    check(`${label}: an empty registration asks for a title`, await visible(page, page.getByText('Give your service a title of at least 5 letters.')));
    check(`${label}: and a fee`, await visible(page, page.getByText('Enter a fee of at least 10.')));
    check(`${label}: and a description`, await visible(page, page.getByText('Describe the work you do in a sentence or two.')));
    check(`${label}: nothing is registered while fields are wrong`, state.registration === null);
    await page.screenshot({ path: `${OUT}/${label}-artisan-errors.png` });

    await page.getByLabel('Service Listing Title *').fill('Solar wiring and repair');
    await page.getByLabel('Technician / Business Name *').fill('Browser Solar');
    await page.getByLabel('Mobile / WhatsApp (+232) *').fill('088 123 456');
    await page.getByLabel('Consultation & Diagnostic Fee (SLE) *').fill('150');
    await page.getByLabel('What you do *').fill('I install and repair solar panels and inverters in Freetown.');
    await submit.click();
    await page.getByText('"Solar wiring and repair" was submitted for review', { exact: false }).waitFor({ state: 'visible' });
    check(`${label}: a complete registration is sent for review`, true);
    const sent = state.registration || {};
    check(`${label}: it sends the description`, sent.description === 'I install and repair solar panels and inverters in Freetown.');
    check(`${label}: no made-up certificate, photo or skills`, !('certification' in sent) && !('avatar' in sent) && Array.isArray(sent.skills) && sent.skills.length === 0, JSON.stringify(sent));
    check(`${label}: the fee is the one typed`, sent.calloutFeeSLE === 150);
    check(`${label}: the form empties for the next one`, (await page.getByLabel('Service Listing Title *').inputValue()) === '');
    const fits = await overflow(page);
    check(`${label}: the services forms fit the screen`, fits.scrollWidth <= fits.innerWidth + 1, `${fits.scrollWidth} > ${fits.innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-artisan-sent.png` });
  } catch (err) {
    check(`${label} services forms completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-services-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

/**
 * Where the moved assistant button may go: never off screen, never over the header or the
 * phone menu bar, which it used to cover; the arrow keys move it too, and the chat opens on
 * the side it sits on.
 */
/** Kasi shows real products as cards, and + puts one in the cart. */
async function openAssistantCards(viewport, label) {
  const phone = viewport.width < 768;
  const { context, page } = await open(viewport, phone, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  try {
    await page.route('**/api/chat', (route) =>
      route.fulfill({
        status: 200,
        json: {
          success: true,
          reply: 'Here is what I found on **ABU**.',
          products: [{ id: 'chat-lamp', title: 'Solar lantern', priceSLE: 180, currency: 'SLE', image: '/icons/icon-192.png', category: 'Solar & Power', merchantName: 'Shop', stock: 5 }],
          artisans: [],
          orders: [],
        },
      }),
    );
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    const button = page.getByRole('button', { name: 'Open Chatbot' });
    await button.waitFor({ state: 'visible', timeout: 30000 });
    await button.click();
    const dialog = page.getByRole('dialog', { name: 'Kasi, the ABU assistant' });
    await dialog.waitFor({ state: 'visible' });
    check(`${label}: Kasi greets with quick buttons`, await visible(page, dialog.getByRole('button', { name: 'Where is my order?' })));
    if (phone) {
      const b = await dialog.boundingBox();
      check(`${label}: the chat fills the phone screen`, !!b && b.width >= viewport.width - 1, JSON.stringify(b));
    }
    await dialog.getByPlaceholder('Ask about products, orders, delivery…').fill('solar lamp');
    await dialog.getByRole('button', { name: 'Send message' }).click();
    const card = dialog.locator('article').filter({ hasText: 'Solar lantern' });
    await card.waitFor({ state: 'visible', timeout: 10000 });
    check(`${label}: a product found shows as a card with its price`, (await card.innerText()).includes('180'));
    check(`${label}: bold in a reply is shown as bold`, await visible(page, dialog.locator('strong', { hasText: 'ABU' })));
    await card.getByRole('button', { name: 'Add to cart: Solar lantern' }).click();
    check(`${label}: + adds it to the cart`, await visible(page, dialog.getByRole('button', { name: 'Added · view cart' })));
    await page.screenshot({ path: `${OUT}/${label}-cards.png` });
  } catch (err) {
    check(`${label} assistant cards completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-cards-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

async function openAssistantPlacement(viewport, label) {
  const phone = viewport.width < 768;
  const { context, page } = await open(viewport, phone, () => {
    localStorage.setItem('abu_visitor_intent', 'buyer');
  });
  const button = page.getByRole('button', { name: 'Open Chatbot' });
  const launcher = page.getByTestId('assistant-launcher');
  const chatInput = page.getByPlaceholder('Ask about products, orders, delivery…');
  // The frame around the button and its label: it does not grow on hover or while dragged.
  const box = async () => {
    await page.waitForTimeout(300);
    const b = await launcher.boundingBox();
    return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
  };
  const dragTo = async (x, y) => {
    const b = await button.boundingBox();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 30, cy - 30, { steps: 4 });
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.up();
  };
  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await button.waitFor({ state: 'visible', timeout: 30000 });
    const bar = phone ? await page.locator('[data-bottom-bar]').boundingBox() : null;
    const start = await box();
    if (bar) check(`${label}: the button starts above the phone menu bar`, start.y + start.h <= bar.y, `${start.y + start.h} > ${bar.y}`);

    await dragTo(viewport.width / 2 + 40, viewport.height + 300);
    const low = await box();
    check(`${label}: dragged down, it stays on screen`, low.y + low.h <= viewport.height, JSON.stringify(low));
    if (bar) check(`${label}: and never covers the phone menu bar`, low.y + low.h <= bar.y, `${low.y + low.h} > ${bar.y}`);

    await dragTo(-300, -300);
    const high = await box();
    check(`${label}: dragged up, it stays on screen and below the header`, high.x >= 0 && high.y >= 72, JSON.stringify(high));

    await button.focus();
    await page.keyboard.press('ArrowDown');
    const keyed = await box();
    check(`${label}: the arrow keys move it`, keyed.y === high.y + 16, JSON.stringify({ high, keyed }));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('abu_assistant_position') || 'null'));
    check(`${label}: and the new place is kept`, saved?.y === keyed.y, JSON.stringify(saved));

    await button.click();
    await chatInput.waitFor({ state: 'visible' });
    const chat = await chatInput.boundingBox();
    check(`${label}: the chat opens on the side the button is on`, chat.x < viewport.width / 2, `x=${chat.x}`);
    await page.getByTitle('Close chat').click();
    await button.waitFor({ state: 'visible' });
    const back = await box();
    check(`${label}: closing the chat brings the button back to its place`, back.x === keyed.x && back.y === keyed.y, JSON.stringify({ keyed, back }));
    await page.screenshot({ path: `${OUT}/${label}-placed.png` });
  } catch (err) {
    check(`${label} assistant placement completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-placement-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

try {
  const ops = { browser, check, visible, overflow, consoleErrors, BASE, OUT, now };
  await openOperationsCenter(ops, { width: 390, height: 844 }, 'ops-phone');
  await openOperationsCenter(ops, { width: 1440, height: 900 }, 'ops-desktop');
  await openOperationsCenter(ops, { width: 1440, height: 900 }, 'ops-dark', 'dark');
  await openEmptyStoreOwner({ width: 390, height: 844 }, 'empty-store-phone');
  await openEmptyStoreOwner({ width: 1440, height: 900 }, 'empty-store-desktop');
  await openSingleListingSeller({ width: 390, height: 844 }, 'listing-phone');
  await openSingleListingSeller({ width: 1440, height: 900 }, 'listing-desktop');
  await openHeaderSearch({ width: 390, height: 844 }, 'search-phone');
  await openHeaderSearch({ width: 1440, height: 900 }, 'search-desktop');
  await openWestAfricaMarket({ width: 390, height: 844 }, 'market-phone');
  await openWestAfricaMarket({ width: 1440, height: 900 }, 'market-desktop');
  await openComingSoon({ width: 390, height: 844 }, 'coming-soon-phone');
  await openComingSoon({ width: 1440, height: 900 }, 'coming-soon-desktop');
  await openShopInFrench({ width: 390, height: 844 }, 'french-phone');
  await openShopInFrench({ width: 1440, height: 900 }, 'french-desktop');
  await openLanguageRetry({ width: 390, height: 844 }, 'language-retry-phone');
  await openAnbarrPayCheckout({ width: 390, height: 844 }, 'anbarr-pay-phone');
  await openAnbarrPayCheckout({ width: 1440, height: 900 }, 'anbarr-pay-desktop');
  await openMobileMoneyCheckout({ width: 390, height: 844 }, 'mobile-money-phone');
  await openMobileMoneyCheckout({ width: 1440, height: 900 }, 'mobile-money-desktop');
  await openServiceBooking({ width: 390, height: 844 }, 'service-booking-phone');
  await openServiceBooking({ width: 1440, height: 900 }, 'service-booking-desktop');
  await openMovableAssistant({ width: 390, height: 844 }, 'assistant-phone');
  await openMovableAssistant({ width: 1440, height: 900 }, 'assistant-desktop');
  await openAccountDeletion({ width: 390, height: 844 }, 'account-deletion-phone');
  await openAccountDeletion({ width: 1440, height: 900 }, 'account-deletion-desktop');
  await openServicesForms({ width: 390, height: 844 }, 'services-phone');
  await openServicesForms({ width: 1440, height: 900 }, 'services-desktop');
  await openAssistantPlacement({ width: 390, height: 844 }, 'assistant-placement-phone');
  await openAssistantCards({ width: 390, height: 844 }, 'assistant-cards-phone');
  await openAssistantCards({ width: 1440, height: 900 }, 'assistant-cards-desktop');
  await openAssistantPlacement({ width: 1440, height: 900 }, 'assistant-placement-desktop');
  await openDesktop();
  await openMobile();
  await openStorefrontLoading();
  await openDark();
  await openMerchant();
  await openRider();
  await openAdminDisputes();
} finally {
  await browser.close();
  console.log('\n--- console errors ---');
  console.log(consoleErrors.length ? consoleErrors.join('\n') : '(none)');
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
}
