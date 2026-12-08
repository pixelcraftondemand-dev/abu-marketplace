# Payments and DealGuard

ABU takes **Orange Money and Afrimoney through Anbarr Pay**, and protects both sides of every mobile-money order with **DealGuard**. Pay on Delivery is unchanged.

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

1. In Anbarr Pay, register ABU as a merchant (`anbarr.security.merchant-api-keys.abu`), create its payout wallet, and point its webhook at `https://abumarketplace.shop/api/payments/anbarr/webhook` with a secret of at least 32 characters.
2. In ABU's server environment set `ANBARR_PAY_BASE_URL`, `ANBARR_PAY_API_KEY` and `ANBARR_PAY_WEBHOOK_SECRET` (see `.env.example`).
3. Apply `supabase/migrations/20261208120000_anbarr_payments.sql`.

Without these settings ABU starts normally and offers Pay on Delivery only.

## Not done yet

- **Automatic release** when a buyer never confirms and opens no dispute. Today support releases it from the dispute screen. A scheduled job should release holds some days after delivery.
- **Refunds to a phone.** Anbarr Pay reverses the payment in its ledger, but sending money back to a buyer's mobile-money wallet needs Monime payouts, which are not built yet.
