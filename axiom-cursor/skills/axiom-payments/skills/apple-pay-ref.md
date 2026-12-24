# Apple Pay — PassKit API Reference

API surface for native Apple Pay across iOS, iPadOS, macOS, Catalyst, visionOS, and watchOS. For the discipline (when/how/why), see `apple-pay.md`. For web, see `apple-pay-web-ref.md`.

## Core Classes

| Class | Role | Available on |
|-------|------|--------------|
| `PKPaymentAuthorizationController` | Headless controller; preferred entry point. Used with a delegate. | iOS, iPadOS, macOS, Catalyst, visionOS, watchOS |
| `PKPaymentAuthorizationViewController` | UIKit/AppKit view controller form. | iOS, iPadOS, macOS, Catalyst, visionOS (not watchOS) |
| `PKPaymentRequest` | The request object describing the purchase. | All Apple Pay platforms |
| `PKPayment` | Payload returned in `didAuthorizePayment`. Contains `token`, `billingContact`, `shippingContact`, `shippingMethod`. | All |
| `PKPaymentToken` | The encrypted blob wrapper; contains `paymentMethod`, `transactionIdentifier`, `paymentData`. | All |
| `PKContact` | Address + name + phone + email container. | All |
| `PKPaymentMethod` | Display info: `displayName`, `network`, `type` (debit/credit/prepaid/store/eMoney). | All |

## Delegate Protocols

| Protocol | Methods (selected) |
|----------|-------------------|
| `PKPaymentAuthorizationControllerDelegate` | `paymentAuthorizationController(_:didAuthorizePayment:handler:)`, `paymentAuthorizationController(_:didSelectShippingContact:handler:)`, `paymentAuthorizationController(_:didSelectShippingMethod:handler:)`, `paymentAuthorizationController(_:didSelectPaymentMethod:handler:)`, `paymentAuthorizationController(_:didChangeCouponCode:handler:)` (not watchOS), `paymentAuthorizationController(_:didRequestMerchantSessionUpdate:)` (Mac/Catalyst), `paymentAuthorizationControllerDidFinish(_:)`, `presentationWindow(for:)` (**required** on macOS, Mac Catalyst and visionOS — the conformance doesn't compile there without it) |
| `PKPaymentAuthorizationViewControllerDelegate` | Same callbacks, scoped to view-controller form |

All change callbacks deliver an *update* type (`PKPaymentRequestShippingContactUpdate`, `PKPaymentRequestShippingMethodUpdate`, `PKPaymentRequestPaymentMethodUpdate`, `PKPaymentRequestCouponCodeUpdate`) carrying refreshed summary items + errors. Per the header, the sheet sends no further callbacks (except `paymentAuthorizationControllerDidFinish`) until you call the handler.

## Payment-Request Variants

Set **at most one** on a `PKPaymentRequest` (the header says each "cannot be used simultaneously" with the other three; none is available on watchOS):

| Property | Type | Use case |
|----------|------|----------|
| `recurringPaymentRequest` | `PKRecurringPaymentRequest` | Subscriptions at fixed intervals (regular or trial billing cycle) |
| `automaticReloadPaymentRequest` | `PKAutomaticReloadPaymentRequest` | Auto top-up at threshold (transit, store-card balance) |
| `deferredPaymentRequest` | `PKDeferredPaymentRequest` | Hotel / pre-order / car rental (free-cancellation period + bill-on date) |
| `multiTokenContexts` | `[PKPaymentTokenContext]` | Multi-merchant in one sheet (e.g. travel-booking) |

`applePayLaterAvailability` (`PKPaymentRequest.ApplePayLaterAvailability`) is separate from that exclusivity: it defaults to `.available` and is an opt-out — `.unavailable(.itemIneligible)` or `.unavailable(.recurringTransaction)`.

`PKDisbursementRequest` is a *separate* request type (not a property of `PKPaymentRequest`) for funds-out flows; pair with `PKInstantFundsOutFeeSummaryItem` for fee disclosure.

## Merchant Information

| Property | Type | Purpose |
|----------|------|---------|
| `merchantIdentifier` | `String` | `merchant.com.example.foo` reverse-DNS form |
| `merchantCapabilities` | `PKMerchantCapability` | `.threeDSecure`, `.credit`, `.debit`, `.emv` (option-set) |
| `merchantCategoryCode` | `PKPaymentRequest.MerchantCategoryCode` | ISO 18245 four-digit MCC (WWDC24); set when supported card types vary by category |
| `attributionIdentifier` | `String?` | Header annotates only iOS (26); the property compiles on every PassKit platform. Identifies the "inline provisioning" partner whose app led to a Wallet pass being added |
| `isDelegatedRequest` | `Bool` | From 26.4. True when your app presents the sheet as an Apple Pay delegate on behalf of another merchant; requires the `com.apple.developer.in-app-payments-delegate` entitlement |
| `applicationData` | `Data?` | Hash committed into the payment token's `header.applicationData`; opaque to Apple |

## Networks and Capabilities

```swift
request.supportedNetworks: [PKPaymentNetwork]
request.merchantCapabilities: PKMerchantCapability    // .threeDSecure, .credit, .debit, .emv
request.supportedCountries: Set<String>?              // ISO 3166 2-letter
request.countryCode: String                           // your merchant's country
request.currencyCode: String                          // ISO 4217 3-letter
```

| `PKPaymentNetwork` | Coverage |
|--------------------|----------|
| `.visa`, `.masterCard`, `.amex`, `.discover` | Global |
| `.chinaUnionPay` | Mainland China |
| `.interac` | Canada |
| `.eftpos` | Australia |
| `.electron`, `.maestro`, `.vPay` | Europe (Visa / Mastercard variants) |
| `.JCB` | Japan |
| `.mada` | Saudi Arabia |
| `.idCredit`, `.quicPay` | Japan domestic |

Use `PKPaymentRequest.availableNetworks()` to query device-supported networks at runtime instead of hard-coding.

`unsupportedPrimaryAccountIdentifiers: [String]` `OS27` (iOS/macOS/watchOS/visionOS 27) — primary account identifiers excluded from funding the payment; per the header, for merchants who are also the card issuer, to prevent self-funding scenarios.

**Bancomat (Italy)**: use `.pagoBancomat`. `.bancomat` is deprecated in its favor (since iOS 17).

## Summary Items

Order in `paymentSummaryItems` matters: the **last** item is the line displayed next to "Pay" on the sheet, with its label being the customer-facing business name.

| Type | Purpose |
|------|---------|
| `PKPaymentSummaryItem` | Generic line item (label, amount, type) |
| `PKRecurringPaymentSummaryItem` | Carries `intervalUnit`, `intervalCount`, `startDate`, `endDate` |
| `PKDeferredPaymentSummaryItem` | Carries `deferredDate` (when payment will occur) |
| `PKAutomaticReloadPaymentSummaryItem` | Carries `thresholdAmount` |
| `PKDisbursementSummaryItem` | For funds-out flows |
| `PKInstantFundsOutFeeSummaryItem` | Fee line for instant disbursement |

Summary item `type` is `.final` (default) or `.pending` for unknown amounts (rideshare, post-pay). Pending items show "Pending" instead of the amount.

## Contact Fields

```swift
request.requiredBillingContactFields: Set<PKContactField>
request.requiredShippingContactFields: Set<PKContactField>
```

`PKContactField` cases: `.postalAddress`, `.name`, `.phoneNumber`, `.emailAddress`, `.phoneticName`.

**Privacy discipline:** request only what fulfilment needs. Per the header, billing contact supports only postal address; request every other field through `requiredShippingContactFields`.

**Deprecated** (iOS 11+, do not use): `requiredBillingAddressFields`, `requiredShippingAddressFields`, `PKAddressField` enum.

### Pre-populating known contacts

```swift
request.billingContact = existingBillingContact   // PKContact
request.shippingContact = existingShippingContact // PKContact
```

Skips the fields the user has already provided in your account flow.

## Shipping

```swift
request.shippingMethods: [PKShippingMethod]
request.shippingType: PKShippingType
request.shippingContactEditingMode: PKShippingContactEditingMode
```

| `PKShippingType` | Sheet language |
|------------------|----------------|
| `.shipping` (default) | "Shipping" / "Ship to" |
| `.delivery` | "Delivery" |
| `.storePickup` | "Pickup" |
| `.servicePickup` | "Service pickup" |

`PKShippingContactEditingMode`: `.available` (default — user can edit), `.storePickup` (read-only — for in-store pickup, see `/passkit/displaying-a-read-only-pickup-address`).

### `PKDateComponentsRange` (WWDC21)

Use on `PKShippingMethod.dateComponentsRange` to express delivery windows. Carries `startDateComponents` and `endDateComponents` plus calendar metadata so the payment sheet can render localized ranges:

```swift
let arriving = PKDateComponentsRange(
    start: DateComponents(year: 2026, month: 5, day: 5),
    end: DateComponents(year: 2026, month: 5, day: 7)
)!
let method = PKShippingMethod(label: "Standard", amount: 5.99)
method.dateComponentsRange = arriving
method.detail = "Arrives May 5–7"
```

## Coupon Codes (WWDC21)

```swift
request.supportsCouponCode = true
request.couponCode = "SUMMER10"   // optional: a valid code already applied to this request
```

`supportsCouponCode` is what shows the entry field; neither property exists on watchOS.

Implement `paymentAuthorizationController(_:didChangeCouponCode:handler:)` to validate and respond with an updated summary or `paymentCouponCodeInvalidError(localizedDescription:)` / `paymentCouponCodeExpiredError(localizedDescription:)`.

## Errors

`PKPaymentError` is the error type. Construct via convenience class methods on `PKPaymentRequest`:

| Constructor | Use |
|-------------|-----|
| `paymentBillingAddressInvalidError(withKey:localizedDescription:)` | Bad billing field (use `CNPostalAddressKey` constants for `key`) |
| `paymentShippingAddressInvalidError(withKey:localizedDescription:)` | Bad shipping field |
| `paymentShippingAddressUnserviceableError(withLocalizedDescription:)` | Address valid but you don't ship there |
| `paymentContactInvalidError(withContactField:localizedDescription:)` | Bad name/email/phone — pass `PKContactField` |
| `paymentCouponCodeInvalidError(localizedDescription:)` | Coupon malformed |
| `paymentCouponCodeExpiredError(localizedDescription:)` | Coupon past expiry |

Errors flow back via the `update.errors` array on each change callback's update object, or via `PKPaymentAuthorizationResult(status: .failure, errors: [...])` on the final auth.

## SwiftUI Buttons (WWDC22)

| View | Purpose |
|------|---------|
| `PayWithApplePayButton(_:action:)` | Initiates Apple Pay; uses system styling (`_PassKit_SwiftUI`) |
| `AddPassToWalletButton(action:)` | Adds a `.pkpass` to Wallet (`_PassKit_SwiftUI`; see `wallet-passes.md`) |
| `VerifyIdentityWithWalletButton(_:action:)` | Identity verification via Wallet (`_PassKit_SwiftUI`; see `axiom-security (skills/digital-credentials.md)`) |

`AddOrderToWalletButton` is **not** a PassKit button — it lives in **FinanceKitUI** (iOS-only) and takes no `action:` closure. Its only initializer is `AddOrderToWalletButton(signedArchive: Data, onCompletion: @escaping (Result<FinanceStore.SaveOrderResult, Error>) -> Void)`. Style via `.addOrderToWalletButtonStyle(_:)` with `AddOrderToWalletButtonStyle` (`.black` / `.blackOutline`). See `wallet-orders.md`.

Modifiers:

```swift
PayWithApplePayButton(.buy) { ... }
    .payWithApplePayButtonStyle(.automatic)   // .black, .white, .whiteOutline, .automatic
    .frame(height: 45)
    .disabled(!canPay)
```

`PKPaymentButtonType`: `.plain`, `.buy`, `.setUp`, `.inStore`, `.donate`, `.checkout`, `.book`, `.subscribe`, `.reload`, `.addMoney`, `.topUp`, `.order`, `.rent`, `.support`, `.contribute`, `.tip`, `.continue` (case selection drives the button label localization).

`PKPaymentButtonStyle` (UIKit): `.white`, `.whiteOutline`, `.black`, `.automatic`.

## Payment Token Format

`PKPaymentToken.paymentData` is a UTF-8 JSON dictionary with this shape:

```json
{
  "version": "EC_v1",                              // or "RSA_v1"
  "data": "<base64 encrypted payment data>",
  "signature": "<base64 detached PKCS #7 signature>",
  "header": {
    "publicKeyHash": "<base64 SHA-256 of merchant public key>",
    "transactionId": "<hex>",

    // EC_v1 only:
    "ephemeralPublicKey": "<base64 X.509 encoded key>",

    // RSA_v1 only:
    "wrappedKey": "<base64 symmetric key wrapped with merchant RSA public key>",

    // Optional, both versions:
    "applicationData": "<hex SHA-256 of original PKPaymentRequest.applicationData>"
  }
}
```

| Field | Notes |
|-------|-------|
| `signature` | Detached PKCS #7 envelope (not a raw ECDSA / RSA signature). Algorithm and signing certificate live inside the CMS structure. |
| `version` | `EC_v1` for ECC-encrypted (most regions); `RSA_v1` for RSA-encrypted (used where ECC is unavailable due to regulation, e.g. mainland China). |
| `applicationData` | SHA-256 hash of `PKPaymentRequest.applicationData`. Omitted from the header if the original property was nil. Use to bind the token to a specific order ID. |
| `wrappedKey` | RSA_v1 only. Symmetric key wrapped with your RSA public key; unwrap with your RSA private key. |
| `ephemeralPublicKey` | EC_v1 only. X.509-encoded ephemeral public key bytes, Base64. |

### Verification + decryption

Per `/passkit/payment-token-format-reference`:

1. **Verify the signature.** The signature is over `ephemeralPublicKey || data || transactionId || applicationData` (EC_v1) or `wrappedKey || data || transactionId || applicationData` (RSA_v1). Validate the X.509 chain to Apple Root CA — G3, check the marker OIDs (`1.2.840.113635.100.6.29` leaf, `1.2.840.113635.100.6.2.14` intermediate), and verify CMS signing time is within 5 minutes of the transaction.
2. **Identify the merchant key** via `publicKeyHash` (matches the SHA-256 of your Payment Processing certificate's public key).
3. **Restore the symmetric key.** EC_v1: ECDH from `ephemeralPublicKey` + your private key, then NIST-style KDF. RSA_v1: unwrap `wrappedKey` with your RSA private key. Apple delegates the KDF specifics to `/passkit/restoring-the-symmetric-key`.
4. **Decrypt `data`.** EC_v1 uses **AES-256-GCM** (`id-aes256-GCM`); RSA_v1 uses **AES-128-GCM** (`id-aes128-GCM`). Both modes use a **16-null-byte IV with no associated authentication data (AAD)**.
5. **Verify uniqueness** of `transactionId` against your processed-payment store (5-minute window).
6. **Verify business fields** in the decrypted payload: `currencyCode`, `transactionAmount`, `applicationData` hash matches your stored request.

The decryption key never belongs on the device. Most merchants pass the encrypted blob through to the PSP; only self-decrypt if you're the merchant of record AND you generated the CSR yourself.

### Decrypted payment-data shape (selected keys)

| Key | Description |
|-----|-------------|
| `applicationPrimaryAccountNumber` | DPAN — the device-specific tokenized PAN |
| `applicationExpirationDate` | YYMMDD |
| `currencyCode` | ISO 4217 numeric, as string (preserves leading zeros) |
| `transactionAmount` | Number |
| `cardholderName` | Optional |
| `paymentDataType` | `"3DSecure"` or `"EMV"` |
| `paymentData` | Nested dict — `onlinePaymentCryptogram` + `eciIndicator` (3DSecure), or `emvData` + `encryptedPINData` (EMV; RSA_v1 only) |
| `authenticationResponses` | Multi-token requests only — list of submerchant cryptograms |
| `merchantTokenIdentifier` / `merchantTokenMetadata` | Merchant-token (MPAN) requests only |

`PKPaymentMethod.type`: `.unknown`, `.debit`, `.credit`, `.prepaid`, `.store`, `.eMoney`.

## In-App Sequence Diagram (MIG p.26)

```
[1]  Customer taps Apple Pay button
[2]  App constructs PKPaymentRequest
[3]  App presents PKPaymentAuthorizationController
[4]  System displays sheet
[5]  Customer interacts (shipping / coupon / method changes)
[6]  Each interaction → delegate change callback → app responds with update
[7]  Customer authenticates (Face/Touch/Optic ID)
[8]  System encrypts payment data with merchant's Payment Processing public key
[9]  System calls didAuthorizePayment with PKPayment (encrypted token + contacts)
[10] App POSTs token to merchant server
[11] Merchant server forwards to PSP (encrypted blob OR self-decrypted card data)
[12] PSP authorizes via acquirer / network / issuer
[13] PSP returns success/failure to merchant server
[14] Merchant server returns to app
[15] App calls completion handler with PKPaymentAuthorizationResult
[16] System dismisses sheet with result animation
[17] Optional: PKPaymentOrderDetails handoff to Wallet Orders surface
```

Steps 11–13 happen out-of-band over the merchant-controlled network path. Steps 7–9 are the trust boundary — Apple's public key is what protects the card data in transit between Wallet and the PSP.

## Apple Pay Later API (service discontinued)

Apple stopped offering new Apple Pay Later loans in June 2024. These symbols remain in the SDK without a deprecation, so use this section to recognize and remove them, not to adopt them. For installment promotion, use `ApplePayMerchandisingView` below.

| Type | Purpose |
|------|---------|
| `PKPayLater.validate(amount:currency:) async -> Bool` | Whether the amount qualifies for Pay Later merchandising. Unavailable on macOS, Mac Catalyst, tvOS and watchOS |
| `PKPayLaterView(amount:currency:)` (UIKit) / `PayLaterView(amount:currency:)` (SwiftUI, `_PassKit_SwiftUI`) | Pre-checkout merchandising surface; take `Decimal` + `Locale.Currency`. Same platform exclusions as `validate` |
| `PKPaymentRequest.applePayLaterAvailability` | `.available` / `.unavailable(Reason)` |

The C function `PKPayLaterValidateAmount` in `PKPayLaterValidator.h` is `NS_REFINED_FOR_SWIFT` — calling it by that name from Swift fails with `cannot find 'PKPayLaterValidateAmount' in scope`. The PassKit overlay's `PKPayLater.validate(amount:currency:)` is the Swift entry point.

Leaving `applePayLaterAvailability` in existing requests is harmless. Remove `PKPayLaterView` / `PayLaterView` from product and cart pages: they promote a loan customers can't get.

## ApplePayMerchandisingView `OS27`

`ApplePayMerchandisingView(amount:currency:region:action:style:partners:fallback:)` (SwiftUI, `_PassKit_SwiftUI`) is a separate pre-checkout view; its doc comment says it displays "Pay Later Promotional information". It takes `Decimal` + `Locale.Currency` + `Locale.Region` (the merchant's country), `partners` `.all` (default) / `.limited(partnerIdentifiers:)` / `.none`, and a `fallback` view shown when the content can't render. No region restriction is documented. **iOS/iPadOS only** — unavailable on macOS, Mac Catalyst, tvOS, watchOS and visionOS.

## watchOS

Use SwiftUI `PayWithApplePayButton` — it is available on watchOS (with `.payWithApplePayButtonStyle(_:)`). `WKInterfacePaymentButton` is the legacy WatchKit storyboard object; its header declares only `init(target:action:)`, with no label or style API. Delegate flow uses `PKPaymentAuthorizationController` (same as iOS) with these adaptations:

- **No shipping picker on the watch.** Resolve shipping pre-presentation; the watch sheet doesn't show shipping options.
- **Recommend short summary items.** Long lists scroll uncomfortably on a 41/45/49mm display.
- **Pairing model:** payment apps that ship for both iPhone and Watch should treat the iPhone app as the source of truth for setup; Watch app inherits merchant ID / capability via App Group sharing if needed.

On watchOS the button label is `PayWithApplePayButtonLabel` (`.plain`, `.buy`, `.setUp`, `.inStore`, `.donate`, …), the same type as on iOS. There is no `PKPaymentButtonLabel` type. Coupon codes, multi-token contexts, and the recurring / automatic-reload / deferred request variants are unavailable on watchOS.

## visionOS

The payment-sheet API matches iOS, except that `presentationWindow(for:)` is a **required** `PKPaymentAuthorizationControllerDelegate` method on visionOS (as on macOS and Mac Catalyst), so an iOS delegate without it fails with `does not conform to protocol 'PKPaymentAuthorizationControllerDelegate'`. The `request:onPaymentAuthorizationChange:` form of `PayWithApplePayButton` needs no delegate; with the `action:` form, your closure presents a `PKPaymentAuthorizationController`, whose delegate still needs `presentationWindow(for:)`. `PKPayLaterView` / `PayLaterView` are available; `ApplePayMerchandisingView` `OS27` is iOS-only and fails with `'ApplePayMerchandisingView' is unavailable in visionOS`. Auth modality is **Optic ID** (or device passcode).

## Capability Detection (Static)

```swift
PKPaymentAuthorizationController.canMakePayments() -> Bool
PKPaymentAuthorizationController.canMakePayments(usingNetworks:) -> Bool
PKPaymentAuthorizationController.canMakePayments(usingNetworks:capabilities:) -> Bool
```

`canMakePayments()` checks that the device can make payments and the user isn't restricted; it doesn't check card provisioning. `canMakePayments(usingNetworks:)` also requires that the user can pay with one of those networks. `canMakePayments(usingNetworks:capabilities:)` additionally filters by capability (e.g. `.threeDSecure`).

Web-side equivalent (for reference): `ApplePaySession.applePayCapabilities(merchantIdentifier)` / `ApplePaySession.canMakePayments()` — see `apple-pay-web-ref.md`.

## Application-Specific Data

```swift
request.applicationData: Data?  // hash signed into the token; opaque to Apple
```

Use to bind a payment to your app's order ID without leaking it through the encrypted blob. The data is cryptographically committed in the token; tampering invalidates the signature.

## Deprecations to Avoid

| Deprecated | Replacement |
|------------|-------------|
| `requiredShippingAddressFields` | `requiredShippingContactFields` |
| `requiredBillingAddressFields` | `requiredBillingContactFields` |
| `PKAddressField` enum | `PKContactField` |
| `billingAddress` / `shippingAddress` properties | `billingContact` / `shippingContact` |
| `PKShippingContactEditingMode.enabled` | `PKShippingContactEditingMode.available` |
| Legacy per-pod merchant validation hosts (`apple-pay-gateway-nc-pod1.apple.com`, etc.), no longer in Apple's server allowlist | `apple-pay-gateway.apple.com` (production), `apple-pay-gateway-cert.apple.com` (sandbox), `cn-` prefixed for China |
| `canMakePaymentsWithActiveCard()` (web) — superseded, not marked deprecated in Apple's docs | `ApplePaySession.applePayCapabilities(merchantIdentifier)` (WWDC24) |

## Resources

**MIG**: pp.13–17 (request + delegates), pp.18–19 (variants + merchant tokens), pp.20–21 (token format + auth), p.26 (sequence diagram)

**WWDC**: 2020-10662 (button types, automatic style), 2021-10092 (coupon codes, date ranges), 2022-10041 (multi-merchant, SwiftUI buttons, MCC), 2023-10114 (Apple Pay Later, deferred, disbursements), 2024-10108 (third-party browser, applePayCapabilities, MCC)

**Docs**: /passkit, /passkit/pkpaymentrequest, /passkit/pkpayment, /passkit/pkpaymenttoken, /passkit/pkpaymentauthorizationcontroller, /passkit/pkpaymentnetwork, /passkit/pkcontactfield, /passkit/pkshippingmethod, /passkit/payment-token-format-reference, /passkit/displaying-a-read-only-pickup-address

**Skills**: apple-pay (discipline), apple-pay-web-ref (web API surface), wallet-orders (PKPaymentOrderDetails handoff), payments-diag (token / merchant-validation failure modes)
