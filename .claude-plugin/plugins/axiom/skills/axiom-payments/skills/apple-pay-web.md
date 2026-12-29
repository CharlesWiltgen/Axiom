# Apple Pay on the Web

**You MUST use this skill for ANY Apple Pay integration on a website.** The shape of the integration is materially different from native — additional certificate, domain verification, server-side merchant validation, and (since WWDC24) third-party browser support. For native apps see `apple-pay.md`. For the IAP/Apple Pay boundary (which doesn't apply to web — IAP doesn't exist on the web) see `apple-pay-vs-iap.md`.

## Why Web Setup Is Different

Native and web share the same merchant ID and Payment Processing Certificate, but web adds three things that iOS, iPadOS, watchOS and visionOS apps don't need:

| Web requirement | Why |
|-----------------|-----|
| **Merchant Identity Certificate** (RSA 2048; separate from Payment Processing Certificate) | Authenticates *server* sessions with Apple Pay servers via two-way TLS. iOS, iPadOS, watchOS and visionOS apps don't need it because the device handles trust. Mac and Catalyst apps use it for merchant validation (`"initiative": "in_app"`; see `apple-pay.md` § Catalyst / macOS). |
| **Domain registration + verification** | Apple ties the Apple Pay button to specific domains. Every TLD and subdomain that displays the button must be registered and verified. |
| **Server-side merchant validation step** | Every checkout begins with your server requesting a one-time, 5-minute, single-use opaque session object from Apple — using the Merchant Identity Certificate. |

An iOS, iPadOS, watchOS or visionOS app skips all three. If you've shipped native Apple Pay before, expect web to take 2–3× the setup time on the certificate / domain side.

## Pre-Flight Web Checklist (MIG p.10)

Review these prerequisites before writing JavaScript. Start with read-only checks. Domain verification file deployments, firewall changes, certificate exports and live requests require the responsible operator's approval for the specific merchant, host and environment. Record the existing configuration and a recovery plan before changing it.

| Step | Owner | What |
|------|-------|------|
| **HTTPS + TLS 1.2+** on every page that shows the button | Server admin | Apple's servers will not validate sessions for non-HTTPS or weak-TLS sites. |
| **Domain registered AND verified** | Account admin | Add domain in Certificates, IDs & Profiles → Merchant IDs → your ID → Merchant Domains → Add. Enter the fully qualified domain name, download `apple-developer-merchantid-domain-association.txt`, and place it under `/.well-known/` on that domain (each subdomain is registered and verified separately). **Domain cannot be behind a redirect or proxy** — must be directly reachable by Apple's IPs. Verification expires with the domain's SSL certificate: renew the SSL certificate before it lapses (Apple detects the renewal) or redo verification. |
| **Merchant Identity Certificate** created and exported | Developer | RSA 2048-bit key in Keychain. Export as `.p12` with password. Split into `ApplePay.crt.pem` and `ApplePay.key.pem` via `openssl pkcs12` for server use (commands below). |
| **Cert tested** via curl to `apple-pay-gateway-cert.apple.com` | Developer | One-shot validation that your cert + domain + merchant ID work. Test before any frontend work. |
| **Check firewall policy for Apple endpoints** | Server admin | Apple publishes the IP list at `/applepayontheweb/setting-up-your-server`. Domain verification fails silently if Apple can't reach your `.well-known/` file. |

### Exporting the Merchant Identity Certificate (MIG p.10–11)

```bash
# For an authorized operator in a fresh, private directory outside source control and the web root.
# Export a password-protected .p12 and use interactive prompts for both passphrases.
# Keep the extracted private key encrypted.
umask 077

openssl pkcs12 -in ApplePayMerchantID_and_privatekey.p12 \
    -out ApplePay.crt.pem -nokeys

openssl pkcs12 -in ApplePayMerchantID_and_privatekey.p12 \
    -out ApplePay.key.pem -nocerts
```

### Test cert + domain via curl (MIG p.11)

```bash
curl --disable --silent --show-error --fail --output /dev/null --write-out '%{http_code}\n' \
    'https://apple-pay-gateway-cert.apple.com/paymentservices/paymentSession' \
    --header 'Content-Type: text/plain' \
    --data '{
      "merchantIdentifier": "merchant.com.example.shop",
      "displayName": "Example Shop",
      "initiative": "web",
      "initiativeContext": "shop.example.com"
    }' \
    --cert ApplePay.crt.pem \
    --key ApplePay.key.pem
```

This sandbox check prints only the HTTP status and discards the session. Require a successful curl exit and a 2xx response. Don't follow redirects or log the session. For errors, see `payments-diag.md`. In the actual checkout, request a fresh session.

> "It is important that this object is not inspected, parsed or modified in any way. Apple may update the contents of this object from time to time with changes and enhancements." — MIG p.12

Pass it through verbatim to `completeMerchantValidation()`.

## Choose the Right API

Two JavaScript APIs accept Apple Pay on the web. Both are supported; pick by browser scope:

| API | Supported browsers | When to use |
|-----|-------------------|-------------|
| **Apple Pay JS** (`ApplePaySession`) | Safari (Mac, iOS, iPadOS, visionOS); third-party browsers through the Apple Pay JS SDK (WWDC24) | Established, full feature surface, Apple-controlled. Pick this when you want maximum feature parity with new Apple Pay capabilities at launch. |
| **W3C Payment Request API** (`PaymentRequest`) | Cross-browser W3C API; Safari, plus third-party browsers via the Apple Pay JS SDK | Pick for a single cross-browser payment API. |

You can support both — many large merchants do, choosing dynamically based on the browser. Apple encourages moving to Payment Request, but Apple Pay JS remains supported. Not every browser supports Payment Request, so check for it before you rely on it.

**Platform limits.** Inside an iOS app, show Apple Pay web pages in `SFSafariViewController` (it supports Apple Pay). In China, neither API is available in macOS Safari. A Mac authorizes with Touch ID or a nearby Apple Pay-capable iPhone or Apple Watch. Some regions' regulations require specific configuration (/passkit/complying-with-regional-regulations).

## Display the Button (WWDC24, MIG p.13)

There are two ways to render the Apple Pay button on the web. **One of them works on third-party browsers; one doesn't.**

| Method | Works on Safari? | Works on third-party browsers (WWDC24)? | Recommended? |
|--------|-----------------|------------------------------------------|--------------|
| **JavaScript SDK button** (`<apple-pay-button>` custom element) | Yes | **Yes** | **Yes — required for non-Safari support** |
| **CSS-implemented button** (background-image with `-webkit-appearance`) | Yes | **No** | Legacy only |

Load the SDK in `<head>`:

```html
<script crossorigin
        src="https://applepay.cdn-apple.com/jsapi/1.latest/apple-pay-sdk.js">
</script>
```

`1.latest` is the auto-updating, backward-compatible SDK (`jsapi/v1.latest/` returns 404). To pin, use a semantic-version path such as `jsapi/v1.3.8/apple-pay-sdk.js` plus an `integrity` attribute — never put `integrity` on `1.latest`, whose contents change (`/applepayontheweb/loading-the-latest-version-of-apple-pay-js`). **SDK 1.2.0 or newer is required for third-party browser scan-to-pay.**

Render the button:

```html
<apple-pay-button buttonstyle="black" type="buy" locale="en-US">
</apple-pay-button>
```

The SDK custom element handles localization from `locale`. Set size, padding and corner radius only through the documented CSS properties (`--apple-pay-button-width`, `--apple-pay-button-height`, `--apple-pay-button-border-radius`, `--apple-pay-button-padding`, `--apple-pay-button-box-sizing`); the button enforces minimums (30 px high; 100 px wide for `plain`, 140 px for other types).

## Capability Detection (WWDC24)

Three APIs, one of them superseded. Pick correctly.

| API | Returns | Status |
|-----|---------|--------|
| `ApplePaySession.canMakePayments()` | Boolean — device can make Apple Pay payments (doesn't check for a card) | Current; Apple's default for every case below |
| `ApplePaySession.canMakePaymentsWithActiveCard(merchantId)` | Promise<Boolean> — device has a card provisioned | Superseded (WWDC24); not marked deprecated in Apple's docs |
| `ApplePaySession.applePayCapabilities(merchantId)` | Promise<{ paymentCredentialStatus }> | Current — replaces `canMakePaymentsWithActiveCard`. Contacts Apple Pay servers; Apple says to call it only to default to Apple Pay at checkout or to show the button on a product page |

`paymentCredentialStatus` values:

| Value | Meaning | UI guidance |
|-------|---------|-------------|
| `paymentCredentialsAvailable` | Active card provisioned | Show Apple Pay first / pre-selected (HIG + AUG primacy rule) |
| `paymentCredentialsUnavailable` | Apple Pay supported, no active card | Offer Apple Pay, but not as the sole or default option — people can set it up during the purchase |
| `paymentCredentialStatusUnknown` | Apple Pay supported, Wallet status unknown (Apple checks Wallet only in Safari) | Show the button; ordering is your choice |
| `applePayUnsupported` | Browser / device fundamentally can't | Hide the button |

```js
const result = await ApplePaySession.applePayCapabilities("merchant.com.example.shop");
switch (result.paymentCredentialStatus) {
    case "paymentCredentialsAvailable":   showPrimary(); break;
    case "paymentCredentialStatusUnknown":
    case "paymentCredentialsUnavailable": showSecondary(); break;
    case "applePayUnsupported":           hide(); break;
}
```

> The HIG / AUG rule: if `applePayCapabilities()` returns `paymentCredentialsAvailable`, Apple Pay must be the **primary** displayed payment option. Not necessarily the only one — but pre-selected, larger, or otherwise visually first.

## Merchant Validation Flow (MIG p.14, providing-merchant-validation, tech talk 111381)

The single most security-critical part of web integration. Get it wrong and either you leak your merchant identity cert or your sessions don't authenticate.

```
Browser                    Your server                    Apple Pay servers
   │                            │                                │
   │── checkout button click ──▶│                                │
   │                            │                                │
   │◀── ApplePaySession.begin() ┤                                │
   │   (sheet appears)          │                                │
   │                            │                                │
   │── onvalidatemerchant ─────▶│                                │
   │   (validationURL)          │                                │
   │                            │                                │
   │                            │── POST /paymentSession ────────▶│
   │                            │   (merchant identity cert,     │
   │                            │   two-way TLS)                 │
   │                            │                                │
   │                            │◀── opaque session JSON ───────┤
   │                            │                                │
   │◀── completeMerchantValidation(session)                      │
   │                            │                                │
```

### Implementation contract

1. **Browser** registers `onvalidatemerchant` (Apple Pay JS) or listens for the `merchantvalidation` event (Payment Request API). The handler receives a `validationURL` — **always use the URL the event provides**; it can vary.
2. **Browser** POSTs the validationURL to your own server.
3. **Server** POSTs to the Apple Pay endpoint using the **Merchant Identity Certificate** for two-way TLS. **Never call this endpoint from the browser.**
4. **Apple Pay** returns an opaque JSON session object.
5. **Server** returns it verbatim to the browser.
6. **Browser** calls `session.completeMerchantValidation(sessionObject)` (Apple Pay JS) or resolves the validation event (Payment Request API).

### Server-side request shape

```http
POST https://apple-pay-gateway.apple.com/paymentservices/paymentSession
Content-Type: text/plain

{
  "merchantIdentifier": "merchant.com.example.shop",
  "displayName": "Example Shop",
  "initiative": "web",
  "initiativeContext": "shop.example.com"
}
```

Two-way TLS using the merchant identity cert + private key; the body is JSON (the MIG curl example, p.11, sends it as `Content-Type: text/plain`). Apple documents both the static endpoint above (`cn-apple-pay-gateway.apple.com` in China) and `https://<validationURL>/paymentSession`; its merchant-validation page says the URL can vary, so **use `validationURL` from the event** and allowlist its host.

### Critical rules (any one of these will break validation)

- **Server-side only.** Calling `paymentSession` from the browser leaks the certificate. App Review and Apple Pay servers both reject this design.
- **Allowlist the `validationURL` host before you POST to it.** Your endpoint receives `validationURL` from the browser and then POSTs your *merchant identity cert* to it over two-way TLS. An unvalidated `validationURL` is an **SSRF primitive** — a malicious client sends its own URL and your server proxies its client cert to an attacker-chosen host. Match the parsed host for **exact equality** against the validation hosts Apple lists in Setting Up Your Server — `apple-pay-gateway.apple.com`, `cn-apple-pay-gateway.apple.com` (China), and for sandbox only `apple-pay-gateway-cert.apple.com` and `cn-apple-pay-gateway-cert.apple.com` — and require `https`. Do **not** suffix-match on `apple.com`: `apple-pay-gateway.apple.com.evil.com` ends in `apple.com`, and a bare `endsWith("apple.com")` also matches `evilapple.com`. Failing closed on an unknown host (you add it when Apple adds a regional pod) is safer than failing open to SSRF.
- **Don't inspect or modify the session object.** It's opaque. Apple updates the schema without notice. Pass it through verbatim.
- **Single-use.** Each session object is good for one `completeMerchantValidation()` call.
- **5-minute expiry.** Sessions older than 5 minutes are dead.
- **Sandbox vs production endpoint.** Sandbox uses `apple-pay-gateway-cert.apple.com`; production uses `apple-pay-gateway.apple.com`. Don't ship sandbox URLs to production.

## Payment Request Construction (MIG pp.13–17)

Apple Pay JS form:

```js
const session = new ApplePaySession(14, {
    countryCode: "US",
    currencyCode: "USD",
    merchantCapabilities: ["supports3DS"],
    supportedNetworks: ["visa", "masterCard", "amex", "discover"],
    total: {
        label: "Example Shop",
        type: "final",
        amount: "94.99"
    },
    lineItems: [
        { label: "Subtotal", amount: "89.99" },
        { label: "Shipping", amount: "5.00" }
    ],
    requiredShippingContactFields: ["postalAddress", "name"],
    requiredBillingContactFields: ["postalAddress"]
});
```

Payment Request API form:

```js
const supportedNetworks = ["visa", "masterCard", "amex", "discover"];
const methodData = [{
    supportedMethods: "https://apple.com/apple-pay",
    data: {
        version: 14,
        merchantIdentifier: "merchant.com.example.shop",
        merchantCapabilities: ["supports3DS"],
        supportedNetworks,
        countryCode: "US"
    }
}];
const details = {
    displayItems: [
        { label: "Subtotal", amount: { currency: "USD", value: "89.99" } },
        { label: "Shipping", amount: { currency: "USD", value: "5.00" } }
    ],
    total: { label: "Example Shop", amount: { currency: "USD", value: "94.99" } }
};
const options = { requestPayerName: true, requestShipping: true };
const request = new PaymentRequest(methodData, details, options);
```

The currency-amount form differs between the two APIs (string vs nested `{currency, value}` object). Decimal-precise strings throughout — never JS `Number` literals; floating-point math will silently corrupt totals.

## The Charged Amount Must Be Server-Authoritative

The `total` and `lineItems` you pass to `ApplePaySession` / `PaymentRequest` are **display only** — they render the sheet and nothing more. They are fully client-controlled: a hostile user opens devtools, calls your checkout with `amount: "0.01"`, authorizes a genuine Apple Pay payment for a penny, and the encrypted token that comes back is valid. Decimal-precise strings (above) stop floating-point corruption; they do **not** stop tampering. These are two different problems.

| Discipline | Why |
|------------|-----|
| **Recompute the captured amount server-side** from the cart's persisted line items (product IDs + quantities in your DB), inside the same endpoint that processes the `onpaymentauthorized` token. Never capture the number the client sent. | The sheet proves *who* paid and *that a card authorized* — it does not prove *how much you should charge*. That figure is yours to compute. |
| **Bind the cart to the authenticated session.** A `cartId` the client passes must belong to that user. | Otherwise one user can pay for / process another user's cart. |
| **Idempotency key on capture** (e.g. `cartId` + token), enforced at your endpoint *and* toward the PSP. | A retried `onpaymentauthorized` — network blip, double-tap — must not double-charge. |

The merchant-validation discipline above protects your *identity*; this protects your *revenue*. Both are server-side concerns; neither is optional.

## Event Handlers

Respond promptly — the system aborts the transaction if your handler stalls.

| Apple Pay JS event | Payment Request API equivalent | Trigger |
|--------------------|-------------------------------|---------|
| `onshippingcontactselected` | `shippingaddresschange` event | Shipping address picked / changed |
| `onshippingmethodselected` | `shippingoptionchange` event | Shipping method picked |
| `onpaymentmethodselected` | `paymentmethodchange` event | Payment card switched |
| `oncouponcodechanged` | `paymentmethodchange` event with `event.methodDetails.couponCode` set | Coupon code entered |
| `onpaymentauthorized` | `paymentResponse` from `request.show()` | Customer authenticated |
| `oncancel` | promise rejects with `AbortError` | Sheet dismissed |

### Coupon code (WWDC21)

```js
const session = new ApplePaySession(14, {
    // ...
    supportsCouponCode: true,
    couponCode: "SUMMER10"   // optional — pre-fills the field
});

session.oncouponcodechanged = (event) => {
    if (codeIsValid(event.couponCode)) {
        session.completeCouponCodeChange({
            newTotal: { label: "Example Shop", type: "final", amount: "84.99" },
            newLineItems: [...]
        });
    } else {
        session.completeCouponCodeChange({
            errors: [new ApplePayError("couponCodeInvalid")]
        });
    }
};
// newLineItems: replace with your refreshed line items array
```

### Pre-auth (redacted) vs post-auth (full) shipping contact

Same rule as native: pre-auth address has no street / phone / name. Use it for shipping option calculation. Full address arrives in `onpaymentauthorized` after the customer authenticates.

## Variants — Recurring / Automatic Reload / Deferred / Disbursement (MIG p.18, WWDC22)

Pass in a `details.modifiers[].data` entry (`ApplePayModifier`, Payment Request API) or as a sub-object on `ApplePayPaymentRequest` (Apple Pay JS). Set only one of them per request:

| Scenario | Modifier | Use when |
|----------|----------|----------|
| Subscription at fixed interval | `recurringPaymentRequest` | Streaming, gym, club dues |
| Auto top-up at threshold | `automaticReloadPaymentRequest` | Stored balance / transit reload |
| Pay later at delivery | `deferredPaymentRequest` | Hotel, pre-order, car rental |
| Pay out *to* the user | Disbursement modifier (WWDC24) | Funds transfer from your platform |

The recurring, automatic-reload and deferred requests each take an optional `tokenNotificationURL` for merchant-token lifecycle events (UNLINK / EXPIRED / etc.). Without `tokenNotificationURL` you can't be informed when a customer un-provisions a card from Wallet.

## Web Disbursements (WWDC24)

Disbursements existed in native (`PKDisbursementRequest`, see `apple-pay.md`); WWDC24 extended them to the web via Payment Request API. Pattern:

```js
const methodData = [{
    supportedMethods: "https://apple.com/apple-pay",
    data: {
        version: 14,
        merchantIdentifier: "merchant.com.example",
        countryCode: "US",
        supportedNetworks,
        merchantCapabilities: ["supports3DS", "supportsInstantFundsOut"]
    }
}];
const details = {
    total: { label: "Example Cashout", amount: { currency: "USD", value: "200.00" } },
    modifiers: [{
        supportedMethods: "https://apple.com/apple-pay",
        data: {
            disbursementRequest: {},
            additionalLineItems: [{
                label: "Withdrawal",
                amount: "200.00",
                disbursementLineItemType: "disbursement"
            }]
        }
    }]
};
const options = { requestShipping: false };  // disbursements don't ship
```

Discipline:

- **`requestShipping: false`** — disbursements have no shipping concept. Setting `true` confuses the sheet.
- **`supportsInstantFundsOut`** capability declares your processor supports the rail.
- **`disbursementRequest`** in the Apple Pay modifier marks the request as a disbursement; it can list `requiredRecipientContactFields`.
- **`additionalLineItems` with `disbursementLineItemType: "disbursement"`** declares the cashout amount (an instant-transfer fee line uses `"instantFundsOutFee"`). These are `ApplePayLineItem`s, so `amount` is a string.
- The flow ends with the funds appearing on the user's card linked in Wallet.

## Acceptable Use Guidelines

The web AUG governs *what* you can sell with Apple Pay on the web — independent of App Review (which doesn't apply on the web). Disabling Apple Pay on a website is at Apple's discretion and is enforced separately.

The full AUG cross-reference and prohibited-categories list lives in `apple-pay-vs-iap.md` § "Web — Acceptable Use Guidelines". Two AUG rules that hit web integrations specifically:

### Parity rule

> If any other payment method appears on a page, Apple Pay must appear with at-least-equal prominence on the same page.

AUG violations to look for: Apple Pay tucked under a "more options" disclosure, sized smaller than other buttons, or shown on the cart page but not the express checkout panel.

### Primary-option rule (when active card detected)

> If `applePayCapabilities()` returns `paymentCredentialsAvailable` (active card provisioned in Wallet), Apple Pay must be the **primary** — but not necessarily the sole — payment option; pre-selecting it is Apple's example of how.

A neutral chooser ("which payment method?") with all options equal is a violation when an active card is detected.

## Third-Party Browser Scan-to-Pay (WWDC24)

WWDC24 brought Apple Pay to third-party browsers (Chrome, Edge, Firefox and others), where people pay by scanning a code with an iPhone or iPad. The HIG states it for browsers generally: "In browsers, they can also pay using a nearby iPhone or Apple Watch, or by scanning a code with an iPhone or iPad." Requirements:

- **JavaScript SDK button** (the custom element) — CSS buttons don't render the QR flow
- **JS SDK 1.2.0+**
- **Standard Apple Pay JS or Payment Request API** integration on your server side — no special server logic for scan-to-pay

If you already use the SDK button at version 1.2.0+, you get scan-to-pay for free. The user sees a QR code in the third-party browser; their iPhone Wallet authenticates and returns the encrypted token over the existing flow.

## Testing (MIG p.22)

| Surface | Use |
|---------|-----|
| Apple Pay sandbox tester accounts | Sign-in flow same as native; sandbox FPANs work in Safari / Chrome / Edge / Firefox |
| `applepaydemo.apple.com` | **Use this.** Apple's interactive demo shows correct flow patterns. Treat it as a tool, not just a doc — it's the fastest way to verify your environment works end-to-end. |
| Curl test (MIG p.11) | Validates merchant identity cert + domain *before* you wire frontend |
| Production verification | Sandbox validates the flow. Only the authorized payments team should test real charges under an approved plan. |

## Anti-Patterns

| Anti-Pattern | Why it fails | Fix |
|--------------|--------------|-----|
| Calling `paymentSession` from the browser | Leaks merchant identity cert; rejected by Apple Pay servers and by App Review (where applicable) | Server-side only, two-way TLS |
| CSS-implemented button | Doesn't render on third-party browsers | Use SDK button (custom element) |
| Hardcoding the validation URL | Apple may route different domains differently | Always use `event.validationURL` |
| Inspecting / modifying the merchant session object | Opaque schema; modification breaks validation | Pass through verbatim |
| Domain behind CDN with redirect or proxy | Domain verification fails silently | Direct HTTPS access from Apple IPs |
| `apple-developer-merchantid-domain-association.txt` not under `/.well-known/` on the registered domain | Apple fetches it from the location the portal specifies on each registered FQDN | Have the domain owner deploy and re-verify the file |
| Using `canMakePaymentsWithActiveCard()` | Superseded WWDC24 | Switch to `ApplePaySession.applePayCapabilities()` |
| Apple Pay below other payment methods | AUG parity violation | Promote to at-least-equal prominence |
| Apple Pay not the primary option when active card detected | AUG primary-option violation | Make it primary when `paymentCredentialsAvailable` (pre-selecting is Apple's example) |
| Floating-point amounts | JS `Number` precision corruption | Decimal-precise strings throughout |
| Capturing the client-supplied `total` as the charge amount | Sheet amount is display-only and client-controlled — price tampering | Recompute the captured amount server-side from persisted cart line items |
| POSTing to `validationURL` without checking its host | SSRF — proxies your merchant identity cert to an attacker-chosen server | Exact-host allowlist (`apple-pay-gateway.apple.com`, `cn-` China, their `-cert` sandbox hosts) + require https; never suffix-match `apple.com` |
| No idempotency key on capture | Retried `onpaymentauthorized` double-charges | Key capture on `cartId` + token at your endpoint and the PSP |
| Sandbox URL in production code | Validation succeeds in sandbox, transactions decline in production | Switch endpoints based on env |

## Domain-Verification Debug Checklist

If domain verification fails:

- [ ] File at exact path `/.well-known/apple-developer-merchantid-domain-association.txt` (not `/apple-developer-merchantid-domain-association.txt` at root)
- [ ] HTTPS endpoint reachable from Apple's published IP ranges (see `/applepayontheweb/setting-up-your-server`)
- [ ] No redirects (HTTP→HTTPS redirect at the apex is fine; redirects on the file path are not)
- [ ] No CDN that strips path or rewrites response
- [ ] Server returns the file with `Content-Type: text/plain` (or any non-HTML; some CDNs replace plaintext with HTML 404 pages)
- [ ] The domain serving the file is exactly the registered FQDN (no `www.` mismatch; each subdomain registered separately)
- [ ] File contents unmodified from Apple's download (don't edit, don't add a BOM, don't trim newlines)
- [ ] Domain verification re-run from Apple Developer portal after placing file

If verification passes but `onvalidatemerchant` still fails: check the curl command in MIG p.11 against your server's cert + domain pair. That isolates the problem to either the cert or the domain.

## Time-Pressure Triage Order (Production Down)

When merchant validation breaks in production with a deadline (launch day, active outage, CEO on the bridge), the sequence below isolates the failure surface before anyone changes anything, and prevents panic-driven mistakes that extend the outage. Run **in this order**, not in parallel:

| # | Action | Why this order |
|---|--------|---------------|
| 1 | **MIG p.11 curl** against `apple-pay-gateway.apple.com` (production) or `apple-pay-gateway-cert.apple.com` (sandbox) using the approved identity for that environment and the exact `initiativeContext` your frontend sends | Tests cert + key + domain registration + outbound network + Apple-side health in one shot. Almost every other check is a subset of what this proves. |
| 2 | If curl succeeds but the live flow fails, compare the test `initiativeContext` with the live request's verified domain. www-vs-apex, port numbers, and trailing-dot variants all silently fail. | Curl proving the cert pair works narrows the search to context. |
| 3 | If curl fails with TLS error: `openssl x509 -noout -dates` on the cert file, plus modulus-match against the key | Distinguishes expiry from cert/key mismatch. |
| 4 | If curl fails connection-reset / hang: domain-association file at `/.well-known/`, then Apple IP allowlist on egress firewall | Connection failure = DNS / network / `.well-known` issue, not cert issue. |

### Don't panic-do (named anti-actions during incidents)

| Anti-action | Why it's wrong |
|-------------|----------------|
| Re-issue the merchant identity cert before MIG p.11 curl confirms expiry | Re-issuance creates a new failure window; if cert wasn't the issue, you've made it worse |
| Bounce app servers as the first move | Server bounces don't fix upstream Apple-side or cert issues; they trade the outage for a cold-cache spike |
| Pre-emptively hide the button before running the curl test | The curl test needs no deploy; hiding the button does — diagnose first |
| Show a greyed-out Apple Pay button | The HIG says "Don't hide an Apple Pay button or make it appear unavailable" — greying out and hiding both deviate; if you must pull it during an outage, remove it as a deliberate, temporary deviation (see below) |

### AUG and incidents

The AUG text has no outage exception: any page that accepts other payment methods must offer Apple Pay at parity. Hiding a broken Apple Pay button behind a feature flag is still the least-bad option during an outage, but it deviates from both the AUG and the HIG (which forbids hiding the button as well as greying it out), so treat it as a deliberate, temporary deviation, not a compliant state. Re-enable behind a canary as soon as the curl test passes again.

## TLS / Cert Debug Checklist

- [ ] `ApplePay.crt.pem` includes only the certificate (no key bytes)
- [ ] `ApplePay.key.pem` is encrypted and restricted to the service account. The server retrieves the passphrase from a secret manager.
- [ ] Server presents the client certificate to `apple-pay-gateway.apple.com` and proves possession of the private key locally. Never transmit the private key.
- [ ] Cert hasn't expired (Merchant Identity Cert and Payment Processing Cert both expire — track separately)
- [ ] Cert matches the merchant ID in the request body (`merchantIdentifier`)
- [ ] `initiativeContext` matches a verified domain registered under the same merchant ID

## Pre-Production Checklist (MIG p.22)

- [ ] curl test against `apple-pay-gateway-cert.apple.com` succeeds (sandbox) and `apple-pay-gateway.apple.com` succeeds (production)
- [ ] Button renders on Safari (Mac, iOS, iPadOS, visionOS)
- [ ] Button renders on Chrome / Edge / Firefox via JS SDK 1.2.0+ (third-party browser scan-to-pay)
- [ ] Sandbox flow exercised end-to-end with sandbox tester + sandbox FPANs
- [ ] Payments team verified the live flow on multiple devices under an approved test plan
- [ ] `applePayCapabilities()` decision tree exercised: `paymentCredentialsAvailable` (primary), `paymentCredentialStatusUnknown` (visible), `paymentCredentialsUnavailable` (offered, not default), `applePayUnsupported` (hidden)
- [ ] Error paths via `ApplePayError` exercised (shipping, contact, coupon)
- [ ] Recurring / automatic / deferred variants tested if applicable
- [ ] Disbursement flow tested if `supportsInstantFundsOut` is in your capabilities
- [ ] AUG parity verified across every page that shows a payment method
- [ ] Privacy statement on the website (the HIG: "All websites that offer Apple Pay must include a privacy statement")
- [ ] Cert renewal calendar entries set 30 days before each cert's expiry (both certificates expire every 25 months; domain verification expires with your SSL certificate)

## Resources

**MIG**: pp.10–11 (cert + domain + curl test), pp.12–14 (sheet + validation), pp.13–17 (request + events), pp.18–19 (variants + tokens), p.22 (testing), p.27 (web sequence diagram), p.28 (PSP-hosted sequence)

**WWDC**: 2020-10662 (button, automatic style), 2021-10092 (redesigned sheet, JS SDK button, coupon, shipping date ranges), 2022-10041 (multi-merchant, automatic-reload, order tracking), 2023-10114 (Apple Pay Later merchandising, deferred, disbursements), 2024-10108 (third-party browser, JS SDK 1.2.0, applePayCapabilities, web disbursements, MCC)

**Tech Talks**: 111381 (Get started with Apple Pay on the Web — operational walkthrough)

**Docs**: /applepayontheweb, /applepayontheweb/configuring-your-environment, /applepayontheweb/setting-up-your-server, /applepayontheweb/maintaining-your-environment, /applepayontheweb/apple-pay-js-api, /applepayontheweb/payment-request-api, /applepayontheweb/applepaysession, /applepayontheweb/providing-merchant-validation, /applepayontheweb/checking-for-apple-pay-availability, /apple-pay/acceptable-use-guidelines-for-websites

**Sample**: applepaydemo.apple.com (interactive)

**Skills**: apple-pay-web-ref (API surface), apple-pay (native counterpart for shared concepts), apple-pay-vs-iap (boundary), payments-diag (cert + domain failure modes), axiom-design/hig (button placement)
