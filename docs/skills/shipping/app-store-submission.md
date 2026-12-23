---
name: app-store-submission
description: Use when preparing ANY app for App Store submission, responding to App Review rejections, or running a pre-submission audit
---

# App Store Submission

A systematic pre-flight checklist that catches the most common App Store rejection causes before you submit. A 30-minute pre-flight can save days of rejection-fix-resubmit cycles.

## When to Use

Use this skill when you're:
- Preparing to submit an app or update to the App Store
- Submitting your first app as a new developer
- Responding to an App Review rejection
- Running a pre-submission audit before TestFlight or production
- Updating an existing app after a long gap, when new requirements may apply
- Wondering "is my app ready to submit?"

**Core principle:** Ship once, ship right. Apple reports that over 40% of unresolved review issues relate to Guideline 2.1 (App Completeness): crashes, placeholder content and incomplete information, all of them preventable.

## Example Prompts

Questions you can ask your assistant that will draw from this skill:

- "Is my app ready to submit to the App Store?"
- "What do I need before submitting my first iOS app?"
- "I keep getting rejected. What am I missing?"
- "What's the pre-submission checklist for the App Store?"
- "Do I need a privacy manifest?"
- "I built with the iOS 27 SDK, and my upload was rejected for a missing launch screen. Why?"
- "My app update was rejected for metadata issues."

## What This Skill Provides

### Pre-Flight Checklist (9 Categories)
A mandatory checklist covering build configuration, privacy, metadata, account and authentication, App Review information, content completeness, regional compliance, the 2025–2026 requirements, and the 27-cycle requirements (launch screen, scene lifecycle, Mac availability).

### Anti-Patterns with Time Costs
Eight common submission mistakes — no device testing, a missing privacy policy, placeholder content, an ignored privacy manifest, a third-party login with no equivalent option such as Sign in with Apple, no account deletion, the wrong age rating, and missing demo credentials — each with an estimate of the days it costs and how to prevent it.

### In-App Purchase Submission Checklist
- A review screenshot for each in-app purchase product
- In-app purchase products added to the submission with Add for Review (the first product of each type must go in with a new app version)
- Terms of Use and Privacy Policy links on the paywall (`SubscriptionStoreView` shows them once you make its policy buttons visible; a custom paywall must add them by hand)
- Subscription title, length, and full renewal price visible before purchase

### Decision Tree
A step-by-step "is my app ready?" walkthrough covering crashes, privacy manifest, privacy policy, screenshots, account deletion, Sign in with Apple, in-app purchases, encryption, EU compliance, demo credentials, age rating, and placeholder content.

### Pressure Scenarios
Three scenarios that keep the checklist in place under deadline pressure, after repeated rejections, and when an update is "just a bug fix".

### Handling Rejections
Reading rejection messages, choosing a response, deciding when and how to appeal, expedited review eligibility (critical bug fixes and event-related apps), "Meet with App Review" sessions, Bug Fix Submission offers (approval now, with the fixes due in your next update), and the difference between the Metadata Rejected, Rejected, and Invalid Binary statuses.

## Key Pattern

### The 30-Minute Pre-Flight

```
Before EVERY submission, run the complete checklist:

1. Build Configuration  — Physical device, latest SDK, launch screen, IPv6, release config
2. Privacy              — Manifest, policy (App Store Connect + in-app), purpose strings, tracking consent (ATT)
3. Metadata             — Name, screenshots, keywords, "What's New"
4. Account              — Deletion flow, Sign in with Apple, Restore Purchases
5. App Review Info      — Contact info, demo credentials, notes
6. Content              — No placeholders, all links work, production assets
7. Regional             — EU Digital Services Act trader status, age rating, export compliance
8. 2025–2026            — Updated age rating, accessibility labels, AI consent, SDK minimum
9. 27 Cycle             — Launch screen key, scene lifecycle, Mac availability
```

For example, with estimated days:

**Before:** 11 days lost to three preventable problems.

**After:** A 30-minute pre-flight catches all three issues, and the app is approved on its first submission.

## Documentation Scope

This page documents the `app-store-submission` skill (in the `axiom-shipping` suite). The skill also includes a first-time developer checklist covering Apple Developer Program enrollment and App Store Connect setup.

- For screenshot sizes, encryption export compliance, Accessibility Nutrition Labels, metadata field specs, and the privacy manifest schema, see [App Store Submission Reference](/reference/app-store-ref)

## Related

- [App Review Guidelines](/skills/shipping/app-review-guidelines) – the guideline numbers behind each rejection category
- [Expert Review Checklist](/skills/shipping/expert-review-checklist) – a flat nine-section list to run as the final pass
- [App Store Rejection Diagnostics](/diagnostic/app-store-diag) – rejection diagnosis and remediation patterns, including appeals
- [StoreKit 2 API Reference](/reference/storekit-ref) – in-app purchase and subscription implementation
- [Privacy UX](/skills/integration/privacy-ux) – implementing the privacy manifest, App Tracking Transparency, and permission requests
- [App Store Connect Reference](/reference/app-store-connect-ref) – finding crash data, TestFlight feedback, and metrics after you submit
- [security-privacy-scanner](/agents/security-privacy-scanner) – scans your code for privacy manifest gaps and hardcoded secrets before you submit
- [screenshot-validator](/agents/screenshot-validator) – checks your App Store screenshots for wrong dimensions and placeholder content
- [iap-auditor](/agents/iap-auditor) – scans in-app purchase code for the patterns that cause StoreKit rejections

## Resources

**WWDC**: 2022-10166, 2025-328, 2025-224, 2025-241

**Docs**: /app-store/review/guidelines, /app-store/submitting, /app-store/app-privacy-details, /support/offering-account-deletion-in-your-app, /security/complying-with-encryption-export-regulations
