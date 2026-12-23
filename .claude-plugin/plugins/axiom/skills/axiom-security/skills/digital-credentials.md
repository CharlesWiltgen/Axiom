# Digital Credentials (IDs in Wallet and Identity Apps)

Requesting and presenting identity documents — mobile driver's licenses, national IDs, the passport-derived Digital ID, EU PID — through Verify with Wallet (PassKit), the W3C Digital Credentials API, and IdentityDocumentServices. Covers the four roles (verifying app, verifying website, document provider app, third-party browser), entitlements, request signing, and the server-side verification every role depends on.

## When to Use This Skill

Use when you need to:
- ☑ Verify a user's age or identity in an app with an ID from Apple Wallet ("Verify with Wallet")
- ☑ Accept mobile documents (mdocs) or SD-JWT credentials on a website via `navigator.credentials.get({ digital })`
- ☑ Make an app that holds IDs or credentials appear as a source when a website asks for one (identity document provider)
- ☑ Answer OpenID4VP requests (DCQL queries, SD-JWT VCs) from a provider app or a browser `OS27`
- ☑ Implement the Digital Credentials API inside a third-party browser
- ☑ Decrypt and validate the ISO 18013-5 `DeviceResponse` an ID request returns

## Example Prompts

"How do I check a user is over 21 with their ID in Wallet?"
"How do I add Verify with Wallet to my iOS app?"
"Our app stores mobile driver's licenses — how do we show up when a website asks for an ID?"
"How do I handle OpenID4VP requests in an identity document provider extension?"
"How do I support the Digital Credentials API in my browser app?"
"How does my server decrypt the PKIdentityDocument encryptedData?"

## Pick Your Role First

The four roles use different frameworks, entitlements, and platforms.

| You are building | API | Platforms | Entitlement |
|---|---|---|---|
| An app that verifies the user's ID | PassKit `PKIdentityAuthorizationController`, `VerifyIdentityWithWalletButton` | Works only on iPhone: Apple says it "returns an error if you access it on iPad". Compiles for iPadOS, Mac Catalyst and visionOS too; unavailable on macOS | `com.apple.developer.in-app-identity-presentment` + `.merchant-identifiers` (granted by request) |
| A website that verifies IDs | JavaScript `navigator.credentials.get` + your server; no Swift | Safari on iPhone, iPad, and Mac; a person can also present from another device on the same iCloud account. Browsers on other platforms that support the API show a QR code to scan with an iPhone | none in the app; Wallet requires a request-signing certificate from Apple Business Connect |
| An app that holds IDs and answers web requests | IdentityDocumentServices + an Identity Document Provider extension (IdentityDocumentServicesUI) | iOS, iPadOS; Apple's pages also list Mac Catalyst, and it compiles there; unavailable on macOS | `com.apple.developer.identity-document-services.document-provider.mobile-document-types`; SD-JWT VCs add `...verifiable-credential-types` `OS27` (27.3) |
| A browser that implements the Digital Credentials API | `IdentityDocumentWebPresentmentController` + `IdentityDocumentWebPresentmentRawRequestValidator` | iOS, iPadOS, macOS; compiles for Mac Catalyst | a gating entitlement exists (`.notEntitled` means "the caller is not entitled"), but Apple's docs don't name it |
| An app that reads an ID in person (Tap to Present ID) | ProximityReader `MobileDocumentReader` | iOS | see `axiom-payments (skills/tap-to-pay-ref.md)` |
| An issuer adding its ID card to Apple Wallet | PassKit `PKAddIdentityDocumentConfiguration` | iOS | issuer program; not covered here |

IdentityDocumentServices is **not** the in-app Verify with Wallet API. An app asking its own user for an ID uses PassKit. IdentityDocumentServices serves the web: provider apps answering websites, and browsers relaying website requests.

## Red Flags

- ❌ **Trusting the result on the device.** The app, website, and browser roles all receive an encrypted blob for the verifier's server. `PKIdentityDocument.encryptedData` is unreadable on device by design. A client-side "verified" flag proves nothing; the server decrypts, then checks the issuer chain, the element digests, and the device signature (§Server Verification).
- ❌ **Generating the nonce in the app, or reusing it.** Apple's guide says the nonce prevents "your server from using a response document more than once". Generate it on the server (at most 64 bytes, per the `PKIdentityRequest` header), bind it to the session, delete it on first use or expiry, and reject a response whose session transcript doesn't carry it.
- ❌ **Requesting more than you need.** Ask for `age(atLeast: 21)`, not date of birth. Each element's retention intent (`willNotStore`, `mayStore(days:)`, `isRetaining`, `intent_to_retain`) is shown to the person and is a promise. Your entitlement also caps the elements you can request at all.
- ❌ **Calling `sendResponse` before explicit consent.** A provider releases a document only after the person taps your approve button. Never call it from `onAppear`, a timer, or a cached approval.
- ❌ **Skipping your own checks because the system checked.** For `ISO18013MobileDocumentRequestScene`, a system sandbox validates signatures before your UI appears, and Apple's guide still requires your app to compare the parsed and raw requests and validate the signatures itself before releasing anything.
- ❌ **Treating the validator's result as a safety verdict.** `validateOpenID4VPRequest` parses the request into a DCQL query. Measured on macOS 27.3 (not measured on iOS, where provider extensions run):
  - Accepted, signed or unsigned: no `nonce`, `response_mode: "direct_post"`; unsigned also an `http` origin and an unknown credential format.
  - A `.signedV1` JWS with a broken signature, `alg: none`, no `x5c` header, or a `client_id` its certificate doesn't cover validated with **zero** `requestAuthentications`; failing authentications are dropped silently.
  - Threw `.invalidRequest`: a signed request whose `expected_origins` is missing or lacks the origin, and a plain-JSON body sent as `.signedV1`.
  - Unsigned requests return zero authentications even with a `client_id`; their only relying-party identity is the origin.
  
  So `.signedV1` never means authenticated: only a non-empty `requestAuthentications` whose chain you trust does. Enforce nonce, `response_mode`, and origin scheme yourself (§OpenID4VP).
- ❌ **Leaving registrations for deleted or inactive documents.** The system offers your app for every registered document. A stale registration surfaces your app for a request it cannot answer.

## Verify with Wallet in Your App (PassKit)

Setup, in this order: the in-app identity presentment entitlement is granted by request, per document type and per element. It is a dictionary, not a Boolean: `"com.apple.developer.in-app-identity-presentment": { "document-types": ["us-drivers-license"], "elements": ["age", "given-name", ...] }`, listing only what your request was granted, beside a `"com.apple.developer.in-app-identity-presentment.merchant-identifiers": ["merchant.com.example.identity"]` array. Then in Certificates, Identifiers & Profiles create (or reuse) a merchant ID, create an **Identity Access Certificate** for it (your server holds its private key to decrypt responses), and add the In App Identity Presentment and In App Identity Presentment Merchant IDs capabilities. The `.merchant-identifiers` entitlement is required even when the merchant ID is the one you use for Apple Pay; `com.apple.developer.in-app-payments` doesn't count. Add `NSIdentityUsageDescription` (or, from iOS 26.2, `NSIdentityUsageDescriptionDictionary`) to Info.plist, or every request fails; a `usageDescriptionKey` that isn't a key in that dictionary also fails the request.

```swift
import PassKit
import SwiftUI

struct VerifyAgeButton: View {
    let nonce: Data
    let onDocument: (PKIdentityDocument) -> Void
    let onFallback: () -> Void

    var body: some View {
        VerifyIdentityWithWalletButton(.verifyAge, request: Self.ageRequest(nonce: nonce)) { result in
            switch result {
            case .success(let document):
                onDocument(document)
            case .failure(let error as PKIdentityError) where error.code == .cancelled:
                break
            case .failure:
                onFallback()
            }
        } fallback: {
            Button("Verify another way", action: onFallback)
        }
    }

    static func ageRequest(nonce: Data) -> PKIdentityRequest {
        let descriptor = PKIdentityDriversLicenseDescriptor()
        descriptor.addElements([.age(atLeast: 21)], intentToStore: .willNotStore)
        let request = PKIdentityRequest()
        request.descriptor = descriptor
        request.merchantIdentifier = "merchant.com.example.identity"
        request.nonce = nonce
        return request
    }
}
```

`onDocument` sends `document.encryptedData` to the server that issued `nonce`. The `fallback` view appears when the app can't start the flow; always offer another verification path.

| Need | API |
|---|---|
| Driver's license / state ID | `PKIdentityDriversLicenseDescriptor` |
| National ID card | `PKIdentityNationalIDCardDescriptor` (optional `region: Locale.Region?`; the ObjC `regionCode` isn't exposed to Swift); Japan-specific elements come back only when the region is JP |
| Digital ID (from a U.S. passport) | `PKIdentityPhotoIDDescriptor` |
| Accept any of several | `PKIdentityAnyOfDescriptor(descriptors:)` |
| Hide the button when no ID is available | `await PKIdentityAuthorizationController().canRequestDocument(descriptor)` |
| UIKit button | `PKIdentityButton(label:style:)` |
| Pick a usage string per request | `request.usageDescriptionKey` (iOS 26.2) → key in `NSIdentityUsageDescriptionDictionary` |
| Full name `OS27` | `.name`: one formatted full-name string for national IDs and other documents; on a driver's license you get given and family name separately and no full name (the mDL standard has no full-name field) |
| Accept only certain issuers `OS27` | `descriptor.issuerIdentifiers` — at most 1,000 identifiers of at most 64 bytes each, or the app terminates |

Rules from Apple's docs: one request at a time (`.requestAlreadyInProgress`); `age(atLeast:)` accepts 1–125 and falls back to `age` when the issuer didn't provide that threshold; a request can't contain both `age(atLeast:)` and `age`. In the simulator the response is a mock mDL with no real issuer or device signature; a device with Apple's Wallet identity developer profile produces a real device signature but no real issuer signature. Your production server must reject both.

## Verifying on the Web

The website side is JavaScript and server code, but your app team usually owns the server, so the traps belong here:

- Call `navigator.credentials.get({ mediation: "required", digital: { requests: [{ protocol: "org-iso-mdoc", data: { deviceRequest, encryptionInfo } }] } })` from a user gesture (click handler), or it throws.
- The server builds the request per ISO/IEC 18013-7 Annex C: `encryptionInfo` holds a per-request nonce and the recipient public key of a key pair that stays on the server (rotate it often).
- **Apple Wallet only answers signed requests.** Sign with `ReaderAuth` (ISO 18013-5 §9.1.4) using a request-authentication certificate from Apple Business Connect, attached in the `x5chain` header (RFC 9360). The `SessionTranscript` for the signature is the Annex C one, which covers the website origin. Other provider apps may require their own certificates; one request can carry several signatures.
- The response is HPKE-encrypted (RFC 9180, parameters in Annex C) and decrypts to a `DeviceResponse`. From 27.3, third-party provider apps can also answer OpenID4VP (`openid4vp-v1-unsigned`, `openid4vp-v1-signed`, `openid4vp-v1-multisigned`) with DCQL queries, which is how SD-JWT VCs are requested. Apple documents the Wallet path only as signed `org-iso-mdoc`.

## Identity Document Provider App

Two pieces: the app registers which documents it holds, and an app extension shows the consent UI and builds the response.

### Entitlements

`...document-provider.mobile-document-types` is an array of the mdoc `docType` strings you provide:

| Value | Document |
|---|---|
| `org.iso.18013.5.1.mDL` | Mobile driver's license |
| `org.iso.23220.photoid.1` | National ID or Digital ID (passport-verified) |
| `org.iso.23220.1.jp.mnc` | Japan My Number Card |
| `eu.europa.ec.eudi.pid.1` | EU PID (eIDAS 2.0) |
| `eu.europa.ec.av.1` | EU age verification |

`...document-provider.verifiable-credential-types` `OS27` (27.3) lists SD-JWT VC types; Apple's documented values are `urn:eudi:pid:1` and `urn:eudi:pid:de:1`. You can register only types your entitlement lists.

### Register Documents

```swift
import Foundation
import IdentityDocumentServices

struct StoredDocument: Sendable {
    let id: String
    let documentType: String
    let expiresAt: Date?
    let trustedReaderAuthorityKeyIDs: [Data]
}

func syncRegistrations(with activeDocuments: [StoredDocument]) async throws {
    let store = IdentityDocumentProviderRegistrationStore()
    guard await store.status != .notSupported else { return }

    let activeIDs = Set(activeDocuments.map(\.id))
    for registration in try await store.registrations where !activeIDs.contains(registration.documentIdentifier) {
        try await store.removeRegistration(forDocumentIdentifier: registration.documentIdentifier)
    }
    for document in activeDocuments {
        try await store.addRegistration(MobileDocumentRegistration(
            mobileDocumentType: document.documentType,
            supportedAuthorityKeyIdentifiers: document.trustedReaderAuthorityKeyIDs,
            documentIdentifier: document.id,
            invalidationDate: document.expiresAt
        ))
    }
}
```

- `addRegistration` with an existing `documentIdentifier` replaces it, so re-adding every active document is safe.
- The removal loop covers **every** registration your app owns, `VerifiableCredentialRegistration`s included. An app that holds mdocs and SD-JWT VCs passes both in `activeDocuments` (or filters by type), or it deletes the ones it left out.
- The **first** `addRegistration` shows the person a prompt to allow your app. If they decline, it throws; they can enable the app later in Settings. The system calls your extension's `performRegistrationUpdates()` periodically, including when the person enables the app, so it must be a full, idempotent resync. Check `status` (`.authorized`, `.notDetermined`, `.notAuthorized`, `.notSupported`) before you explain the feature in UI.
- `supportedAuthorityKeyIdentifiers` is your signing requirement. With identifiers listed, your app appears only for requests signed by a chain issued by one of those authorities, and unsigned requests hide it. An empty array means no signing requirement.
- Issuer filtering `OS27`: `init(mobileDocumentType:supportedIssuerKeyIdentifiers:supportedAuthorityKeyIdentifiers:documentIdentifier:invalidationDate:)` lists the authority key identifiers of your document signer chain (at most 1,000 of at most 64 bytes). When a request names accepted issuers and none match, your app isn't offered.
- SD-JWT VCs `OS27` (27.3): `VerifiableCredentialRegistration(verifiableCredentialTypes:supportedIssuerKeyIdentifiers:supportedAuthorityKeyIdentifiers:documentIdentifier:invalidationDate:)`, 1–100 types of at most 512 characters each. Here an empty authority list means no filtering, which is how you serve relying parties whose identity isn't an X.509 chain.
- Register as soon as a document is created in your app; remove the registration when the document is deleted or deactivated.

### The Extension

Add Xcode's **Identity Document Provider Extension** target (an ExtensionKit extension, point `com.apple.identity-document-services.document-provider-ui`). Its template lists `OpenID4VPRawRequestScene` unguarded, which fails to compile below an iOS 27.3 deployment target:

```swift
import ExtensionKit
import IdentityDocumentServices
import IdentityDocumentServicesUI
import OSLog
import SwiftUI

@main
struct DocumentProviderExtension: @MainActor IdentityDocumentProvider {
    var body: some IdentityDocumentRequestScene {
        ISO18013MobileDocumentRequestScene { context in
            MobileDocumentConsentView(context: context, policy: DocumentVault.trustPolicy, responder: DocumentVault.responder)
        }
        if #available(iOS 27.3, *) {
            OpenID4VPRawRequestScene { context in
                OpenID4VPConsentView(context: context, policy: DocumentVault.trustPolicy, responder: DocumentVault.openID4VPResponder)
            }
        }
    }

    func performRegistrationUpdates() async {
        do {
            try await syncRegistrations(with: DocumentVault.activeDocuments())
        } catch {
            Logger(subsystem: "com.example.ids", category: "registration").error("Registration sync failed: \(error)")
        }
    }
}
```

- The body takes **at most two scenes**; a third is a compile error (`extra argument in call`).
- With the target's default actor isolation set to MainActor, a plain `: IdentityDocumentProvider` conformance fails with `#ConformanceIsolation`; write `: @MainActor IdentityDocumentProvider` as above, which compiles under both settings. Mark helper protocols called from `sendResponse`'s closure `nonisolated` for the same reason.
- Each scene handles one request format. `ISO18013MobileDocumentRequestScene` gets a system-parsed request and the raw one only after approval. `ISO18013MobileDocumentRawRequestScene` `OS27` (27.3) gets the raw request up front, for apps that must read request extensions; when an extension provides both ISO scenes, the system uses the parsed one. `OpenID4VPRawRequestScene` `OS27` (27.3) covers mdocs and SD-JWT VCs over OpenID4VP. For the raw scenes the system shows its picker before your UI.

### Consent and Response (ISO 18013 Scene)

The parsed request drives the UI. After approval, `sendResponse` hands you the raw request; check it, then build the response.

```swift
import Foundation
import IdentityDocumentServices
import IdentityDocumentServicesUI
import OSLog
import Security
import SwiftUI

nonisolated protocol MobileDocumentResponder: Sendable {
    func verifyMatches(_ shown: ISO18013MobileDocumentRequest, _ raw: IdentityDocumentWebPresentmentRawRequest) throws
    func verifyReaderAuthentication(_ raw: IdentityDocumentWebPresentmentRawRequest, origin: URL) throws
    func encryptedDeviceResponse(for raw: IdentityDocumentWebPresentmentRawRequest, origin: URL) async throws -> Data
}

enum RequesterIdentity {
    case checking
    case verified(String)
    case unverified
    case refused
}

struct MobileDocumentConsentView: View {
    let context: ISO18013MobileDocumentRequestContext
    let policy: RelyingPartyTrustPolicy
    let responder: any MobileDocumentResponder
    @State private var requester = RequesterIdentity.checking

    var body: some View {
        VStack(alignment: .leading) {
            if let origin = context.requestingWebsiteOrigin, origin.scheme == "https" {
                Text(origin.host() ?? origin.absoluteString)
                switch requester {
                case .checking:
                    ProgressView()
                case .verified(let name):
                    Text("Verified as \(name)")
                    consent(origin: origin)
                case .unverified:
                    Text("This website's identity isn't verified.")
                    consent(origin: origin)
                case .refused:
                    Text("This website isn't trusted.")
                    Button("Close") { context.cancel() }
                }
            } else {
                Text("This request didn't come from a secure website.")
                Button("Close") { context.cancel() }
            }
        }
        .task { await checkRequester() }
    }

    @ViewBuilder
    private func consent(origin: URL) -> some View {
        ForEach(requestedElements, id: \.self) { Text($0) }
        Button("Share") { Task { await share(origin: origin) } }
        Button("Don't Share", role: .cancel) { context.cancel() }
    }

    private func checkRequester() async {
        for authentication in context.request.requestAuthentications {
            let chain = authentication.authenticationCertificateChain
            if let leaf = chain.first, await chainIsTrusted(chain, anchors: policy.anchors) {
                requester = .verified(SecCertificateCopySubjectSummary(leaf) as String? ?? "a trusted website")
                return
            }
        }
        requester = policy.allowsUnsignedRequests ? .unverified : .refused
    }

    private var requestedElements: [String] {
        context.request.presentmentRequests
            .flatMap(\.documentRequestSets)
            .flatMap(\.requests)
            .flatMap { request in
                request.namespaces.flatMap { namespace, elements in
                    elements.map { name, info in
                        "\(namespace)/\(name)" + (info.isRetaining ? " (kept by the website)" : "")
                    }
                }
            }
            .sorted()
    }

    private func share(origin: URL) async {
        let context = context
        let responder = responder
        do {
            try await context.sendResponse { raw in
                try responder.verifyMatches(context.request, raw)
                try responder.verifyReaderAuthentication(raw, origin: origin)
                let data = try await responder.encryptedDeviceResponse(for: raw, origin: origin)
                return ISO18013MobileDocumentResponse(responseData: data)
            }
        } catch {
            Logger(subsystem: "com.example.ids", category: "presentment").error("Presentment refused: \(error)")
            context.cancel()
        }
    }
}
```

- A missing or non-`https` origin is refused: Annex C binds the origin into the session transcript, and the person can't judge an unnamed requester.
- The system sandbox checks that the signatures are valid, not that you trust the signer: a self-signed certificate named "Your Bank" passes it, and with an empty `supportedAuthorityKeyIdentifiers` the system offers your app for any signer. Apple's guide says your app "needs to also confirm that the request is signed by a certificate that your app trusts". So the view names a requester only after `chainIsTrusted` (defined with `RelyingPartyTrustPolicy` in the OpenID4VP block below) passes for one of its chains, checking every signature of a multi-signed request. Otherwise it shows the requester as unverified, or refuses when your policy requires signed requests. Apple's scene docs ask you to show the relying party when you can.
- `verifyMatches` fails if the raw request asks for anything the person didn't see. `verifyReaderAuthentication` re-checks the `ReaderAuth` signatures over the Annex C `SessionTranscript` it rebuilds from this origin and, when your policy requires signing, that a chain is trusted under the same `policy.anchors` the view used. `allowsUnsignedRequests` admits requests with no trusted chain, whether unsigned or signed by a certificate you don't trust, so both paths must apply the same rule. `encryptedDeviceResponse` returns only approved elements, encrypted per ISO 18013-7 Annex C and ISO 18013-5.
- Request structure: every presentment request with `isMandatory` must be satisfied; **exactly one** `DocumentRequestSet` satisfies a presentment request; every `DocumentRequest` in that set must be answered. A UI for multi-set requests shows only the set you'll answer. The flattened list above suits single-set requests.
- `DocumentRequest.issuerKeyIdentifiers` `OS27` lists the issuers the relying party accepts; empty means any.
- In the raw ISO scene, validate as soon as the scene appears and show your authorization UI only if that succeeds: `IdentityDocumentWebPresentmentRawRequestValidator().validateISO18013MobileDocumentRequest(context.requestData, origin:)` parses it into an `ISO18013MobileDocumentRequest`, and your own signature check follows, as in the OpenID4VP view below. Its `sendResponse` is synchronous and takes an `ISO18013MobileDocumentResponse`. Apple's guide shows `context.sendResponse(responseData)` with raw `Data`, which doesn't compile; wrap it: `context.sendResponse(ISO18013MobileDocumentResponse(responseData: data))`.

### OpenID4VP Requests `OS27`

All OpenID4VP API is 27.3. The raw scene gives you the untrusted request up front, so validate before showing anything:

```swift
import Foundation
import IdentityDocumentServices
import IdentityDocumentServicesUI
import OSLog
import Security
import SwiftUI

struct RelyingPartyTrustPolicy: Sendable {
    let anchors: [SecCertificate]
    let allowsUnsignedRequests: Bool
}

nonisolated protocol OpenID4VPResponder: Sendable {
    @available(iOS 27.3, *)
    func requestParameters(in requestData: Data, exchangeProtocol: OpenID4VPExchangeProtocolIdentifier) throws -> (nonce: String, responseMode: String)
    @available(iOS 27.3, *)
    func authorizationResponse(for request: OpenID4VPRequest, requestData: Data, origin: URL) async throws -> Data
}

@concurrent
func chainIsTrusted(_ chain: [SecCertificate], anchors: [SecCertificate]) async -> Bool {
    var trust: SecTrust?
    guard !chain.isEmpty,
          SecTrustCreateWithCertificates(chain as CFArray, SecPolicyCreateBasicX509(), &trust) == errSecSuccess,
          let trust else { return false }
    SecTrustSetAnchorCertificates(trust, anchors as CFArray)
    SecTrustSetAnchorCertificatesOnly(trust, true)
    return SecTrustEvaluateWithError(trust, nil)
}

@available(iOS 27.3, *)
struct OpenID4VPConsentView: View {
    let context: OpenID4VPRawRequestContext
    let policy: RelyingPartyTrustPolicy
    let responder: any OpenID4VPResponder
    @State private var request: OpenID4VPRequest?
    @State private var verifiedIdentity: String?
    @State private var refusal: String?

    var body: some View {
        VStack(alignment: .leading) {
            if let request, let origin = context.requestingWebsiteOrigin {
                Text(origin.host() ?? origin.absoluteString)
                if let verifiedIdentity { Text("Verified as \(verifiedIdentity)") }
                ForEach(request.query.credentials, id: \.id) { credential in
                    Text(credential.meta.documentType ?? credential.meta.verifiableCredentialTypes.joined(separator: ", "))
                    ForEach(Array(credential.claims.enumerated()), id: \.offset) { _, claim in
                        Text(claim.path.components.map { "\($0)" }.joined(separator: "."))
                    }
                }
                Button("Share") { Task { await share(request) } }
                Button("Don't Share", role: .cancel) { context.cancel() }
            } else if let refusal {
                Text(refusal)
                Button("Close") { context.cancel() }
            } else {
                ProgressView()
            }
        }
        .task { await validate() }
    }

    private func validate() async {
        guard let origin = context.requestingWebsiteOrigin, origin.scheme == "https" else {
            refusal = "This request didn't come from a secure website."
            return
        }
        do {
            let parsed = try IdentityDocumentWebPresentmentRawRequestValidator().validateOpenID4VPRequest(
                context.requestData, exchangeProtocol: context.exchangeProtocol, origin: origin)
            let parameters = try responder.requestParameters(in: context.requestData, exchangeProtocol: context.exchangeProtocol)
            guard !parameters.nonce.isEmpty, parameters.responseMode.hasPrefix("dc_api") else {
                refusal = "This request is incomplete."
                return
            }
            if context.exchangeProtocol == .unsignedV1 {
                guard policy.allowsUnsignedRequests else {
                    refusal = "This website didn't identify itself."
                    return
                }
            } else {
                var trusted: OpenID4VPRequest.RequestAuthentication?
                for authentication in parsed.requestAuthentications
                where await chainIsTrusted(authentication.certificateChain, anchors: policy.anchors) {
                    trusted = authentication
                    break
                }
                guard let trusted else {
                    refusal = "This website isn't trusted."
                    return
                }
                verifiedIdentity = trusted.identifier
            }
            request = parsed
        } catch {
            Logger(subsystem: "com.example.ids", category: "openid4vp").error("Rejected request: \(error)")
            refusal = "This request couldn't be read."
        }
    }

    private func share(_ request: OpenID4VPRequest) async {
        guard let origin = context.requestingWebsiteOrigin else { return context.cancel() }
        do {
            let data = try await responder.authorizationResponse(for: request, requestData: context.requestData, origin: origin)
            context.sendResponse(.init(responseData: data))
        } catch {
            Logger(subsystem: "com.example.ids", category: "openid4vp").error("Response failed: \(error)")
            context.cancel()
        }
    }
}
```

- `OpenID4VPRequest` exposes only `exchangeProtocol`, the DCQL `query`, and `requestAuthentications`. The `nonce`, `response_mode`, and the relying party's encryption keys stay in `requestData`, so `requestParameters` parses them; you need them to build the response anyway.
- The validator's measured gaps are listed under Red Flags; this view closes them. It refuses a signed request with no trusted `requestAuthentications`, and it checks nonce, `response_mode`, and origin scheme itself.
- Trusting a chain is your decision. A multisigned request carries signatures meant for other wallets, so require **one** authentication that chains to your anchors, not all of them, and show its `identifier` beside the origin, as Apple's scene docs ask (the relying party should be visible in your UI). `SecTrustEvaluateWithError` can block on revocation checks, so it runs off the main actor (`@concurrent`).
- `context.sendResponse(_:)` takes `OpenID4VPRawRequestContext.Response`, not `OpenID4VPResponse` (that one is for browsers).

DCQL mapping, for building UI and matching credentials:

| DCQL (JSON) | Swift |
|---|---|
| `credentials[].id` / `format` | `CredentialQuery.id` / `format`: `.msoMDoc` (`mso_mdoc`), `.dcSDJWT` (`dc+sd-jwt`), `.unknown` (anything else) |
| `meta.doctype_value` / `meta.vct_values` | `Metadata.documentType` / `verifiableCredentialTypes` |
| `claims[].path` | `ClaimsQuery.path.components`: `.key(_)`, `.allArrayElements`, `.arrayElement(index:)` |
| `claims[].values` / `intent_to_retain` | `values: [AcceptedValue]` (`.string`, `.integer`, `.boolean`) / `intentToRetain: Bool?` |
| `claim_sets` / `credential_sets` | `claimSets: [Set<String>]` (in preference order) / `DigitalCredentialsQuery.credentialSets` (`options`, `isRequired`) |
| `trusted_authorities` | `TrustedAuthoritiesQuery` with `type` `.authorityKeyIdentifier` (`aki`), `.etsiTrustedList` (`etsi_tl`), `.openIDFederation` (`openid_federation`) |
| `multiple`, `require_cryptographic_holder_binding` | `multiple` (default `false`), `requireCryptographicHolderBinding` (default `true`) |
| `client_id` prefix | `RequestAuthentication.prefix`: `.x509_SAN_DNS` (`x509_san_dns`), `.x509Hash` (`x509_hash`), `.openIDFederation` (`openid_federation`), `.decentralizedIdentifier` (`decentralized_identifier`), `.verifierAttestation` (`verifier_attestation`) |

## Browser Apps: Implementing the Digital Credentials API

A browser maps each `digital.requests` entry to a validated request, keeps the raw ones for the controller's delegate, and returns the response to the page. The same code builds for iOS and macOS because `IdentityDocumentPresentationAnchor` is `UIWindow` or `NSWindow`. On iOS the document comes from a provider on the device; elsewhere the system starts a flow on a nearby device.

```swift
import Foundation
import IdentityDocumentServices
import IdentityDocumentServicesUI

struct UnsupportedCredentialProtocol: Error {
    let protocols: [String]
}

struct DigitalCredentialRequestInProgress: Error {}

@MainActor
final class DigitalCredentialsBridge: IdentityDocumentWebPresentmentControllerDelegate,
                                     IdentityDocumentPresentmentControllerPresentationContextProviding {
    private let controller = IdentityDocumentWebPresentmentController()
    private var rawRequests: [IdentityDocumentWebPresentmentRawRequest] = []
    private weak var anchor: IdentityDocumentPresentationAnchor?

    init() {
        controller.delegate = self
        controller.presentationContextProvider = self
    }

    func get(_ requests: [(protocolID: String, data: Data)], origin: URL,
             anchor: IdentityDocumentPresentationAnchor) async throws -> (protocolID: String, data: Data) {
        guard rawRequests.isEmpty else { throw DigitalCredentialRequestInProgress() }
        let validator = IdentityDocumentWebPresentmentRawRequestValidator()
        var parsed: [any IdentityDocumentWebPresentmentRequest] = []
        var raw: [IdentityDocumentWebPresentmentRawRequest] = []
        for request in requests {
            if request.protocolID == "org-iso-mdoc" {
                parsed.append(try validator.validateISO18013MobileDocumentRequest(request.data, origin: origin))
                raw.append(.init(requestType: .iso18013MobileDocument, requestData: request.data))
            } else if #available(iOS 27.3, macOS 27.3, *),
                      let exchange = OpenID4VPExchangeProtocolIdentifier(rawValue: request.protocolID) {
                parsed.append(try validator.validateOpenID4VPRequest(request.data, exchangeProtocol: exchange, origin: origin))
                raw.append(.init(requestType: .openID4VP(exchange), requestData: request.data))
            }
        }
        guard !parsed.isEmpty else { throw UnsupportedCredentialProtocol(protocols: requests.map(\.protocolID)) }

        rawRequests = raw
        self.anchor = anchor
        defer { rawRequests = [] }
        let response = try await controller.performRequests(parsed, origin: origin)
        if #available(iOS 27.3, macOS 27.3, *), let openID = response as? OpenID4VPResponse {
            return (openID.exchangeProtocol.rawValue, openID.responseData)
        }
        guard let mdoc = response as? ISO18013MobileDocumentResponse else {
            throw UnsupportedCredentialProtocol(protocols: requests.map(\.protocolID))
        }
        return ("org-iso-mdoc", mdoc.responseData)
    }

    func rawRequestsForWebPresentmentController(_ controller: IdentityDocumentWebPresentmentController) async -> [IdentityDocumentWebPresentmentRawRequest] {
        rawRequests
    }

    func presentationAnchorForPresentmentController(_ controller: any IdentityDocumentPresentmentControlling) -> IdentityDocumentPresentationAnchor? {
        anchor
    }
}
```

- `origin` is the requesting frame's origin from your engine, never a value the page supplies; providers show it to the person and it is bound into the signed session transcript.
- Require transient user activation before calling `get`, as Safari does.
- One presentment at a time: the guard refuses a second `get` before it can overwrite the raw requests and anchor that the first presentment's delegate is still serving.
- The delegate is how raw requests reach the provider; leaving it unset throws `.invalidRequest`, as does returning `nil` from the anchor provider.
- Protocol identifiers: `org-iso-mdoc`; `openid4vp-v1-unsigned`, `openid4vp-v1-signed`, `openid4vp-v1-multisigned` (the `OpenID4VPExchangeProtocolIdentifier` raw values, measured).
- Errors: `IdentityDocumentPresentmentError` with `.cancelled`, `.requestInProgress`, `.invalidRequest`, `.notEntitled`, `.unknown`; match with `catch IdentityDocumentPresentmentError.cancelled`. Don't branch on `debugDescription`: for every OpenID4VP failure measured it read only "An invalid request was received."

## Server Verification

Every role ends here. Apple's docs give the in-app (PassKit) envelope exactly:

- The payload is a CBOR `HPKEEnvelope` (`algorithm` `APPLE-HPKE-v1`; `params` with `mode` 0, `pkEm`, `pkRHash`, `infoHash`; `data`).
- Build the `SessionTranscript` yourself: `[nil, nil, ["AppleIdentityPresentment_1.0", nonce, merchantId, teamID, pkRHash]]`. Check `pkRHash` equals SHA-256 of your public key and `infoHash` equals SHA-256 of the transcript before decrypting.
- The suite is DHKEM(P-256, HKDF-SHA256), HKDF-SHA256, **AES-128-GCM**. CryptoKit has no preset for it (`.P256_SHA256_AES_GCM_256` is AES-256), so build the suite yourself:

```swift
import CryptoKit
import Foundation

func openIdentityEnvelope(ciphertext: Data, pkEm: Data, sessionTranscript: Data,
                          recipientKey: P256.KeyAgreement.PrivateKey) throws -> Data {
    let suite = HPKE.Ciphersuite(kem: .P256_HKDF_SHA256, kdf: .HKDF_SHA256, aead: .AES_GCM_128)
    var recipient = try HPKE.Recipient(privateKey: recipientKey, ciphersuite: suite,
                                       info: sessionTranscript, encapsulatedKey: pkEm)
    return try recipient.open(ciphertext)
}
```

The plaintext is CBOR `{"identity": DeviceResponse}`. Then, for every role:

1. Issuer: the document signer certificate must chain to an IACA root in **your** trust store (ISO 18013-5 §9.1.2). Validate the MSO signature, its `validityInfo`, and that its `docType` matches. Discard anything that doesn't chain.
2. Data: use element values only from `issuerSigned` items whose digests you matched. Recompute each returned `IssuerSignedItem`'s digest and match it in the MSO `valueDigests` under the same namespace and `digestID`. The MSO lists more digests than you received; that's expected. Ignore `deviceSigned` `nameSpaces`: the holder's device asserts those, not the issuer.
3. Device: verify `deviceAuth` over the `DeviceAuthentication` structure built with the **same `SessionTranscript` you built for decryption** (Apple's guide), using the `deviceKey` from the MSO (§9.1.3). This stops a copied credential from being presented elsewhere. For web responses, build the Annex C transcript from the `encryptionInfo` your server issued and your own expected origin, never values the client sends; a client-supplied origin lets a response relayed through a phishing site verify.
4. Digital ID (`org.iso.23220.photoid.1`) also needs Apple's IACA in your trust store and the MSO revocation list (signed daily; cache partitions at most a day). Its MSO expires after 35 days at most, and it isn't linked to the passport's lost-and-stolen records, so fraud rules that need that assurance need another check.

CryptoKit details for the HPKE and signature steps are in `skills/cryptokit-ref.md`.

## Anti-Rationalization

| Thought | Reality |
|---|---|
| "The Wallet sheet succeeded, so they're over 21" | The app holds only `encryptedData`. Nothing is proven until your server checks the issuer chain, the digests, and the device signature |
| "It decrypted, so it's genuine" | Decryption proves the transcript matched, not who issued the data. Simulator and developer-profile responses have no real issuer signature |
| "It's `.signedV1`, so the relying party is authenticated" | Only a non-empty `requestAuthentications` whose chain reaches your anchors is |
| "The system sandbox already checked the signatures" | It checks that signatures are valid, not that you trust the signer. Apple's guide requires your own check before you release anything |

## Checklist

The Red Flags above are the first checks; these are the rest:

- ☐ Mock (simulator) and developer-profile responses rejected by the production server
- ☐ Device signature verified with the decryption `SessionTranscript`; web transcripts built from server-side `encryptionInfo` and origin
- ☐ Provider: OpenID4VP scene gated with `if #available(iOS 27.3, *)`; at most two scenes; `@MainActor` conformance
- ☐ Browser: origin from the engine, user activation required, one presentment at a time, delegate and anchor provider set

## Resources

**WWDC**: 2022-10041, 2025-232

**Docs**: /identitydocumentservices, /identitydocumentservicesui, /identitydocumentservices/requesting-a-mobile-document-on-the-web, /identitydocumentservices/implementing-as-an-identity-document-provider, /identitydocumentservices/verifying-a-mobile-document-from-a-passport, /passkit/requesting-identity-data-from-a-wallet-pass, /passkit/verifying-wallet-identity-requests, /passkit/configuring-your-environment-for-the-verify-with-wallet-api

**Skills**: cryptokit-ref, passkeys, axiom-payments (tap-to-pay-ref)
