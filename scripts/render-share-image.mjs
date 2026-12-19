// Draws public/icons/share.png (1200 × 630), the link-preview image, from scripts/share-image.html.
// Run:  node scripts/render-share-image.mjs   (uses the installed Chrome, or CHROME_PATH)
import { chromium } from 'playwright-core';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const source = pathToFileURL(path.join(root, 'scripts', 'share-image.html')).href;
const target = path.join(root, 'public', 'icons', 'share.png');

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  // Lets the page read the icon's pixels, which Chrome otherwise blocks for local files.
  args: ['--allow-file-access-from-files'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(source);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0));
  // The icon brings its own navy square: paint the page in exactly that navy so the square disappears.
  const navy = await page.evaluate(() => {
    const img = document.querySelector('.mark');
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const [r, g, b] = ctx.getImageData(4, 4, 1, 1).data;
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    document.body.style.setProperty('--navy', hex);
    return hex;
  });
  await page.screenshot({ path: target, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  console.log(`share.png drawn on ${navy}`);
} finally {
  await browser.close();
}
