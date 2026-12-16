---
name: digital-credentials
description: Verify with Wallet, the Digital Credentials API, identity document provider apps, OpenID4VP, and server-side verification of mobile IDs
---

# Digital Credentials

Guidance for working with digital IDs: checking a person's age or identity with an ID from Apple Wallet, accepting IDs on a website, building an app that holds IDs and answers website requests for them, and adding Digital Credentials API support to a browser. It also covers the server-side decryption and verification each of these depends on.

## When to Use

Use this skill when:
- Adding "Verify with Wallet" to an app to check a person's age or identity
- Accepting mobile driver's licenses or other mobile IDs on a website
- Building an app that stores IDs or credentials and should appear when a website asks for one
- Handling OpenID4VP requests and SD-JWT credentials (iOS 27.3 for provider apps; iOS and macOS 27.3 for browsers)
- Implementing the Digital Credentials API in a third-party browser
- Decrypting and validating the ID data your server receives

## Example Prompts

- "How do I check a user is over 21 with their ID in Wallet?"
- "How do I add Verify with Wallet to my iOS app?"
- "Our app stores mobile driver's licenses. How do we show up when a website asks for an ID?"
- "How do I handle OpenID4VP requests in an identity document provider extension?"
- "How do I support the Digital Credentials API in my browser app?"
- "How does my server decrypt the identity data from Wallet?"

## What This Skill Provides

- A role chooser that separates the four jobs (verifying in an app, verifying on a website, providing IDs from an app, and relaying requests in a browser), with the framework, platforms, and entitlement each one needs
- Verify with Wallet setup: the entitlement request, merchant ID and Identity Access Certificate, usage descriptions, and a SwiftUI button example
- Website verification essentials, including the request-signing certificate Apple Wallet requires
- Identity document provider apps: registering documents, the provider extension and its scenes, and a consent flow that checks the request before releasing anything
- OpenID4VP support in the 27.3 releases: validating requests, deciding which relying parties to trust, and how DCQL queries map to Swift types
- A browser bridge that validates website requests and returns the response to the page
- Server verification: the HPKE envelope, the issuer chain, element digests, and the device signature
- Traps it warns about: the two-scene limit, the missing availability check in Xcode's extension template, a sample in Apple's guide that doesn't compile, and request checks the system validator leaves to your code

## Documentation Scope

This page documents the `digital-credentials` skill (in the `axiom-security` suite).

- For reading IDs in person with an iPhone (Tap to Present ID), see [tap-to-pay-ref](/reference/tap-to-pay-ref)

## Related

- [CryptoKit Reference](/reference/cryptokit-ref) – the HPKE and signature APIs your server-side verification uses
- [Passkeys](/skills/security/passkeys) – passkeys use the same browser credential API (`navigator.credentials`) as digital IDs, for sign-in rather than identity
- [App Attest](/skills/security/app-attest) – proving requests come from your genuine app, which complements ID verification in fraud-sensitive flows
