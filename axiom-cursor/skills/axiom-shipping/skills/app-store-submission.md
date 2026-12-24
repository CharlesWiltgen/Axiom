## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.


# App Store Submission

## Overview

Systematic pre-flight checklist that catches the most common App Store rejection causes before submission. **Core principle**: Ship once, ship right. Apple reports that over 40% of unresolved review issues relate to Guideline 2.1 (App Completeness) — crashes, placeholders, incomplete information. A disciplined pre-flight process eliminates these preventable rejections.

**Key insight**: Apple rejected about 1.93 million submissions in 2024. Many rejections are not policy disagreements — they are checklist failures. A 30-minute pre-flight can save days of rejection-fix-resubmit cycles.

The day counts in this skill are estimates of a full fix-and-resubmit cycle, not Apple figures. Apple's goal is to review 90% of submissions within 48 hours, so most of the time is your own rework.

## When to Use This Skill

✅ **Use this skill when**:
- Preparing to submit an app or update to the App Store
- Submitting your first app as a new developer
- Responding to an App Review rejection
- Running a pre-submission audit before TestFlight or production
- Updating an existing app after a long gap (new requirements may apply)
- Wondering "is my app ready to submit?"

❌ **Do NOT use this skill for**:
- Code signing and provisioning profiles (use build-debugging)
- CI/CD pipeline setup
- Performance optimization (use axiom-performance)
- UI testing automation (use ui-testing)
- In-app purchase implementation (use storekit-ref)
- Privacy manifest details (use privacy-ux for deep implementation)

## Example Prompts

Real questions developers ask that this skill answers:

#### 1. "Is my app ready to submit to the App Store?"
> The skill provides a complete pre-flight checklist covering build, privacy, metadata, accounts, review info, content, and regional requirements

#### 2. "What do I need before submitting my first iOS app?"
> The skill walks through every requirement from scratch — privacy manifest, metadata fields, screenshots, demo credentials, age rating

#### 3. "I keep getting rejected, what am I missing?"
> The skill provides anti-patterns with specific rejection causes and the decision tree to identify gaps

#### 4. "What's the pre-submission checklist for App Store?"
> The skill provides a categorized mandatory checklist built around the common rejection triggers

#### 5. "Do I need a privacy manifest?"
> Almost always. Since May 2024, App Store Connect refuses uploads that use a required-reason API (`UserDefaults` is one) without declaring it in a manifest; macOS apps are exempt. The skill explains when and how.

#### 6. "My app update was rejected for metadata issues"
> The skill covers metadata completeness requirements and the common gaps that trigger Guideline 2.3 rejections

---

## Anti-Patterns

### 1. Submitting without device testing

**Time cost**: 3-7 days (rejection + fix + resubmit wait)

**Symptom**: Rejection for Guideline 2.1 — App Completeness. Crashes, broken flows, or missing functionality discovered by App Review.

❌ **BAD**: Test only in Simulator, submit when build succeeds
```
"It works in Simulator, ship it"
→ Rejection: App crashes on launch on iPhone 15 Pro (memory limit)
→ 3-7 day delay
```

✅ **GOOD**: Test on physical device with latest shipping OS, exercise all user flows
```bash
# Build for device
xcodebuild -scheme YourApp \
  -destination 'platform=iOS,name=Your iPhone'

# Test critical paths:
# - Launch → main screen loads
# - All tabs/screens accessible
# - Core user flows complete without crash
# - Edge cases: no network, low storage, interruptions

# After testing, symbolicate your app's crashes to catch reviewer-blocking bugs early.
# Device crash reports are not in ~/Library/Logs/DiagnosticReports (that holds the Mac's and
# the Simulator's): get them from Device Hub's Diagnostic reports panel (Xcode 27), or copy them with
# xcrun devicectl device copy from --domain-type systemCrashLogs (see its --help).
axsym crash --format=summary <path-to-YourApp-ips>
# pattern_tag names a known cause (unclassified = no rule matched). Any crash of your app on a
# critical path is likely to be rejected under Guideline 2.1, whatever the tag.
```

**Why it works**: Simulator hides real-device constraints — memory limits, cellular networking behavior, hardware-specific APIs, thermal throttling. App Review tests on physical devices.

---

### 2. Missing or inadequate privacy policy

**Time cost**: 2-5 days (rejection + policy creation + resubmit)

**Symptom**: Rejection for Guideline 5.1.1(i) — Data Collection and Storage. Privacy policy missing, inaccessible, or inconsistent with actual data practices.

❌ **BAD**: No privacy policy URL, or a generic template that doesn't match actual data collection
```
Privacy Policy URL: (empty)
— or —
Privacy Policy: "We respect your privacy" (generic, no specifics)
```

✅ **GOOD**: Privacy policy accessible in two places, specific to your app's data practices
```
1. App Store Connect → App Information → Privacy Policy URL
2. In-app → Settings/About screen → Privacy Policy link
3. Policy content lists:
   - All collected data types
   - How each type is used
   - Third-party sharing (who and why)
   - Data retention period
   - How to request deletion
```

**Three-way consistency**: Apple compares (a) your app's actual behavior, (b) your privacy policy content, and (c) your Privacy Nutrition Labels in ASC. All three must agree. If any of these three disagree, you risk a rejection: 5.1.1(i) covers the policy, and 2.3 requires accurate privacy information in your metadata. Check each SDK's documentation for its privacy manifest and data collection disclosure — your app's total data collection is your code PLUS all SDK data collection.

**Why it works**: Guideline 5.1.1(i) requires privacy policy accessible BOTH in ASC metadata AND within the app. The policy must specifically describe your app's data practices, not a generic template.

---

### 3. Placeholder content left in build

**Time cost**: 3-5 days (rejection + content replacement + resubmit)

**Symptom**: Rejection for Guideline 2.1 — App Completeness. Reviewers find placeholder text, empty screens, or TODO artifacts.

❌ **BAD**: Ship with development artifacts visible to users
```
- "Lorem ipsum" text in onboarding
- Empty tab that shows "Coming Soon"
- Button that opens alert "Not implemented yet"
- Default app icon (white grid)
```

✅ **GOOD**: Every screen has final content and production assets
```
Pre-submission content audit:
- [ ] Every screen has real content (no lorem ipsum)
- [ ] All images are final production assets
- [ ] No "Coming Soon" or "Under Construction" screens
- [ ] All buttons perform their intended action
- [ ] Default/empty states have proper messaging
- [ ] App icon is final and meets the platform's spec (iOS: 1024x1024, opaque background)
```

**Why it works**: Guideline 2.1(a) says to remove placeholder text, empty websites, and other temporary content before you submit. Assume a reviewer can reach any screen, menu, or button, including states you consider edge cases.

---

### 4. Ignoring privacy manifest

**Time cost**: 1-3 days (refused upload + manifest creation + new build)

**Symptom**: App Store Connect refuses the upload before human review, because of undeclared Required Reason APIs, an invalid manifest, or a listed third-party SDK without its manifest.

❌ **BAD**: No privacy manifest, or missing Required Reason API declarations
```
No PrivacyInfo.xcprivacy in project
— or —
Using UserDefaults, file timestamps, disk space APIs
without declaring approved reasons
```

✅ **GOOD**: Privacy manifest present with all Required Reason APIs declared
```
Project must contain:
├── PrivacyInfo.xcprivacy
│   ├── NSPrivacyTracking (true/false)
│   ├── NSPrivacyTrackingDomains (if tracking)
│   ├── NSPrivacyCollectedDataTypes (all types)
│   └── NSPrivacyAccessedAPITypes (all Required Reason APIs)
│
└── Third-party SDK manifests (each SDK includes its own)
```

Common Required Reason APIs that need declaration — each category has several approved codes, and the declared code must match the actual use (complete table in `skills/app-store-ref.md`):
- `UserDefaults` → e.g. `CA92.1` (same app) or `1C8F.1` (same App Group)
- File timestamp APIs → e.g. `C617.1` (inside app or group container) or `DDA9.1` (display to user)
- Disk space APIs → e.g. `E174.1` (write or delete a file) or `85F4.1` (display to user)
- System boot time → e.g. `35F9.1` (measure elapsed time)

**Why it works**: Since May 2024, this is an automated gate on uploads for iOS, iPadOS, tvOS, visionOS, and watchOS. No human reviewer involved — App Store Connect doesn't accept builds missing required privacy declarations.

---

### 5. Third-party login without an equivalent option (Sign in with Apple)

**Time cost**: 3-7 days (SIWA implementation + resubmit)

**Symptom**: Rejection for Guideline 4.8. App uses a third-party or social login (Google, Facebook) for the primary account but offers no equivalent privacy-focused login such as Sign in with Apple.

❌ **BAD**: Third-party login without an equivalent option
```swift
// Login screen offers:
// - Sign in with Google
// - Sign in with Facebook
// - Email/password
// ← Missing: Sign in with Apple
```

✅ **GOOD**: SIWA offered as equivalent option alongside any third-party login
```swift
// Login screen offers:
// - Sign in with Apple ← meets 4.8's equivalent-login requirement
// - Sign in with Google
// - Sign in with Facebook
// - Email/password
```

**Exceptions** (no other login service required):
- App exclusively uses the company's own account setup and sign-in
- Alternative app marketplace (or an app from one) using a marketplace-specific login
- Education, enterprise, or business apps that require an existing education or enterprise account
- Apps that authenticate with a government or industry-backed citizen ID or electronic ID
- Apps that are a client for a specific third-party service the user signs in to directly

**Why it works**: When a third-party or social login sets up or authenticates the primary account, Guideline 4.8 requires an equivalent option that limits data collection to name and email, lets users keep their email private, and doesn't collect app interactions for advertising without consent. Sign in with Apple meets all three, so it is the usual choice, but the guideline no longer names it.

---

### 6. No account deletion flow

**Time cost**: 5-10 days (implementation + testing + resubmit)

**Symptom**: Rejection for Guideline 5.1.1(v). App allows account creation but provides no way to delete the account.

❌ **BAD**: Account creation without deletion capability
```
- Sign up button exists
- No "Delete Account" anywhere in app
- "Contact support to delete" (not sufficient)
- "Deactivate account" (not the same as delete)
```

✅ **GOOD**: Full account deletion flow accessible in-app
```
Account deletion requirements:
1. Discoverable in Settings/Profile (not hidden)
2. Clearly labeled "Delete Account" (not "Deactivate")
3. Explains what deletion means (data removed, timeline)
4. Confirms completion to user
5. If Sign in with Apple used → revoke SIWA token
6. If active subscriptions → inform user to cancel first
7. If deletion isn't immediate, says how long it will take (Apple accepts a reasonable time for a manual process)
```

```swift
// Revoking Sign in with Apple tokens (Apple expects this if SIWA is used)
// The app can re-authenticate to get a fresh authorization code for your server:
let appleIDProvider = ASAuthorizationAppleIDProvider()
let request = appleIDProvider.createRequest()

// After user confirms deletion, your server (not the app):
// POST https://appleid.apple.com/auth/revoke with the user's refresh or access token
// Then delete server-side account data
```

**Why it works**: Required since June 2022. Must be actual deletion (not deactivation), must be initiated in-app (it may finish on a web page you link to directly, but not through email or phone support), and should revoke SIWA tokens if used. If you hold no token to revoke, still delete the account and direct the user to revoke access manually (TN3194).

---

### 7. Wrong age rating

**Time cost**: 2-4 days (re-answer questionnaire + possible content changes + resubmit)

**Symptom**: Rejection for Guideline 2.3.6 — Inaccurate metadata. Age rating doesn't reflect actual app content or capabilities.

❌ **BAD**: Understate content to get lower rating
```
App has user-generated content (chat, posts)
but age rating questionnaire answered "No UGC"

App has cartoon violence in gameplay
but answered "No violence"
```

✅ **GOOD**: Answer age rating questionnaire accurately
```
Declare honestly:
- User-generated content (chat, forums, social features)
- Violence (even cartoon/fantasy)
- Mature themes
- Profanity / crude humor
- Gambling (simulated or real)
- Horror / fear themes
- Medical / treatment information
- Unrestricted web access (WebView with open URLs)
```

**Updated age ratings (effective January 31, 2026)**: Apple expanded from 4+/9+/12+/17+ to 5 tiers (4+/9+/13+/16+/18+) with new capability declarations for messaging, UGC, advertising, and parental controls. All developers must have completed the updated questionnaire — app updates are blocked without it.

**Why it works**: Mismatched ratings violate Guideline 2.3.6. Check UGC and web access first: they are easy to miss because they are capabilities, not content you made.

---

### 8. Missing demo credentials

**Time cost**: 3-5 days (rejection + credential creation + resubmit wait)

**Symptom**: Rejection for Guideline 2.1. Reviewer unable to test app because login is required and no test account was provided.

❌ **BAD**: App requires login, but no demo account in review notes
```
App Review Information:
  Notes: (empty)
  Demo Account: (empty)
  Demo Password: (empty)
→ Reviewer sees login screen, can't proceed, rejects
```

✅ **GOOD**: Working demo credentials with clear instructions
```
App Review Information:
  Demo Account: demo@yourapp.com
  Demo Password: AppReview2025!
  Notes: "Log in with the demo account above.
         The account has sample data pre-loaded.
         To test [feature X], navigate to Tab 2 > Settings.
         If 2FA is required, use code: 123456"

Requirements:
- Account must not expire during review (1-2 weeks minimum)
- Account must have representative data
- Include any special setup steps
- If hardware required, explain workarounds
- If location-specific, provide test coordinates
```

**Why it works**: Reviewers cannot test what they cannot access. If your app has a login, Guideline 2.1(a) requires demo account info; a built-in demo mode can replace it only with Apple's prior approval.

---

## Decision Tree

```
Is my app ready to submit?
│
├─ Does it crash on a real device?
│  ├─ YES → STOP. Fix crashes first (Guideline 2.1)
│  └─ NO → Continue
│
├─ Privacy manifest (PrivacyInfo.xcprivacy) present?
│  ├─ NO → Add privacy manifest with Required Reason APIs
│  └─ YES → Continue
│
├─ Privacy policy URL set in App Store Connect?
│  ├─ NO → Add privacy policy URL in ASC
│  └─ YES → Is it also accessible in-app?
│     ├─ NO → Add in-app privacy policy link
│     └─ YES → Continue
│
├─ All screenshots final and matching current app?
│  ├─ NO → Update screenshots for all required device sizes
│  └─ YES → Continue
│
├─ Does app create user accounts?
│  ├─ YES → Account deletion implemented and discoverable?
│  │  ├─ NO → Implement account deletion flow
│  │  └─ YES → Continue
│  └─ NO → Continue
│
├─ Does app offer third-party login (Google, Facebook, etc.)?
│  ├─ YES → Equivalent privacy-focused login (e.g. Sign in with Apple) offered?
│  │  ├─ NO → Add one, usually SIWA (unless exemption applies)
│  │  └─ YES → Continue
│  └─ NO → Continue
│
├─ Does app have in-app purchases or subscriptions?
│  ├─ YES → New IAP items added to a submission in ASC?
│  │  ├─ NO → Add for Review (first item of each type goes in with a new app version)
│  │  └─ YES → Restore Purchases button implemented?
│  │     ├─ NO → Add Restore Purchases functionality
│  │     └─ YES → Continue
│  └─ NO → Continue
│
├─ Does app use encryption that isn't built into Apple's OS?
│  ├─ YES → Set ITSAppUsesNonExemptEncryption = YES. Required documents uploaded?
│  │  ├─ NO → Proprietary algorithm: US CCATS + French declaration (if in France)
│  │  │       Bundled standard algorithm: French declaration only (if in France)
│  │  └─ YES or none required → Continue
│  └─ NO → Set ITSAppUsesNonExemptEncryption = NO in Info.plist
│
├─ Distributing in EU?
│  ├─ YES → DSA trader status verified in ASC?
│  │  ├─ NO → Complete trader verification in ASC
│  │  └─ YES → Continue
│  └─ NO → Continue
│
├─ Does app require login to function?
│  ├─ YES → Demo credentials in App Review notes?
│  │  ├─ NO → Add working demo account + password + instructions
│  │  └─ YES → Continue
│  └─ NO → Continue
│
├─ Age rating questionnaire completed honestly?
│  ├─ NO → Complete updated questionnaire (new 13+/16+/18+ ratings)
│  └─ YES → Continue
│
├─ Any placeholder content remaining?
│  ├─ YES → Replace all placeholders with final content
│  └─ NO → Continue
│
└─ All checks passed → READY TO SUBMIT
```

---

## Mandatory Pre-Flight Checklist

Run this entire checklist before every submission. Check every item, not just the ones you think apply.

### 1. Build Configuration

- [ ] Built with the SDK Apple requires (iOS 26 SDK or later, required since April 28, 2026)
- [ ] Launch screen declared if building with the iOS 27 SDK or later — Info.plist must contain one of `UILaunchScreen`, `UILaunchStoryboardName`, `UILaunchScreens`, `UILaunchStoryboards`; App Store Connect validates at upload, iPhone AND iPad apps, App Store and alternative marketplaces alike (TN3208)
- [ ] `ITSAppUsesNonExemptEncryption` set in Info.plist (`NO` if the app only uses encryption built into Apple's OS, such as HTTPS through URLSession)
- [ ] App tested on physical device with latest shipping iOS version
- [ ] App works over IPv6-only network (Guideline 2.5.5)
- [ ] No private/undocumented API usage
- [ ] No references to pre-release/beta OS features unless targeting that OS
- [ ] Minimum deployment target is reasonable (not unnecessarily high)
- [ ] Release build tested (not just Debug configuration)

### 2. Privacy

- [ ] `PrivacyInfo.xcprivacy` file present in app target
- [ ] All Required Reason APIs declared with approved reason codes
- [ ] Third-party SDKs each include their own privacy manifests
- [ ] Privacy policy URL set in App Store Connect
- [ ] Privacy policy accessible in-app (Settings/About screen)
- [ ] Privacy policy content matches actual data collection practices
- [ ] All `NS*UsageDescription` purpose strings present (Camera, Location, etc.)
- [ ] Purpose strings explain user benefit (not just "we need access")
- [ ] App Tracking Transparency implemented if tracking users (ATT)
- [ ] Privacy Nutrition Labels completed in ASC matching manifest

### 3. Metadata

- [ ] App name (30 character limit, no keyword stuffing)
- [ ] Subtitle (30 character limit)
- [ ] Description (accurate, no misleading claims)
- [ ] Keywords (100-byte limit, comma-separated)
- [ ] Category and secondary category set
- [ ] Screenshots for every size App Store Connect requires: Apple's list names iPhone 6.3" (Dynamic Island, medium display) and, for iPad apps, 13"; its per-size notes also treat 6.9" (or 6.5") as required, so confirm in App Store Connect
- [ ] Screenshots reflect current app UI (not outdated)
- [ ] App Preview videos current (if using)
- [ ] Support URL valid and accessible
- [ ] Marketing URL valid (if set)
- [ ] Copyright string current year
- [ ] Version number and build number incremented
- [ ] "What's New" text written (for updates)

### 4. Account and Authentication

- [ ] Account deletion flow implemented (if account creation exists)
- [ ] Account deletion is actual deletion (not just deactivation)
- [ ] SIWA token revocation on account deletion (if SIWA used)
- [ ] Equivalent privacy-focused login such as Sign in with Apple offered (if a third-party or social login sets up or authenticates the primary account)
- [ ] Active subscriptions handled during account deletion
- [ ] Restore Purchases button works (if IAP exists)
- [ ] New or changed IAP items added to the submission with Add for Review
- [ ] Subscription terms clearly communicated before purchase

### 5. App Review Information

- [ ] Contact information (name, phone, email) provided
- [ ] Demo account username provided (if login required)
- [ ] Demo account password provided (if login required)
- [ ] Demo account won't expire during review period (1-2 weeks)
- [ ] Demo account has representative sample data
- [ ] Special instructions for hardware-dependent features
- [ ] Notes explain any non-obvious features or flows
- [ ] If app uses location, provide test coordinates

### 6. Content Completeness

- [ ] No placeholder text (lorem ipsum, TODO, "Coming Soon")
- [ ] No broken links or dead-end screens
- [ ] All images are production assets (no stock watermarks)
- [ ] App icon meets the platform's spec (iOS: 1024x1024, opaque background, no rounded corners)
- [ ] All tabs/screens have functional content
- [ ] Error states and empty states have proper messaging
- [ ] Onboarding/tutorial flows complete and accurate
- [ ] All deep links and universal links resolve correctly

### 7. Regional and Compliance

- [ ] EU DSA trader status verified (if distributing in EU)
- [ ] Age rating questionnaire completed with updated categories (13+/16+/18+)
- [ ] Age rating reflects actual content (UGC, violence, web access declared)
- [ ] Export compliance documentation uploaded (if non-exempt encryption)
- [ ] Content complies with local laws for each distribution territory
- [ ] GDPR compliance (if distributing in EU)

### 8. New for 2025-2026

- [ ] Updated age rating questionnaire completed (required since January 31, 2026)
- [ ] Accessibility Nutrition Labels declared (voluntary for now; Apple says they will become required)
- [ ] External AI service consent modal (if app sends personal data to external AI)
- [ ] Apple's minimum SDK met (iOS 26 SDK or later, required since April 28, 2026)

### 9. New for the 27 cycle

- [ ] Launch-screen key present when built with the iOS 27 SDK or later (see Build Configuration above; TN3208). The simplest storyboard-free path is a `UILaunchScreen` dictionary with `UIColorName`/`UIImageName`
- [ ] Scene lifecycle adopted — an app built against the 27 SDK with only a `UIApplicationDelegate` won't launch (see axiom-uikit (skills/uikit-modernization.md))
- [ ] Mac availability reviewed in App Store Connect — compatible iOS apps are offered on the Mac App Store automatically, opt-out if the Mac experience is broken (see axiom-macos (skills/ios-apps-on-mac.md))

---

## Pressure Scenarios

### Scenario 1: "Ship by end of day"

**Setup**: PM says the app must be submitted today for a marketing launch next week.

**Pressure**: Deadline + executive visibility

**Rationalization traps**:
- "We'll fix the privacy policy after approval"
- "The placeholder is only on one screen, they won't notice"
- "We'll add account deletion in the next update"
- "It passed internal testing, no need for device testing"

**MANDATORY**: Run the full pre-flight checklist. Every item. Missing items risk rejection, which can cost 3-7 MORE days — far worse than the 30 minutes the checklist takes.

If a real deadline remains after the fixes, submit first and then request an expedited review.

**Communication template**: "The pre-flight check found [N] issues that are likely to cause rejection. Fixing them takes [X hours]. Submitting without fixing them risks a rejection cycle that can cost days. Let me fix these now — it's the fastest path to being live."

---

### Scenario 2: "Third rejection, just make it work"

**Setup**: App rejected 3 times for different issues each time. Developer is frustrated and tempted to cut corners or argue with Apple.

**Pressure**: Frustration + sunk cost + temptation to appeal instead of fix

**Rationalization traps**:
- "They keep finding new issues — they're being unfair"
- "I'll appeal this one, it's unreasonable"
- "I'll just hide that screen from reviewers"

**MANDATORY**: Read the FULL text of every rejection message. Run the complete pre-flight checklist from scratch. Resubmitting starts a full review of the new build, so issues nobody cited last time can come up now, and resubmitting with unresolved issues only repeats the outcome.

Each rejection is a signal that the pre-submission process has gaps. Do not fight the feedback — absorb it and close the gaps systematically.

**Communication template**: "Multiple rejections mean we have systematic gaps, not bad luck. I'm running the complete pre-flight checklist — this takes 30 minutes but prevents days of partial fixes followed by new rejections."

---

### Scenario 3: "It's just a bug fix update"

**Setup**: Simple one-line bug fix. Developer assumes the update will sail through because the app was already approved.

**Pressure**: Complacency + false confidence from prior approval

**Rationalization traps**:
- "It was approved last time with the same metadata"
- "I only changed one file, they don't need to re-review everything"
- "They won't re-check the privacy stuff, it hasn't changed"

**MANDATORY**: Updates are reviewed against CURRENT guidelines. Requirements change between releases. Privacy manifests became mandatory mid-cycle. Age rating questionnaire was overhauled. SDK minimums increase annually. A bug fix update can be rejected for issues that didn't exist when the previous version was approved.

Run the pre-flight checklist every time. Requirements that didn't exist when your app was last reviewed may now be enforced.

**Communication template**: "Even for a bug fix, App Review applies current guidelines — not the ones from when we were last approved. The privacy manifest requirement and age rating overhaul both came mid-cycle. Running the 30-minute pre-flight now prevents a surprise rejection."

---

## Screenshot Requirements

Screenshots must match current app UI. See `app-store-ref` Part 1 for required sizes, dimensions, and rules.

---

## Handling Rejections

### Reading the Rejection Message

Every rejection includes:
1. **Guideline number** — Specific section violated
2. **Description** — What the reviewer found
3. **Screenshots/recordings** — Visual evidence (if applicable)
4. **Suggestions** — Sometimes included with fixes

### Response Strategy

```
1. Read the FULL rejection message (every word)
2. Identify ALL guidelines cited (may be multiple)
3. Fix EVERY cited issue (not just the first one)
4. Run the complete pre-flight checklist
5. Build issue → upload a new build and resubmit, with notes on what you fixed.
   Metadata, server-side, or information issue → fix it, then reply in App Store
   Connect; resubmitting starts a new review and ends the current conversation
6. If the rejection is wrong, clarify once in the reply, with evidence and
   without arguing; if that doesn't settle it, appeal (below)
```

### When to Appeal

Appeals are appropriate when:
- You believe the reviewer misunderstood your app's functionality
- Your app clearly complies with the cited guideline
- You have evidence supporting your position

Appeals are NOT appropriate when:
- You disagree with the guideline itself
- The rejection is technically correct but feels unfair
- You want to delay fixing the issue

### Appeal Process

```
Appeal form: developer.apple.com/contact/app-store/?topic=appeal
(App Store Connect's App Review messages are for replying to the reviewer, not appealing)
- Explain clearly why you believe the rejection is incorrect
- Provide specific evidence (screenshots, documentation)
- Remain professional and factual
- Apple's App Review Board will re-review
- One appeal per rejected app; address every cited guideline in it
- Reply to the rejection message in App Store Connect, and answer all
  information requests, BEFORE appealing
- Don't resubmit while the appeal is open; that closes it
```

### Expedited Review

Put the details below in the App Review Notes field, submit the app, then request the expedite; only submissions already sent to App Review can be expedited. Apple names two scenarios:
1. **Critical Bug Fix** — include steps to reproduce the bug on the current live version
2. **Event-Related App** — include event name, date, and your association with the event

### Communication Options (Often Overlooked)

- **"Meet with App Review" sessions** — 30-minute video appointments, subject to availability on Tuesdays and Thursdays in your local business hours; request one at developer.apple.com/events. They are informational and don't replace or expedite a review
- **Bug Fix Submission offers** — When the rejection message begins "Bug Fix Submissions: The issues we've identified below are eligible to be resolved on your next update", reply that you'd like the current submission approved and will fix the issues in the next update. Do NOT resubmit, which starts a new review. Fix every deferred issue in that next update; an issue can't be deferred twice.
- **App Store Connect mobile app** for status tracking on the go

### Metadata Rejected vs Rejected vs Invalid Binary

| Status | What it means | What to do |
|------|--------------|------------|
| Metadata Rejected | Screenshots, description, or ASC fields need fixing | Fix in ASC, then reply to App Review (no new build needed) |
| Rejected | The version failed review, often for a problem in the build | Fix it, upload a new build if the code changed, and resubmit |
| Invalid Binary | The build doesn't meet current upload requirements | Upload a new build, or select one that meets them |

---

## In-App Purchase Review

Each IAP is its own review item. IAPs must be complete, visible to the reviewer, and functional (Guideline 2.1(b)).

### IAP Submission Checklist

- [ ] All IAP products created in ASC with complete metadata
- [ ] **IAP review screenshot uploaded** for each product (shows what user sees when purchasing — review-only, not displayed on App Store)
- [ ] **IAP products in the same draft submission as the app version** (open each product → Add for Review). Required for the first product of each type (consumable, non-consumable, auto-renewable, non-renewing); a new subscription also needs its subscription group added. Once a type is approved, later products of that type can go in without an app version.
- [ ] Submit for Review clicked on the submission that holds them
- [ ] Restore Purchases button visible and functional
- [ ] Subscription title, length, and full renewal price (per unit if appropriate) displayed before purchase confirmation (DPLA Schedule 2 §3.8(b))
- [ ] **Terms of Use and Privacy Policy links visible on the purchase screen** (Schedule 2 of the DPLA, referenced by Guideline 3.1.2(c), requires them to be accessible within the app; App Store metadata must link them too). `SubscriptionStoreView` hides these buttons by default: add `.storeButton(.visible, for: .policies)` (or set a `subscriptionStorePolicyDestination`) and it fills them from ASC metadata. A custom paywall adds the links itself.
- [ ] Free trial terms clearly communicated
- [ ] Pricing displayed matches ASC configuration
- [ ] No external purchase links, except on the US storefront (no entitlement needed) or where an entitlement or EU terms allow them (Guideline 3.1.1(a))
- [ ] StoreKit testing completed in sandbox environment

### Common IAP Rejection Patterns

```
❌ "Buy Premium" button that does nothing → Guideline 2.1(b)
❌ No Restore Purchases option → Guideline 3.1.1
❌ Subscription auto-renews without clear disclosure → Guideline 3.1.2
❌ Free trial duration not shown before purchase → Guideline 3.1.2
❌ External purchase link without entitlement, outside the US storefront → Guideline 3.1.1
❌ New IAP products not in the submission with the app version → Guideline 2.1(b) (reviewer can't see them)
❌ No review screenshot on IAP product → Can't be added for review (required metadata missing)
❌ Terms of Use / Privacy Policy links not accessible in the app → DPLA Schedule 2 (SubscriptionStoreView needs .storeButton(.visible, for: .policies))
```

---

## Common Rejection Reasons Quick Reference

| Guideline | Issue | Prevention |
|-----------|-------|------------|
| 2.1 | Crashes, broken features, incomplete | Device testing, content audit |
| 2.1 | IAP not visible to reviewer | Add for Review into the same submission as the version, upload review screenshots |
| 2.3 | Inaccurate metadata, wrong screenshots | Screenshot audit, metadata review |
| 2.3.6 | Incorrect age rating | Honest questionnaire, declare UGC |
| 3.1.1 | IAP issues, missing Restore Purchases | Test all IAP flows, add restore |
| 4.0 | Design: poor UI, non-standard patterns | Follow HIG, test on all sizes |
| 4.8 | Third-party login without an equivalent privacy-focused option | Add Sign in with Apple (or another login meeting 4.8) |
| 5.1.1(i) | Privacy policy missing/inadequate | Both ASC and in-app, specific content |
| 5.1.1(v) | No account deletion | In-app deletion, not just deactivation |
| Upload (App Store Connect rejects the build) | Missing Required Reason API declarations | Complete privacy manifest |

---

## App Store Connect Submission Workflow

See `app-store-ref` Part 9 for the ASC upload workflow and build processing details.

---

## Encryption Export Compliance

Most apps need `ITSAppUsesNonExemptEncryption = false`. See `app-store-ref` Part 5 for the full decision tree.

---

## Accessibility Nutrition Labels (New 2025)

Accessibility Nutrition Labels are voluntary for now, and Apple says they will become required over time, without a date. See `app-store-ref` Part 10 for the full label list and declaration rules. Run `axiom-accessibility` before declaring.

---

## First-Time Developer Checklist

For developers submitting their first app, these are additional items often missed. If you need to create a privacy policy from scratch, use a privacy policy generator (many free options exist) and customize it to match your app's actual data practices — a generic template that doesn't match them risks a 5.1.1 rejection.

### Apple Developer Program

- [ ] Enrolled in Apple Developer Program ($99/year)
- [ ] Accepted latest Apple Developer Program License Agreement
- [ ] Tax and banking information completed in ASC (for paid apps/IAP)
- [ ] Distribution certificate created
- [ ] App ID registered with correct bundle identifier
- [ ] Provisioning profile created for App Store distribution

### App Store Connect Setup

- [ ] New app record created in ASC
- [ ] Bundle ID matches Xcode project exactly
- [ ] Primary language set
- [ ] Content rights declared (original content or licensed)
- [ ] Pricing and availability configured
- [ ] Territory selection (worldwide or specific countries)

### Common First-Time Mistakes

| Mistake | Result | Fix |
|---------|--------|-----|
| Bundle ID mismatch between Xcode and ASC | Upload rejected | Match exactly, including case |
| Distribution cert expired/missing | Archive fails to upload | Create new cert in Developer Portal |
| License agreement not accepted | Upload blocked | Accept in developer.apple.com |
| Tax forms incomplete | Paid app not distributed | Account Holder signs the Paid Apps Agreement and completes tax and banking in ASC → Business |
| Wrong team selected in Xcode | Signing errors | Select correct team in Signing & Capabilities |

---

## Real-World Impact

An illustration, with estimated days:

**Before**: Developer submits without checklist → upload refused for undeclared required-reason APIs (3 days) → fixes, resubmits → rejected under 4.8 for no equivalent login option (5 days) → fixes, resubmits → rejected for placeholder content (3 days) → 11 days lost to preventable issues

**After**: Developer runs 30-minute pre-flight → catches all three issues → fixes in 4 hours → approved on first submission

**Key insight**: The checklist takes 30 minutes. A rejection cycle can take days.

---

## Resources

**WWDC**: 2022-10166, 2025-328, 2025-224, 2025-241

**Docs**: /app-store/review/guidelines, /app-store/submitting, /app-store/app-privacy-details, /support/offering-account-deletion-in-your-app, /documentation/security/complying-with-encryption-export-regulations

**Skills**: axiom-integration, axiom-accessibility, axiom-shipping (skills/testflight-triage.md), axiom-shipping (skills/app-store-connect-ref.md), axiom-tools (skills/axsym-ref.md)
