# Payments and DealGuard

ABU takes **Anbarr Pay wallets, Orange Money and Afrimoney through Anbarr Pay**, and protects both sides of every order paid online with **DealGuard**. Pay on Delivery is unchanged.

## How an Anbarr Pay wallet order works

1. The buyer chooses Anbarr Pay at checkout. ABU saves the order as `awaiting_payment` and creates an Anbarr Pay **escrow** checkout for the total.
2. ABU sends the buyer to Anbarr Pay's own page (`<base URL>/?mode=gateway&session=…`). They sign in there and confirm with their PIN; ABU never sees those details.
3. Anbarr Pay takes the money from their wallet, holds all of it for DealGuard, and sends ABU the signed `payment.succeeded` webhook.
4. The buyer comes back to `/order/<id>` on ABU, which opens that order. It shows the payment as received, or the buttons to carry on paying, try again or pay on delivery.

Only one attempt per order can ever be payable. Before ABU starts another attempt, switches the order to cash or cancels it, it closes the open checkout at Anbarr Pay. If Anbarr Pay answers that the buyer has already paid, ABU refuses the change and keeps the payment (`closeOpenPayment` in `server/payments.ts`).

Refunds go back to the buyer's Anbarr Pay wallet at once.

## How a mobile-money order works

1. The buyer chooses Orange Money or Afrimoney at checkout and confirms the number that will pay.
2. ABU saves the order as `awaiting_payment`, creates an Anbarr Pay **escrow** checkout for the total, and asks Anbarr Pay to collect it from that phone (`server/payments.ts`).
3. The buyer sees what to do on the phone (for example "Dial *715*1*12345# and approve"). The checkout screen waits and updates by itself.
4. Anbarr Pay sends a signed webhook to `POST /api/payments/anbarr/webhook`. ABU checks the signature over the raw bytes, ignores repeats, refuses a different amount or order, and marks the order `paid`. If a webhook is lost, the buyer's screen asks Anbarr Pay directly after 15 seconds.
5. If the payment fails or times out, the buyer can try again (on the same or another number) or switch to Pay on Delivery. While a prompt is still open on a phone, neither is allowed, because both could take the money twice.

Sellers cannot pack a mobile-money order until it is paid (`paymentGate` in `server/merchant.ts`).

## DealGuard

| Step | What happens to the money |
|---|---|
| Paid | Anbarr Pay credits the seller's wallet and immediately **holds** the amount. The seller can see it but cannot spend or withdraw it. The buyer gets a delivery key. |
| Buyer cancels before the seller starts | Allowed. The hold is lifted and the buyer is refunded in full. Stock goes back on sale. |
| Buyer tries to cancel after the seller packed or dispatched | **Refused.** The buyer is told to report a problem on arrival instead. The money stays held. |
| Delivered | The rider enters the buyer's delivery key, or the buyer confirms receipt. The hold is **released** and the seller is paid. |
| Dispute | The money stays held until support decides: refund all or part to the buyer, or release to the seller. |

Holds live in Anbarr Pay's ledger, not in ABU, so a restart or a bug in ABU cannot lose or double-spend them. The rules are in `server/dealGuard.ts` and Anbarr Pay's `checkout/DealGuard.java`.

## Setup

Anbarr Pay is the `anbarr-pay` app (github.com/pixelcraftondemand-dev/anbarr-pay, live at anbarrpay.com).

1. For Orange Money and Afrimoney: in Anbarr Pay, connect Monime (its `MONIME_*` settings; see that repo's `.env.example`), so it can collect from phones and pay refunds back. Anbarr Pay wallets do not need it.
2. Sign in to Anbarr Pay as ABU's merchant account and create an API key under Integrations, with webhook URL `https://www.abumarketplace.shop/api/payments/anbarr/webhook`. Copy the secret key (`sk_anbarr_…`) and the webhook secret (`whsec_anbarr_…`); they are shown once.
3. In ABU's server environment (Vercel) set `ANBARR_PAY_BASE_URL=https://anbarrpay.com`, `ANBARR_PAY_API_KEY` and `ANBARR_PAY_WEBHOOK_SECRET` (see `.env.example`), then redeploy. To offer only some methods, also set `ANBARR_PAY_METHODS` (for example `anbarr`); the rest show "Coming soon".
4. Apply `supabase/migrations/20261208120000_anbarr_payments.sql` and `20261215120000_anbarr_wallet_payments.sql`.

How the two talk: ABU creates a checkout session with `escrow: true` (`POST /api/v1/checkout/sessions`), asks Anbarr Pay to collect it from the buyer's phone (`/pay-mobile-money`), and receives signed `payment.succeeded` / `payment.failed` / `checkout.session.expired` webhooks (`X-Anbarr-Signature: t=…,v1=…`). On delivery ABU calls `/release`; refunds go through `POST /api/v1/refunds` and Anbarr Pay pays them back to the phone.

Without these settings ABU starts normally and offers Pay on Delivery only.

## Automatic release

Money is never left held forever. A sweep runs regularly (hourly inside the Node server, or once a day on Vercel through the cron in `vercel.json` calling `GET /api/cron/dealguard` with `Authorization: Bearer $CRON_SECRET`):

- if the buyer confirmed delivery or the rider entered the buyer's key but the release failed (for example Anbarr Pay was briefly down), it retries the release;
- if a delivery was marked done without the buyer's key and **3 days** pass with no open dispute, it releases the money to the seller (`auto_release` in `escrow_audit_log`);
- an open dispute keeps the money held until support decides.

The rule is `autoReleaseDecision` in `server/dealGuard.ts`. A rider cannot close a DealGuard order with only the assigned phone number: the rider must enter the buyer's 6-character key.

## The delivery key

- **What it is.** Six characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`: capital letters and digits without 0, O, 1, I and L, which are easy to misread at the door. Made with Node's `crypto.randomInt` when the payment is secured (about 887 million possible keys). Keys issued before the change have five characters and still work; a six-character key's salt starts with `k6.`, which is how the server knows the length.
- **Where the buyer sees it.** In the "Payment received" notification, in the order confirmation email, and behind "Show my delivery key" on their order tracker. Sellers and riders never receive it.
- **How it is stored.** Only a salted SHA-256 hash (`delivery_key_hash`, `delivery_key_salt`). The plain key is in the buyer's own notification and email, nowhere else.
- **Who enters it.** The rider on the rider screen, the seller if they deliver in person, or the buyer. A correct key marks the delivery done and releases the hold to the seller at once through `orderFlow.confirmDelivery`.
- **Wrong keys.** A key of the wrong length is refused without counting. Five wrong keys lock the order for 15 minutes and notify the buyer; after that each further wrong key locks it again. Every wrong key and lockout is logged (`key_wrong`, `key_locked` in `escrow_audit_log`, plus a server log line), and the verify route is rate limited per address, which Fraud Watch reports as key guessing.
- **Buyer confirmation and the 3 days.** The buyer can still confirm receipt themselves, which also releases the money. The 3-day automatic release only applies to a delivery recorded without the key, and an open dispute stops it.

Note: Vercel's Hobby plan runs crons only once a day; hourly needs Pro. A daily run still works, just later.

## Refunds

A wallet payment is refunded to the wallet that paid, at once. When a mobile-money order is refunded (buyer cancels in time, or support resolves a dispute), Anbarr Pay reverses the payment in its ledger and **pays the money back to the phone that paid** through Monime payouts. If a payout fails (for example the Monime account is short of funds), the refund still stands and the payout is retried with `POST /v1/checkouts/{id}/refund-payouts/retry` on Anbarr Pay.

## Not done yet

- **Refund payout status in ABU.** ABU tells the buyer the money is on its way but does not yet show when the payout completes or fails; check `refund_payout` on the Anbarr Pay checkout.
