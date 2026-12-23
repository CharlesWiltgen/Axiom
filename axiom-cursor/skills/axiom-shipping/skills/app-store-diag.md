## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.


# App Store Rejection Diagnostics

## Overview

Systematic App Store rejection diagnosis and remediation. 9 diagnostic patterns covering the most common rejection categories including technical, metadata, privacy, business, subjective, and safety violations.

**Core principle** Most App Store rejections fall into well-known categories. Reading the rejection message carefully and mapping to the correct guideline prevents fixing the wrong thing and getting rejected again for the same reason.

Skimming the rejection message, assuming the cause, and "fixing" something that wasn't the problem costs a full review cycle each time. This skill provides systematic diagnosis from rejection message to targeted fix. Fix times in this file are planning estimates, not Apple figures.

## Red Flags — Suspect Submission Issue

If you see ANY of these, suspect a submission issue and use this skill:

- Rejection message cites a specific guideline number
- "Invalid Binary" status or a Failed build upload with no guideline cited (technical gate failure)
- Same app rejected multiple times for different reasons
- "Metadata Rejected" (no code change needed)
- Rejection mentions "privacy" or "data collection"
- Rejection mentions "login" or "authentication"
- Reviewer asks for demo account or more information

- ❌ **FORBIDDEN** "The reviewer is wrong, let's just resubmit" / "resubmit and hope for a different reviewer"
  - Re-read the rejection: the cited guideline and the reviewer's notes are the authoritative statement of what to fix.
  - Resubmitting without changes wastes a full review cycle.
  - **You don't get a clean slate.** Your submissions and App Review's messages stay on record in App Store Connect, and Apple says repeated rejection for the same guideline makes your review take longer.
  - If you genuinely disagree, use the appeal process (Pattern 7).
  - If the pressure is a deadline ("we can't lose our place in line"), the legitimate answer is **expedited review** (see Pattern 7), not an unchanged resubmission.

## Apple Pay / Wallet / Tap to Pay Rejections

Payment-related rejections route to the `axiom-payments` suite for the root cause, then back here for the appeal workflow:

- **Section 3.1.1 / 3.1.3(e) misuse** (IAP-vs-Apple-Pay rail) → `axiom-payments/skills/apple-pay-vs-iap.md` for the boundary rule, then `axiom-payments/skills/payments-diag.md` § "App Store Rejection Patterns" for the specific rejection-text mapping
- **Tap to Pay entitlement-related submission failures** ("Submitted" stuck, distribution entitlement not re-requested) → `axiom-payments/skills/payments-diag.md` § "Tap to Pay Entitlement Stuck"
- **Apple Pay on the Web AUG violations** (parity rule, primary-option rule, prohibited categories) → `axiom-payments/skills/apple-pay-vs-iap.md` § "Web — Acceptable Use Guidelines"
- **HIG button violations** (Mark used as button, custom Apple Pay branding, Tap to Pay button used for non-payment) → `axiom-payments/skills/apple-pay.md` and `tap-to-pay.md`

Once root cause is identified, return here for appeal workflow (Pattern 7 below) and App Review replies in App Store Connect.

## Mandatory First Steps

**ALWAYS do these BEFORE changing any code:**

1. **Read the FULL rejection message** — Don't skim. Copy the exact text. Note every guideline number cited.
2. **Identify rejection type**:
   - "Rejected" → Guideline violation, code/content fix needed
   - "Metadata Rejected" → ASC metadata issue, no build needed
   - "Invalid Binary", or a Failed build upload → Technical gate (SDK, manifest, signing)
   - App removed after approval → Post-approval enforcement; read Apple's message in ASC
3. **Check the specific guideline** — Look up the exact number in app-store-ref
4. **Screenshot the rejection** — Save for team communication and appeal reference
5. **Check App Review messages in ASC** — Sometimes they ask for information, not reject

#### What this tells you

| Rejection Type | What Changed | Next Step |
|---|---|---|
| "Rejected" + Guideline 2.1 | App crashed or had placeholders | Pattern 1 |
| "Metadata Rejected" | Screenshots or description wrong | Pattern 2 |
| "Rejected" + Guideline 5.1 | Privacy policy, purpose string, or data-use gaps | Pattern 3 |
| "Rejected" + Guideline 4.8 | No equivalent privacy-focused login option | Pattern 4 |
| "Rejected" + Guideline 3.x | Business/monetization violation | Pattern 5 |
| "Invalid Binary", Failed upload, or no guideline | SDK, signing, or manifest issue | Pattern 6 |
| Reviewer seems incorrect | Genuine misunderstanding | Pattern 7 |
| Guideline 1.x cited | Safety/content issue | Pattern 9 |
| Guideline 4.1-4.3 cited | Design/originality issue | Pattern 8 |

#### MANDATORY INTERPRETATION

Before changing ANY code, identify ONE of these:

1. If "Rejected" with guideline number → Map to specific pattern (1-5, 8, 9)
2. If "Metadata Rejected" → Fix in ASC, then reply to App Review's message; no build required (Pattern 2)
3. If "Invalid Binary" or a Failed upload → Technical gate failure (Pattern 6)
4. If multiple guidelines cited → Fix ALL cited issues, not just the first one. Both binary AND metadata can be rejected simultaneously — binary issues need a new build, metadata issues can be fixed in ASC. Fix both before resubmitting.
5. If reviewer asks for information → Reply in ASC before making code changes

#### If rejection reason is unclear or contradictory
- STOP. Do NOT start fixing code yet
- Reply to App Review in ASC asking for clarification
- Include screenshots or video showing the feature working
- Wait for response before making changes

## Decision Tree

```
App Store rejection?
│
├─ What does the rejection say?
│  │
│  ├─ Cites Guideline 2.1?
│  │  ├─ App crashed during review? → Pattern 1 (pull reviewer crash log, symbolicate FIRST)
│  │  ├─ Placeholder content found? → Pattern 1 (search project)
│  │  ├─ Broken links? → Pattern 1 (verify URLs)
│  │  └─ Missing demo credentials? → Pattern 1 (provide in review notes)
│  │
│  ├─ Cites Guideline 2.3?
│  │  ├─ Screenshots don't match app? → Pattern 2 (retake screenshots)
│  │  ├─ Description promises missing features? → Pattern 2 (update text)
│  │  └─ Keywords contain trademarks? → Pattern 2 (remove keywords)
│  │
│  ├─ Cites Guideline 5.1?
│  │  ├─ Privacy policy missing/inaccessible? → Pattern 3 (add/fix policy)
│  │  ├─ Purpose strings missing? → Pattern 3 (add to Info.plist)
│  │  ├─ Data collection doesn't match what you declared? → Pattern 3 (fix policy, labels, manifest)
│  │  └─ Tracking without ATT? → Pattern 3 (implement ATT)
│  │
│  ├─ Cites Guideline 4.8?
│  │  ├─ Third-party login without an equivalent private option? → Pattern 4 (add SIWA)
│  │  ├─ SIWA button hidden or broken? → Pattern 4 (fix prominence)
│  │  └─ Exception applies? → Pattern 4 (verify exemption)
│  │
│  ├─ Cites Guideline 3.x?
│  │  ├─ Digital content without IAP? → Pattern 5 (implement StoreKit)
│  │  ├─ Subscription issues? → Pattern 5 (fix terms/value)
│  │  └─ Loot box odds not disclosed? → Pattern 5 (add disclosure)
│  │
│  ├─ "Invalid Binary", Failed upload, or no guideline?
│  │  ├─ Wrong SDK version? → Pattern 6 (update Xcode)
│  │  ├─ Privacy manifest missing? → Pattern 6 (add PrivacyInfo)
│  │  ├─ Build shows "Missing Compliance"? → Pattern 6 (answer the export compliance questions)
│  │  └─ Invalid signing? → Pattern 6 (regenerate provisioning)
│  │
│  ├─ "I believe the reviewer is wrong"?
│  │  └─ → Pattern 7 (Appeal Process)
│  │
│  ├─ Cites Guideline 1.x?
│  │  └─ Safety/content issue → Pattern 9
│  │
│  └─ Cites Guideline 4.1-4.3?
│     └─ Design/originality issue → Pattern 8
```

## Pattern Selection Rules (MANDATORY)

Before proceeding to a pattern:

1. **Copy the exact rejection text** — Word for word, including guideline numbers
2. **Match guideline number to pattern** — Don't guess, map directly
3. **If multiple guidelines cited** — Fix ALL of them before resubmitting
4. **If no guideline number** — Likely a build problem, start with Pattern 6
5. **If unsure** — Reply to reviewer for clarification first

#### Apply ONE pattern at a time
- Identify the correct pattern from the rejection message
- Implement the complete fix for that pattern
- If multiple guidelines cited, fix each one before resubmitting
- DO NOT resubmit after fixing only one of multiple cited issues

#### FORBIDDEN
- Resubmitting without changes hoping for a different reviewer
- Skimming the rejection and guessing the fix
- Fixing only the first cited guideline when multiple are cited
- Arguing emotionally in App Review messages
- Disabling privacy features to avoid Guideline 5.1

## Diagnostic Patterns

### Pattern 1: Guideline 2.1 — App Completeness

**Time cost** 3-7 days per rejection cycle (estimate: fix, resubmit, and re-review)

#### First step for crash rejections — get the reviewer's log, do not guess

When the rejection is a crash, the reviewer's actual crash log is the diagnosis. Pull it before forming any theory:

1. **App Review message in ASC** — open the rejection message and download any attached crash log. If there is none, use Reply to App Review to ask for the log and the device and OS version tested.
2. **Reproduce, then check Xcode Organizer → Crashes** — test the submitted build on the device and OS version the message names. The Organizer collects crashes from TestFlight testers and from customers who share diagnostics, so don't count on the reviewer's crash appearing there.
3. **Symbolicate before theorizing** — run it through `axsym` and read the `pattern_tag` (see Diagnosis below). The tag tells you the crash class — a forced-unwrap on a missing-locale path is a different fix than a watchdog hang.

Skipping this and guessing from the Common Causes list is how a 2.1 fix fails re-review: you "fix" a plausible cause that wasn't the actual crash. The signed crash report removes the guessing.

#### Symptom
- Rejection citing "App Completeness"
- Crashes during review
- Placeholder content found
- Broken links (support URL, privacy policy, in-app links)
- Missing demo credentials for login-required apps

#### Common causes
1. App crashes on reviewer's device (different OS version, different device class)
2. Placeholder text or images visible in any screen
3. Broken links (support URL, privacy policy, in-app links)
4. Missing demo credentials for login-required apps
5. Backend service was down during review window

#### Diagnosis
```bash
# 1. Symbolicate the reviewer's log (from the rejection message) with axsym. It needs that exact build's dSYM (the archive's, or
# App Store Connect's); a rebuilt one won't match, so check images_summary.missing_count in the output:
axsym crash --format=summary <path-to-ips>
# The `pattern_tag` field tells you the crash class at a glance:
#   swift_forced_unwrap → nil-unwrap on reviewer's device (often a missing locale/permission path)
#   swift_concurrency_violation → @MainActor violation only reproducing on review hardware
#   jetsam_oom → reviewer hit a memory ceiling your internal test devices didn't
#   watchdog_termination → launch or main-thread hang past the watchdog's time allowance (0x8badf00d)
#   code_signing_killed → despite the name, a watchOS background-task kill (0xc51bad0X: too much CPU or time), not a signing problem
#   (the Crashes organizer omits jetsam, watchdog, and invalid code-signature events; those
#   come from the reviewer's attached log or a device)

# 2. Search for placeholder strings
grep -r "Lorem\|TODO\|FIXME\|placeholder\|sample\|test data" \
  --include="*.swift" --include="*.storyboard" --include="*.xib" .

# 3. Verify all URLs resolve
curl -sI "https://your-support-url.com" | head -1
curl -sI "https://your-privacy-policy-url.com" | head -1

# 4. Test on latest shipping iOS
# Match the device and OS version if the rejection message names them
```

#### Fix
```swift
// ❌ WRONG — Demo credentials that expire
// Review Notes: "Login: test@test.com / password123"
// (If this account expires or gets locked, instant rejection)

// ✅ CORRECT — Permanent demo credentials
// Review Notes:
// "Demo Account: demo@yourapp.com / ReviewDemo2024!
//  This account has pre-populated sample data.
//  Account will not expire during review period."
```

```swift
// ❌ WRONG — Placeholder still in code
Text("Lorem ipsum dolor sit amet")

// ✅ CORRECT — Real content in every screen
Text("Welcome to YourApp. Get started by creating your first project.")
```

#### Verification
- Submit to TestFlight first, test every screen on multiple devices
- Verify ALL URLs load successfully (including privacy policy from within the app)
- Ensure demo credentials work and won't expire
- Test on the specific iOS version mentioned in rejection (if it names none, the latest shipping version)
- Monitor backend uptime during review window (don't deploy during review)
- Check TestFlight crash reports (Xcode Organizer → Crashes) for the submitted build

---

### Pattern 2: Guideline 2.3 — Metadata Issues

**Time cost** 1-3 days (metadata fix, no build needed)

#### Symptom
- "Metadata Rejected" — no code change required
- Screenshots don't match current app UI
- Description promises features not in the app
- Keywords contain trademarked or competitor names

#### Common causes
1. Screenshots show old UI or features that no longer exist
2. Description promises features not yet implemented
3. Keywords contain trademarked terms or competitor names
4. App name implies functionality that doesn't exist
5. Category selection doesn't match app's primary function

#### Diagnosis

Compare every screenshot to current app UI. Read description word by word — does each claim exist in the app? Check keywords for any trademarked term or popular app name (2.3.7), not only Apple's own marks.

```
Checklist:
☐ Every screenshot matches current build
☐ Every feature mentioned in description exists and works
☐ No trademarked terms in keywords (e.g., "Instagram", "Uber")
☐ App icon appropriate for all audiences
☐ Age rating matches actual content
☐ Category selection accurate
☐ "What's New" text matches actual changes
```

#### Fix

Update metadata directly in App Store Connect, then reply to App Review's message. No new build needed for metadata-only rejections.

```
✅ Take fresh screenshots FROM THE SUBMITTED BUILD (not dev build)
✅ Remove any features from description that aren't fully functional
✅ Replace trademarked keywords with generic equivalents
   ("photo sharing" not "Instagram-like")
✅ Ensure "What's New" describes changes in this specific version
```

#### Verification
- Take screenshots on the exact build version submitted
- Have someone outside the team read the description and verify each claim
- Search keywords for any trademarked terms

---

### Pattern 3: Guideline 5.1 — Privacy Violations

**Time cost** 3-10 days (code + manifest + policy changes)

#### Symptom
- Rejection citing privacy policy, data collection, purpose strings, or tracking
- Privacy manifest missing required reason API declarations (App Store Connect refuses these at upload, before review)
- Third-party SDK collects data not disclosed

#### Common causes
1. Privacy policy missing or not accessible from within the app
2. Privacy policy doesn't match actual data collection
3. Missing purpose strings for permission requests
4. Privacy manifest (PrivacyInfo.xcprivacy) missing required reason API declarations
5. Third-party SDK collects data not disclosed in privacy nutrition labels
6. App tracks users without ATT (App Tracking Transparency) consent

#### Diagnosis
```
// 1. Check: Is privacy policy URL in ASC AND accessible from within the app?
// Both are required. In-app access is commonly missed.

// 2. Check purpose strings
// ❌ WRONG — Generic purpose string
"NSCameraUsageDescription" = "Camera access needed"

// ✅ CORRECT — Specific purpose string explaining why
"NSCameraUsageDescription" = "Take photos for your profile picture and upload to your account"

// 3. Generate privacy report
// Xcode: Product → Archive, then Control-click the archive in the Organizer → Generate Privacy Report
// This aggregates the privacy manifests of your app and its SDKs; data no manifest declares won't appear

// 4. Check privacy manifest
// Verify PrivacyInfo.xcprivacy exists in your app target
// AND in every framework target that uses required reason APIs
```

#### Fix

##### Purpose strings (Info.plist)
```xml
<!-- Every permission MUST have a specific, honest purpose string -->
<key>NSCameraUsageDescription</key>
<string>Take photos for your profile picture and upload to your account</string>

<key>NSLocationWhenInUseUsageDescription</key>
<string>Show nearby restaurants on the map and calculate delivery distance</string>

<key>NSPhotoLibraryUsageDescription</key>
<string>Select photos from your library to attach to messages</string>
```

##### Privacy manifest (PrivacyInfo.xcprivacy)
```xml
<!-- Required if you use any "required reason" APIs -->
<!-- UserDefaults, file timestamp, disk space, system boot time, etc. -->
<dict>
    <key>NSPrivacyAccessedAPITypes</key>
    <array>
        <dict>
            <key>NSPrivacyAccessedAPIType</key>
            <string>NSPrivacyAccessedAPICategoryUserDefaults</string>
            <key>NSPrivacyAccessedAPITypeReasons</key>
            <array>
                <string>CA92.1</string>
            </array>
        </dict>
    </array>
</dict>
```

##### Privacy policy requirements
```
Your privacy policy MUST specifically list:
☐ What data is collected (every type)
☐ How data is collected (automatically, user-provided)
☐ All uses of collected data
☐ Third-party sharing (who, why)
☐ Data retention period
☐ How users can request deletion
☐ Contact information for privacy inquiries
```

##### App Tracking Transparency

The classic call below works on every supported iOS version. For the iOS 27.2 EU expanded prompt, use `axiom-integration (skills/privacy-ux.md)`: it covers the availability gate, classic fallback, and `NSUserTrackingMarkdownUsageDescription` alongside the required plain usage description.

Treat `.notDetermined` as no authorization decision, including after the user taps "Additional Information"; keep tracking disabled and do not retry from the completion handler. Users in eligible regions may be re-prompted after a year even after denial, subject to device settings. A previous request is not proof that another prompt is impossible.

```swift
// Required if app tracks users across other companies' apps/websites
import AppTrackingTransparency

func requestTrackingPermission() {
    ATTrackingManager.requestTrackingAuthorization { status in
        switch status {
        case .authorized:
            // Enable tracking (analytics, ad attribution)
            break
        case .denied, .restricted, .notDetermined:
            // Disable ALL tracking
            // Remove IDFA access, disable third-party analytics that track
            break
        @unknown default:
            break
        }
    }
}
```

#### Verification
- Generate a Privacy Report (Product > Archive, then Control-click the archive in the Organizer) and verify all collected data is declared; check required reason APIs in PrivacyInfo.xcprivacy itself
- Test privacy policy link from within the app (not just browser)
- Verify every permission request has a specific, honest purpose string
- Audit all third-party SDKs for undisclosed data collection
- Test ATT flow: deny tracking, verify app works correctly without it

---

### Pattern 4: Guideline 4.8 — Missing Sign in with Apple

**Time cost** 3-7 days (implementation + resubmit)

#### Symptom
- Rejection citing Guideline 4.8
- App has third-party login but no Sign in with Apple (SIWA)

#### Common causes
1. App has Google/Facebook/Twitter login but no SIWA
2. SIWA button exists but doesn't work
3. SIWA not offered at equal prominence (hidden or secondary)
4. The alternative login offered collects more than name and email, or can't keep the email private

#### Diagnosis

The rule: if your app uses a third-party or social login service to set up or authenticate the user's primary account, you MUST also offer an equivalent login option that limits data collection to name and email, lets users keep their email private, and doesn't collect interactions for advertising without consent. Sign in with Apple meets all three, so it is the usual fix.

**Exceptions** (no other login service required):
- The app exclusively uses your company's own account setup and sign-in
- An alternative app marketplace (or an app from one) using a marketplace-specific login
- Education, enterprise, or business apps that require an existing education or enterprise account
- Apps using a government or industry-backed citizen identification system or electronic ID
- Apps that are a client for a specific third-party service (e.g., email client)

#### Fix
```swift
import AuthenticationServices

// ✅ CORRECT — SIWA at same prominence as other login options
struct LoginView: View {
    var body: some View {
        VStack(spacing: 16) {
            // Sign in with Apple — MUST be at same visual level
            SignInWithAppleButton(.signIn) { request in
                request.requestedScopes = [.fullName, .email]
            } onCompletion: { result in
                switch result {
                case .success(let authorization):
                    handleAuthorization(authorization)
                case .failure(let error):
                    handleError(error)
                }
            }
            .signInWithAppleButtonStyle(.black)
            .frame(height: 50)

            // Other login options at same size/prominence
            GoogleSignInButton()
                .frame(height: 50)
        }
    }

    func handleAuthorization(_ authorization: ASAuthorization) {
        guard let credential = authorization.credential
            as? ASAuthorizationAppleIDCredential else { return }

        let userIdentifier = credential.user
        let fullName = credential.fullName
        let email = credential.email
        // Note: fullName and email only provided on FIRST sign-in
        // Store them immediately — they won't be provided again

        // Send to your backend for account creation/login
    }
}
```

```swift
// ✅ Handle credential revocation by the user
// Account deletion is separate: revoke the user's tokens with the Sign in with Apple REST API
func checkCredentialState() {
    let provider = ASAuthorizationAppleIDProvider()
    provider.getCredentialState(forUserID: storedUserIdentifier) { state, error in
        switch state {
        case .authorized:
            break // User is still signed in
        case .revoked:
            // User revoked credentials — sign out immediately
            signOut()
        case .notFound:
            // Credential not found — show sign-in
            showLogin()
        case .transferred:
            // App moved to another developer team — migrate this user's identifier
            break
        @unknown default:
            break
        }
    }
}
```

#### Verification
- SIWA button is visually equal to other login buttons (same size, same screen)
- Full SIWA flow works: sign in, account creation, credential check
- Handle revocation: user can revoke in Settings > [your name] > Sign in with Apple
- Test account deletion flow (required since June 2022)

---

### Pattern 5: Guideline 3.x — Business/Monetization

**Time cost** 3-14 days (may require architectural changes)

#### Symptom
- Rejection citing business guidelines
- IAP requirements not met
- Subscription doesn't provide ongoing value
- External payment for digital content

#### Common causes
1. Digital content unlocked without IAP (using external payment for in-app features)
2. Subscription doesn't provide ongoing value (one-time content sold as subscription)
3. Loot box or random item purchase odds not disclosed
4. Deceptive subscription flow (dark patterns, misleading free trial)
5. IAP metadata incomplete or not submitted for review

#### Diagnosis

The key question: Is any digital content or feature unlocked without Apple IAP?

```
Digital goods/features → MUST use Apple IAP
  Examples: premium features, virtual currency, ad removal, content
  packs, subscription access to digital content

Physical goods/services → MUST use payment other than IAP (3.1.3(e))
  Examples: physical merchandise, ride-sharing, food delivery

Certain categories → MAY use external payment (3.1.3 exceptions)
  Examples: one-to-one real-time services; "reader" apps (books, video,
  music) opening content the user already bought elsewhere

Buttons or links to outside purchasing for digital goods (3.1.1(a), 3.1.3(a))
  US storefront: allowed, no entitlement needed
  Other storefronts: need an Apple entitlement (External Purchase Link where
  offered, or External Link Account for reader apps)
```

#### Fix
```swift
// ❌ WRONG — Unlocking features via external payment
func unlockPremium(receiptFromServer: String) {
    // Bypass Apple IAP → rejection
    UserDefaults.standard.set(true, forKey: "isPremium")
}

// ✅ CORRECT — StoreKit 2 for all digital goods
import StoreKit

func purchasePremium() async throws {
    let product = try await Product.products(for: ["com.app.premium"]).first!
    let result = try await product.purchase()

    switch result {
    case .success(let verification):
        let transaction = try checkVerified(verification)
        // Unlock feature
        await transaction.finish()
    case .pending:
        // Payment pending (Ask to Buy, etc.)
        break
    case .userCancelled:
        break
    @unknown default:
        break
    }
}
```

```swift
// ✅ Loot box disclosure (required if random items for purchase)
struct LootBoxView: View {
    var body: some View {
        VStack {
            Text("Mystery Box — $4.99")
            Text("Contents are random. Odds:")
                .font(.caption)

            // MUST disclose odds before purchase
            VStack(alignment: .leading) {
                Text("Common item: 60%")
                Text("Rare item: 30%")
                Text("Legendary item: 10%")
            }
            .font(.caption2)
            .foregroundStyle(.secondary)
        }
    }
}
```

#### Verification
- ALL digital content/features use Apple IAP (StoreKit 2)
- The first IAP of each type (consumable, non-consumable, auto-renewable, non-renewing) added to the same submission as the new app version; IAPs don't need prior approval to work in review
- Subscription terms clearly communicated before purchase screen
- Free trial duration and auto-renewal price clearly visible
- Loot box odds disclosed before any purchase
- Outside the US storefront, no external purchase links for digital goods without the matching entitlement

---

### Pattern 6: Invalid Binary or Failed Upload — Technical Gates

**Time cost** 1-3 days (build configuration fix)

#### Symptom
- "Invalid Binary" status with no specific guideline
- Build upload status "Failed" after processing
- Build stuck in "Processing" (after 24 hours, Apple says to file a Feedback Assistant ticket or contact them)
- Build shows "Missing Compliance"

#### Common causes
1. Built with outdated SDK version (must meet Apple's minimum)
2. Privacy manifest (PrivacyInfo.xcprivacy) missing or invalid
3. Export compliance questions unanswered ("Missing Compliance"; not a rejection, but the build can't move forward)
4. Invalid signing or provisioning profile
5. Missing required Info.plist keys, such as a launch screen key when built with the iOS 27 SDK (TN3208)
6. App uses private APIs (2.5.1), or a Mac App Store app uses deprecated technologies (2.4.5(viii))
7. App exceeds the maximum size (4 GB uncompressed on iOS and iPadOS); move large assets to Background Assets, since on-demand resources are deprecated in the 27 SDKs

#### Diagnosis
```bash
# 1. Check Xcode and SDK version
xcodebuild -version
# iOS, iPadOS, tvOS, visionOS and watchOS uploads need Xcode 26 or later with a 26 SDK;
# from April 2027, a 27 SDK (check developer.apple.com/news/upcoming-requirements)

# 2. Check upload errors in ASC
# App Store Connect → Apps → [App] → TestFlight → Build Uploads → click the status

# 3. Check the encryption declaration
grep -c "ITSAppUsesNonExemptEncryption" Info.plist
# Optional key: without it, ASC asks the export compliance questions for every upload

# 4. Check provisioning
security cms -D -i embedded.mobileprovision 2>/dev/null | grep -A1 ExpirationDate
# Verify the date is in the future

# 5. Check for private API usage
# Xcode: Product → Archive → Distribute App → Validate App
# This catches most private API issues before submission
```

#### Fix
```xml
<!-- Encryption compliance (Info.plist) -->
<!-- If app uses no encryption, or ONLY encryption built into Apple's OS
     (HTTPS via URLSession, CryptoKit, Keychain) -->
<!-- Exempt use may still require an annual self-classification
     report to the US Bureau of Industry and Security (BIS) -->
<key>ITSAppUsesNonExemptEncryption</key>
<false/>

<!-- If app uses encryption that isn't built into Apple's OS
     (a bundled library such as OpenSSL, or a proprietary algorithm) -->
<key>ITSAppUsesNonExemptEncryption</key>
<true/>
<!-- Then, if the flow below calls for a document, upload it in ASC:
     App Store Connect → Apps → [App] → App Information →
     App Encryption Documentation (+) → answer questions, upload -->
```

**Encryption decision flow**:
1. Does your app, including every third-party library it links, use no encryption or ONLY encryption built into Apple's OS (HTTPS via URLSession or Alamofire, CryptoKit, Keychain)? → Set `false`, done
2. Does your app use an industry-standard algorithm not provided by the OS (e.g. via OpenSSL or libsodium)? → Set `true`, upload a French encryption declaration if you distribute in France
3. Does your app implement proprietary encryption protocols? → Set `true`, upload a US CCATS (plus the French declaration if you distribute in France)
4. Unsure? → Run `grep -rlia "openssl\|libcrypto\|libsodium" YourApp.app` on the built bundle; it lists matching files, embedded frameworks included (keep `-a`: some greps skip binaries without it). No match isn't proof, so check your package dependencies too

```bash
# Validate before submitting
# Xcode: Product → Archive → Distribute App → Validate App
# Catches signing, entitlement, icon and Info.plist problems before upload

# Clean build if signing issues: delete only this project's DerivedData folder
# (scoped script: axiom-build build-debugging, Issue 1)
# Re-download provisioning profiles in Xcode Settings → Accounts
```

#### Verification
- Run "Validate App" in Xcode Organizer before submitting
- Verify Xcode version meets Apple's current requirements
- Check PrivacyInfo.xcprivacy exists and is included in the app bundle
- Set ITSAppUsesNonExemptEncryption, or answer the export compliance questions in ASC for the build
- Ensure provisioning profile is not expired
- Test app on physical device with release configuration

---

### Pattern 7: Appeal Process

**Time to resolve** 3-14 days

#### When to use
- You genuinely believe the reviewer misunderstood your app
- You believe the wrong guideline was applied
- Your app complies and you have evidence

#### When NOT to use
- You disagree with Apple's rules (they won't change for your app)
- You're hoping a different reviewer will approve without changes
- You want to skip implementing a required feature (like SIWA)

#### Deadline pressure is NOT an appeal reason — it's an expedited-review reason

When the pressure is "we have a launch date / we can't lose our place in the queue," the appeal is the wrong tool (deadlines are not App Review's concern and saying so weakens the appeal). The legitimate, named answer is **expedited review**:

- Request at developer.apple.com/contact/app-store/?topic=expedite
- Fix the cited issues properly FIRST, submit the corrected version, then request expedited review. Only submissions already sent to App Review can be expedited. (Apple reports standard review already handles at least 50% of submissions within 24 hours and 90% within 48 hours; expedite matters when even that is too slow.)
- Apple's two examples of valid grounds: a critical bug fix (put the steps to reproduce it on the current version in the review notes) and a release tied to an event you're directly associated with (name the event, its date, and your association).
- Use it sparingly — Apple reserves it for genuine urgency and grants it as availability and demand allow, with no promised turnaround. If Apple finds you abusing the system, it may reject your future requests. It is not a way to skip the fix; it is a way to ship a real fix faster.

If the rejected version is a bug fix update, check the message for a Bug Fix Submission offer: with no legal or safety concerns, Apple may let you resolve the issues in your next update. Accept by replying to the message; resubmitting starts a new review.

This is the answer to a manager pushing "resubmit and hope" or "claim it's fixed without fixing": fixing fast and requesting expedite is the legitimate route to the deadline, while the dishonest paths cost MORE time (repeat rejections make review take longer) and risk developer-account standing.

#### Step 1: Reply in App Store Connect first

Apple asks for this reply before you file an appeal. Reply to App Review messages in ASC with:
- Specific evidence of compliance
- Screenshots or video demonstrating the feature
- Clear reference to the guideline you believe you comply with

#### Step 2: If unresolved, submit formal appeal

URL: developer.apple.com/contact/app-store/?topic=appeal

#### Appeal writing

```
✅ GOOD appeal structure:

"Our app complies with Guideline [X.Y] because [specific evidence].

The reviewer noted: '[quote exact rejection text]'

However, our app [specific counter-evidence with details]:
1. [Feature X] works as shown in [attached screenshot/video]
2. [Policy Y] is accessible at [URL] and within the app at [screen]
3. [Requirement Z] is implemented as described in [technical detail]

Attached: [screenshots, screen recording, or documentation]

We respectfully request re-review of this decision."
```

```
❌ BAD appeal examples:

"This is unfair. Other apps do the same thing. Please approve."
→ Apple reviews each app independently

"We've been rejected 3 times and are losing money."
→ Financial pressure is not relevant to guideline compliance

"The reviewer didn't understand our app."
→ Vague. Show specifically what they missed.

"We need this approved by Friday for our launch."
→ Deadlines are not App Review's concern in an appeal.
  Fix the issue, then request expedited review (?topic=expedite) — that's the deadline tool.
```

#### Step 3: Escalate if needed

If appeal is denied:
1. Use Reply to App Review to request a call with an Apple representative (available once App Review has answered your message; calls are typically completed within 3-5 business days)
2. For guideline questions, request a 30-minute "Meet with App Review" appointment (informational; it doesn't change a decision)
3. Consider whether the app genuinely needs architectural changes

#### Verification
- Wait for the Board's response in ASC before resubmitting (resubmitting starts a new review and closes the appeal)
- File ONE appeal per rejected submission, covering every cited guideline
- Respond to any information requests before filing appeal

---

### Pattern 8: Guideline 4.2/4.3 — Minimum Functionality / Spam

> Patterns 8-9 address subjective rejections where the fix is demonstrating value or compliance, not changing code.

**Time to resolve** 1-4 weeks (requires app changes, not just metadata)

#### What each guideline covers

- **4.2**: Not enough features, content, or lasting value beyond a repackaged website. Template and app-generation-service apps fall here too (4.2.6): the content's provider must submit them.
- **4.3**: (a) several Bundle IDs of the same app, or (b) an app indistinguishable from what's already widely available.

#### Detection — is this really a 4.2/4.3?

Before assuming the rejection is valid, check for misclassification:

```bash
# Is the app a WKWebView wrapper?
grep -rn "WKWebView\|SFSafariViewController\|UIWebView" --include="*.swift" .

# Does the app use native features at all?
grep -rn "import CoreLocation\|import AVFoundation\|import UserNotifications\|import HealthKit\|import CoreML" --include="*.swift" .

# Is the codebase template-generated? (common template markers)
grep -rn "powered by\|generated by\|template\|starter kit" --include="*.swift" --include="*.plist" .
```

If `WKWebView` is the primary UI and native feature imports are absent, the rejection is likely valid.

#### Response decision tree

```
Is the rejection valid? (be honest)
│
├─ YES, app is thin / web wrapper
│  ├─ Can you add meaningful native features? → Add them (see Evidence Checklist)
│  └─ Core value IS the web content? → Consider a web app instead
│
├─ PARTIALLY, app has value but reviewer missed it
│  ├─ Did you provide demo credentials? → If not, add them in App Review Information, then reply to App Review (no resubmission needed)
│  ├─ Is the value hidden behind onboarding? → Add review notes explaining path to value
│  └─ Does the app need content/data to show value? → Pre-populate sample data for review
│
└─ NO, app is clearly feature-rich
   └─ Appeal with detailed functionality walkthrough (Pattern 7)
      Include: feature list, screenshots of each major screen, video demo
```

#### Evidence checklist — what satisfies reviewers

**For 4.2 (Minimum Functionality)** — demonstrate native value:

```
Features that prove native value:
☐ Offline functionality (data available without network)
☐ Push notifications with meaningful triggers
☐ Device API usage (camera, location, sensors, HealthKit)
☐ Custom UI beyond web content (native controls, animations, gestures)
☐ Local data persistence and sync
☐ Widget, Live Activity, or Watch companion
☐ Accessibility features (VoiceOver, Dynamic Type)
☐ System integration (Shortcuts, Share Extension, Spotlight)

Changes that DON'T help:
✗ Adding a splash screen or settings-only screen to a web wrapper
✗ Cosmetic changes (colors/fonts) without functional native features
```

**For 4.3 (Spam / Duplicate)** — demonstrate uniqueness:

```
How to differentiate:
☐ Unique UI that doesn't match other apps in your catalog
☐ Different target audience with distinct feature set
☐ Separate branding (icon, name, color scheme)
☐ Features that justify a separate app vs. being a mode in an existing app
☐ Distinct App Store description and screenshots
☐ Different primary use case (not just themed variants)

If you have multiple similar apps:
☐ Consolidate into one app with multiple modes/themes
☐ Remove duplicates before resubmitting
☐ Explain in review notes why apps need to be separate
```

#### Communication template

```
Reply to App Review (adapt for 4.2 or 4.3):

"Thank you for your feedback. [Choose one]:

For 4.2: We have added native features that provide value beyond our
web presence: [list features with device capabilities used].

For 4.3: Our app is distinct from [similar app] — different target
audience ([X] vs [Y]), unique features ([list]), separate branding.

[Attach: screenshots of each major screen, 30-60s video walkthrough]
Demo credentials: [username] / [password]"
```

#### Verification

- Test the app yourself: would YOU download this instead of using the website?
- Compare against your other apps: can you clearly articulate why they're separate?
- Pre-populate demo data so the reviewer sees value immediately
- Record a 30-60 second walkthrough video showing native features in action

---

### Pattern 9: Guideline 1.x — Safety: Content / UGC / Kids

**Time to resolve** 1-3 weeks (requires moderation infrastructure or content changes)

#### What each guideline covers

- **1.1**: Objectionable content, including content accessible through your app.
- **1.2**: User-generated content without adequate moderation. If users can post anything, you need all four of Apple's required mechanisms (see Implementation checklist). AI content creation apps count too.
- **1.3**: Kids Category rules on links out, purchases, data sent to third parties, and third-party analytics and ads. They keep applying to later updates even if you deselect the category.

#### Detection — which sub-guideline?

```
Does the app have UGC?
├─ YES → Likely 1.2 (moderation required)
│  ├─ Comments, posts, or forums? → Need reporting + moderation
│  ├─ Photo/video uploads visible to others? → Need content review
│  ├─ User profiles visible to others? → Need profile reporting
│  └─ Chat or messaging? → Need blocking + reporting + content filtering
│
├─ Is it in the Kids category?
│  └─ YES → Likely 1.3 (strict requirements)
│     ├─ Any third-party analytics or ad SDKs? → Remove, or meet Apple's limited exceptions
│     ├─ Any external links? → Must be gated or removed
│     └─ Any purchases? → Must have parental gate
│
└─ Does it display third-party or app-provided content?
   └─ YES → Likely 1.1 (content standards)
      ├─ Web content via WKWebView? → Must filter or restrict
      ├─ AI-generated content? → Must moderate outputs
      └─ Content from third-party APIs? → Must filter before display
```

#### Response decision tree

**UGC rejection (1.2)**:
```
What moderation exists?
│
├─ No moderation at all
│  └─ Implement complete moderation system (see Implementation Checklist)
│
├─ Reporting exists but insufficient
│  ├─ Missing blocking? → Add user blocking (immediate effect)
│  ├─ No response workflow? → Add timely handling of reports
│  ├─ No filtering before posting? → Add content queue or ML filtering
│  └─ No published contact info? → Add it where users can easily find it
│
└─ Moderation exists but not visible to reviewer
   └─ Add review notes explaining moderation flow + demo how to trigger it
```

**Kids category rejection (1.3)**:
```
What triggered the rejection?
│
├─ Third-party SDKs
│  └─ Remove analytics/ads SDKs (check Firebase Analytics, Facebook SDK, AdMob)
│     Limited exceptions: analytics that collect no IDFA and no identifiable,
│     location, or device information; contextual ads from a service with public
│     Kids Category policies, including human review of ad creatives.
│     Link the ad service's policies in the review notes. Apple's rules name
│     no SDK certification program
│
├─ External links
│  └─ Remove all links OR gate behind parental verification
│     Includes: "Visit our website", social media links, "More apps"
│
├─ In-app purchases
│  └─ Add parental gate before ANY purchase flow
│     Gate must be an adult-level task (e.g., a math problem)
│     Simple "Are you 18?" button is NOT sufficient
│
└─ Data collection
   └─ Send no personal or device information to third parties
      If you collect personal data from a minor yourself: privacy policy plus
      compliance with children's privacy laws (COPPA, GDPR); a parental gate
      is generally not the same as parental consent (5.1.4)
```

#### Implementation checklist — minimum viable moderation (1.2)

```
Required by 1.2 for ANY app with UGC:
☐ Filtering that keeps objectionable material from being posted (review queue or ML pre-screening)
☐ Reporting of offensive content, with timely responses
☐ Ability to block abusive users
☐ Published contact information, so users can easily reach you

Good practice (not in the guideline text):
☐ Report button on every piece of user content (visible, not buried)
☐ Blocking takes effect immediately
☐ Ability to remove content and ban users
☐ Terms of Use / Community Guidelines linked from content creation screens
☐ A stated response time for reports, such as 24 hours
```

#### Kids category requirements (1.3)

```
Kids Category (1.3, 5.1.4):
☐ No personal or device information sent to third parties
☐ No third-party analytics or advertising, unless it meets the limited exceptions above
☐ Links out of the app only behind a parental gate
☐ Purchases only behind a parental gate (an adult-level task, not a simple age button)
☐ Compliance with children's privacy laws wherever you collect data from kids (COPPA, GDPR)
☐ Privacy policy present, covering children's data; chat and shared photos or
  drawings count as personal information
☐ Every third-party SDK audited for what it sends (analytics, ads, crash reporting)
```

#### Communication template

```
Reply to App Review (adapt for 1.2 or 1.3):

"Thank you for your feedback. [Choose one]:

For 1.2 (UGC): We have implemented moderation: content filtering
[how], report button on all content [location], user blocking,
contact information at [location]. To test: create a post → [...]
menu → Report.

For 1.3 (Kids): Removed [SDKs]. External links [removed/gated].
Added parental gate for purchases. Data collected: [none/list].
Privacy policy updated at [URL].

[Attach: screenshots showing moderation/parental gate flow]"
```

#### Verification

- Test the report flow end-to-end: report content, verify it reaches a review queue
- Test the block flow: block a user, verify their content is hidden immediately
- For Kids: tap every link and purchase path and confirm each sits behind the parental gate
- For Kids: run `grep -rlia "firebase\|facebook\|google\|admob" YourApp.app` on the built bundle, adding the names of any other SDKs you use; it lists matching files, embedded frameworks included (keep `-a`: some greps skip binaries without it)
- Have someone unfamiliar with the app try to find the report/block buttons — if they can't find them in 5 seconds, they're not prominent enough

---

## Quick Reference Table

| Rejection Type | Likely Cause | First Check | Pattern | Typical Fix Time |
|---|---|---|---|---|
| Guideline 2.1 | Crashes/placeholders | Test on device, search placeholders | 1 | 1-3 days |
| Guideline 2.3 | Metadata mismatch | Compare screenshots to app | 2 | 1 day (no build) |
| Guideline 5.1 | Privacy gaps | Check policy + manifest + purpose strings | 3 | 2-5 days |
| Guideline 4.8 | No equivalent private login option | Check for third-party login | 4 | 3-5 days |
| Guideline 3.x | Payment method | Review IAP flows | 5 | 3-14 days |
| Invalid Binary / Failed upload | Technical gate | Check SDK, manifest, signing | 6 | 1-2 days |
| Guideline 1.x | Safety/content/UGC | Check UGC moderation + Kids compliance | 9 | 1-3 weeks |
| Guideline 4.2/4.3 | Thin app/spam | Audit native features + app uniqueness | 8 | 1-4 weeks |

**Under deadline pressure?** Fix the cited issues, submit, then request expedited review (developer.apple.com/contact/app-store/?topic=expedite; granted as availability and demand allow). Never resubmit unchanged — Apple says it delays review and results in the same outcome (Pattern 7).

## Production Crisis Scenario

### Context: App rejected for 3rd time, different reason each time, launch is tomorrow

**Situation**: Marketing committed to a launch date. App was rejected for crashes (fixed), then metadata (fixed), now privacy policy "doesn't match actual data collection."

**Pressure signals**:
- Product team already sent press releases with launch date
- App Store rating will drop if launch delayed
- Manager asking "why wasn't this caught earlier?"
- Temptation to quick-fix only the cited privacy issue

**Why this happens**: Fixing one issue can expose the next: a crash or a broken login keeps the reviewer from reaching the rest of the app. New issues on a later review don't mean "the reviewer is picking on you".

#### Rationalization traps (DO NOT fall into these)

1. *"Just fix the privacy policy wording and resubmit"*
   - The reviewer said "doesn't match actual data collection"
   - That means your app collects data you didn't disclose
   - A wording change without auditing actual data collection = another rejection

2. *"The reviewer is being unreasonable, let's appeal"*
   - Three rejections for three different valid issues is not unreasonable
   - An appeal costs days you could spend fixing and resubmitting

3. *"Let's remove the privacy-sensitive features to ship faster"*
   - Removing features changes the app, requiring re-review of everything
   - May introduce new issues (broken UI, missing functionality)

4. *"Different reviewer next time might not notice"*
   - Apple: resubmitting with unresolved issues delays review and results in the same outcome
   - Repeated rejection for the same guideline makes review take longer

#### MANDATORY approach

1. Don't panic. Don't resubmit without a thorough fix.
2. Run the COMPLETE pre-flight checklist — not just the cited issue.
3. Audit all data collection: every SDK, every analytics call, every API request that sends user data.
4. Generate a privacy report (Product > Archive, then Control-click the archive in the Organizer > Generate Privacy Report) and cross-reference with privacy policy.
5. Fix privacy policy to specifically list every data type actually collected.
6. Verify all previous rejection issues still fixed (crashes, metadata).
7. Submit, then request expedited review at developer.apple.com/contact/app-store/?topic=expedite if genuinely time-critical.
8. Communicate to stakeholders: "Each review fixes more issues. This submission addresses privacy compliance comprehensively."

#### Time comparison

Apple's goal is to review at least 50% of submissions within 24 hours and 90% within 48 hours, so the number of review cycles decides the total.

| Approach | Review cycles |
|---|---|
| Quick fix + resubmit | At least one more, likely several |
| Full audit + thorough fix | One, if the audit found everything |
| Full audit + expedited review | One, sooner if Apple grants the request (no promised turnaround) |

#### Professional communication template

```
To stakeholders:

"Root cause: Our third-party analytics SDK collects device identifiers
that weren't disclosed in our privacy policy or nutrition labels.

Fix: Updated privacy policy, privacy nutrition labels in ASC, and
PrivacyInfo.xcprivacy to accurately reflect all data collection.
Also audited all SDKs for undisclosed collection.

Timeline: Resubmitting today with expedited review request.
Apple aims to review 90% of submissions within 48 hours; an
expedited review isn't guaranteed.

Prevention: Adding privacy audit to our pre-submission checklist
so future submissions include accurate disclosure from the start."
```

---

## Common Mistakes

### 1. Skimming the Rejection Message

**Problem** Developer reads "Guideline 5.1" and assumes they know the issue without reading the full explanation.

**Why it fails** Guideline 5.1 covers privacy policy, purpose strings, consent, tracking, account deletion, AND data sharing disclosure. The rejection message tells you exactly which aspect failed. Guessing the wrong one wastes a full review cycle.

**Fix**: Copy the FULL rejection text. Highlight every specific requirement mentioned. Map each one to the fix before writing any code.

### 2. Fixing Only the Cited Issue

**Problem** Rejection cites Guideline 5.1 (privacy). Developer fixes privacy but doesn't check for other issues.

**Why it fails** A later review can find issues the last one didn't reach or cite. If you only fix privacy, the next review might find a Guideline 4.8 (login) issue.

**Fix**: Before every resubmission, run through ALL common rejection patterns (1-6). Fix everything proactively. One thorough submission beats three partial ones.

### 3. Resubmitting Without Changes

**Problem** "Maybe a different reviewer will approve it."

**Why it fails** Apple says resubmitting with unresolved issues delays review and results in the same outcome, and repeated rejection for the same guideline makes review take longer.

**Fix**: Always make at least the changes the reviewer requested. If you believe the rejection is wrong, reply in ASC with evidence first.

### 4. Arguing Emotionally in App Review Messages

**Problem** "This is unfair! Other apps do this! You're blocking our business!"

**Why it fails** App Review is a technical compliance review, not a negotiation. Emotional arguments are ignored. Specific evidence of compliance works.

**Fix**: Be factual, specific, and professional. Quote the guideline. Show screenshots. Provide technical evidence.

### 5. Ignoring Third-Party SDK Issues

**Problem** "We don't collect that data — it must be the SDK."

**Why it fails** Your app is responsible for ALL SDK behavior. If Facebook SDK collects device identifiers, YOUR privacy policy and nutrition labels must disclose it.

**Fix**: Audit every third-party SDK. Generate Privacy Report to see aggregate data collection. Update privacy policy and nutrition labels to cover all SDK behavior.

### 6. Deploying Backend Changes During Review

**Problem** Pushing a backend update that changes API responses while the app is under review.

**Why it fails** Reviewers may test at any time during the review window. A backend change that breaks the reviewed build = crash during review = Guideline 2.1 rejection.

**Fix**: Freeze backend during review period. If changes are necessary, ensure backward compatibility with the submitted build.

### 7. Not Using Expedited Review When Available

**Problem** Developer doesn't know about or doesn't use expedited review for critical situations.

**Why it fails** Standard review (Apple: at least 50% within 24 hours, 90% within 48 hours) can still miss a critical fix or event date that expedited review exists for.

**Fix**: After submitting, request expedited review at developer.apple.com/contact/app-store/?topic=expedite for critical bug fixes or a release tied to an event. Apple reserves it for matters of genuine urgency and may reject future requests from developers who abuse it.

---

## Pre-Submission Checklist

Run through this BEFORE every App Store submission to prevent rejections:

```
App Completeness (2.1):
☐ Tested on latest shipping iOS version on physical device
☐ Tested on at least 2 device sizes (iPhone SE, iPhone Pro Max), and on an iPad if the app runs on iPad (reviewers often test there)
☐ No placeholder text (search: Lorem, TODO, FIXME, placeholder, sample)
☐ All URLs resolve (support URL, privacy policy, in-app links)
☐ Demo credentials provided if login required (non-expiring)
☐ Backend stable and not deploying during review window

Metadata (2.3):
☐ Screenshots taken from submitted build (not dev build)
☐ Every feature in description exists and works
☐ No trademarked terms in keywords
☐ Age rating matches content
☐ "What's New" text accurate

Privacy (5.1):
☐ Privacy policy accessible in-app AND via URL in ASC
☐ Privacy policy matches actual data collection
☐ Every permission has specific, honest purpose string
☐ PrivacyInfo.xcprivacy exists and lists all required reason APIs
☐ Privacy Report generated and cross-referenced
☐ ATT implemented if any cross-app tracking
☐ Privacy nutrition labels accurate (including third-party SDKs)

Sign in with Apple (4.8):
☐ If third-party login exists, SIWA (or an equivalent private option) offered at same prominence
☐ SIWA flow works: sign in, account creation, revocation handling
☐ Account deletion supported (required since June 2022)

Business (3.x):
☐ All digital goods/features use Apple IAP
☐ First IAP of each type added to the same submission as the app version
☐ Subscription terms clear before purchase
☐ Loot box odds disclosed if applicable

Technical (Binary):
☐ Xcode version meets Apple's current requirements
☐ "Validate App" passes in Xcode Organizer
☐ Export compliance answered (ITSAppUsesNonExemptEncryption key, or the questions in ASC)
☐ Provisioning profile not expired
☐ Tested with release configuration on device

Safety & Content (1.x):
☐ If UGC: filtering, reporting, blocking, and published contact info all in place
☐ If Kids category: no personal or device data to third parties, SDKs audited, links and purchases behind a parental gate
☐ AI-generated or third-party content has moderation/filtering

Design & Originality (4.2/4.3):
☐ App provides native value beyond a website (offline, push, device APIs)
☐ App is distinct from other apps in your catalog
☐ Demo data pre-populated for reviewer if app needs content to show value
```

---

## Cross-References

- **app-store-connect-ref** — crash reports, TestFlight feedback, and metrics (Xcode Organizer and ASC)
- **axiom-integration** (skills/privacy-ux.md) — Privacy manifest implementation details and required reason APIs
- **axiom-integration** (skills/storekit-ref.md) — StoreKit 2 IAP/subscription implementation
- **axiom-accessibility** (skills/accessibility-diag.md) — Accessibility compliance (VoiceOver, Dynamic Type, WCAG)
- **axiom-build** — Build failures before upload (signing: `axiom-security (skills/code-signing-diag.md)`)
- **axiom-tools (skills/axsym-ref.md)** — Symbolicate reviewer crash `.ips` files, get `pattern_tag` + crashed-thread frames

## Resources

**WWDC**: 2025-328

**Docs**: /app-store/review/guidelines, /distribute/app-review, /support/offering-account-deletion-in-your-app, /contact/app-store/?topic=appeal

**Skills**: app-store-connect-ref, axiom-integration (skills/privacy-ux.md), axiom-integration (skills/storekit-ref.md), axiom-accessibility (skills/accessibility-diag.md), axiom-tools (skills/axsym-ref.md)
