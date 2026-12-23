# App Review Guidelines Index

Verified against Apple's published guidelines (October 16, 2026 revision).

## Section 1: Safety

| Guideline | Topic |
|-----------|-------|
| 1.1 | Objectionable Content |
| 1.1.1 | Defamatory, discriminatory, or mean-spirited content |
| 1.1.2 | Realistic portrayals of people or animals being killed/maimed/tortured/abused |
| 1.1.3 | Depictions encouraging illegal or reckless use of weapons, or facilitating firearm/ammunition purchases |
| 1.1.4 | Overtly sexual or pornographic material, including hookup apps |
| 1.1.5 | Inflammatory religious commentary or misleading quotations of religious texts |
| 1.1.6 | False information, fake functionality ("for entertainment" does NOT excuse this) |
| 1.1.7 | Capitalizing on recent events (tragedies, conflicts, epidemics) |
| 1.2 | User-Generated Content — must have filtering, reporting with timely responses, blocking, published contact info; creator apps also need age restriction (1.2.1(a)) |
| 1.3 | Kids Category — no personal or device information sent to third parties; third-party analytics/ads only in limited cases (analytics with no IDFA or identifiable, location, or device data; contextual ads from services with public Kids policies and human creative review); links out and purchases only behind a parental gate; children's privacy laws (COPPA, GDPR) |
| 1.4 | Physical Harm |
| 1.4.1 | Medical apps: disclose limitations, link to real medical help |
| 1.4.2 | Drug dosage calculators: recognized institutions only |
| 1.4.3 | Tobacco, e-cigarettes, vape, illegal drug use encouragement |
| 1.4.4 | DUI/checkpoint apps that encourage reckless behavior |
| 1.4.5 | Activities that risk physical harm (bets, dares, body modification) |
| 1.5 | Developer Information — app and Support URL must include accurate, up-to-date contact information |
| 1.6 | Data Security — appropriate security measures to prevent unauthorized use, disclosure, or access to user data |

## Section 2: Performance

| Guideline | Topic |
|-----------|-------|
| 2.1 | App Completeness — no crashes, broken links, placeholders, missing demo accounts |
| 2.2 | Beta/Demo/Trial — demos, betas, and trials belong on TestFlight, not the App Store |
| 2.3 | Accurate Metadata |
| 2.3.1 | No misleading marketing, such as promoting content or services the app doesn't offer or a false price; describe new features in the review notes |
| 2.3.2 | Description, screenshots, and previews must say which featured items require additional purchases |
| 2.3.3 | Screenshots must show the app in use, not merely title art, a login page, or a splash screen |
| 2.3.5 | Use accurate App Store category |
| 2.3.6 | Age rating must match actual content |
| 2.3.7 | App name max 30 chars; no keyword stuffing in name/subtitle |
| 2.3.8 | Metadata must be age-appropriate; "For Kids"/"For Children" reserved for Kids category |
| 2.4 | Hardware Compatibility — iPhone apps should run on iPad, efficient power use, no unrelated restarts or settings changes |
| 2.5 | Software Requirements |
| 2.5.1 | Only public APIs; must run on the currently shipping OS; HealthKit/HomeKit used for their intended purpose |
| 2.5.2 | Self-contained; no code downloads that change functionality |
| 2.5.3 | No viruses, malware, or harmful code (rejection; egregious or repeated → removal from Developer Program) |
| 2.5.4 | Multitasking must use proper background modes |
| 2.5.5 | Must be fully functional on IPv6-only networks |
| 2.5.6 | Web browsing must use WebKit (alternative engine entitlement available) |
| 2.5.9 | Don't alter or disable standard switches (Volume, Ring/Silent) or native UI behaviors |
| 2.5.11 | SiriKit and Shortcuts — register only intents the app can handle; no ads between request and fulfillment |
| 2.5.17 | Matter integration must use Apple's framework; third-party components CSA-certified |
| 2.5.18 | No display advertising in extensions, App Clips, widgets, notifications, keyboards, watchOS |
| 2.5.19 | No hidden, dormant, or undocumented features |

## Section 3: Business

For Apple Pay / Wallet / Tap to Pay specifically, see `axiom-payments/skills/apple-pay-vs-iap.md` for the IAP boundary and `axiom-payments/skills/payments-diag.md` for entitlement and integration rejection patterns.

| Guideline | Topic |
|-----------|-------|
| 3.1.1 | In-App Purchase required for digital goods/services. Loot box odds must be disclosed before purchase. NFTs: may sell via IAP, ownership must not unlock features. |
| 3.1.2 | Subscriptions: ongoing value, a subscription period of at least 7 days (the billing period, not a free trial's length), cross-device; before asking for the purchase, describe clearly what the user gets for the price (3.1.2(c)). DPLA Schedule 2 §3.8(b): disclose the title, length, and price (per unit if appropriate), and keep links to the Privacy Policy and Terms of Use accessible in the app. |
| 3.1.3(a-g) | Other purchase methods: reader apps, multiplatform, enterprise, person-to-person, physical goods (must not use IAP), free stand-alone companions, advertising management |
| 3.1.4 | Hardware-specific content may unlock without IAP (e.g. features that need a paired telescope) |
| 3.1.5 | Cryptocurrency: wallets require organization enrollment, exchanges need licensing, no on-device mining, no crypto rewards for tasks |
| 3.2.2(viii) | Binary options trading apps prohibited |
| 3.2.2(ix) | Loan apps: max 36% APR including fees, no full repayment required within 60 days |

## Section 4: Design

| Guideline | Topic |
|-----------|-------|
| 4.0 | General design standards (HIG compliance) |
| 4.1 | Copycats — apps confusingly similar to existing apps (4.1(b): impersonation = removal from Developer Program) |
| 4.2 | Minimum Functionality — no web wrappers, no single-media apps, must have lasting value |
| 4.2.6 | Template/app-generation-service apps rejected unless submitted by content provider |
| 4.3 | Spam — no duplicate apps from same developer |
| 4.4.1 | Keyboard extensions must include next-keyboard switching |
| 4.5.4 | Push notifications: not required for the app to function; no promotions or marketing without explicit opt-in and an in-app opt-out |
| 4.7 | Mini apps, streaming games, chatbots, emulators: must provide universal link index, age restrictions, content filtering |
| 4.8 | Login Services — a third-party/social login for the primary account requires an equivalent option that limits data to name and email, lets users hide their email, and doesn't collect interactions for ads without consent (Sign in with Apple qualifies). Exceptions: the company's own account system only, alternative marketplace login, education/enterprise accounts, government/industry-backed citizen ID, clients for a specific third-party service |
| 4.10 | Cannot monetize built-in capabilities (push, camera, gyroscope, Apple Music, iCloud storage, Screen Time APIs) |

## Section 5: Legal

| Guideline | Topic |
|-----------|-------|
| 5.1.1(i) | Privacy policy required in App Store Connect AND within app |
| 5.1.1(ii) | Permission requests must explain purpose with benefit to user |
| 5.1.1(iii) | Don't require unnecessary personal info |
| 5.1.1(v) | Account deletion must be offered if account creation supported |
| 5.1.1(vi) | Surreptitiously discovering passwords (removal from Developer Program) |
| 5.1.2(i) | No sharing with third parties without consent; ATT required for tracking |
| 5.1.3 | Health data must not be stored in iCloud; no false HealthKit data |
| 5.1.4 | Kids — covers any app that collects or can share a minor's personal information, not only the Kids Category: privacy policy plus children's privacy laws (COPPA, GDPR). Apps intended primarily for kids: no third-party analytics or ads, except on the terms in 1.3 |
| 5.1.5 | Location Services must have clear purpose |
| 5.2 | Intellectual Property — no unauthorized copyrighted material |
| 5.3 | Gaming/Gambling — real-money gambling requires licensing |
| 5.4 | VPN Apps — must use NEVPNManager API |
| 5.5 | Mobile Device Management — request the capability; commercial, education, or government providers, and in limited cases parental-control or device-security providers |
| 5.6 | Developer Code of Conduct (5.6.1 reviews, 5.6.2 identity, 5.6.3 discovery fraud, 5.6.4 app quality) |

## Zero-Tolerance Guidelines (Removal Risk)

| Guideline | Consequence |
|-----------|-------------|
| Introduction | Cheating the system (tricking App Review, stealing user data, copying another developer's work, manipulating ratings or discovery) → app removal and expulsion from Developer Program |
| 1.2 | Egregious or repeated UGC violations → immediate removal from the App Store and the Developer Program |
| 2.3.1 | Misleading marketing → grounds for app removal and account termination; egregious or repeated → removal from Developer Program |
| 2.5.3 | Viruses/malware → rejection; egregious or repeated → removal from Developer Program |
| 2.5.19 | Attempting to hide undocumented features → grounds for app removal and account termination |
| 3 (introduction) | Manipulating reviews, or inflating chart rankings with paid, incentivized, filtered, or fake feedback → possible expulsion from Developer Program |
| 3.1.1(a) | Misleading marketing, scams, or fraud tied to an external purchase link entitlement → app removal, possible removal from Developer Program |
| 3.1.2 | Scams, bait-and-switch, or subscriptions sold under false pretenses → app removal, possible removal from Developer Program |
| 4.1(b) | App impersonation → may result in removal from Developer Program |
| 4.3(b) | Repeatedly submitting low-quality or low-effort apps → may lead to removal from Developer Program |
| 4.4.2 | Safari extensions that interfere with system or Safari UI, or contain malicious or misleading content or code → removal from Developer Program |
| 4.5.3 | Exploiting Player IDs, aliases, or other Game Center information → removal from Developer Program |
| 5.1.1(vi) | Surreptitious discovery of passwords or other private data → removal from Developer Program |
| 5.1.2(i) | Sharing user data without consent (third-party AI included) → app may be removed from sale, possible removal from Developer Program |
| 5.2 | Using content without permission → app may be removed |
| 5.4, 5.5 | Non-compliant VPN or MDM apps → app removal, possible removal from Developer Program |
| 5.6 | Repeated manipulative, misleading, or fraudulent conduct → removal from Developer Program; other Code of Conduct violations, such as manipulating charts, search, reviews, or referrals (5.6.3) → account termination, which Apple may reverse if it approves your written improvement plan |

## Common Rejection Causes

Apple's App Review page lists common issues without ranking them. The only share it gives there is for 2.1: over 40% of unresolved issues.

| Guideline | Issue |
|-----------|-------|
| 2.1 | App Completeness (crashes, placeholders, broken flows, broken links) |
| 2.1 | Incomplete review info (missing demo accounts) |
| 5.1.1(i) | Privacy policy missing/inadequate |
| 5.1.1(ii) | Purpose strings missing, or unclear about how the app uses the data |
| 5.1.1(ix) | Submitted by an individual when the legal entity providing the service must submit (banking, crypto, healthcare, gambling, air travel) |
| 2.3.3 | Screenshots don't match app |
| 2.3.1 | Misleading metadata |
| 4.0 | Substandard UI / HIG violations |
| 4.1 | Copycat app |
| 4.2 | Web wrapper, insufficient functionality, or lasting value |
| 4.3 | Repeated similar apps |

## Sensitive App Types Requiring Extra Documentation

| Type | Requirements |
|------|-------------|
| Kids apps with third-party ads | Links to ad policies, proof of human review |
| Medical hardware integration | Regulatory clearance for all regions |
| Third-party content/trademarks | Authorization documentation |
| Gambling, VPN, real money gaming | Licensing documentation |
| Banking, crypto, healthcare, air travel | Must be submitted by legal entity (not individuals) |
