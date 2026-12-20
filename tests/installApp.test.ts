import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ANDROID_APP, detectPlatform } from '../src/lib/installApp.ts';

/**
 * "Get the ABU app" must lead to a real install, never to a saved link. These check that
 * each browser gets its own steps, and that the manifest has what Chrome needs to install
 * ABU as a proper app with the full install screen (icons and screenshots).
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  androidWebView: 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36',
  facebook: 'Mozilla/5.0 (Linux; Android 14; TECNO KJ5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.0;]',
  instagramIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windowsEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
};

test('each browser gets the install steps that work in it', () => {
  assert.equal(detectPlatform(UA.androidChrome), 'android');
  assert.equal(detectPlatform(UA.samsung), 'android');
  assert.equal(detectPlatform(UA.iphoneSafari), 'ios');
  assert.equal(detectPlatform(UA.iphoneChrome), 'ios');
  assert.equal(detectPlatform(UA.ipadDesktopMode, 5, 'MacIntel'), 'ios');
  assert.equal(detectPlatform(UA.macSafari, 0, 'MacIntel'), 'mac-safari');
  assert.equal(detectPlatform(UA.macChrome, 0, 'MacIntel'), 'desktop');
  assert.equal(detectPlatform(UA.windowsEdge), 'desktop');
  assert.equal(detectPlatform(UA.windowsFirefox), 'unsupported');
});

test('in-app browsers, which cannot install, are told to open Chrome or Safari', () => {
  assert.equal(detectPlatform(UA.facebook), 'in-app');
  assert.equal(detectPlatform(UA.instagramIphone), 'in-app');
  assert.equal(detectPlatform(UA.androidWebView), 'in-app');
});

test('the install steps never suggest a shortcut, which only saves a link', () => {
  const sheet = fs.readFileSync(path.join(root, 'src/components/InstallAppSheet.tsx'), 'utf8');
  const steps = sheet.slice(sheet.indexOf('function stepsFor'), sheet.indexOf('default:', sheet.indexOf('function stepsFor')));
  assert.doesNotMatch(steps, /shortcut/i);
});

test('Android phones download the ABU Marketplace app itself', () => {
  const sheet = fs.readFileSync(path.join(root, 'src/components/InstallAppSheet.tsx'), 'utf8');
  assert.match(sheet, /href=\{ANDROID_APP\.href\}/);
  assert.equal(ANDROID_APP.href, '/download/abu-marketplace.apk');

  // The file is a real Android app (a zip that starts with "PK"), and the size the window
  // shows is right to the nearest megabyte.
  const apk = path.join(root, 'public', ANDROID_APP.href);
  const bytes = fs.readFileSync(apk);
  assert.equal(bytes.subarray(0, 2).toString('latin1'), 'PK');
  assert.equal(Math.max(1, Math.round(bytes.length / 1_000_000)), ANDROID_APP.sizeMb);

  // The version shown is the one the app was built as.
  const gradle = fs.readFileSync(path.join(root, 'mobile/android/app/build.gradle'), 'utf8');
  assert.match(gradle, new RegExp(`versionName "${ANDROID_APP.version.replace('.', '\\.')}"`));
});

test('the manifest installs ABU as a full-screen app with the full install screen', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.prefer_related_applications, false);
  const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable'));

  // Chrome shows the larger, app-store-like install screen when there are screenshots: a
  // phone one (narrow) for Android and a wide one for computers.
  const shots = manifest.screenshots as Array<{ src: string; sizes: string; form_factor: string; label: string }>;
  assert.ok(shots.some((s) => s.form_factor === 'narrow'));
  assert.ok(shots.some((s) => s.form_factor === 'wide'));
  for (const shot of shots) {
    const [w, h] = shot.sizes.split('x').map(Number);
    assert.ok(Math.min(w, h) >= 320 && Math.max(w, h) <= 3840, `${shot.src} size`);
    assert.ok(Math.max(w, h) / Math.min(w, h) <= 2.3, `${shot.src} proportions`);
    assert.ok(shot.label, `${shot.src} needs a label`);
    assert.ok(fs.existsSync(path.join(root, 'public', shot.src)), `${shot.src} is missing`);
  }
});
