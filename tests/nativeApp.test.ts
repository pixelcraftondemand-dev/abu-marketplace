import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_ONLY_STYLES, FALLBACK_BARS, barSpace, isNativeAppAgent } from '../src/lib/nativeApp.ts';

/**
 * The phone app (mobile/) is the shop in a native window. These check that the app, the shop
 * and the shop's /.well-known file agree on the address, the app's name and its signing key,
 * so shop links open in the app and the shop knows when it is inside it.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const config = JSON.parse(read('mobile/capacitor.config.json'));
const PACKAGE = 'shop.abumarketplace.app';

test('the shop knows when it is inside the phone app', () => {
  const chrome = 'Mozilla/5.0 (Linux; Android 14; SM-A146B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';
  assert.equal(isNativeAppAgent(`${chrome} ${config.appendUserAgent}`), true);
  assert.equal(isNativeAppAgent(chrome), false);
  assert.equal(isNativeAppAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'), false);
});

test('the app opens the live shop, with its own page for when the internet is down', () => {
  assert.equal(config.appId, PACKAGE);
  assert.equal(config.server.url, 'https://www.abumarketplace.shop');
  assert.ok(fs.existsSync(path.join(root, 'mobile/www', config.server.errorPath)));
  const activity = read(`mobile/android/app/src/main/java/${PACKAGE.replaceAll('.', '/')}/MainActivity.java`);
  assert.match(activity, new RegExp(`SITE = "${config.server.url.replaceAll('.', '\\.')}"`));
  assert.match(activity, /window\.abuBack/);
  assert.match(read('src/lib/nativeApp.ts'), /window\.abuBack = /);
});

test('shop links open in the app, vouched for by the shop', () => {
  const manifest = read('mobile/android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /android:autoVerify="true"/);
  assert.match(manifest, /<data android:host="www\.abumarketplace\.shop" \/>/);
  const gradle = read('mobile/android/app/build.gradle');
  assert.match(gradle, new RegExp(`applicationId "${PACKAGE.replaceAll('.', '\\.')}"`));

  const links = JSON.parse(read('public/.well-known/assetlinks.json'));
  const target = links[0].target;
  assert.equal(target.namespace, 'android_app');
  assert.equal(target.package_name, PACKAGE);
  assert.ok(target.sha256_cert_fingerprints.length >= 1);
  for (const print of target.sha256_cert_fingerprints) assert.match(print, /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/);
});

test('the app asks only for approximate location, and only for the shop', () => {
  const manifest = read('mobile/android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /ACCESS_COARSE_LOCATION/);
  assert.doesNotMatch(manifest, /ACCESS_FINE_LOCATION|ACCESS_BACKGROUND_LOCATION/);
  assert.match(read('mobile/ios/App/App/Info.plist'), /NSLocationWhenInUseUsageDescription/);
});

test('signing keys never go into the project', () => {
  const ignore = read('mobile/.gitignore');
  for (const pattern of ['*.jks', '*.keystore', 'signing.properties', 'release/']) assert.ok(ignore.includes(pattern), pattern);
});

test('Google sign-in, which Google blocks inside apps, is hidden only in the app', () => {
  assert.match(APP_ONLY_STYLES, /^html\[data-native-app\] \.cl-socialButtonsRoot/);
  assert.match(APP_ONLY_STYLES, /display: none/);
});

test('inside the app the shop leaves room for the phone clock bar and Back/Home buttons', () => {
  // The phone reports its bars: use them.
  assert.deepEqual(barSpace({ top: 32, bottom: 24 }, 800, 800), { top: 32, bottom: 24 });
  // The app window already stops at the bars (page shorter than the screen): no extra room.
  assert.deepEqual(barSpace({ top: 0, bottom: 0 }, 800, 712), { top: 0, bottom: 0 });
  // Drawn under the bars with nothing reported: the usual Android sizes.
  assert.deepEqual(barSpace({ top: 0, bottom: 0 }, 800, 800), { ...FALLBACK_BARS });
  assert.match(APP_ONLY_STYLES, /header\.sticky \{ padding-top: var\(--app-top/);
  assert.match(APP_ONLY_STYLES, /\[data-bottom-bar\] \{ padding-bottom: calc\(0\.375rem \+ var\(--app-bottom/);
  assert.match(APP_ONLY_STYLES, /\.fixed\.inset-0 \{ top: var\(--app-top, 0px\); bottom: var\(--app-bottom/);
});
