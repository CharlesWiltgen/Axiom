---
name: audit-iap
description: Scan StoreKit code for unfinished transactions, unchecked transaction verification, missing restore, and subscription tracking gaps
---

# /axiom:audit iap

Scan existing in-app purchase code for the defects that cost revenue or trigger App Store rejections.

## What This Command Does

Launches the **iap-auditor** agent, which reviews StoreKit code you already have. It does not write new purchase code — for that, ask for an IAP implementation and the **iap-implementation** agent takes over.

## What It Checks

1. **Missing `transaction.finish()`** – unfinished transactions are redelivered forever, and the purchase never completes for the user
2. **Missing `Transaction.updates` listener** – renewals, Ask to Buy approvals, and purchases made on another device never reach the app
3. **Unchecked transaction verification** – using a transaction without checking its `VerificationResult`
4. **Missing restore purchases** – an App Store review requirement for non-consumables and subscriptions
5. **Subscription status tracking** – renewals, expirations, and grace periods handled incompletely
6. **StoreKit testing gaps** – missing `.storekit` configuration, so purchase paths are never exercised before release

## Usage

```
/axiom:audit iap
```

In Cursor and Pi the command is `/axiom-audit iap`. In Codex, ask for the `axiom-audit-iap` skill. You can also just ask your assistant to check your in-app purchase code.

## Related

- [iap-auditor](/agents/iap-auditor) – The agent that powers this command
- [iap-implementation](/agents/iap-implementation) – Writes new StoreKit 2 purchase code; this command reviews code that already exists
