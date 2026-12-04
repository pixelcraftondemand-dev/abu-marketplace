import { chromium } from 'playwright-core';
import fs from 'node:fs';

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

/** Merchant APIs shared by the merchant page and the shopper tracker page. */
function merchantApiMock() {
  const state = {
    status: 'placed',
    riderName: '',
    riderPhone: '',
    dispatchedAt: null,
    patches: [],
  };
  const createdAt = new Date(now - 30 * 60 * 1000).toISOString();
  const sale = () => ({
    orderId: 'ord-browser-1',
    trackingNumber: 'ABU-BROWSER-0001',
    status: state.status,
    recipientName: 'Browser Buyer',
    itemsSummary: 'Browser Test Item',
    quantity: 1,
    totalSLE: 15000,
    createdAt,
  });
  const awaiting = () => (['placed', 'packed'].includes(state.status) ? [sale()] : []);
  const overview = () => ({
    store: merchantStore,
    products: [],
    sales: {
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
        return route.fulfill({ json: { success: true, count: 1, data: [merchantSubmission] } });
      }
      if (path === '/api/stores') {
        return route.fulfill({ json: { success: true, count: 1, data: [merchantDirectoryStore] } });
      }
      if (path === '/api/merchant/order-inbox') {
        return route.fulfill({ json: { success: true, count: 1, data: [sale()] } });
      }
      if (path === '/api/merchant/overview') {
        return route.fulfill({ json: { success: true, data: overview() } });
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
  const state = { status: 'packed', deliveredAt: null };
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

async function open(viewport, isMobile, initScript) {
  const context = await browser.newContext({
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

const overflow = async (page) =>
  page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));

async function chooseIntent(page, title) {
  await page.getByText('How do you want to use ABU?').waitFor({ state: 'visible' });
  await page.getByRole('button').filter({ hasText: title }).first().click();
  await page.getByText('How do you want to use ABU?').waitFor({ state: 'hidden' });
}

async function switchExperience(page, label) {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.waitForTimeout(350);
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
    await page.getByRole('button', { name: 'Stores', exact: true }).click();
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
    await page.getByRole('button', { name: 'Stores', exact: true }).click();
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
    const emptyStorefront = page.getByRole('heading', { name: /Amans is getting its shelves ready/i });
    await emptyStorefront.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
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
    check(
      'mobile buyer: Buying is active',
      (await page.getByRole('button', { name: 'Buying', exact: true }).getAttribute('aria-pressed')) === 'true',
    );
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
          const background = document.querySelector(bgSelector);
          if (!text || !background) return null;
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

    await page.getByRole('button', { name: 'Stores', exact: true }).click();
    await page.getByRole('button', { name: /Browse Store Products/i }).first().waitFor({ timeout: 20000 }).catch(() => {});
    check(
      'dark: approved store directory renders',
      (await page.getByRole('button', { name: /Browse Store Products/i }).count()) === 2,
    );
    await page.screenshot({ path: `${OUT}/stores-dark-desktop.png` });

    await page.goto(`${BASE}/stores/amans`, { waitUntil: 'domcontentloaded' });
    await page.locator('#storefront-empty-title').waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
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
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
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

    const inbox = page.getByRole('button', { name: /Application inbox/i }).first();
    await inbox.waitFor({ state: 'visible' });
    await page.waitForFunction(
      () =>
        document
          .querySelector('button[aria-label^="Application inbox"]')
          ?.getAttribute('aria-label')
          ?.includes('unread'),
      null,
      { timeout: 20000 },
    );
    check('merchant: unread order notification is visible', true);

    await inbox.click();
    await page.getByRole('heading', { name: 'Inbox' }).waitFor({ state: 'visible' });
    await page.getByText('New order received', { exact: false }).waitFor({ state: 'visible' });
    const inboxText = await page.getByRole('dialog').innerText();
    check('merchant: inbox names the ordered item', inboxText.includes('Browser Test Item'));
    await page.screenshot({ path: `${OUT}/merchant-inbox.png` });

    await page.getByRole('button', { name: /Process order/i }).click();
    await page.getByText('ABU Merchant & Trade Hub').waitFor({ state: 'visible' });
    await page.getByRole('button', { name: /Mark packed/i }).waitFor({ state: 'visible' });
    check('merchant: process order opens the awaiting order', true);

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
    await trackPage.getByText('In Transit · On Schedule', { exact: false }).first().waitFor({ state: 'visible' });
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

try {
  await openDesktop();
  await openMobile();
  await openDark();
  await openMerchant();
  await openRider();
} finally {
  await browser.close();
  console.log('\n--- console errors ---');
  console.log(consoleErrors.length ? consoleErrors.join('\n') : '(none)');
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
  process.exitCode = failed.length ? 1 : 0;
}
