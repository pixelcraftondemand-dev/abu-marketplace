# Payments, DealGuard and seller payouts

Online orders on ABU are paid with an **Anbarr Pay** wallet. Checkout offers Anbarr Pay or Pay on Delivery, nothing else. Every order paid online is protected by **DealGuard**: the money is held until the buyer has their goods. Sellers are then paid into their ABU wallet and move the money out to their Anbarr Pay wallet, Orange Money or Afrimoney.

Anbarr Pay is the `anbarr-pay` app (github.com/pixelcraftondemand-dev/anbarr-pay, live at anbarrpay.com). ABU talks to it with its merchant secret key (`server/anbarrPay.ts`).

## How an order is paid

1. The buyer chooses Anbarr Pay at checkout. ABU saves the order as `awaiting_payment` and creates an Anbarr Pay checkout session for the total with `escrow: true` (`POST /api/v1/checkout/sessions`).
2. The buyer types the phone number of their Anbarr Pay account. The payment shows up in their Anbarr Pay app, where they approve it with their PIN. Anbarr Pay's own checkout page (`<base URL>/?mode=gateway&session=…`) is the other way in; it sends them back to `/order/<id>` on ABU. ABU never sees their sign-in or PIN.
3. Anbarr Pay takes the money, holds all of it for DealGuard, and sends ABU a signed `payment.succeeded` webhook to `POST /api/payments/anbarr/webhook`. ABU checks the signature over the raw bytes (`X-Anbarr-Signature: t=…,v1=…`), ignores repeats, refuses a different amount or order, and marks the order paid. The order only counts as placed once it is paid.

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

A sweep runs regularly: every 15 minutes while the shop has visitors, and once a day on Vercel through the cron in `vercel.json` calling `GET /api/cron/dealguard` with `Authorization: Bearer $CRON_SECRET`.

- If the buyer confirmed delivery or the rider entered the key but the release failed (for example Anbarr Pay was briefly down), it retries the release.
- If a delivery was marked done without the buyer's key and **3 days** pass with no open dispute, it releases the money (`auto_release` in `escrow_audit_log`).
- An open dispute keeps the money held until support decides.

The rule is `autoReleaseDecision` in `server/dealGuard.ts`. A rider cannot close a DealGuard order with only the assigned phone number: they must enter the buyer's 5-character key.

## Seller wallet and withdrawals

When DealGuard releases an order, a database trigger credits each seller on it with their own lines, less any part refunded (`supabase/migrations/20261221130000_seller_wallet.sql`). The seller sees this under their wallet and asks to move money out (`server/sellerWallet.ts`).

With `ABU_AUTO_PAYOUTS=on`, ABU pays the request at once through Anbarr Pay's payout API (`POST /api/v1/payouts`), from ABU's own Anbarr Pay balance (`server/withdrawalPayouts.ts`):

- To an Anbarr Pay wallet: free, and paid straight away.
- To Orange Money or Afrimoney: Anbarr Pay charges its 1% cash-out fee. By default ABU pays it and the seller gets the full amount. With `ABU_PAYOUT_FEE_BEARER=seller` the phone gets the amount less 1%. The request shows as on its way until Anbarr Pay sends a signed `payout.completed` or `payout.failed` webhook to the same webhook URL.

| Status | Meaning |
|---|---|
| `pending` | Waiting for staff, or Anbarr Pay has not taken it yet (ABU's balance short, a limit reached, Anbarr Pay down). The daily sweep asks again. |
| `sending` | Anbarr Pay has it and is sending it to the phone. |
| `paid` | Sent. The seller is told, with Anbarr Pay's payout id as the reference. |
| `failed` | Anbarr Pay could not send it (no such wallet, a number the network refused). The money is back in the seller's wallet and they are told why. |
| `rejected` | Staff turned it down. The money is back in the seller's wallet. |

The withdrawal id is both the payout's `Idempotency-Key` (`abu-withdrawal-<id>`) and its reference, so a retry after a lost answer returns the same payout, and Anbarr Pay refuses a second payout for the same withdrawal.

Staff see the requests under Admin, Withdrawals. For a request still waiting they can send it through Anbarr Pay again, send the money by hand and mark it sent with the transfer reference, or turn it down. Before a request ABU already asked Anbarr Pay to pay can be marked sent by hand or turned down, ABU checks that Anbarr Pay has no live payout for it, so a seller is never paid twice.

With `ABU_AUTO_PAYOUTS` unset, nothing changes from before: every request waits for staff, who can still use the Send with Anbarr Pay button one request at a time.

## Setup

1. In Anbarr Pay, sign in as ABU's merchant account and create an API key under Integrations, with webhook URL `https://www.abumarketplace.shop/api/payments/anbarr/webhook`. Copy the secret key (`sk_anbarr_…`) and the webhook secret (`whsec_anbarr_…`); they are shown once.
2. In ABU's server environment (Vercel) set `ANBARR_PAY_BASE_URL=https://anbarrpay.com`, `ANBARR_PAY_API_KEY` and `ANBARR_PAY_WEBHOOK_SECRET` (see `.env.example`), then redeploy.
3. Apply `supabase/migrations/20261208120000_anbarr_payments.sql`, `20261215120000_anbarr_wallet_payments.sql` and `20261221130000_seller_wallet.sql`.

For automatic seller payouts, also:

4. Apply `supabase/migrations/20261225120000_seller_withdrawal_payouts.sql`. It adds the `sending` and `failed` statuses, which the database refuses until then.
5. In Anbarr Pay, name ABU's merchant account in `MERCHANT_PAYOUTS_ALLOWED`. ABU's account should be KYC verified, or Anbarr Pay's standard limits (SLE 2,500 per payout, SLE 5,000 a day) apply. For Orange Money and Afrimoney, Anbarr Pay needs Monime connected, and ABU's account email in `MONIME_ALLOWED_USERS` until mobile money is open to everyone. See `docs/MERCHANT_PAYOUTS.md` in that repo.
6. In ABU set `ABU_AUTO_PAYOUTS=on`, and `ABU_PAYOUT_FEE_BEARER=seller` if sellers should pay the mobile-money fee. Keep ABU's Anbarr Pay balance topped up: a request ABU cannot cover waits for staff.

Without the Anbarr Pay settings ABU starts normally and offers Pay on Delivery only.
