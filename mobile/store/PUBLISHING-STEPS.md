# Getting ABU Marketplace into the stores

Do these in order. Steps 1 and 2 take the longest, so start them first. Until the app is in the
stores, Android phones get it from the shop's "Get the ABU app" button.

## 1. Register the company

Google Play asks new personal accounts to test with at least 12 people for 14 days before the app
can go live, and both stores show the developer's name on the listing. A company account skips
that test and shows "ABU Marketplace" instead of a person's name. Register the business in Freetown
with the Corporate Affairs Commission or the Office of the Administrator and Registrar General.

Keep the exact company name and address. They must be written the same way everywhere below.

## 2. Get a D-U-N-S number (free)

Go to https://www.dnb.com, search for "Get a D-U-N-S Number", and apply with the company name and
address. It can take up to 30 days. Do not pay a middleman.

## 3. Finish these on the shop

- [x] A privacy policy at its own web address: https://www.abumarketplace.shop/privacy
- [x] A way to delete an account, inside the app and on a web page. In the shop and the app:
      Account, then Delete account. On the web: https://www.abumarketplace.shop/delete-account
- [ ] A support email on the shop and the listing.

## 4. Open a Google Play account ($25, once)

1. Go to https://play.google.com/console/signup and sign in with the company's Google account.
2. Choose **An organization**.
3. Enter the D-U-N-S number, company name and address.
4. Pay the $25 and send the papers Google asks for.

The same account also verifies ABU as an Android developer. Google has said that Android phones
will only install apps from verified developers, even when they are downloaded from a website, in
more and more countries from 2026. Check the current rules for Sierra Leone, and keep the shop's
download working by verifying before they apply there.

## 5. Put the app in Play Console

1. **Create app**: name ABU Marketplace, App, Free.
2. **Test and release > Testing > Internal testing > Create new release**. Upload
   `ABU-Marketplace-1.0-google-play.aab` (in `../release/`, or build it again: see `../README.md`).
3. Add your own email as a tester and install the app from the link Google gives you.
4. **App integrity > App signing**: copy the SHA-256 fingerprint and give it to Claude to add to
   the shop. Shop links open the Play version only after this.
5. **Grow users > Store presence > Main store listing**: paste from `LISTING.md`.
6. **App content**: fill in every form.
   - Privacy policy: https://www.abumarketplace.shop/privacy
   - App access: give Google a test account to sign in with. Make one just for them.
   - Ads: no.
   - Data safety: match the privacy policy (name, email, phone, delivery address, approximate
     location when the shopper taps "Use my location", orders).
   - Account deletion: https://www.abumarketplace.shop/delete-account. Say that accounts are
     deleted at once, and that past orders stay with the stores without the buyer's name, email,
     phone or address.
7. **Production > Create new release**, choose Sierra Leone as the country, send for review.
8. On the shop, point `ANDROID_APP.href` in `src/lib/installApp.ts` at the Play page, so "Get the
   ABU app" opens Google Play instead of downloading the file.

## 6. iPhone, after Android

1. Join at https://developer.apple.com/programs/enroll as an organization ($99 a year, uses the
   same D-U-N-S number).
2. Use a Mac, or a cloud Mac service such as Codemagic, with the steps in `../README.md`.
3. Test on a real iPhone, then send it for review in App Store Connect.

Google Play's own menus move around. If a name here does not match, use the search box at the top
of Play Console.
