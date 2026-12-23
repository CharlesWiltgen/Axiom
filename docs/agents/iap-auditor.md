# iap-auditor

Automatically audits in-app purchase code to find both known anti-patterns and missing/incomplete patterns that cause revenue loss, App Store rejections, and customer support load.

## How to Use

**Natural language (automatic triggering):**
- "Can you review my in-app purchase implementation?"
- "I'm having issues with subscription renewals"
- "Audit my StoreKit 2 code"
- "Check if I'm handling transactions correctly"
- "My restore purchases isn't working properly"

**Explicit command:**
```bash
/axiom:audit iap
```

## What It Does

Maps your IAP architecture (StoreKit version, product types, centralization pattern, transaction lifecycle coverage), then detects and reasons about:

### Critical (Revenue or Rejection Risk)
- **Missing transaction.finish()** – Transactions stuck in queue, re-delivered every launch
- **Missing VerificationResult checks** – Fraudulent receipts granted entitlements
- **Missing Transaction.updates listener** – Renewals, Family Sharing, offer codes silently lost
- **Missing restore functionality** – Guideline 3.1.1 rejection when the app sells non-consumables or subscriptions

### High (Subscriber UX and Store Policy)
- **Missing subscription terms display** – Guideline 3.1.2(c) rejection
- **Missing loot box odds disclosure** – Guideline 3.1.1 rejection
- **Partial subscription state coverage** – The app doesn't explain a payment problem to grace period users, or the lost access to billing retry users
- **Subscription status read but not observed mid-session** – One-shot read at launch misses mid-session expiry / renewal; users see stale Pro state until relaunch
- **Missing promoted-purchase handler** – A StoreKit 1 class adopts `SKPaymentTransactionObserver` without `paymentQueue(_:shouldAddStorePayment:for:)`, or a StoreKit 2 app with promoted IAPs listed has no `PurchaseIntent.intents` consumer; promoted IAPs from the App Store product page silently fail
- **Missing intro offer eligibility check** – Ineligible users charged full price after seeing intro pricing
- **Missing StoreKit configuration file** – No local testing; every change requires App Store Connect round-trip
- **Hardcoded prices** – Wrong currency shown to international users

### Medium (Architecture and Coverage)
- **Missing appAccountToken** – Server cannot tie transactions to user accounts
- **Scattered purchase calls** – No centralized StoreManager; duplicated verification logic
- **Missing offer code / promotional offer handling** – Marketing campaigns fail silently
- **Missing Family Sharing handling** – Shared entitlements granted or blocked incorrectly
- **Missing refund handling** – Revoked entitlements remain active
- **Missing IAP tests** – Regressions reach production
- **Generic error messaging** – Users can't self-resolve (parental controls, region mismatch)
- **Missing export compliance declaration** – App Store Connect asks the export compliance questions on every upload

### Compound Findings
Findings that intersect carry elevated severity — e.g., missing `finish()` + missing `Transaction.updates` listener means the transaction queue fills permanently; missing verification + no server-side validation means full client-side entitlement bypass.

### Health Score
Overall IAP health: **READY / NEEDS WORK / NOT READY** based on rejection-risk patterns, revenue-risk patterns, subscription state coverage, server validation presence, and test coverage.

## Related

- [in-app-purchases](/skills/integration/in-app-purchases) – Complete StoreKit 2 implementation guide
- [storekit-ref](/reference/storekit-ref) – StoreKit 2 API reference
- [iap-implementation](/agents/iap-implementation) – Use to implement full IAP flow when starting fresh
- [security-privacy-scanner](/agents/security-privacy-scanner) – Use for adjacent receipt-validation security concerns
