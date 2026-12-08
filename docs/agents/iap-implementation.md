# iap-implementation

Implements complete StoreKit 2 IAP solution following testing-first workflow with StoreKit configuration, centralized StoreManager, transaction handling, subscription management, and restore purchases.

## How to Use This Agent

**Natural language (automatic triggering):**
- "Implement in-app purchases for my app"
- "Add subscription support with monthly and annual plans"
- "Set up StoreKit 2 for consumable purchases"
- "Add premium upgrade to my app"
- "Implement restore purchases"

**Explicit command:** none — this agent writes code and is reached by asking for it in natural language. To *review* existing IAP code instead, use [`/axiom:audit iap`](/commands/integration/audit-iap).

## What It Implements

1. **StoreKit Configuration** – .storekit file for local testing
2. **StoreManager** – Centralized purchase management
3. **Transaction Listener** – Handles renewals, Family Sharing, offer codes
4. **Transaction Verification** – Secure verification against fraud
5. **Purchase Flows** – Buy, restore, subscription management
6. **Purchase UI** – Custom purchase buttons or StoreKit views, plus a Restore Purchases button
7. **Testing Instructions** – How to test before App Store submission

## Implementation Phases

### Phase 1: Requirements Gathering
- Product types (consumable, non-consumable, subscription)
- Product IDs
- Server backend integration needs
- Subscription details (tiers, free trials, etc.)

### Phase 2: StoreKit Configuration
- Create .storekit file with product definitions
- Configure pricing and subscription groups
- Set up for local testing

### Phase 3: Core Implementation
- Centralized StoreManager with purchase logic
- Transaction listener for background updates
- Verification and entitlement granting
- Restore purchases functionality

### Phase 4: Purchase UI and Subscriptions
- Custom purchase buttons or StoreKit views (`StoreView`, `SubscriptionStoreView`)
- Subscription status handling, if you sell subscriptions
- Restore Purchases button

### Phase 5: Testing Instructions
- Local testing with the `.storekit` file, then sandbox, TestFlight, and production

## Related

- [in-app-purchases](/skills/integration/in-app-purchases) – Complete StoreKit 2 implementation guide
- [storekit-ref](/reference/storekit-ref) – Comprehensive StoreKit 2 API reference
- [iap-auditor](/agents/iap-auditor) – Audit existing IAP implementations
