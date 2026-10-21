# Account access and real recharge implementation plan

> **For agentic workers:** Use subagent-driven development for independent file owners; the coordinator owns the payment contract, integration and release acceptance. Preserve unrelated dirty files and frozen releases.

**Goal:** Make account controls and sign-out usable, and connect the existing Xunhupay merchant to a reliable Token recharge flow.

**Architecture:** Keep the existing cookie session, PostgreSQL balance and credit ledger. Add accessible account controls, a billing summary and immutable server-priced orders. Only a signed, fully matched paid notification may credit a balance; a successful redirect or advisory query cannot do so.

**Tech stack:** Next.js 14, React 18, Prisma/PostgreSQL, Node test/tsx and isolated PostgreSQL fixtures.

## Authorization and scope

- The user requested account/exit repair, explicitly chose real payments, and confirmed reuse of their existing Xunhupay merchant.
- Previous product decision names the public unit Token. Do not convert or reset existing balances or generation costs.
- Existing package values are not assumed commercially approved. Keep new purchases disabled unless pricing and merchant configuration are confirmed. Notifications must remain processable even when new purchases are disabled.
- Do not read out credentials, create a payment merely to test a secret, or make a real payment on behalf of the user. Merchant configuration uses an existing supported secret field outside chat. A real final payment is performed by the user.

## Contract

- `GET /api/account/billing`: private/no-store, authenticated; current `balance`, unit `Token`, recharge availability and server catalog, latest 20 orders and ledger entries. No raw callback, secret, or signed provider payload is returned.
- `POST /api/recharge/create`: same-origin session, strict `{pack,idempotency_key,display_mode}`. Bind one request key to one owner, package snapshot and desktop/mobile mode. Retry returns the same order and never repeats an uncertain upstream create.
- `GET /api/recharge/:order_no`: owner-only local status and selected payment presentation. Unowned IDs return 404.
- `POST /api/recharge/:order_no/refresh`: same-origin owner-only, minimum 10 seconds between provider reads. Query status is advisory. It never changes balance or proves payment delivery.
- `POST /api/recharge/notify`: bounded form/JSON parse, no duplicate keys or non-scalar values; require valid hash, configured merchant ID, order ID, exact decimal amount, paid status `OD` and provider transaction identifiers. Store only whitelisted audit fields, without signatures or URLs.
- Order payment, user balance increment and unique recharge ledger entry commit in one transaction. Lock the User before the order; atomically claim non-paid orders. A provider transaction cannot fund two local orders. Duplicate legitimate callbacks acknowledge success without a second credit; database failure returns a retryable failure, never success.
- Amount parsing uses integer cents with a strict decimal syntax. An expired QR or previously uncertain create does not discard a later valid signed payment.
- Desktop displays the signed provider's `url_qrcode` image directly. Mobile uses `url`. Never switch an existing order from one presentation to the other.

## Implementation ownership

- [x] Account controls: `components/site/SiteHeader.tsx`, minimal `app/globals.css`, session event/hook, account state cleanup, `lib/auth.ts` sign-out and sign-out route. Red test missing controls; green tests for menu keyboard behavior, success/failure and removal of private data, including late requests and other-tab logout.
- [x] Provider adapter: `lib/xunhupay.ts` and `scripts/tests/recharge-provider.test.ts`. Verify signed flat create responses, allow only approved HTTPS gateways, bound time/body, reject redirects, classify uncertainty and do not retry. Query nested signing is undocumented and is explicitly advisory.
- [x] Payment storage: extend `RechargeOrder` with request key, frozen merchant/gateway, display mode, QR URL, expiry, create outcome and advisory query metadata. Add a nullable unique recharge-order relation to `CreditTransaction` and unique provider payment binding. Apply only additive SQL; retain historical rows.
- [x] Billing service and thin routes: `lib/billing/{contract,config,orders,notifications,http}.ts`, account billing and recharge endpoints. Shared catalog has one server source. Do not tie payment enablement to public health or unauthenticated success.
- [x] Billing UI: `components/account/AccountBilling.tsx`, `components/credits/RechargeDialog.tsx`; account anchor `#billing`, Token balance, server-derived packages, latest records, recoverable current-order handling. Never show paid because a return URL says success. Clear state on sign-out; no automatic new order after ambiguous failure.

## Verification and release

- [x] Before callback repair, demonstrate the existing missing-status/amount bug with fixture credentials and mocked storage; no external request.
- [x] Isolated real PostgreSQL: concurrent duplicate notifications give exactly one increment/ledger entry; distinct paid orders each increment once; same provider payment on a different order rejects; transaction failure rolls back and subsequent signed retry succeeds; mismatched amount/appid/status/signature does not credit.
- [x] Creation tests: owner authentication, origin, catalog/enablement, idempotent concurrency, changed-key payload conflict, one upstream call, timeout leaves an inspectable unknown order, no client-set price, owned status and redacted errors.
- [x] UI component transport fixtures cover menu/exit, disabled merchant, QR image versus mobile URL, paid polling, unknown create recovery, pricing from server and logout privacy. Browser UI verification uses the supported CUA path; report a concrete host blocker if it remains unavailable.
- [x] Run focused tests, typecheck and complete build. Independently review payment code and additive migration.
- [x] Freeze exact release file hashes against latest production baseline; deployment owner rechecks in-flight work, backups, migration and resource headroom. No whole-tree deployment.
- [x] Verify deployed account/billing paths and unauthenticated boundaries. Main-thread public verification passed all nine checks after the merchant configuration step.
- [ ] Commercial acceptance: confirm package prices, resolve the server-side wrong-signature response classification gap, and verify the user's actual payment before claiming successful receipt. No real payment order was created during this work.

## Provider sources checked 2026-10-16

- [Payment API](https://www.xunhupay.com/doc/api/pay.html): signed create response and flat paid notification; desktop QR image, mobile URL; non-success ACK triggers retries.
- [Query API](https://www.xunhupay.com/doc/api/search.html): request uses `out_trade_order`; nested response signature encoding is not defined.
- [Official PHP SDK](https://www.xunhupay.com/wp-content/uploads/sdk-php-v1.0.0.zip): inspected as text, never executed. Query example does not verify its response hash. Therefore query `OD` is not an authorization to fulfill.

These are implementation boundaries, not evidence of successful merchant authentication or a completed payment.

## Candidate acceptance

See `docs/deployment/2026-10-16-account-recharge-release-candidate.md` for completed tests, exact frozen files, refund handling and browser blocker, and `docs/deployment/2026-10-16-account-recharge-coordinator-acceptance.md` for production acceptance. The account code and existing merchant configuration are live; new purchases remain explicitly disabled pending pricing and commercial acceptance. New-order limits are 10 per user in 15 minutes and 3 unexpired pending orders. Refund lifecycle events set a persistent manual-review flag; refunds do not automatically change balance.
