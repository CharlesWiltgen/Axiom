# Expert Review Checklist

Comprehensive 9-section submission checklist. For the discipline-focused pre-flight workflow, see `app-store-submission`.

## Build

- [ ] Built with the current required SDK (Apple mandates the latest major SDK within months of release — currently the iOS 26 SDK or later, required since April 28, 2026)
- [ ] Export compliance answered (`ITSAppUsesNonExemptEncryption`)
- [ ] Encryption documentation uploaded (if custom encryption)
- [ ] IPv6-only network compatible
- [ ] Signed with distribution certificate and provisioning profile
- [ ] Correct bundle ID for target environment (production, not development)
- [ ] Build string unique for this version
- [ ] Binary under 200 MB OTA cellular limit (or warn users)
- [ ] All required architectures included (arm64)
- [ ] No private API usage

## Privacy

- [ ] `PrivacyInfo.xcprivacy` present and complete
- [ ] Privacy policy URL set in App Store Connect
- [ ] Privacy policy accessible within the app
- [ ] All purpose strings (`NS*UsageDescription`) present for requested permissions
- [ ] ATT implemented if app tracks users
- [ ] Required Reason APIs declared with approved reasons
- [ ] Privacy Nutrition Labels match actual data collection
- [ ] Third-party SDK privacy manifests included
- [ ] Privacy report generated and reviewed (`Product > Archive`, then Control-click the archive in the Organizer and choose Generate Privacy Report)

## Metadata

- [ ] App name unique, max 30 characters
- [ ] Description complete, max 4000 characters, plain text
- [ ] Keywords set, max 100 bytes, no trademarked terms
- [ ] Screenshots provided for every device size App Store Connect requires (smaller sizes scale from them)
- [ ] More than half of the screenshots for each device show the app in actual use (not title art, login, or splash screens)
- [ ] What's New text updated for this version
- [ ] Copyright field current year
- [ ] Support URL links to real contact information
- [ ] Privacy Policy URL is publicly accessible without login
- [ ] Promotional Text set (editable without submission)
- [ ] App category accurate
- [ ] All metadata localized for target markets

## Account

- [ ] Account deletion implemented and easy to find
- [ ] SIWA token revocation on account deletion (if SIWA used)
- [ ] Equivalent privacy-focused login such as Sign in with Apple offered if a third-party or social login sets up or authenticates the primary account (Guideline 4.8)
- [ ] If Sign in with Apple is offered, its button is no smaller than other sign-in buttons and needs no scrolling to find (HIG)
- [ ] Demo credentials provided in App Review Information (if login required)
- [ ] Demo credentials will not expire during review period

## Content

- [ ] No placeholder content ("Lorem ipsum", "Coming Soon", etc.)
- [ ] All links functional and leading to real content
- [ ] Final production assets (not development/staging URLs)
- [ ] No test data visible in screenshots or app
- [ ] No references to other mobile platforms in metadata

## Age Rating

- [ ] Age rating questionnaire completed
- [ ] New capability declarations answered (messaging, UGC, advertising, parental, age assurance)
- [ ] UGC moderation implemented if applicable
- [ ] Content filtering in place for web views (or accept 16+ minimum)
- [ ] Loot box odds disclosed if applicable

## Monetization

- [ ] All new IAPs added to the submission (status "Ready for Review"; "Prepare for Submission" means it isn't added yet)
- [ ] IAP screenshots uploaded
- [ ] Subscription terms clear (title, length, full renewal price, Terms of Use and Privacy Policy links)
- [ ] Loot box odds displayed before purchase
- [ ] Restore Purchases functionality working
- [ ] No removing paid features to force new purchases
- [ ] Billing Grace Period turned on if wanted (optional), and the app honors it
- [ ] Offer codes configured if planned

## EU Compliance

- [ ] DSA trader status declared for all EU-distributed apps
- [ ] Trader email verified via 2FA
- [ ] Trader phone verified via 2FA (or manually, if it can't receive codes)
- [ ] Contact information accurate and current
- [ ] Labels and markings complete (if applicable for product category)

## App Review

- [ ] Contact information complete (name, email, phone)
- [ ] Demo account credentials provided (if login required)
- [ ] Notes for Review explain any non-obvious features
- [ ] Attachment uploaded for features requiring special hardware or setup
- [ ] Review contact email actively monitored
