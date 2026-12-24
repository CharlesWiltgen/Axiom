# Shipping & App Store

Skills for getting an app through App Review and onto the App Store: pre-flight checklists, metadata requirements, rejection diagnosis and appeals, App Clips, and App Store Connect automation.

```mermaid
flowchart LR
    classDef router fill:#6f42c1,stroke:#5a32a3,color:#fff
    classDef discipline fill:#d4edda,stroke:#28a745,color:#1b4332
    classDef reference fill:#cce5ff,stroke:#0d6efd,color:#003366
    classDef diagnostic fill:#fff3cd,stroke:#ffc107,color:#664d03
    classDef agent fill:#f8d7da,stroke:#dc3545,color:#58151c

    axiom_shipping["axiom-shipping router"]:::router

    subgraph skills_d["Skills"]
        app_store_submission["app-store-submission"]:::discipline
        expert_review_checklist["expert-review-checklist"]:::discipline
        app_review_guidelines["app-review-guidelines"]:::discipline
        asc_mcp["asc-mcp"]:::discipline
        app_clips["app-clips"]:::discipline
        testflight_triage["testflight-triage"]:::discipline
        production_triage["production-triage"]:::discipline
    end
    axiom_shipping --> skills_d

    subgraph skills_r["References"]
        app_store_ref["app-store-ref"]:::reference
        app_store_connect_ref["app-store-connect-ref"]:::reference
    end
    axiom_shipping --> skills_r

    subgraph skills_diag["Diagnostics"]
        app_store_diag["app-store-diag"]:::diagnostic
    end
    axiom_shipping --> skills_diag

    subgraph agents_sg["Agents"]
        agent_sps["security-privacy-scanner"]:::agent
        agent_iap["iap-auditor"]:::agent
        agent_sv["screenshot-validator"]:::agent
        agent_ta["triage-analyzer"]:::agent
    end
    axiom_shipping --> agents_sg
```

## Available Skills

### [App Store Submission](./app-store-submission)

A systematic pre-flight checklist that catches the most common App Store rejection causes before you submit:
- **Pre-Flight Checklist** – Nine categories, from build configuration and privacy to the 2025–2026 and 27-cycle requirements
- **Anti-Patterns** – Eight common mistakes, each with how to prevent it
- **Decision Tree** – An "is my app ready to submit?" walkthrough
- **Pressure Scenarios** – Deadline pressure, repeated rejections, and "just a bug fix" complacency

**When to use:** Preparing to submit an app or update, submitting for the first time, or running a pre-submission audit

**Requirements:** Apple Developer Program membership; Apple requires uploads to be built with the iOS 26 SDK or later (since April 28, 2026)

---

### [Expert Review Checklist](./expert-review-checklist)

A flat, nine-section checklist to walk through before you tap Submit for Review: build, privacy, metadata, account, content, age rating, monetization, EU compliance, and App Review information.

**When to use:** A final pass after the pre-flight, or reviewing a submission someone else prepared

---

### [App Review Guidelines](./app-review-guidelines)

An index of Apple's App Review Guidelines, verified against the October 16, 2026 revision:
- **Sections 1–5** – Safety, Performance, Business, Design, and Legal
- **Zero-Tolerance Guidelines** – Violations that risk removal
- **Common Rejection Causes** – The issues Apple lists as most common, with their guideline numbers
- **Sensitive App Types** – Extra documentation for Kids, medical, crypto, gambling, VPN, and similar apps

**When to use:** A rejection cites a guideline number, or you're checking a feature against the guidelines before you build it

---

### [App Store Submission Reference](/reference/app-store-ref)

A reference for every App Store submission requirement, in 11 parts, including:
- **Metadata Fields** – Character limits, screenshot specs, localization
- **Privacy Requirements** – Manifest schema, nutrition labels, App Tracking Transparency, Required Reason APIs
- **App Review Guidelines** – A quick reference to sections 1–5
- **Age Rating System** – Five rating tiers with capability declarations
- **WWDC25 and WWDC26 Changes** – Draft submissions, Accessibility Nutrition Labels, Product Page Header, Retention Messaging, and volume subscriptions

**When to use:** Looking up a field requirement, a guideline number, or the privacy manifest schema

---

### [App Store Rejection Diagnostics](/diagnostic/app-store-diag)

Rejection diagnosis, from the rejection message to the fix:
- **9 Diagnostic Patterns** – App Completeness, Metadata, Privacy, Sign in with Apple, Business, Binary, Appeals, Minimum Functionality and Spam, and Safety
- **Decision Tree** – Maps a rejection message to the right pattern
- **Production Crisis** – A multiple-rejection scenario with an escalation protocol
- **Quick Reference** – Likely cause and first check for each rejection type

**When to use:** App Review rejected your app, your submission is blocked, or you're planning an appeal

---

### [App Store Connect Reference](/reference/app-store-connect-ref)

Where to find crash reports, TestFlight feedback, and performance metrics in App Store Connect and the Xcode Organizer, and how to export them for analysis.

**When to use:** Investigating crashes or regressions in a TestFlight or App Store build after you submit

---

### [App Store Connect MCP](./asc-mcp)

Programmatic App Store Connect access through the asc-mcp MCP server (502 tools):
- **Release Pipeline** – Create versions, attach builds, submit for review, phased release
- **TestFlight Distribution** – Create groups, add testers, distribute builds, send notifications
- **TestFlight Feedback** – Tester crash reports, crash logs, and screenshot feedback
- **Xcode Cloud** – Start builds, check issues and test results, find the resulting builds
- **In-App Purchase and Subscription Review** – Version product metadata and submit it for review
- **Review Management** – List reviews, filter by rating, respond to reviews
- **Worker Filtering** – Presets that cut the tool list from 502 to 63–193
- **Multi-Company** – Switch between App Store Connect accounts

**When to use:** Automating App Store Connect from your assistant, bulk operations (responding to reviews, distributing to groups), or programmatic submission

**Requirements:** macOS 15.6+ recommended (14+ declared), Swift 6.2+, App Store Connect API key, Mint, asc-mcp 4.1.6

---

### [App Clips](./app-clips)

Lightweight, install-free slices of your app:
- **Size Tiers** – 15 MB with any physical invocation (25 MB at an iOS 27.3+ deployment target), 100 MB for digital-only invocation
- **Invocations** – Website links, App Clip Codes, NFC tags, QR codes, Safari Smart App Banners, Maps, Messages, and Spotlight
- **Associated Domains** – The apple-app-site-association (AASA) file that makes App Clip links work
- **Launch Experiences** – Default and advanced experiences in App Store Connect
- **Data Handoff** – Moving App Clip data into the full app on upgrade

**When to use:** Adding an App Clip, choosing invocation methods, or debugging a clip that won't launch or exceeds its size limit

---

## Getting Started

1. **Before submission** – Run the pre-flight checklist with [App Store Submission](./app-store-submission), then the [Expert Review Checklist](./expert-review-checklist) as a final pass
2. **Need specific details** – Look up field specs and guideline numbers in the [App Store Submission Reference](/reference/app-store-ref)
3. **After rejection** – Diagnose and fix with [App Store Rejection Diagnostics](/diagnostic/app-store-diag)

---

## See Also

- [TestFlight Triage](/skills/debugging/testflight-triage) – Investigating a beta tester's crash in Xcode Organizer (part of the shipping suite, listed under Debugging)
- [Production Triage](/skills/debugging/production-triage) – Triaging grouped crashes from Sentry or App Store Connect (part of the shipping suite, listed under Debugging)
- [StoreKit 2 API Reference](/reference/storekit-ref) – Implementing in-app purchases
- [Privacy UX](/skills/integration/privacy-ux) – Implementing the privacy manifest and App Tracking Transparency
