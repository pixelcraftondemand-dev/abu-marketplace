# Seller order alerts

When a seller has an order to pack, their phone buzzes. A Pay on Delivery order alerts them as it
is placed. An Anbarr Pay order alerts them once Anbarr Pay says the money is held. The inbox
message and the email still go out as before.

1. **App notification:** every phone where the seller has the ABU app and allowed notifications.
   It rings on its own "New orders" channel, shows the same words as the inbox message, and
   opens the inbox when tapped.
2. **WhatsApp or SMS:** only if none of the seller's phones got the app notification, and only
   once `SELLER_ORDER_TEXTS` is set up. It goes to the phone on the seller's store form.

Each seller is alerted once per order (`seller_order_alerts`), however many times the payment
notice arrives. If the database cannot record the alert, nothing is sent rather than risk a
second buzz; the inbox message and email still go out.

Code: `server/sellerAlerts.ts` (who gets what), `server/push.ts` (Firebase), `server/sellerTexts.ts`
(WhatsApp and SMS), `server/pushRoutes.ts` (the app hands over its phone), `src/lib/phoneAlerts.ts`
(the app asks a seller to allow notifications). Tables: `supabase/migrations/20261228120000_seller_order_alerts.sql`,
which the Vercel build applies.

Until the steps below are done, nothing changes: the shop never asks anyone to allow
notifications, and no texts are sent.

## Turning on app notifications (Android)

1. In the [Firebase console](https://console.firebase.google.com), make a project for ABU (or
   use an existing one) and add an Android app with the package name `shop.abumarketplace.app`.
2. Download its `google-services.json` and put it in `mobile/android/app/`. The Android build
   already picks it up when it is there.
3. In Firebase, open Project settings > Service accounts > Generate new private key. Put the
   whole JSON file in Vercel as `FIREBASE_SERVICE_ACCOUNT` (Production), then redeploy. Keep the
   file itself out of git, email and chat: it lets anyone send notifications as ABU.
4. Build a new app version, as in `mobile/README.md`:
   ```powershell
   cd mobile
   npm ci
   npx cap sync android
   cd android
   .\gradlew.bat assembleRelease
   ```
   Raise `versionCode` to 2 and `versionName` to "1.1" in `android/app/build.gradle` first.
   Copy the APK to `public/download/abu-marketplace.apk` and update `ANDROID_APP` in
   `src/lib/installApp.ts`.
5. Sellers install the new app over the old one (same signing key, so it updates in place). The
   next time a seller opens it signed in, it asks once to allow notifications.

Test it: sign in on the new app with a seller account, allow notifications, then place a Pay on
Delivery order for that seller's product from another account. The phone should ring within a
few seconds.

Buyers are not asked yet. The older app, and the website in a browser, keep working as before.

The iPhone app has never been built (see `mobile/README.md`). It would also need an Apple push
key uploaded to Firebase and the Push Notifications capability turned on in Xcode.

## Turning on WhatsApp or SMS

Set `SELLER_ORDER_TEXTS` to `whatsapp` or `sms` in Vercel, with that channel's keys (all listed in
`.env.example`). Leave it unset, or `off`, to send no texts.

**WhatsApp (suggested):** Meta's WhatsApp Cloud API. Most sellers already use WhatsApp, and Meta
charges per utility message by the seller's country, at its "Rest of Africa" rate, a fraction of
a US cent each.

1. In Meta Business Suite, verify the business and add a WhatsApp Business account with a phone
   number that is not already on the WhatsApp app.
2. Create a message template in the Utility category, named `abu_new_order`, language English,
   with three blanks in the body, for example:
   `New ABU order {{1}}: {{2}} ({{3}}). Open the ABU app to pack it.`
   Wait for Meta to approve it.
3. Make a system user with a permanent token that can send messages for that number. Set
   `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `SELLER_ORDER_TEXTS="whatsapp"`.

**SMS:** Twilio, sent from a name such as "ABU" (Sierra Leone networks do not accept Twilio
numbers, so sellers cannot reply). Twilio notes that Africell may filter generic sender names,
so use the shop's own name. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM` and
`SELLER_ORDER_TEXTS="sms"`.

Sellers should know that ABU will message the phone number on their store form about new orders.
