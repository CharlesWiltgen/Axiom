
# StoreKit 2 In-App Purchase Implementation

> **Selling physical goods, services, or accepting donations?** Use Apple Pay, not IAP. See `axiom-payments/skills/apple-pay-vs-iap.md` for the boundary rule. App Review will reject IAP for physical / service / donation products under §3.1.3(e) and §3.2.

**Purpose**: Guide robust, testable in-app purchase implementation
**StoreKit Version**: StoreKit 2
**iOS Version**: 26.4+ for commitment billing plans
**Context**: WWDC 2025-241, 2025-249, 2023-10013, 2021-10114, 2026-210, 2026-378

## When to Use This Skill

✅ **Use this skill when**:
- Implementing any in-app purchase functionality (new or existing)
- Adding consumable products (coins, hints, boosts)
- Adding non-consumable products (premium features, level packs)
- Adding auto-renewable subscriptions (monthly/annual plans)
- Debugging purchase failures, missing transactions, or restore issues
- Setting up StoreKit testing configuration
- Implementing subscription status tracking
- Adding promotional offers or introductory offers
- Server-side transaction validation
- Family Sharing support

❌ **Do NOT use this skill for**:
- StoreKit 1 (deprecated as of iOS 18.0) - this skill focuses on StoreKit 2
- App Store Connect product configuration (separate documentation)
- Pricing strategy or business model decisions

---

## ⚠️ Already Wrote Code Before Creating .storekit Config?

If you wrote purchase code before creating `.storekit` configuration, you have three options:

### Option A: Delete and Start Over (Strongly Recommended)

Delete all IAP code and follow the testing-first workflow below. This reinforces correct habits and ensures you experience the full benefit of .storekit-first development.

**Why this is best**:
- Validates that you understand the workflow
- Catches product ID issues you might have missed
- Builds muscle memory for future IAP implementations

### Option B: Create .storekit Config Now (Acceptable with Caution)

Create the `.storekit` file now with your existing product IDs. Test everything works locally. Document in your PR that you tested in sandbox first.

**Trade-offs**:
- ✅ Keeps working code
- ✅ Adds local testing capability
- ❌ Misses product ID validation benefit
- ❌ Reinforces testing-after pattern
- ❌ Requires extra vigilance in code review

**If choosing this path**: Create .storekit immediately, verify locally, and commit a note explaining the approach.

### Option C: Skip .storekit Entirely (Not Recommended)

Commit without `.storekit` configuration, test only in sandbox.

**Why this is problematic**:
- Teammates can't test purchases locally
- No validation of product IDs before runtime
- Harder iteration (requires App Store Connect)
- Missing documentation of product structure

**Bottom line**: Choose Option A if possible, Option B if pragmatic, never Option C.

---

## Core Philosophy: Testing-First Workflow

> **Best Practice**: Create and test StoreKit configuration BEFORE writing production purchase code.

### Why .storekit-First Matters

The recommended workflow is to create `.storekit` configuration before writing any purchase code. This isn't arbitrary - it provides concrete benefits:

**Immediate product ID validation**:
- Typos show up in the first local run, as products missing from the `Product.products(for:)` result (Xcode doesn't check ID strings at build time)
- Product configuration visible in project
- No App Store Connect dependency for testing

**Faster iteration**:
- Test purchases in simulator instantly
- No network requests during development
- Accelerated subscription renewal for testing

**Team benefits**:
- Anyone can test purchase flows locally
- Product catalog documented in code
- Code review includes purchase testing

**Common objections addressed**:

❓ **"I already tested in sandbox"** - Sandbox testing is valuable but comes later. Local testing with .storekit is faster and enables true TDD.

❓ **"My code works"** - Working code is great! Adding .storekit makes it easier for teammates to verify and maintain.

❓ **"I've done this before"** - Experience is valuable. The .storekit-first workflow makes experienced developers even more productive.

❓ **"Time pressure"** - Creating .storekit is a small one-time step, and every later purchase test runs without App Store Connect.

### The Recommended Workflow

```
StoreKit Config → Local Testing → Production Code → Unit Tests → Sandbox Testing
      ↓               ↓                ↓               ↓              ↓
   .storekit      Test purchases   StoreManager    Mock store    Integration test
```

**Why this order helps**:
1. **StoreKit Config First**: Defines products without App Store Connect dependency
2. **Local Testing**: Validates product IDs and purchase flows immediately
3. **Production Code**: Implements against validated product configuration
4. **Unit Tests**: Verifies business logic with mocked store responses
5. **Sandbox Testing**: Final validation in App Store environment

**Benefits of following this workflow**:
- Product IDs validated before writing code
- Faster development iteration
- Easier team collaboration
- Better test coverage

---

## Mandatory Checklist

Before marking IAP implementation complete, **ALL** items must be verified:

### Phase 1: Testing Foundation
- [ ] Created `.storekit` configuration file with all products
- [ ] Verified each product type renders correctly in StoreKit preview
- [ ] Tested successful purchase flow for each product in Xcode
- [ ] Tested purchase failure scenarios (simulated StoreKit errors, cancelled, Ask to Buy pending)
- [ ] Tested restore purchases flow
- [ ] For subscriptions: tested renewal, expiration, and upgrade/downgrade

### Phase 2: Architecture
- [ ] Centralized StoreManager class exists (single source of truth)
- [ ] StoreManager is observable (`@Observable` or `ObservableObject`), with one instance shared by every view
- [ ] Transaction observer listens for updates via `Transaction.updates`
- [ ] All transaction verification uses `VerificationResult`
- [ ] All transactions call `.finish()` after entitlement granted
- [ ] Product loading happens at app launch or before displaying store

### Phase 3: Purchase Flow
- [ ] Purchase uses `purchase(confirmIn:options:)` with UI context (a `UIScene` or a `UIViewController`), or SwiftUI's `purchase` environment action
- [ ] Purchase handles all `Product.PurchaseResult` cases (success, userCancelled, pending)
- [ ] Purchase verifies transaction signature before granting entitlement
- [ ] Purchase stores transaction receipt/identifier for support
- [ ] appAccountToken set for all purchases (if using server backend)

### Phase 4: Subscription Management (if applicable)
- [ ] Subscription status tracked via `Product.SubscriptionInfo.Status`
- [ ] Current entitlements checked via `Transaction.currentEntitlements(for:)`
- [ ] Renewal info accessed for expiration, renewal date, offer status
- [ ] Subscription views use ProductView or SubscriptionStoreView
- [ ] Win-back offers implemented for expired subscriptions
- [ ] Grace period (still entitled) and billing retry (not entitled) states handled

### Phase 5: Restore & Sync
- [ ] Restore purchases implemented (required by App Store Review)
- [ ] Restore uses `Transaction.currentEntitlements` or `Transaction.all`
- [ ] Family Sharing transactions identified (if supported)
- [ ] Server sync implemented (if using backend)
- [ ] Cross-device entitlement sync tested

### Phase 6: Error Handling
- [ ] Network errors handled gracefully (retries, user messaging)
- [ ] Invalid product IDs detected and logged
- [ ] Purchase failures show user-friendly error messages
- [ ] Transaction verification failures logged and reported
- [ ] Refund notifications handled (via App Store Server Notifications)

### Phase 7: Testing & Validation
- [ ] Unit tests verify purchase logic with a mock store that returns your own value types (`Product` and `Transaction` can't be constructed)
- [ ] Unit tests verify subscription status determination
- [ ] Integration tests with StoreKit configuration pass
- [ ] Sandbox testing with a Sandbox Apple Account completed
- [ ] TestFlight testing completed before production release

---

## Step 1: Create StoreKit Configuration (FIRST!)

**DO THIS BEFORE WRITING ANY PURCHASE CODE.**

### Create Configuration File

1. **Xcode → File → New → File from Template → StoreKit Configuration File**
2. **Save as**: `Products.storekit` (or your app name)
3. **Add to target**: ✅ (include in app bundle for testing)

### Add Products

Click "+" and add each product type:

#### Consumable
```
Product ID: com.yourapp.coins_100
Reference Name: 100 Coins
Price: $0.99
```

#### Non-Consumable
```
Product ID: com.yourapp.premium
Reference Name: Premium Upgrade
Price: $4.99
```

#### Auto-Renewable Subscription
```
Product ID: com.yourapp.pro_monthly
Reference Name: Pro Monthly
Price: $9.99/month
Subscription Group: Pro Tier
```

The group's name is not its ID. APIs that take a `groupID` need the identifier assigned to the group; read it from `product.subscription?.subscriptionGroupID` or App Store Connect.

### Test Immediately

1. **Run app in simulator**
2. **Scheme → Edit Scheme → Run → Options**
3. **StoreKit Configuration**: Select `Products.storekit`
4. **Verify**: Products load, purchases complete, transactions appear

---

## Step 2: Implement StoreManager Architecture

### Required Pattern: Centralized StoreManager

**All purchase logic must go through a single StoreManager.** No scattered `Product.purchase()` calls throughout app.

```swift
import StoreKit

@MainActor
final class StoreManager: ObservableObject {
    // Published state for UI
    @Published private(set) var products: [Product] = []
    @Published private(set) var purchasedProductIDs: Set<String> = []

    // Product IDs from StoreKit configuration
    private let productIDs = [
        "com.yourapp.coins_100",
        "com.yourapp.premium",
        "com.yourapp.pro_monthly"
    ]

    private var transactionListener: Task<Void, Never>?

    init() {
        // Start transaction listener immediately
        transactionListener = listenForTransactions()

        Task {
            await loadProducts()
            await updatePurchasedProducts()
        }
    }

    deinit {
        transactionListener?.cancel()
    }
}
```

**Why @MainActor**: Published properties must update on main thread for UI binding.

### Load Products (At Launch)

```swift
extension StoreManager {
    func loadProducts() async {
        do {
            // Load products from App Store
            let loadedProducts = try await Product.products(for: productIDs)

            // Update published property on main thread
            self.products = loadedProducts

        } catch {
            print("Failed to load products: \(error)")
            // Show error to user
        }
    }
}
```

**Call from**: `App.init()` or first view's `.task` modifier

### Listen for Transactions (REQUIRED)

```swift
extension StoreManager {
    func listenForTransactions() -> Task<Void, Never> {
        // `Task.detached` runs the loop off the main actor, and
        // `await self?.handleTransaction` hops back to it. A regular `Task {}`
        // also works: the loop suspends between updates, so it doesn't block
        // the UI.
        Task.detached { [weak self] in
            // Listen for ALL transaction updates
            for await verificationResult in Transaction.updates {
                await self?.handleTransaction(verificationResult)
            }
        }
    }

    @MainActor
    private func handleTransaction(_ result: VerificationResult<Transaction>) async {
        // Verify transaction signature
        guard let transaction = try? result.payloadValue else {
            print("Transaction verification failed")
            return
        }

        // Grant entitlement to user
        await grantEntitlement(for: transaction)

        // CRITICAL: Always finish transaction
        await transaction.finish()

        // Update purchased products
        await updatePurchasedProducts()
    }
}
```

**Why it lives in StoreManager**: The listener must start at launch and outlive any single view. `Transaction.updates` delivers unfinished transactions once, right after launch.

---

## Step 3: Implement Purchase Flow

> iOS 27 ships a redesigned system payment sheet that works in landscape — game players can unlock content and keep playing without rotating. The sheet presentation APIs below are unchanged.

### Purchase with UI Context

`Product.purchase(confirmIn:options:)` takes a scene (`some UIScene`) or a `UIViewController` — pass whichever your app has in hand when it presents the payment sheet.

```swift
extension StoreManager {
    func purchase(_ product: Product, confirmIn scene: UIWindowScene) async throws -> Bool {
        // Perform purchase with UI context for payment sheet
        let result = try await product.purchase(confirmIn: scene)

        switch result {
        case .success(let verificationResult):
            // Verify the transaction
            guard let transaction = try? verificationResult.payloadValue else {
                print("Transaction verification failed")
                return false
            }

            // Grant entitlement
            await grantEntitlement(for: transaction)

            // CRITICAL: Finish transaction
            await transaction.finish()

            // Update state. currentEntitlements can still lack a purchase made
            // a moment ago, so add it from the verified transaction
            await updatePurchasedProducts()
            if transaction.productType != .consumable {
                purchasedProductIDs.insert(transaction.productID)
            }

            return true

        case .userCancelled:
            // User tapped "Cancel" in payment sheet
            return false

        case .pending:
            // Purchase requires customer action (such as Ask to Buy approval)
            // Will be delivered via Transaction.updates when approved
            return false

        @unknown default:
            return false
        }
    }
}
```

### SwiftUI Purchase (Using Environment)

```swift
struct ProductRow: View {
    let product: Product
    @Environment(\.purchase) private var purchase

    var body: some View {
        Button("Buy \(product.displayPrice)") {
            Task {
                do {
                    let result = try await purchase(product)
                    // Handle result
                } catch {
                    print("Purchase failed: \(error)")
                }
            }
        }
    }
}
```

### Set appAccountToken (If Using Backend)

```swift
func purchase(
    _ product: Product,
    confirmIn scene: UIWindowScene,
    accountToken: UUID
) async throws -> Product.PurchaseResult {
    // Purchase with appAccountToken for server-side association.
    // Handle the returned result as in purchase(_:confirmIn:) above.
    try await product.purchase(
        confirmIn: scene,
        options: [
            .appAccountToken(accountToken)
        ]
    )
}
```

**When to use**: When your backend needs to associate purchases with user accounts

---

## Step 4: Verify Transactions (MANDATORY)

### Always Use VerificationResult

```swift
func handleTransaction(_ result: VerificationResult<Transaction>) async {
    switch result {
    case .verified(let transaction):
        // ✅ Transaction signed by App Store
        await grantEntitlement(for: transaction)
        await transaction.finish()

    case .unverified(let transaction, let error):
        // ❌ Transaction signature invalid
        print("Unverified transaction \(transaction.id): \(error)")
        // DO NOT grant entitlement, and DO NOT finish: finishing tells the
        // App Store that you delivered the content
    }
}
```

**Why verify**: Prevents granting entitlements for:
- Fraudulent receipts
- Jailbroken device receipts
- Man-in-the-middle attacks

### Check Transaction Fields

```swift
func grantEntitlement(for transaction: Transaction) async {
    // Switched to a subscription bundle (27 SDK): still entitled, because a new
    // transaction for the same productID replaces this one
    guard transaction.revocationReason != .upgradedToBundle else { return }

    // Check transaction hasn't been refunded or revoked
    guard transaction.revocationDate == nil else {
        print("Transaction was refunded or revoked")
        await revokeEntitlement(for: transaction.productID)
        return
    }

    // Nothing to grant: replaced by a higher level of service, or already expired
    // (an unfinished renewal can be redelivered long after its period ended)
    guard !transaction.isUpgraded,
          (transaction.expirationDate ?? .distantFuture) > Date() else { return }

    // Grant based on product type
    switch transaction.productType {
    case .consumable:
        await addConsumable(productID: transaction.productID)

    case .nonConsumable:
        await unlockFeature(productID: transaction.productID)

    case .autoRenewable, .nonRenewable:
        // Auto-renewable and non-renewing subscriptions both gate subscriber access
        await activateSubscription(productID: transaction.productID)

    default:
        break
    }
}
```

---

## Step 5: Track Current Entitlements

### Check What User Owns

```swift
extension StoreManager {
    func updatePurchasedProducts() async {
        var purchased: Set<String> = []

        // Iterate through all current entitlements
        for await result in Transaction.currentEntitlements {
            guard let transaction = try? result.payloadValue else {
                continue
            }

            // Only include active entitlements (not revoked)
            if transaction.revocationDate == nil {
                purchased.insert(transaction.productID)
            }
        }

        self.purchasedProductIDs = purchased
    }
}
```

### Check Specific Product

Use the plural `Transaction.currentEntitlements(for:)`; the single-result `Transaction.currentEntitlement(for:)` is deprecated in 18.4 in its favour.

```swift
func isEntitled(to productID: String) async -> Bool {
    // Check current entitlements for specific product
    for await result in Transaction.currentEntitlements(for: productID) {
        if let transaction = try? result.payloadValue,
           transaction.revocationDate == nil {
            return true
        }
    }

    return false
}
```

---

## Step 6: Implement Subscription Management

> Monthly subscriptions with a 12-month commitment (from 26.4: `PricingTerms`, `.billingPlanType(.monthly)` purchase option, `commitmentInfo`) and group/volume subscription purchasing (WWDC 2026; the client API for multi-seat subscriptions with per-seat pricing ships from 27.3: `pricingModel`, `.seats(_:)`, invitation sheets; `PricingTerms.billingPrice`/`billingDisplayPrice`/`billingPeriod`/`commitmentInfo` are deprecated in 27.3; `Transaction.commitmentInfo` is not) are covered in `skills/storekit-ref.md`.

### Track Subscription Status

```swift
extension StoreManager {
    func checkSubscriptionStatus(for groupID: String) async -> Product.SubscriptionInfo.Status? {
        // Get subscription statuses for group
        // Empty if the customer never subscribed; several entries when they also
        // have access through Family Sharing
        guard let statuses = try? await Product.SubscriptionInfo.status(for: groupID) else {
            return nil
        }

        // Prefer a status that entitles the customer to service
        return statuses.first { $0.state == .subscribed || $0.state == .inGracePeriod }
            ?? statuses.first
    }
}
```

### Handle Subscription States

```swift
func updateSubscriptionUI(for status: Product.SubscriptionInfo.Status) {
    switch status.state {
    case .subscribed:
        // User has active subscription
        showSubscribedContent()

    case .expired:
        // Subscription expired - show win-back offer
        showResubscribeOffer()

    case .inGracePeriod:
        // Billing issue, still entitled - keep access, show payment update prompt
        showSubscribedContent()
        showUpdatePaymentPrompt()

    case .inBillingRetryPeriod:
        // Apple is retrying payment, but the customer isn't entitled to service:
        // Transaction.currentEntitlements omits this state
        showBillingRetryMessage()

    case .revoked:
        // App Store revoked access to the subscription group
        // (e.g. a refund, or a Family Sharing revocation)
        removeAccess()

    default:
        break
    }
}
```

### Use StoreKit Views

```swift
struct SubscriptionView: View {
    var body: some View {
        // The subscription group's identifier, not its name
        SubscriptionStoreView(groupID: "21376921") {
            // Marketing content
            VStack {
                Image("premium-icon")
                Text("Unlock all features")
            }
        }
        .subscriptionStoreControlStyle(.prominentPicker) // iOS and macOS only
        // Terms of Service and Privacy Policy buttons are hidden by default
        .storeButton(.visible, for: .policies)
    }
}
```

---

## Step 7: Implement Restore Purchases (REQUIRED)

### Restore Flow

```swift
extension StoreManager {
    func restorePurchases() async {
        // Sync all transactions from App Store
        try? await AppStore.sync()

        // Update current entitlements
        await updatePurchasedProducts()
    }
}
```

### UI Button

```swift
struct SettingsView: View {
    // The app's one StoreManager, injected with .environmentObject(_:)
    @EnvironmentObject private var store: StoreManager

    var body: some View {
        Button("Restore Purchases") {
            Task {
                await store.restorePurchases()
            }
        }
    }
}
```

**App Store Requirement**: Apps with IAP must provide restore functionality for non-consumables and subscriptions.

---

## Step 8: Handle Refunds

### Listen for Refund Notifications

```swift
extension StoreManager {
    func listenForTransactions() -> Task<Void, Never> {
        // Replaces the Step 2 listener and handler
        Task.detached { [weak self] in
            for await verificationResult in Transaction.updates {
                await self?.handleTransaction(verificationResult)
            }
        }
    }

    @MainActor
    private func handleTransaction(_ result: VerificationResult<Transaction>) async {
        guard let transaction = try? result.payloadValue else {
            return
        }

        if transaction.revocationReason == .upgradedToBundle {
            // Still entitled: a new transaction for the same productID replaces this one
        } else if let revocationDate = transaction.revocationDate {
            // Refunded, or revoked (Family Sharing, organization or group seat)
            print("Transaction revoked on \(revocationDate)")
            await revokeEntitlement(for: transaction.productID)
        } else {
            // Skips upgraded and expired transactions (Step 4)
            await grantEntitlement(for: transaction)
        }

        await transaction.finish()
        await updatePurchasedProducts()
    }
}
```

---

## Step 9: Unit Testing

### Mock Store Responses

`Product` and `Transaction` have no accessible initializers, so a mock can't build them. Put your own value type at the boundary.

```swift
import StoreKit

enum PurchaseOutcome {
    case purchased(productID: String, finish: @Sendable () async -> Void)
    case cancelled
    case pending
}

@MainActor
protocol StoreProtocol {
    func purchase(productID: String) async throws -> PurchaseOutcome
}

// Production: the only type that touches StoreKit
@MainActor
final class AppStoreClient: StoreProtocol {
    private let scene: UIWindowScene

    init(scene: UIWindowScene) {
        self.scene = scene
    }

    func purchase(productID: String) async throws -> PurchaseOutcome {
        guard let product = try await Product.products(for: [productID]).first else {
            throw Product.PurchaseError.productUnavailable
        }
        switch try await product.purchase(confirmIn: scene) {
        case .success(let verificationResult):
            let transaction = try verificationResult.payloadValue
            return .purchased(productID: transaction.productID) { await transaction.finish() }
        case .pending:
            return .pending
        case .userCancelled:
            return .cancelled
        @unknown default:
            return .cancelled
        }
    }
}

@MainActor
final class StoreManager {
    private let store: any StoreProtocol
    private(set) var purchasedProductIDs: Set<String> = []

    init(store: any StoreProtocol) {
        self.store = store
    }

    func purchase(productID: String) async throws {
        if case .purchased(let id, let finish) = try await store.purchase(productID: productID) {
            purchasedProductIDs.insert(id)
            await finish()
        }
    }
}

// Testing
@MainActor
final class MockStore: StoreProtocol {
    var outcome: PurchaseOutcome = .cancelled

    func purchase(productID: String) async throws -> PurchaseOutcome {
        outcome
    }
}
```

### Test Purchase Logic

```swift
import Testing

@Test @MainActor func successfulPurchaseUnlocksProductAndFinishes() async throws {
    try await confirmation("transaction finished") { finished in
        let store = MockStore()
        store.outcome = .purchased(productID: "com.yourapp.premium") { finished() }
        let manager = StoreManager(store: store)

        try await manager.purchase(productID: "com.yourapp.premium")

        #expect(manager.purchasedProductIDs == ["com.yourapp.premium"])
    }
}

@Test @MainActor func cancelledPurchaseUnlocksNothing() async throws {
    let manager = StoreManager(store: MockStore())

    try await manager.purchase(productID: "com.yourapp.premium")

    #expect(manager.purchasedProductIDs.isEmpty)
}
```

### Test Against the StoreKit Configuration

For real `Product` and `Transaction` values, drive the `.storekit` file with `SKTestSession`. Every session controls one shared test environment, so run these tests serially.

```swift
import StoreKit
import StoreKitTest
import Testing

@Suite(.serialized)
@MainActor
struct StoreKitConfigurationTests {
    @Test func premiumPurchaseIsVerified() async throws {
        let session = try SKTestSession(configurationFileNamed: "Products")
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true

        let product = try #require(try await Product.products(for: ["com.yourapp.premium"]).first)
        guard case .success(let verification) = try await product.purchase() else {
            Issue.record("The purchase didn't succeed")
            return
        }
        #expect(try verification.payloadValue.productID == "com.yourapp.premium")
    }
}
```

Check the transaction the purchase returns. `Transaction.currentEntitlements` can lag it (by about a second on iOS 26.5), so a test that reads entitlements must poll with a deadline, not read once.

---

## Common Anti-Patterns (NEVER DO THIS)

### ❌ No StoreKit Configuration

```swift
// ❌ WRONG: Writing purchase code without .storekit file
let products = try await Product.products(for: productIDs)
// Can't test this without App Store Connect setup!
```

✅ **Correct**: Create `.storekit` file FIRST, test in Xcode, THEN implement.

### ❌ Code Before .storekit Config

```swift
// ❌ Less ideal: Write code, test in sandbox, add .storekit later
let products = try await Product.products(for: productIDs)
let result = try await product.purchase(confirmIn: scene)
// "I tested this in sandbox, it works! I'll add .storekit config later."
```

✅ **Recommended**: Create `.storekit` config first, then write code.

**If you're in this situation**: See "Already Wrote Code Before Creating .storekit Config?" section above for your options (A, B, or C).

**Why .storekit-first is better**:
- Product ID typos show up in the first local run
- Faster iteration without network requests
- Teammates can test locally
- Documents product structure in code

**Sandbox testing is valuable** - it validates against real App Store infrastructure. But starting with .storekit makes sandbox testing easier because you've already validated product IDs locally.

### ❌ Scattered Purchase Calls

```swift
// ❌ WRONG: Purchase calls scattered throughout app
Button("Buy") {
    Task { try await product.purchase() }  // In view 1
}

Button("Subscribe") {
    Task { try await subscriptionProduct.purchase() }  // In view 2
}
```

✅ **Correct**: All purchases through centralized StoreManager.

### ❌ Forgetting to Finish Transactions

```swift
// ❌ WRONG: Never calling finish()
func handleTransaction(_ transaction: Transaction) async {
    await grantEntitlement(for: transaction)
    // Missing: await transaction.finish()
}
```

✅ **Correct**: ALWAYS call `transaction.finish()` after granting entitlement.

### ❌ Not Verifying Transactions

```swift
// ❌ WRONG: Using unverified transaction
for await result in Transaction.all {
    await grantEntitlement(for: result.unsafePayloadValue)  // Skips verification!
}
```

✅ **Correct**: Always check `VerificationResult` before granting.

### ❌ Ignoring Transaction Listener

```swift
// ❌ WRONG: Only handling purchases in purchase() method
func purchase() async throws {
    let result = try await product.purchase()
    // What about Ask to Buy approvals, purchases on other devices, refunds?
}
```

✅ **Correct**: Also listen to `Transaction.updates`. It delivers transactions from outside `purchase()`; a purchase that succeeds on this device comes back through `.success` instead, so you need both.

### ❌ Not Implementing Restore

```swift
// ❌ WRONG: No restore button
// Guideline 3.1.1 requires a restore mechanism for restorable purchases
```

✅ **Correct**: Provide visible "Restore Purchases" button in settings.

---

## Validation

Before marking IAP implementation complete, verify:

### Code Inspection

Run these searches to verify compliance:

```bash
# Check StoreKit configuration exists
find . -name "*.storekit"

# Check transaction.finish() is called
rg "transaction\.finish\(\)" --type swift

# Check VerificationResult usage
rg "VerificationResult" --type swift

# Check Transaction.updates listener
rg "Transaction\.updates" --type swift

# Check restore implementation
rg "AppStore\.sync|Transaction\.all" --type swift
```

### Functional Testing

- [ ] Can purchase each product type in StoreKit configuration
- [ ] Can cancel purchase and state remains consistent
- [ ] Can restore purchases and regain access
- [ ] Subscription renewal/expiration works as expected
- [ ] Refunded transactions revoke access
- [ ] Family Sharing transactions identified (if supported)

### Sandbox Testing

- [ ] Purchases complete with a Sandbox Apple Account (created in App Store Connect; not your own Apple Account)
- [ ] TestFlight beta testers confirm purchase flows work
- [ ] Server-side validation works (if using backend)

### App Store Connect Submission (see **axiom-shipping** (skills/app-store-submission.md) for full checklist)

- [ ] **Review screenshot uploaded** for each IAP product (shows purchase UI — review-only, not on App Store)
- [ ] **IAP products added to the submission** (product page → Add for Review; the first product of each type must go in with a new app version, and a new subscription with its subscription group)
- [ ] **Terms of Use + Privacy Policy links in the app** (DPLA Schedule 2 §3.8(b) requires them to be accessible in the app; the purchase screen is the best place). `SubscriptionStoreView` hides its policy buttons by default: add `.storeButton(.visible, for: .policies)`, or set a destination with `.subscriptionStorePolicyDestination(url:for:)`
- [ ] Subscription title, length and price (per unit where appropriate) shown clearly next to the subscribe button (DPLA Schedule 2 §3.8(b))

---

## Unity Games (WWDC 2026)

Apple ships a **StoreKit Unity plug-in** (alongside a Background Assets one) in the Apple Unity plug-in portfolio on GitHub — a C#-based Unity API bridging to native StoreKit. Requirements: Xcode 27, Python 3 (same build script as the other Apple Unity plug-ins), Unity 2022 LTS or later.

The C# surface mirrors StoreKit 2's flows:

```csharp
using Apple.StoreKit;

// Fetch and purchase
var products = await Product.FetchProducts(new[] { "com.thecoast.capecod" });
var product = products[0];   // the product the user selected
var result = await product.Purchase();
if (result.Result == PurchaseResult.ResultEnum.Success
    && result.TransactionVerification.IsVerified) {
    // Unlock access to purchased content
    result.TransactionVerification.SafePayload.Finish();
}

// Lifecycle listener (register at app startup)
Transaction.Updates += OnUpdate;

void OnUpdate(object sender, VerificationResult<Transaction> result) {
    if (!result.IsVerified) return;
    var verifiedTransaction = result.SafePayload;
    if (verifiedTransaction.ProductType == ProductType.ProductTypeEnum.Consumable) {
        // Consumables aren't in CurrentEntitlements — handle inline,
        // checking verifiedTransaction.RevocationDate before granting
    } else {
        // Non-consumables and subscriptions: re-read
        // Transaction.GetCurrentEntitlements() as the source of truth
    }
    verifiedTransaction.Finish();
}
```

The same discipline as native StoreKit 2 applies: verify, grant, then `Finish()`; `CurrentEntitlements` already filters refunded/revoked/expired states for non-consumables and subscriptions. For delivering the purchased content via asset packs, see `skills/background-assets.md` and the Background Assets Unity plug-in.

---

## Resources

**WWDC**: 2025-241, 2025-249, 2023-10013, 2021-10114, 2026-210, 2026-378

**Docs**: /storekit, /appstoreserverapi

**Skills**: skills/storekit-ref.md, skills/background-assets.md
