# ABU Marketplace phone app

Android and iPhone apps (`shop.abumarketplace.app`) around the live shop, built with Capacitor the
same way as the Anbarr Pay app. The screens come from https://www.abumarketplace.shop, so a shop
update reaches the app without a new version. A new app version is only needed when something in
this folder changes.

| What | How it works in the app |
| --- | --- |
| Getting it | Android: "Get the ABU app" on the shop downloads `public/download/abu-marketplace.apk` until the app is on Google Play (then point `ANDROID_APP.href` in `src/lib/installApp.ts` at the Play page). iPhone: the shop's Add to Home Screen steps until the App Store. |
| "Install app" buttons | Hidden inside the app (`src/lib/nativeApp.ts` spots "ABUMarketplaceApp/" in the browser name). |
| Sign in | Email code, as on the website. Google blocks its sign-in page inside apps like this one, so the app hides "Continue with Google". To bring it back, use a native Google sign-in plugin. |
| Use my location | Asks for approximate location only, and only for the shop, to find the shopper's country. |
| Sharing a product | The phone's own share sheet (WhatsApp, SMS and so on). |
| Back button (Android) | Closes the open window, drawer or basket, then goes back a page, then leaves the app running. See `closeTopmost` in `src/lib/nativeApp.ts`. |
| Photos for listings | The phone's photo picker or camera. |
| Shop links | `www.abumarketplace.shop` links, such as products shared on WhatsApp, open in the app. The shop vouches for the app in `public/.well-known/assetlinks.json` (Android) and, later, `apple-app-site-association` (iPhone, below). |
| WhatsApp, maps, other sites | Open in their own app or the browser. |
| Status bar and phone buttons (Android) | The shop sits between the phone's status bar (clock, battery) and its Back, Home and Recent apps buttons, never under them. The strip behind the clock is a deeper navy than the header, and a thin line marks where the shop ends above the buttons. See `keepPageClearOfSystemBars` in `MainActivity.java`. |
| Light and dark | The strip behind the phone's buttons follows the shop's look. |
| No internet | `www/offline.html`, with a Try again button. |

## Build for Android

Needs JDK 21, Node 24 and the Android SDK (`C:\Users\<you>\Android\Sdk`, named in
`android/local.properties`, which is not in git: copy it from the Anbarr Pay app or let Android
Studio make it).

```powershell
cd mobile
npm ci
npx cap sync android
cd android
.\gradlew.bat assembleRelease  # app\build\outputs\apk\release\app-release.apk (the download on the shop)
.\gradlew.bat bundleRelease    # app\build\outputs\bundle\release\app-release.aab (for Google Play)
```

After a new build, copy `app-release.apk` to `public/download/abu-marketplace.apk` and update
`ANDROID_APP` (version and size) in `src/lib/installApp.ts`; `tests/installApp.test.ts` checks
they match. Before each new upload to Google Play, raise `versionCode` by 1 and `versionName` in
`android/app/build.gradle`.

### The signing key

Made once, on 2026-12-19, in `C:\Users\<you>\ABU-signing`, outside the project. The script below
makes it if it is missing and writes its public fingerprint into
`public/.well-known/assetlinks.json`. Running it again keeps the key and only rewrites that file.

```powershell
powershell -ExecutionPolicy Bypass -File mobile\scripts\make-signing-key.ps1
```

**Back up that whole folder in two places.** Never put it in the project, an email or a chat.
Every update must be signed with the same key, or phones refuse it.

Google Play re-signs the app with a second key of its own. After the first upload, copy its
SHA-256 from Play Console > Test and release > App integrity > App signing, and add it to
`sha256_cert_fingerprints` in `assetlinks.json`. Without it, shop links do not open the version
people download from Google Play.

## Build for iPhone

Needs a Mac with Xcode (or a cloud Mac such as Codemagic) and an Apple Developer membership. This
project was prepared on Windows and **has never been built or run on an iPhone**.

1. `cd mobile`, `npm ci`, `npx cap sync ios`, `npx cap open ios`.
2. In Xcode: App > Signing & Capabilities > choose the company team.
3. Serve `public/.well-known/apple-app-site-association` (no file ending) as `application/json`,
   with the 10-character Team ID in place of `TEAMID`. Add the header in `vercel.json`.

```json
{
  "applinks": { "details": [{ "appIDs": ["TEAMID.shop.abumarketplace.app"], "components": [{ "/": "/*" }] }] }
}
```

4. Try on a real iPhone: browse, sign in, the basket, checkout, use my location, a shared product
   link, adding a listing photo.
5. Product > Archive > Distribute App.

Apple can turn down apps it sees as only a website (guideline 4.2). Order notifications would make
the iPhone app stronger before it is sent in.

Store listing text and the publishing steps are in `store/`.
