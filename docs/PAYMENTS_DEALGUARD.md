# Payments, DealGuard and seller payouts

Online orders on ABU are paid with an **Anbarr Pay** wallet. Checkout offers Anbarr Pay or Pay on Delivery, nothing else. Every order paid online is protected by **DealGuard**: the money is held until the buyer has their goods. Sellers are then paid into their ABU wallet and move the money out to their Anbarr Pay wallet, Orange Money or Afrimoney.

Anbarr Pay is the `anbarr-pay` app (github.com/pixelcraftondemand-dev/anbarr-pay, live at anbarrpay.com). ABU talks to it with its merchant secret key (`server/anbarrPay.ts`).

## How an order is paid

1. The buyer chooses Anbarr Pay at checkout. ABU saves the order as `awaiting_payment` and creates an Anbarr Pay checkout session for the total with `escrow: true` (`POST /api/v1/checkout/sessions`).
2. The buyer types the phone number of their Anbarr Pay account. The payment shows up in their Anbarr Pay app, where they approve it with their PIN. Anbarr Pay's own checkout page (`<base URL>/?mode=gateway&session=…`) is the other way in; it sends them back to `/order/<id>` on ABU. ABU never sees their sign-in or PIN.
3. Anbarr Pay takes the money, holds all of it for DealGuard, and sends ABU a signed `payment.succeeded` webhook to `POST /api/payments/anbarr/webhook`. ABU checks the signature over the raw bytes (`X-Anbarr-Signature: t=…,v1=…`), ignores repeats, refuses a different amount or order, and marks the order paid. The order only counts as placed once it is paid.

### Paying inside ABU's checkout

With an embed origin (`ANBARR_PAY_EMBED_ORIGIN`, which defaults to ABU's own site and can be set to `off`), ABU creates each wallet checkout with `embedOrigin` and Anbarr Pay answers with an `embedUrl` (`<base URL>/embed/checkout/<id>`). ABU shows that page in a frame in its own checkout, so the buyer never leaves ABU and needs no app:

1. In the frame the buyer types the phone number or email of their Anbarr Pay account.
2. Anbarr Pay sends a one-time code to that account's email (and by text where Anbarr Pay has an SMS provider). The buyer types it in the frame.
3. The buyer approves with their Anbarr Pay PIN, or a passkey, still in the frame. Anbarr Pay settles it into DealGuard exactly as an app approval does, sends the same signed webhook, and tells ABU's page through `postMessage` that it is paid.

The frame is served by Anbarr Pay and every keystroke goes to Anbarr Pay. ABU's page cannot read the number, the code or the PIN, and ABU's server never receives them. Anbarr Pay only lets the frame open on the origin named on the checkout, and only if that origin is listed exactly on ABU's API key. ABU only shows an `embedUrl` that is Anbarr Pay's own address for that checkout, and only accepts messages from Anbarr Pay's origin. If Anbarr Pay refuses `embedOrigin`, ABU creates the checkout the old way and the buyer approves in the app or on Anbarr Pay's page. "Send to my Anbarr Pay app" stays on the screen for buyers who prefer the app. See `docs/EMBEDDED_CHECKOUT.md` in the Anbarr Pay repo for the limits and lockouts.

Only one attempt per order can be payable. Before ABU starts another attempt, switches the order to cash or cancels it, it closes the open checkout at Anbarr Pay. If Anbarr Pay answers that the buyer has already paid, ABU keeps the payment and refuses the change (`closeOpenPayment` in `server/payments.ts`).

Direct Orange Money and Afrimoney checkout is switched off (`CHECKOUT_METHODS` in `server/anbarrPay.ts`). `ANBARR_PAY_METHODS` can switch Anbarr Pay off but cannot turn those back on. The code still knows them so older orders paid that way keep working.

## DealGuard

| Step | What happens to the money |
|---|---|
| Paid | Anbarr Pay holds the whole amount on ABU's merchant account. Nobody can spend it yet. The buyer gets a delivery key. |
| Buyer cancels before the seller starts | Allowed. ABU refunds the buyer in full from the hold. Stock goes back on sale. |
| Buyer tries to cancel after the seller packed or dispatched | Refused. The buyer is told to report a problem on arrival instead. The money stays held. |
| Delivered | The rider enters the buyer's delivery key, or the buyer confirms receipt. ABU calls `/release`, the money becomes ABU's, and each seller on the order is credited in their ABU wallet. |
| Dispute | The money stays held until support decides: refund all or part to the buyer, or release to the seller. |

The hold itself lives in Anbarr Pay's ledger (escrow checkout sessions in its `server.ts`), so a restart or a bug in ABU cannot lose or double-spend it. ABU's side of the rules is in `server/dealGuard.ts`.

Refunds go through `POST /api/v1/refunds` and land back in the buyer's Anbarr Pay wallet at once.

## Automatic release

A sweep runs every 5 minutes: Supabase calls `GET /api/cron/orders` with `Authorization: Bearer $CRON_SECRET` (see `docs/BACKGROUND_JOBS.md`). Vercel's daily cron in `vercel.json` still calls `GET /api/cron/dealguard` as a backup, and visits to the shop run it every 15 minutes if both stop.

- If the buyer confirmed delivery or the rider entered the key but the release failed (for example Anbarr Pay was briefly down), it retries the release.
- If a delivery was marked done without the buyer's key and **3 days** pass with no open dispute, it releases the money (`auto_release` in `escrow_audit_log`).
- An open dispute keeps the money held until support decides.

The rule is `autoReleaseDecision` in `server/dealGuard.ts`. A rider cannot close a DealGuard order with only the assigned phone number: the rider must enter the buyer's 6-character key.

## Refund when the parcel does not arrive

Once the delivery time promised for the buyer's area is over (the longer end of it: 4 hours for central Freetown, 72 for the farthest districts), the buyer of a parcel that has not arrived sees **Request refund** on their order page. The time runs from the payment, and again from when the parcel leaves the seller, which is how the order page works out the arrival time, so the two never disagree. `ABU_BUYER_REFUND_AFTER_MINUTES` can make the wait longer for every area, never shorter. The rule is `buyerRefundOpensAt` in `server/dealGuard.ts`. Pressing it cancels the order, puts the stock back, gives the full amount back through Anbarr Pay's escrow refund, and tells each seller not to hand the parcel over.

The step `refund_undelivered_order` (`supabase/migrations/20261226160000_buyer_refund_undelivered.sql`) locks the order and refuses once the delivery key was confirmed or any part was delivered, once the money was paid out, for Pay on Delivery, during an open report, or before the wait is over. Delivery confirmation locks the same row, so whichever comes second is refused. A second press finds the order already refunded and moves no more money, and the sweep never releases a cancelled order.

## The delivery key

- **What it is.** Six characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`: capital letters and digits without 0, O, 1, I and L, which are easy to misread at the door. Made with Node's `crypto.randomInt` when the payment is secured (about 887 million possible keys). Keys issued before the change have five characters and still work; a six-character key's salt starts with `k6.`, which is how the server knows the length.
- **Where the buyer sees it.** In the "Payment received" notification, in the order confirmation email, and behind "Show my delivery key" on their order tracker. Sellers and riders never receive it.
- **How it is stored.** Only a salted SHA-256 hash (`delivery_key_hash`, `delivery_key_salt`). The plain key is in the buyer's own notification and email, nowhere else.
- **Who enters it.** The rider on the rider screen, the seller if they deliver in person, or the buyer. A correct key marks the delivery done and releases the hold to the seller at once through `orderFlow.confirmDelivery`.
- **Wrong keys.** A key of the wrong length is refused without counting. Five wrong keys lock the order for 15 minutes and notify the buyer; after that each further wrong key locks it again. Every wrong key and lockout is logged (`key_wrong`, `key_locked` in `escrow_audit_log`, plus a server log line), and the verify route is rate limited per address, which Fraud Watch reports as key guessing.
- **Buyer confirmation and the 3 days.** The buyer can still confirm receipt themselves, which also releases the money. The 3-day automatic release only applies to a delivery recorded without the key, and an open dispute stops it.

## Seller wallet and withdrawals

When DealGuard releases an order, a database trigger credits each seller on it with their own lines, less any part refunded (`supabase/migrations/20261221130000_seller_wallet.sql`). The seller sees this under their wallet and asks to move money out (`server/sellerWallet.ts`).

With `ABU_AUTO_PAYOUTS=on`, ABU pays the request at once through Anbarr Pay's payout API (`POST /api/v1/payouts`), from ABU's own Anbarr Pay balance (`server/withdrawalPayouts.ts`):

- To an Anbarr Pay wallet: free, and paid straight away, but only to the wallet the seller connected (see below).
- To Orange Money or Afrimoney: Anbarr Pay charges its 1% cash-out fee. By default ABU pays it and the seller gets the full amount. With `ABU_PAYOUT_FEE_BEARER=seller` the phone gets the amount less 1%. The request shows as on its way until Anbarr Pay sends a signed `payout.completed` or `payout.failed` webhook to the same webhook URL.

| Status | Meaning |
|---|---|
| `pending` | Waiting for staff, or Anbarr Pay has not taken it yet (ABU's balance short, a limit reached, Anbarr Pay down, or the seller's Anbarr Pay wallet no longer connected). The daily sweep asks again. |
| `sending` | Anbarr Pay has it and is sending it to the phone. |
| `paid` | Sent. The seller is told, with Anbarr Pay's payout id as the reference. |
| `failed` | Anbarr Pay could not send it (no such wallet, a number the network refused). The money is back in the seller's wallet and they are told why. |
| `rejected` | Staff turned it down. The money is back in the seller's wallet. |

### Connecting the seller's Anbarr Pay wallet

ABU never pays an Anbarr Pay wallet by matching a phone number or email, because one number can belong to more than one account. Instead the seller connects their wallet once from the wallet page (`server/sellerAnbarrLink.ts`):

1. The seller types the phone number or email their Anbarr Pay account uses and taps Send to my Anbarr Pay app. ABU calls `POST /api/v1/wallet-links` with reference `abu-seller-<owner id>`.
2. Anbarr Pay shows the request in that account's app, and the seller approves it with their PIN. Anbarr Pay asks nobody when no account, or more than one, has that number. Such a request is never approved and expires after 30 minutes, and the seller can try again with their email.
3. The wallet page checks the link while it is pending. Once it is approved, ABU keeps the link id and the account's handle and name in `seller_anbarr_links`, and shows them to the seller.

A request to an Anbarr Pay wallet is refused until the link is approved. It records the link and the account's handle, whatever the seller typed, and the payout goes through `destination: { type: 'anbarr_wallet', linkId }`. Connecting a different wallet revokes the old link. If the seller removes their wallet, or Anbarr Pay stops honouring the link, a request not yet sent waits with the reason "Waiting for the seller to connect their Anbarr Pay wallet" and the money stays set aside. It goes, through the new link, once the seller connects again. Staff can still turn it down to put the money back.

The withdrawal id is both the payout's `Idempotency-Key` (`abu-withdrawal-<id>`) and its reference, so a retry after a lost answer returns the same payout, and Anbarr Pay refuses a second payout for the same withdrawal.

Staff see the requests under Admin, Withdrawals. For a request still waiting they can send it through Anbarr Pay again, send the money by hand and mark it sent with the transfer reference, or turn it down. Before a request ABU already asked Anbarr Pay to pay can be marked sent by hand or turned down, ABU checks that Anbarr Pay has no live payout for it, so a seller is never paid twice.

With `ABU_AUTO_PAYOUTS` unset, nothing changes from before: every request waits for staff, who can still use the Send with Anbarr Pay button one request at a time.

## Sellers must link an Anbarr Pay account

Every store owner, and everyone who lists a single product, needs a linked Anbarr Pay account (`server/anbarrRequirement.ts`). It is the same PIN-approved link as above, so a seller who connected their wallet for withdrawals is already done. Artisans who only offer services are not covered.

- New sellers: admins cannot approve a store or product application until the owner's link is approved. The approve button answers "The seller has not linked a verified Anbarr Pay account yet." The seller sees a card under My listings that asks for the account and waits while they approve it in the Anbarr Pay app.
- Sellers approved before this rule: they see the same card on their dashboard, which gives February 1, 2027 as the last day to link. `ABU_ANBARR_GRACE_UNTIL` moves that date, and `none` means they are only reminded. Once the date passes, the stores and listings of owners without an approved link are left out of the shop, store pages, search, the sitemap and checkout until they link one. Orders already placed are not touched, and the seller can still send them and withdraw what they earned.
- `ABU_ANBARR_REQUIRED=off` turns the rule off completely. The rule is also off while ABU has no Anbarr Pay settings, since nobody could link an account then.

Linking calls Anbarr Pay's wallet-links API, so Anbarr Pay must have the merchant payout release deployed and ABU's merchant account named in `MERCHANT_PAYOUTS_ALLOWED` (step 6 below) before this goes live, even with automatic payouts off. Otherwise no new store could be approved.

The list of hidden sellers is read at most once a minute per server, and a failed read shows every listing rather than hiding the shop.

## Setup

1. In Anbarr Pay, sign in as ABU's merchant account and create an API key under Integrations, with webhook URL `https://www.abumarketplace.shop/api/payments/anbarr/webhook`. Copy the secret key (`sk_anbarr_…`) and the webhook secret (`whsec_anbarr_…`); they are shown once.
2. In ABU's server environment (Vercel) set `ANBARR_PAY_BASE_URL=https://anbarrpay.com`, `ANBARR_PAY_API_KEY` and `ANBARR_PAY_WEBHOOK_SECRET` (see `.env.example`), then redeploy.
3. Apply `supabase/migrations/20261208120000_anbarr_payments.sql`, `20261215120000_anbarr_wallet_payments.sql`, `20261221130000_seller_wallet.sql`, `20261225130000_seller_anbarr_links.sql` and `20261226130000_embedded_anbarr_checkout.sql`.
4. For paying inside ABU's checkout: add `https://www.abumarketplace.shop` to the allowed origins of ABU's API key on Anbarr Pay. `ANBARR_PAY_EMBED_ORIGIN` already defaults to ABU's site; until the key allows it, checkouts fall back to Anbarr Pay's own page.

For automatic seller payouts, also:

5. Apply `supabase/migrations/20261225120000_seller_withdrawal_payouts.sql`. It adds the `sending` and `failed` statuses, which the database refuses until then.
6. In Anbarr Pay, name ABU's merchant account in `MERCHANT_PAYOUTS_ALLOWED`. The same setting lets ABU ask for wallet links. ABU's account should be KYC verified, or Anbarr Pay's standard limits (SLE 2,500 per payout, SLE 5,000 a day) apply. For Orange Money and Afrimoney, Anbarr Pay needs Monime connected, and ABU's account email in `MONIME_ALLOWED_USERS` until mobile money is open to everyone. See `docs/MERCHANT_PAYOUTS.md` in that repo.
7. In ABU set `ABU_AUTO_PAYOUTS=on`, and `ABU_PAYOUT_FEE_BEARER=seller` if sellers should pay the mobile-money fee. Keep ABU's Anbarr Pay balance topped up: a request ABU cannot cover waits for staff.

Without the Anbarr Pay settings ABU starts normally and offers Pay on Delivery only.
