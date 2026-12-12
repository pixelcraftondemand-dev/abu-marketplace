/** The admin's operations center: everything in it is drawn from the server's reply. */
export async function openOperationsCenter({ browser, check, visible, overflow, consoleErrors, BASE, OUT, now }, viewport, label, colorScheme = 'light') {
  const state = { resolved: [], letIn: [], shutOut: [], checks: 0 };
  const overview = () => ({
    lastCheckAt: new Date(now - 4 * 60 * 1000).toISOString(),
    schedule: 'Every request is watched as it happens. Payments are checked every 15 minutes while the app is in use, and once a day.',
    totals: { openAlerts: state.resolved.length ? 1 : 2, urgent: 1, blockedNow: state.letIn.length ? 0 : 1, refused24h: 37 },
    units: [
      { id: 'perimeter', name: 'Unit One', watches: 'What unit one looks for', openAlerts: 1, seen24h: 31 },
      { id: 'sessions', name: 'Unit Two', watches: 'What unit two looks for', openAlerts: 0, seen24h: 6 },
      { id: 'fraud', name: 'Unit Three', watches: 'What unit three looks for', openAlerts: state.resolved.length ? 0 : 1, seen24h: 2 },
      { id: 'money', name: 'Unit Four', watches: 'What unit four looks for', openAlerts: 0, seen24h: 0 },
    ],
    activity: [
      { label: 'Activity one', count: 31 },
      { label: 'Activity two', count: 6 },
    ],
    alerts: [
      {
        id: 'ops-1', unitName: 'Unit One', severity: 'high', title: 'Alert from the server', detail: '8 in the last 10 minutes from 203.0.113.7.',
        advice: 'Advice from the server.', subject: '203.0.113.7', status: 'open', hits: 3,
        first_at: new Date(now - 20 * 60 * 1000).toISOString(), last_at: new Date(now - 5 * 60 * 1000).toISOString(),
        closed_at: null, closed_by: null, note: null,
      },
      ...(state.resolved.length
        ? []
        : [{
            id: 'ops-2', unitName: 'Unit Three', severity: 'medium', title: 'Second alert', detail: '15 in the last 1 hour(s) from 198.51.100.4.',
            advice: 'More advice.', subject: '198.51.100.4', status: 'open', hits: 1,
            first_at: new Date(now - 50 * 60 * 1000).toISOString(), last_at: new Date(now - 50 * 60 * 1000).toISOString(),
            closed_at: null, closed_by: null, note: null,
          }]),
    ],
    blocks: state.letIn.length
      ? []
      : [{ ip: '203.0.113.7', reason: 'Alert from the server', until: new Date(now + 55 * 60 * 1000).toISOString(), created_by: 'automatic', created_at: new Date(now - 5 * 60 * 1000).toISOString() }],
    actions: [{ admin: 'browser.admin@example.test', action: 'Ran a check now', target: null, detail: '', created_at: new Date(now - 60 * 60 * 1000).toISOString() }],
  });
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport,
    isMobile: viewport.width < 768,
    hasTouch: viewport.width < 768,
    colorScheme,
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    window.__ABU_BROWSER_USER__ = {
      id: 'user_browser_admin',
      fullName: 'Browser Admin',
      primaryEmailAddress: { emailAddress: 'browser.admin@example.test' },
      imageUrl: '/abu-logo.svg',
      createdAt: new Date(),
    };
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const body = () => {
      try {
        return JSON.parse(route.request().postData() || '{}');
      } catch {
        return {};
      }
    };
    if (url.pathname === '/api/custom-auth/me') {
      return route.fulfill({
        json: {
          success: true,
          user: { id: 'user_browser_admin', name: 'Browser Admin', email: 'browser.admin@example.test', role: 'admin', image: '/abu-logo.svg', createdAt: new Date(now).toISOString() },
          isAdmin: true,
        },
      });
    }
    if (url.pathname === '/api/admin/ops') return route.fulfill({ json: { success: true, data: overview() } });
    if (url.pathname === '/api/admin/ops/check') {
      state.checks += 1;
      return route.fulfill({ json: { success: true, data: overview() } });
    }
    const close = url.pathname.match(/^\/api\/admin\/ops\/alerts\/([^/]+)\/close$/);
    if (close && method === 'POST') {
      state.resolved.push({ id: close[1], ...body() });
      return route.fulfill({ json: { success: true } });
    }
    if (url.pathname === '/api/admin/ops/blocks' && method === 'POST') {
      state.shutOut.push(body());
      return route.fulfill({ json: { success: true } });
    }
    const unblock = url.pathname.match(/^\/api\/admin\/ops\/blocks\/(.+)$/);
    if (unblock && method === 'DELETE') {
      state.letIn.push(decodeURIComponent(unblock[1]));
      return route.fulfill({ json: { success: true, data: { removed: true } } });
    }
    return route.fulfill({ json: { success: true, count: 0, data: [] } });
  });
  page.on('pageerror', (err) => consoleErrors.push(`${label} pageerror: ${err.message}`));
  try {
    await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('dialog', { name: 'ABU admin content management system' }).waitFor({ state: 'visible' });
    await page.getByRole('button', { name: 'Operations', exact: true }).click();
    await page.getByText('On watch around the clock').waitFor({ state: 'visible' });
    check(`${label}: the operations center opens from the admin dashboard`, true);
    check(`${label}: it shows the units the server describes`, await visible(page, page.getByText('Unit Four', { exact: true })));
    check(`${label}: it shows the open alert with its advice`, await visible(page, page.getByText('Advice from the server.')));
    const { scrollWidth, innerWidth } = await overflow(page);
    check(`${label}: nothing runs off the side`, scrollWidth <= innerWidth + 1, `${scrollWidth} > ${innerWidth}`);
    await page.screenshot({ path: `${OUT}/${label}-operations.png` });

    await page.getByRole('button', { name: 'Check now' }).click();
    await page.getByText('Check finished').first().waitFor({ state: 'visible' });
    check(`${label}: "Check now" runs a check`, state.checks === 1);

    await page.getByRole('button', { name: 'Resolve', exact: true }).nth(1).click();
    await page.getByLabel('What was done').fill('Shared office network');
    await page.getByRole('button', { name: 'Mark resolved' }).click();
    await page.getByText('Alert resolved').first().waitFor({ state: 'visible' });
    check(`${label}: resolving sends the note`, state.resolved[0]?.id === 'ops-2' && state.resolved[0]?.note === 'Shared office network');

    await page.getByRole('button', { name: 'Let back in' }).click();
    await page.getByText('No address is shut out right now.').waitFor({ state: 'visible' });
    check(`${label}: letting an address back in reaches the server`, state.letIn[0] === '203.0.113.7');

    await page.getByLabel('Address to shut out').fill('192.0.2.50');
    await page.getByLabel('Reason').fill('Testing the form');
    await page.getByRole('button', { name: 'Shut out', exact: true }).click();
    await page.getByText('192.0.2.50 shut out').first().waitFor({ state: 'visible' });
    check(`${label}: shutting an address out sends it for a day`, state.shutOut[0]?.ip === '192.0.2.50' && state.shutOut[0]?.hours === 24);
  } catch (err) {
    check(`${label} flow completed without throwing`, false, err.message);
    await page.screenshot({ path: `${OUT}/${label}-failure.png`, fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}
