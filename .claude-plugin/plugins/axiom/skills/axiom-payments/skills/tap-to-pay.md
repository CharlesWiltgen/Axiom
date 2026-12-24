# Tap to Pay on iPhone — ProximityReader + PSP Onboarding

**You MUST use this skill for ANY contactless payment acceptance on iPhone.** Tap to Pay on iPhone replaces external card readers — no terminals, no Bluetooth dongles. The ProximityReader integration is only part of the work; **the rest is PSP onboarding**, which Apple's documentation barely mentions. Start it early, because you can't ship without it.

For card provisioning *into* Wallet (issuer / bank apps) see `wallet-extensions-ref.md` (issuer / bank scope only). For Wallet pass NFC reads at point-of-sale (loyalty cards), this skill covers them — `accepting-loyalty-passes` is part of the ProximityReader surface; the pass-side schema lives in `wallet-passes.md` § "NFC Payloads".

## What Tap to Pay Actually Is

Tap to Pay on iPhone uses the iPhone's NFC + Secure Element to accept:

- **Contactless credit / debit cards** (most issuers in supported regions)
- **Apple Pay** (from the customer's iPhone or Apple Watch)
- **Other smartphone digital wallets** (Google Pay, Samsung Pay, etc.)
- **NFC-enabled loyalty cards** in Apple Wallet — independently of payment, alongside payment, or instead of payment

Hardware requirement: **iPhone XS or later**, which every iPhone that runs iOS 26 meets. The framework compiles for iPadOS and Mac Catalyst, but **Tap to Pay on iPhone is available only on iPhone** — the HIG lists it as not supported in iPadOS, macOS, tvOS, visionOS or watchOS, and `PaymentCardReader.isSupported` checks the device model (not the OS version).

Region availability is gated. As of writing: US, UK, Australia, Canada, France, Italy, Netherlands, Germany, Czech Republic, Brazil, Taiwan, and others — Apple expands continuously. **Verify current regions** at `/tap-to-pay/regions` before committing to launch markets.

## The PSP-Onboarding Reality

You **cannot** ship Tap to Pay without a PSP relationship. Apple's docs gloss this over, so plan the PSP integration first. The PSP must be a participating, **Level 3–certified** provider; Tap to Pay itself follows the PCI MPoC standard (Level 2–certified payment kernels).

Three widely used participating PSPs — Apple's `/tap-to-pay/regions` page lists many more, per country:

| PSP | Region availability | SDK / framework | Capability flag |
|-----|---------------------|-----------------|------------------|
| **Stripe Terminal** | US, UK, Australia, Canada, FR, IT, NL, DE, CZ, IE, FI, ES, NZ + more | Stripe Terminal SDK (iOS) | Tap to Pay enabled on Stripe account, processor-side certification |
| **Adyen** | US, UK, AU, CA, EU markets | Adyen's Mobile solution for iOS (docs.adyen.com/point-of-sale/mobile-ios) | Contract addendum and pricing through your Adyen contact; Adyen has you request Apple's entitlement separately for TEST and LIVE |
| **Square** | US, UK, IE + more | Square Mobile Payments SDK | Tap to Pay capability enabled on Square seller account |

**Each PSP's SDK runs on top of ProximityReader** (or wraps it). You typically choose one PSP, get their SDK working with their backend, and let them handle the certification details for the regions they cover. Multi-PSP setups are unusual and add operational complexity (separate token issuance, separate failure paths).

PSP-side onboarding usually requires:

1. Approved merchant account in each region you'll launch
2. Tap to Pay capability formally enabled on that account (not always automatic)
3. PSP-specific certification tests (test transactions against PSP sandbox)
4. PSP-issued **token** for `linkAccount(using:)` — see "PaymentCardReader Lifecycle" below

> **Decision rule:** before spending engineering time on ProximityReader integration, confirm in writing with your PSP that they support Tap to Pay in your target regions on your account type. PSP support varies by tier and account configuration.

## Entitlement Workflow — Quinn the Eskimo's Mental Model

Tap to Pay's entitlement is a **managed capability**: Apple has to approve it. Until then it isn't offered in Xcode's Signing & Capabilities tab; once granted, you can add it there or on the App ID. If a key you found in a blog post or in generated code never becomes available, it may not exist: Apple DTS engineer Quinn the Eskimo's "Determining if an entitlement is real" forum post shows how to check. The only real key here is `com.apple.developer.proximity-reader.payment.acceptance`; `com.apple.developer.proximity-reader.tap-to-pay` is not an entitlement.

| Step | Owner | What |
|------|-------|------|
| 1. Submit Tap to Pay request form | Org Account Holder | `developer.apple.com/contact/request/tap-to-pay-on-iphone/` — provide use case, region, PSP. **Org-level account; cannot be done from individual account.** |
| 2. Apple review | Apple | Predefined criteria; request it early, because some requests sit for weeks (see below) |
| 3. Receive **development entitlement** email | Apple → Account Holder | Adds the entitlement to your developer account; appears under "Additional Capabilities" for that App ID |
| 4. Enable Tap to Pay on iPhone capability on your App ID | Account Holder | In Certificates, IDs & Profiles → your App ID → Additional Capabilities |
| 5. Generate / refresh provisioning profile | Developer | New profile required; auto-managed signing handles this |
| 6. Add `com.apple.developer.proximity-reader.payment.acceptance = true` to entitlements file | Developer | XML Boolean key in `your_project.entitlements` |
| 7. Build, test on device | Developer | Cannot test in Simulator |
| 8. **Re-request distribution entitlement** | Org Account Holder | Reply to the original email — TestFlight + App Store submission requires the *distribution* entitlement, separate from dev. Have videos ready of the new-user, existing-user and checkout flows, filmed with a second device because the Tap to Pay screens don't show in a screen recording; payment providers say Apple asks for them |
| 9. Submit for App Review | Developer | App Review checks Tap to Pay flow against HIG + marketing guidelines |

### Common entitlement failure: "Submitted" with no response

Developers report requests that sit in "Submitted" for weeks. Apple publishes no turnaround time; Adyen tells its merchants that approval for live use can take up to several weeks. What to do:

1. Check the status: Certificates, Identifiers & Profiles → Identifiers → your App ID → **Capability Requests**
2. Reply to Apple's confirmation email and ask for the status. If that email never came, submit the request again (Apple DTS advice on the forums)
3. Still nothing: open an Apple Developer Support case with the request date, Team ID, bundle ID and entitlement key.

Request it at the start of the project, and don't promise a release date that depends on it.

### Extensions have their own App ID

If your app uses extensions (widgets, Siri intents, etc.) that also need Tap to Pay, don't assume the main app's approval covers them. Each extension signs with its own App ID, and Apple approves managed capabilities for an App ID or for the whole team. Name every bundle ID in the request, then check that the capability appears on each App ID.

## Configure Xcode

After receiving the entitlement (Step 3 above):

```xml
<!-- your_project.entitlements -->
<key>com.apple.developer.proximity-reader.payment.acceptance</key>
<true/>
```

If using auto-managed signing, Xcode handles the profile refresh automatically. If using manual signing:

1. Project → Signing & Capabilities → All
2. Deselect "Automatically manage signing"
3. Provisioning Profile → Download Profile → select the new ProximityReader profile

`Info.plist` does **not** need any Tap to Pay key. The entitlement file is the only declaration.

## Merchant Onboarding Flow

Before any tap, the merchant must accept Tap to Pay's terms and conditions. ProximityReader provides system UI for this; **don't roll your own T&C sheet**.

```dot
digraph onboarding {
    "App launch" [shape=ellipse];
    "isSupported?" [shape=diamond];
    "isAccountLinked()?" [shape=diamond];
    "Hide Tap to Pay UI\n(unsupported device)" [shape=box];
    "linkAccount(using: pspToken)" [shape=box];
    "Ready to accept payments" [shape=box];

    "App launch" -> "isSupported?";
    "isSupported?" -> "Hide Tap to Pay UI\n(unsupported device)" [label="false"];
    "isSupported?" -> "isAccountLinked()?" [label="true"];
    "isAccountLinked()?" -> "linkAccount(using: pspToken)" [label="false"];
    "isAccountLinked()?" -> "Ready to accept payments" [label="true"];
    "linkAccount(using: pspToken)" -> "Ready to accept payments" [label="merchant\naccepts T&C"];
}
```

| API | When |
|-----|------|
| `PaymentCardReader.isSupported` | Class property; check before showing the Tap to Pay button anywhere in your app |
| `isAccountLinked(using: token)` | Per-merchant check (`async throws -> Bool`); called every app launch + after account changes |
| `linkAccount(using: token)` | `async throws` — presents Apple's T&C sheet; merchant accepts (via Face ID / Touch ID confirmation) |
| `relinkAccount(using: token)` | `async throws` — re-accepts the T&C under a different Apple Account (e.g. a shared device); the PSP token must permit relinking |

The `token` is a **PSP-issued** authentication token; you obtain it from your PSP's API at runtime. It's not a static value you embed at build time.

### HIG: Always offer the Tap to Pay button — even during configuration

Don't hide the button while configuration is in progress. From the HIG:

> "Make sure the Tap to Pay on iPhone checkout option is available even if configuration is continuing in the background. Merchants must always be able to select the Tap to Pay on iPhone checkout option in a checkout flow."

If the merchant taps Tap to Pay before configuration completes:

- Show **determinate** progress indicator if `PaymentCardReader.Event.updateProgress` events are flowing
- Show **indeterminate** progress otherwise
- Block the actual transaction until the session is ready, but never block the *button*

### Educate merchants — `ProximityReaderDiscovery`

Apple ships a **pre-built tutorial UI** via `ProximityReaderDiscovery`. Use it instead of building your own:

> "You can build your app's tutorial using Apple-approved assets from the Tap to Pay on iPhone marketing guidelines, or you can use the ProximityReaderDiscovery API to provide a pre-built merchant education experience. Apple ensures that the API is up to date and is localized for the merchant's region."

Surface the tutorial:

- After T&C acceptance (first-launch flow)
- In Settings → Help / Tutorial
- After repeated failed taps (proactive help)

## PaymentCardReader Lifecycle

Apple's API surface is small but has one critical discipline rule.

### Step 1 — Create the reader (at app launch)

```swift
var options = PaymentCardReader.Options()
options.returnReadResultImmediately = true   // see Step 3
let reader = PaymentCardReader(options: options)
```

`PaymentCardReader` conforms to `Sendable` — safe to pass between actors / tasks.

### Step 2 — Prepare on launch AND on each foregrounding

```swift
let session = try await reader.prepare(using: pspToken)
```

> "**You need to perform a subsequent configuration each time your app becomes frontmost.** To minimize potential wait times, prepare the feature as soon as your app starts and immediately after each transition to the foreground." — Tap to Pay HIG

Don't skip `prepare()` on a foreground transition: Apple's docs say the current session ends when your app goes into the background, so set any stored session to `nil` then and call `prepare(using:)` every time the app returns to the foreground. Wire `prepare()` into your `scenePhase == .active` handler.

`prepare(using:updateHandler:)` (legacy signature) is **deprecated**. Use `prepare(using:)` returning `PaymentCardReaderSession`, and observe the `events` async stream for progress.

### Step 3 — Observe events

```swift
for await event in reader.events {
    switch event {
    case .updateProgress(let percent):       // Int 1–100
        progressFraction = Double(percent) / 100.0
    case .readyForTap:
        isReadyForTap = true                  // the reader is ready for a card
    default:
        break                                 // card-read and PIN events, below
    }
}
```

`PaymentCardReader.Event` carries both configuration state (`updateProgress`, `notReady`) and per-read state while the system sheet is up: `readyForTap`, `cardDetected`, `removeCard`, `readCompleted`, `readRetry`, `readCancelled`, `readNotCompleted`, `pinEntryRequested`, `pinEntryCompleted`, `userInterfaceDismissed`. The read's *result* still arrives from the `PaymentCardReaderSession` call (`readPaymentCard(_:)` returns or throws); use events for UI and analytics.

Set `returnReadResultImmediately = true` on `PaymentCardReader.Options` before creating the reader (Step 1) to get the `PaymentCardReadResult` **before** the system UI finishes its checkmark animation and closes, so PSP processing starts sooner. The default is `false`.

### Step 4 — Read payment

```swift
let request = PaymentCardTransactionRequest(amount: amount, currencyCode: "USD", for: .purchase)
let result = try await session.readPaymentCard(request)
```

Send `result.paymentCardData` (Base64, encrypted) to your PSP immediately — Apple's docs say the encrypted data is valid for only 60 seconds. PSP SDKs typically wrap this. The encrypted payment data is then routed via the PSP's network for authorization (same downstream as Apple Pay — the PSP decrypts and presents to acquirer / network / issuer).

### Step 5 — Complete the UI

The system displays its own success / failure animation. Your app shows the post-transaction receipt screen.

## Checkout UX (HIG)

| Rule | Detail |
|------|--------|
| **Tap to Pay button label** | "Tap to Pay on iPhone" (preferred) or "Tap to Pay" (space-constrained). **Never** include the Apple logo. **Never** abbreviate further. |
| **Optional icon** | SF Symbols `wave.3.right.circle` or `wave.3.right.circle.fill`. Tap to Pay marketing guidelines have approved alternatives. |
| **Always offer** | Even while configuration is in progress (see above) |
| **Progress indicator** | Determinate when `updateProgress` events available; indeterminate otherwise |
| **Pre-payment actions** | Tip, donation, additional line items — handle before launching the read |
| **Result display** | Wait for PSP authorization (can take seconds); show clear success / failure UI |
| **Decline reasons** | Display PSP-provided reason ("insufficient funds", "fraud suspicion", "wrong PIN") in plain language |
| **SCA PIN request** | In SCA regions the issuing bank can request a PIN after receiving the transaction; show PIN entry (`capturePIN(using:cardReaderTransactionID:)`) instead of the result |
| **Offline PIN markets** | Some cards accept a PIN only through a chip reader, so the read is declined (Stripe reports `offline_pin_required`; it names the UK, Canada and Finland). Ask for another card or a phone wallet, or send a payment link; some PSPs add a PIN fallback |

## Non-Payment Uses

ProximityReader supports **card lookup without a charge** and **NFC pass reads independent of payment**. Uses: refund without receipt, store-card-on-file, loyalty pass scan.

### Card lookup without charging

Use `session.readPaymentCard(_:)` with a `PaymentCardVerificationRequest(currencyCode:for:)` (no amount; reason `.lookUp`, `.saveCard`, `.openTab` or `.other`) to:

- Add a card to a customer's file for future payments
- Look up a previous purchase by card identifier (refund without receipt)
- Verify a card matches a saved one (refund verification)

Ask your PSP whether and how it charges for reads without a payment.

### Loyalty / NFC pass reads from Wallet

`PaymentCardReaderSession` reads NFC passes from Wallet with a `VASRequest` — independently of, alongside, or instead of payment. Use cases:

- Stand-alone loyalty card scan at the start of checkout (`readVAS(_:)`)
- Combined "loyalty + payment" tap (one tap; `readPaymentCard(_:vasRequest:stopOnVASResult:)` returns both when `stopOnVASResult` is `false` and the tapped Wallet holds both; with `true` it returns whichever card was tapped)
- Loyalty-only redemption (no transaction)

For the loyalty pass schema (`pass.json` `nfc` block), see `wallet-passes.md` § "NFC Payloads".

### HIG: never label non-payment actions "Tap to Pay"

> Use generic labels — **"Look Up"**, **"Verify"**, **"Refund"**, **"Store Card"** — for non-payment uses. **Never label non-payment actions as "Tap to Pay"**: the HIG forbids it, and App Review checks Tap to Pay flows against the HIG.

## Tap to Present ID (WWDC23) — Brief Cross-Reference

ProximityReader also supports reading **driver's licenses / state IDs** that customers have provisioned into Wallet — this is **Tap to Present ID**, not payment. The framework class is `MobileDocumentReader` (separate from `PaymentCardReader`), with its own async request API (`MobileDocumentReaderSession.requestDocument(_:)`).

Tap to Present ID is **out of scope for axiom-payments**. In-app Verify with Wallet, the Digital Credentials API, and identity document provider apps live in `axiom-security (skills/digital-credentials.md)`. The brief mention here is so that developers searching for "tap" + "iPhone" + "ID" land in the right neighborhood. See `tap-to-pay-ref.md` for the API-surface stub.

## Marketing Requirements

Apple's Tap to Pay on iPhone marketing guidelines require:

- Use only the Apple-approved assets from the Tap to Pay on iPhone Marketing Toolkit — no custom videos, illustrations or stock imagery
- Don't market Tap to Pay until it's in full general availability in your app, and use imagery for your region
- In marketing, always write "Tap to Pay on iPhone": don't shorten it to "Tap to Pay" or add "Apple" to the name
- Reference the **Contactless Symbol** correctly (an EMVCo trademark)
- Submit PR announcements that mention Tap to Pay on iPhone to Apple for review before publishing (reviews can take several weeks)

These rules apply to App Store listings, in-app onboarding, and external marketing. Separately, the HIG forbids the Apple logo in a Tap to Pay on iPhone button.

## Anti-Patterns

| Anti-Pattern | Why it fails | Fix |
|--------------|--------------|-----|
| Treating ProximityReader entitlement like a regular capability | Not offered in Xcode until Apple approves it | Submit Tap to Pay request form, wait for approval, then add it in Signing & Capabilities or on the App ID |
| Skipping `prepare()` on app foregrounding | The session ended when the app went to the background | Call `prepare(using:)` in `scenePhase == .active` |
| Building a custom "tap your card here" UI | System provides this UI; custom violates HIG and App Review | Let `readPaymentCard(_:)` present the system sheet |
| Using "Tap to Pay" label for refund / lookup actions | HIG violation | Use generic labels (Look Up, Verify, Refund, Store Card) |
| Including the Apple logo in the Tap to Pay button | HIG violation | Plain text label or wave-3-right icon, no logo |
| Roll-your-own T&C sheet | The system T&C is the only Apple-approved acceptance flow | Use `linkAccount(using:)` |
| Hard-coding PSP-specific UI assumptions | Couples to one PSP; breaks if you switch | Use ProximityReader events; PSP SDK overlays sit on top |
| Skipping the distribution-entitlement re-request | Dev entitlement works locally; TestFlight + App Store reject | Reply to original email when ready for distribution |
| Submitting Tap to Pay in a region where your PSP doesn't support it | App Review may approve but transactions fail in production | Confirm PSP region support in writing before launch |
| Using `prepare(using:updateHandler:)` | Deprecated | Use `prepare(using:)` + `events` async stream |
| Using the deprecated `reader.id` | `id` deprecated; surfaces in legacy code grep | Use `ObjectIdentifier(reader)`; `readerIdentifier` is the support identifier |

## PSP-Readiness Checklist

- [ ] PSP confirmed to support Tap to Pay in every launch region
- [ ] Merchant account approved with PSP for each region
- [ ] Tap to Pay capability flag set on PSP account (PSP-specific portal)
- [ ] PSP SDK integrated; non-Tap-to-Pay flows working first
- [ ] PSP token-issuance endpoint live (for `linkAccount` / `relinkAccount`)
- [ ] PSP sandbox transactions exercised end-to-end

## Entitlement-Request Checklist

- [ ] Tap to Pay request form submitted from Org Account Holder login
- [ ] Use case + region + PSP listed accurately on the form
- [ ] Development entitlement received and configured
- [ ] App ID has Tap to Pay capability enabled
- [ ] Provisioning profile refreshed
- [ ] `.entitlements` file contains `com.apple.developer.proximity-reader.payment.acceptance = true`
- [ ] **Distribution entitlement re-requested** before TestFlight or App Store submission
- [ ] Any extension that reads cards is named in the request, and its App ID shows the capability

## HIG-Compliance Checklist

- [ ] Tap to Pay button label is "Tap to Pay on iPhone" or "Tap to Pay"
- [ ] No Apple logo in the Tap to Pay button
- [ ] Button always offered (even during configuration)
- [ ] Progress indicator shown during configuration (determinate when `updateProgress` available)
- [ ] T&C presented inline via `linkAccount(using:)` — not a custom sheet
- [ ] Result UI clearly shows success / failure / decline reason
- [ ] Non-payment actions use generic labels (Look Up, Verify, Refund, Store Card)
- [ ] Merchant tutorial available (custom or via `ProximityReaderDiscovery`)
- [ ] Tutorial accessible from Settings / Help

## Resources

**Docs**: /proximityreader, /proximityreader/setting-up-the-entitlement-for-tap-to-pay-on-iphone, /proximityreader/adding-support-for-tap-to-pay-on-iphone-to-your-app, /proximityreader/paymentcardreader, /proximityreader/paymentcardreadersession, /proximityreader/accepting-loyalty-passes-from-wallet, /tap-to-pay/regions (countries + PSPs)

**HIG**: /design/human-interface-guidelines/tap-to-pay-on-iphone

**Marketing**: /tap-to-pay/marketing-guidelines (Marketing Guide and Toolkit)

**Entitlement Request Form**: /contact/request/tap-to-pay-on-iphone (Account Holder login required)

**WWDC**: 2022-10041 (Tap to Pay on iPhone overview), 2023-10114 (Tap to Present ID context), 2024-10108

**Apple-channel authority on managed entitlements**: Quinn the Eskimo (Apple DTS), "Determining if an entitlement is real" — Apple Developer Forums

**PSP docs (vendor-neutral surface)**: Stripe Terminal Tap to Pay, Adyen Tap to Pay, Square Mobile Payments SDK Tap to Pay

**Skills**: tap-to-pay-ref (API surface), wallet-passes (NFC pass schema for loyalty reads), payments-diag (entitlement-stuck patterns), apple-pay (sibling), axiom-shipping/app-review-guidelines (App Review section on Tap to Pay marketing), axiom-security/code-signing (managed-capability mental model)
