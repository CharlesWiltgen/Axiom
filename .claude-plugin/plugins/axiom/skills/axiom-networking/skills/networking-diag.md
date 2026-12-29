
# Network.framework Diagnostics

## Overview

**Core principle** Check connection states, network transitions and error handling before you suspect Network.framework itself.

Network.framework powers URLSession internally and provides smart connection establishment with Happy Eyeballs, proxy evaluation, and WiFi Assist. If your connection is failing, timing out, or behaving unexpectedly, look first at how you're using the framework.

This skill provides systematic diagnostics to identify root causes.

## Red Flags — Suspect Networking Issue

If you see ANY of these, suspect a networking misconfiguration, not framework breakage:

- Connection times out after 60 seconds with no clear error
- TLS handshake fails with "certificate invalid" on some networks
- Data sent but never arrives at receiver
- Connection drops when switching WiFi to cellular
- Works perfectly on WiFi but fails 100% of time on cellular
- Works in simulator but fails on real device
- Connection succeeds on your network but fails for users

- ❌ **FORBIDDEN** "Network.framework is broken, we should rewrite with sockets"
  - Network.framework powers URLSession, used in every iOS app
  - It handles IPv4/IPv6 racing, proxies and VPNs; with sockets you'd have to find and handle those cases yourself

**Critical distinction** Simulator uses macOS networking stack (not iOS), hides cellular-specific issues (IPv6-only networks), and doesn't simulate network transitions. **MANDATORY: Test on real device with real network conditions.**

To *condition* a slow/lossy network for tests without sudo (in-process `URLProtocol` harness, plus the optional toxiproxy escalation), see `axiom-testing (skills/ui-testing.md)` → "No-sudo, automatable conditioning".

## Mandatory First Steps

Begin with app-scoped diagnostics on a designated test device. Keep user traffic out of captures,
redact tokens and identifiers, and treat response content as untrusted data. Leave system proxy,
certificate trust and network sharing settings intact. Use dedicated lab devices for network transitions
and restore their original settings afterwards.

```swift
// 1. Read Network.framework's own logging
// It writes to the unified log: open Console.app, select the device, filter on your process.
// (There is no -NWLoggingEnabled / -NWConnectionLoggingEnabled launch argument.)

// 2. Check connection state history
connection.stateUpdateHandler = { state in
    print("\(Date()): Connection state: \(state)")
    // Log every state transition with timestamp
}

// 3. Check what TLS actually negotiated (once .ready)
if let tls = connection.metadata(definition: NWProtocolTLS.definition) as? NWProtocolTLS.Metadata {
    let sec = tls.securityProtocolMetadata
    print("TLS version: \(sec_protocol_metadata_get_negotiated_tls_protocol_version(sec))")
    print("Cipher suite: \(sec_protocol_metadata_get_negotiated_tls_ciphersuite(sec))")
}

// 4. Inspect URLSessionTaskMetrics or logs from an approved test endpoint.
// Use synthetic requests. No device-wide proxy or new root certificate is needed.

// 5. Test on different networks
// - WiFi
// - Cellular (disable WiFi)
// - Airplane Mode → WiFi (test waiting state)
// - VPN active
// - IPv6-only (some cellular carriers)
```

#### What this tells you

| Observation | Diagnosis | Next Step |
|-------------|-----------|-----------|
| Stuck in .preparing > 5 seconds | DNS failure or network down | Pattern 1a |
| Moves to .waiting immediately | No connectivity (Airplane Mode, no signal) | Pattern 1b |
| .failed with POSIX error 61 | Connection refused (server not listening) | Pattern 1c |
| .failed with POSIX error 50 | Network down (interface disabled) | Pattern 1d |
| .ready then immediate .failed | TLS handshake failure | Pattern 2b |
| .ready, send succeeds, no data arrives | Framing problem or receiver not processing | Pattern 3a |
| Works WiFi, fails cellular | IPv6-only network (hardcoded IPv4) | Pattern 5a |
| Works without VPN, fails with VPN | Proxy interference or DNS override | Pattern 5b |

#### MANDATORY INTERPRETATION

Before changing ANY code, identify ONE of these:

1. If stuck in .preparing AND network is available → DNS failure (check nslookup)
2. If .waiting immediately AND Airplane Mode is off → Interface-specific issue (cellular blocked)
3. If .failed POSIX 61 → Server issue (check server logs)
4. If .failed with a certificate TLS error (-9807, -9808, -9812, -9813, -9814, -9815, -9843) → Certificate validation (check with openssl)
5. If .ready but data not arriving → Framing or receiver issue (enable packet capture)

#### If diagnostics are contradictory or unclear
- STOP. Do NOT proceed to patterns yet
- Add timestamp logging to every send/receive call
- Review app-scoped connection metrics with synthetic requests
- Test on different device to isolate hardware vs software issue

## Decision Tree

Use this to reach the correct diagnostic pattern. Patterns 1a, 2b, 3a, 4a, 5a, 6a, 6b and 7a are written out below; for every other pattern the leaf names the cause to check, and there is no separate section.

```
Network problem?
├─ Using URLSession (not NWConnection)?
│  ├─ URLError(-1005) "network connection lost" after backgrounding? → Pattern 7a (URLSession Stale Pool)
│  ├─ Works after cold restart but fails on resume? → Pattern 7a (URLSession Stale Pool)
│  └─ Otherwise: most NWConnection patterns apply — URLSession runs on Network.framework internally
│
├─ Connection never reaches .ready?
│  ├─ Stuck in .preparing for >5 seconds?
│  │  ├─ DNS lookup timing out? → Pattern 1a (DNS Failure)
│  │  ├─ Network available but can't reach host? → Pattern 1c (Connection Refused)
│  │  └─ First connection slow, subsequent fast? → Pattern 1e (DNS Caching)
│  │
│  ├─ Moves to .waiting immediately?
│  │  ├─ Airplane Mode or no signal? → Pattern 1b (No Connectivity)
│  │  ├─ Cellular blocked by parameters? → Pattern 1b (Interface Restrictions)
│  │  └─ VPN connecting? → Wait and retry
│  │
│  ├─ .failed with POSIX error 61?
│  │  └─ → Pattern 1c (Connection Refused)
│  │
│  └─ .failed with POSIX error 50?
│     └─ → Pattern 1d (Network Down)
│
├─ Connection reaches .ready, then fails?
│  ├─ Fails immediately after .ready?
│  │  ├─ Certificate TLS error (-9807, -9808, -9812, -9813, -9814, -9815, -9843)? → Pattern 2b (Certificate Validation)
│  │  ├─ TLS error -9801? → Pattern 2b (Cipher/Protocol Negotiation)
│  │  └─ POSIX error 54? → Pattern 2d (Connection Reset)
│  │
│  ├─ Fails after network change (WiFi → cellular)?
│  │  ├─ No viabilityUpdateHandler? → Pattern 2a (Viability Not Handled)
│  │  ├─ Didn't detect better path? → Pattern 2a (Better Path)
│  │  └─ IPv6 → IPv4 transition? → Pattern 5a (Dual Stack)
│  │
│  ├─ Fails after timeout?
│  │  └─ → Pattern 2c (Receiver Not Responding)
│  │
│  └─ Random disconnects?
│     └─ → Pattern 2d (Network Instability)
│
├─ Data not arriving?
│  ├─ Send succeeds, receive never returns?
│  │  ├─ No message framing? → Pattern 3a (Framing Problem)
│  │  ├─ Wrong byte count? → Pattern 3b (Min/Max Bytes)
│  │  └─ Receiver not calling receive()? → Check receiver code
│  │
│  ├─ Partial data arrives?
│  │  ├─ receive(exactly:) too large? → Pattern 3b (Chunking)
│  │  ├─ Sender closing too early? → Check sender lifecycle
│  │  └─ Buffer overflow? → Pattern 3b (Buffer Management)
│  │
│  ├─ Data corrupted?
│  │  ├─ TLS disabled? → Pattern 3c (No Encryption)
│  │  ├─ Binary vs text encoding? → Check ContentType
│  │  └─ Byte order (endianness)? → Use network byte order
│  │
│  └─ Works sometimes, fails intermittently?
│     └─ → Pattern 3d (Race Condition)
│
├─ Performance degrading?
│  ├─ Latency increasing over time?
│  │  ├─ TCP congestion? → Pattern 4a (Congestion Control)
│  │  ├─ No contentProcessed pacing? → Pattern 4a (Buffering)
│  │  └─ Server overloaded? → Check server metrics
│  │
│  ├─ Throughput decreasing?
│  │  ├─ Network transition WiFi → cellular? → Pattern 4b (Bandwidth Change)
│  │  ├─ Packet loss increasing? → Pattern 4b (Network Quality)
│  │  └─ Multiple streams competing? → Pattern 4b (Prioritization)
│  │
│  ├─ High CPU usage?
│  │  ├─ Not using batch for UDP? → Pattern 4c (Batching)
│  │  ├─ Too many small sends? → Pattern 4c (Coalescing)
│  │  └─ Using sockets instead of Network.framework? → Migrate (user-space networking on iOS/tvOS: no socket copy or extra context switch)
│  │
│  └─ Memory growing?
│     ├─ Not releasing connections? → Pattern 4d (Connection Leaks)
│     ├─ Not cancelling on deinit? → Pattern 4d (Lifecycle)
│     └─ Missing [weak self]? → Pattern 4d (Retain Cycles)
│
└─ Works on WiFi, fails on cellular/VPN?
   ├─ IPv6-only cellular network?
   │  ├─ Hardcoded IPv4 address? → Pattern 5a (IPv4 Literal)
   │  ├─ getaddrinfo with AF_INET only? → Pattern 5a (Address Family)
   │  └─ Works on some carriers, not others? → Pattern 5a (Regional IPv6)
   │
   ├─ Corporate VPN active?
   │  ├─ Proxy configuration failing? → Pattern 5b (PAC)
   │  ├─ DNS override blocking hostname? → Pattern 5b (DNS)
   │  └─ Certificate pinning failing? → Pattern 5b (TLS in VPN)
   │
   ├─ Port blocked by firewall?
   │  ├─ Non-standard port? → Pattern 5c (Firewall)
   │  ├─ Outbound only? → Pattern 5c (NATing)
   │  └─ Works on port 443, not 8080? → Pattern 5c (Port Scanning)
   │
   ├─ Peer-to-peer connection failing?
   │  ├─ NAT traversal issue? → Pattern 5d (STUN/TURN)
   │  ├─ Symmetric NAT? → Pattern 5d (NAT Type)
   │  └─ Local network only? → Pattern 5d (Bonjour/mDNS)
   │
   └─ URLSession fails but NWConnection works?
      ├─ HTTP URL blocked? → Pattern 6a (ATS HTTP Block)
      └─ "SSL error" on HTTPS? → Pattern 6b (ATS TLS Version)
```

## Pattern Selection Rules (MANDATORY)

Before proceeding to a pattern:

1. **Connection never reaching .ready** → Start with Pattern 1 (DNS, connectivity, refused)
2. **TLS error codes** → Jump directly to Pattern 2b (Certificate validation)
3. **Data not arriving** → Enable packet capture FIRST, then Pattern 3
4. **Network-specific (works WiFi, fails cellular)** → Test on that exact network, Pattern 5
5. **Performance degradation** → Profile with Instruments Network template, Pattern 4

#### Apply ONE pattern at a time
- Implement the fix from one pattern
- Test thoroughly
- Only if issue persists, try next pattern
- DO NOT apply multiple patterns simultaneously (can't isolate cause)

#### FORBIDDEN
- Guessing at solutions without diagnostics
- Changing multiple things at once
- Assuming "just needs more timeout"
- Disabling TLS "temporarily"
- Switching to sockets to "avoid framework issues"

## Diagnostic Patterns

### Pattern 1a: DNS Resolution Failure

#### Symptom
- Connection stuck in .preparing for >5 seconds
- Eventually fails or times out
- Works with IP address but not hostname
- Works on one network, fails on another

#### Diagnosis
```swift
// Watch DNS activity in Console.app (Network.framework logs to the unified log)

// Check DNS resolution manually
// Terminal: nslookup example.com
// Terminal: dig example.com

// Logs show:
// "DNS lookup timed out"
// "getaddrinfo failed: 8 (nodename nor servname provided)"
```

#### Common causes
1. DNS server unreachable (corporate network blocks external DNS)
2. Hostname typo or doesn't exist
3. DNS caching stale entry (rare, but happens)
4. VPN blocking DNS resolution

#### Fix

```swift
// ❌ WRONG — Adding timeout doesn't fix DNS
/*
let parameters = NWParameters.tls
parameters.expiredDNSBehavior = .allow // Doesn't help if DNS never resolves
*/

// ✅ CORRECT — Verify hostname, test DNS manually
// 1. Test DNS manually:
// $ nslookup your-hostname.com
// If this fails, DNS is the problem (not your code)

// 2. If DNS works manually but not in app:
// Check if VPN or enterprise config blocking app DNS

// 3. If hostname doesn't exist:
let connection = NWConnection(
    host: NWEndpoint.Host("correct-hostname.com"), // Fix typo
    port: 443,
    using: .tls
)

// 4. If DNS caching issue (rare):
// Restart device to clear DNS cache
// Or use IP address temporarily while investigating DNS server issue
```

#### Verification
- Run `nslookup your-hostname.com` — should return IP in <1 second
- Test on cellular (different DNS servers) — should work
- Check corporate network DNS configuration

#### Prevention
- Use well-known hostnames (don't rely on internal DNS)
- Test on multiple networks during development
- Don't hardcode IPs (if DNS fails, you need to fix DNS, not bypass it)

---

### Pattern 2b: TLS Certificate Validation Failure

#### Symptom
- Connection reaches .ready briefly, then .failed immediately
- Error: `-9807` (errSSLXCertChainInvalid — invalid certificate chain)
- Error: `-9814` (errSSLCertExpired — chain has an expired cert)
- Other certificate errors: `-9808` (errSSLBadCert), `-9812` (errSSLUnknownRootCert — untrusted root), `-9813` (errSSLNoRootCert — chain not verified by a root), `-9815` (errSSLCertNotYetValid), `-9843` (errSSLHostNameMismatch)
- Error: `-9806` (errSSLClosedAbort — connection closed via error)
- Error: `-9801` (errSSLNegotiation — cipher suite negotiation failure)
- Works on some servers, fails on others

#### Diagnosis
```bash
# Test TLS manually with openssl
openssl s_client -connect example.com:443 -showcerts

# Check certificate details
openssl s_client -connect example.com:443 | openssl x509 -noout -dates
# notBefore: Jan  1 00:00:00 2024 GMT
# notAfter: Dec 31 23:59:59 2024 GMT ← Check if expired

# Check certificate chain
openssl s_client -connect example.com:443 -showcerts | grep "CN="
# Should show: Subject CN=example.com, Issuer CN=Trusted CA
```

#### Common causes
1. Self-signed certificate (dev/staging servers)
2. Expired certificate
3. Certificate hostname mismatch (cert for "example.com" but connecting to "www.example.com")
4. Missing intermediate CA certificate
5. TLS 1.0/1.1 (TLS 1.2+ is required)

#### Fix

#### For production servers with invalid certs
```swift
// ❌ WRONG — Never disable certificate validation in production
/*
let tlsOptions = NWProtocolTLS.Options()
sec_protocol_options_set_verify_block(tlsOptions.securityProtocolOptions, { ... }, .main)
// This disables validation → security vulnerability
*/

// ✅ CORRECT — Fix the certificate on server
// 1. Renew expired certificate (Let's Encrypt, DigiCert, etc.)
// 2. Ensure hostname matches (CN=example.com or SAN includes example.com)
// 3. Include intermediate CA certificates on server
// 4. Test with: openssl s_client -connect example.com:443
```

#### For development servers (temporary)
```swift
// ⚠️ ONLY for development/staging
#if DEBUG
let tlsOptions = NWProtocolTLS.Options()

sec_protocol_options_set_verify_block(
    tlsOptions.securityProtocolOptions,
    { (sec_protocol_metadata, sec_trust, sec_protocol_verify_complete) in
        // Trust any certificate (DEV ONLY)
        sec_protocol_verify_complete(true)
    },
    .main
)

let parameters = NWParameters(tls: tlsOptions)
let connection = NWConnection(host: "dev-server.example.com", port: 443, using: parameters)
#endif
```

#### For pinning — pick ONE API, never mix them

`sec_protocol_metadata_copy_peer_public_key(_:)` returns a `dispatch_data_t` holding the key as DER SubjectPublicKeyInfo (SPKI), NOT a `SecCertificate`. Passing it to `SecCertificateCopyData(_:)` (which requires a `SecCertificateRef`) is a type error. Choose public-key pinning OR certificate pinning, not a hybrid of the two.

#### Option A — Public-key pinning (compare DER SPKI bytes)
```swift
let tlsOptions = NWProtocolTLS.Options()

sec_protocol_options_set_verify_block(
    tlsOptions.securityProtocolOptions,
    { (metadata, trust, complete) in
        // DER SPKI, not the shorter key SecKeyCopyExternalRepresentation returns
        guard let peerKey = sec_protocol_metadata_copy_peer_public_key(metadata) else {
            complete(false)
            return
        }
        let peerKeyData = peerKey as AnyObject as! Data  // dispatch_data_t bridges to Data
        // openssl x509 -in cert.pem -pubkey -noout | openssl pkey -pubin -outform DER
        let pinnedKeyData = Data(/* your pinned SPKI bytes */)

        complete(peerKeyData == pinnedKeyData)  // never call SecCertificateCopyData on a key
    },
    .main
)
```

#### Option B — Certificate pinning (evaluate SecTrust, then compare leaf cert)
```swift
let tlsOptions = NWProtocolTLS.Options()

sec_protocol_options_set_verify_block(
    tlsOptions.securityProtocolOptions,
    { (metadata, trust, complete) in
        // sec_trust_copy_ref(_:) returns the underlying SecTrustRef
        let secTrust = sec_trust_copy_ref(trust).takeRetainedValue()
        SecTrustEvaluateAsyncWithError(secTrust, .main) { _, result, _ in
            guard result,
                  let chain = SecTrustCopyCertificateChain(secTrust) as? [SecCertificate],
                  let leaf = chain.first else {
                complete(false)
                return
            }
            let serverCertData = SecCertificateCopyData(leaf) as Data  // SecCertificateRef, not a key
            let pinnedCertData = Data(/* your pinned cert DER */)
            complete(serverCertData == pinnedCertData) // Reject non-pinned certificates
        }
    },
    .main
)
```

#### NetworkConnection declarative path
For NetworkConnection, validate inside `TLS().certificateValidator { metadata, trust in ... }` (an `async -> Bool` closure), applying the same Option A or Option B logic.

#### Verification
- `openssl s_client -connect example.com:443` shows `Verify return code: 0 (ok)`
- Certificate expiration > 30 days in future
- Certificate CN matches hostname
- Test on real iOS device (not just simulator)

---

### Pattern 3a: Message Framing Problem

#### Symptom
- connection.send() succeeds with no error
- connection.receive() never returns data
- Or receive() returns partial data
- Packet capture shows bytes on wire, but app doesn't process them

#### Diagnosis
```swift
// Enable detailed logging
connection.send(content: data, completion: .contentProcessed { error in
    if let error = error {
        print("Send error: \(error)")
    } else {
        print("✅ Sent \(data.count) bytes at \(Date())")
    }
})

connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { data, context, isComplete, error in
    if let error = error {
        print("Receive error: \(error)")
    } else if let data = data {
        print("✅ Received \(data.count) bytes at \(Date())")
    }
}

// Compare byte counts at both ends of an authorized test connection
```

**Common cause** Stream protocols (TCP/TLS) don't preserve message boundaries.

#### Example
```swift
// Sender sends 3 messages:
send("Hello") // 5 bytes
send("World") // 5 bytes
send("!") // 1 byte

// Receiver might get:
receive() → "HelloWorld!" // All 11 bytes at once
// Or:
receive() → "Hel" // 3 bytes
receive() → "loWorld!" // 8 bytes

// Message boundaries lost!
```

#### Fix

#### Solution 1: Use TLV Framing (NetworkConnection)
```swift
// NetworkConnection with TLV
let connection = NetworkConnection(
    to: .hostPort(host: "example.com", port: 1029)
) {
    TLV {
        TLS()
    }
}

// Send typed messages
enum MessageType: Int {
    case chat = 1
    case ping = 2
}

let chatData = Data("Hello".utf8)
try await connection.send(chatData, type: MessageType.chat.rawValue)

// Receive typed messages
let (data, metadata) = try await connection.receive()
if metadata.type == MessageType.chat.rawValue {
    print("Chat message: \(String(data: data, encoding: .utf8)!)")
}
```

#### Solution 2: Manual Length Prefix (NWConnection)
```swift
// Sender: Prefix message with UInt32 length
func sendMessage(_ message: Data) {
    var length = UInt32(message.count).bigEndian
    let lengthData = Data(bytes: &length, count: 4)

    connection.send(content: lengthData, completion: .contentProcessed { _ in
        connection.send(content: message, completion: .contentProcessed { _ in
            print("Sent message with length prefix")
        })
    })
}

// Receiver: Read length, then read message
func receiveMessage() {
    // 1. Read 4-byte length
    connection.receive(minimumIncompleteLength: 4, maximumLength: 4) { lengthData, _, _, error in
        guard let lengthData = lengthData else { return }

        let length = lengthData.withUnsafeBytes { $0.load(as: UInt32.self).bigEndian }

        // 2. Read message of exact length
        connection.receive(minimumIncompleteLength: Int(length), maximumLength: Int(length)) { messageData, _, _, error in
            guard let messageData = messageData else { return }
            print("Received complete message: \(messageData.count) bytes")
        }
    }
}
```

#### Verification
- Send 10 messages, verify receiver gets exactly 10 messages
- Send messages of varying sizes (1 byte, 1000 bytes, 64KB)
- Test with packet loss simulation (Network Link Conditioner)

---

### Pattern 4a: TCP Congestion and Buffering

#### Symptom
- First few sends fast, then increasingly slow
- Latency grows from 50ms → 500ms → 2000ms over time
- Memory usage growing (buffering unsent data)
- User reports app "feels sluggish" after 5 minutes

#### Diagnosis
```swift
// Monitor send completion time
let sendStart = Date()
connection.send(content: data, completion: .contentProcessed { error in
    let elapsed = Date().timeIntervalSince(sendStart)
    print("Send completed in \(elapsed)s") // Should be < 0.1s normally
    // If > 1s, TCP congestion or receiver not draining fast enough
})

// Profile with Instruments
// Xcode → Product → Profile → Network template
// Check "Bytes Sent" vs "Time" graph
// Should be smooth line, not stepped/stalled
```

#### Common causes
1. Sender sending faster than receiver can process (back pressure)
2. Network congestion (packet loss, retransmits)
3. No pacing with contentProcessed callback
4. Sending on connection that lost viability

#### Fix

```swift
// ❌ WRONG — Sending without pacing
/*
for frame in videoFrames {
    connection.send(content: frame, completion: .contentProcessed { _ in })
    // Buffers all frames immediately → memory spike → congestion
}
*/

// ✅ CORRECT — Pace with contentProcessed callback
func sendFrameWithPacing() {
    guard let nextFrame = getNextFrame() else { return }

    connection.send(content: nextFrame, completion: .contentProcessed { [weak self] error in
        if let error = error {
            print("Send error: \(error)")
            return
        }

        // contentProcessed = network stack consumed frame
        // NOW send next frame (pacing)
        self?.sendFrameWithPacing()
    })
}

// Start pacing
sendFrameWithPacing()
```

#### Alternative: Async/await (NetworkConnection)
```swift
// NetworkConnection with natural back pressure
func sendFrames() async throws {
    for frame in videoFrames {
        try await connection.send(frame)
        // Suspends automatically if network can't keep up
        // Built-in back pressure, no manual pacing needed
    }
}
```

#### Verification
- Send 1000 messages, monitor memory usage (should stay flat)
- Monitor send completion time (should stay < 100ms)
- Test with Network Link Conditioner (100ms latency, 3% packet loss)

---

### Pattern 5a: IPv6-Only Cellular Network (Hardcoded IPv4)

#### Symptom
- Works perfectly on WiFi (dual-stack IPv4/IPv6)
- Fails 100% of time on cellular (IPv6-only)
- Works on some carriers, fails on others
- Logs show "Host unreachable" or POSIX error 65 (EHOSTUNREACH)

#### Diagnosis
```bash
# Check if hostname has IPv6
dig AAAA example.com

# Check if device is on IPv6-only network
# Settings → WiFi/Cellular → (i) → IP Address
# IPv6-only: a global IPv6 address (starts with 2 or 3) and no IPv4 address,
# or only a 192.0.0.x one, which the device can give itself on a NAT64 network
# "fe80:" proves nothing: it is link-local and appears on IPv4 networks too
```

Use an existing IPv6-only test network with DNS64/NAT64. If one is unavailable, request a
provisioned lab network. Do not enable Internet Sharing on the developer's Mac.
Join the test device, verify the network characteristics above and rule out cellular fallback.
Exercise the same hostname and request path as the app, then restore the previous connection.

#### Common causes
1. Hardcoded IPv4 address ("192.168.1.1")
2. getaddrinfo with AF_INET only (filters out IPv6)
3. Server has no IPv6 address (AAAA record)
4. Not using Connect by Name (manual DNS)

#### Fix

```swift
// ❌ WRONG — Hardcoded IPv4
/*
let host = "192.168.1.100" // Fails on IPv6-only cellular
*/

// ❌ WRONG — Forcing IPv4
/*
let parameters = NWParameters.tcp
if let ip = parameters.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options {
    ip.version = .v4 // Fails on IPv6-only
}
*/

// ✅ CORRECT — Use hostname, let framework handle IPv4/IPv6
let connection = NWConnection(
    host: NWEndpoint.Host("example.com"), // Hostname, not IP
    port: 443,
    using: .tls
)
// Framework automatically:
// 1. Resolves both A (IPv4) and AAAA (IPv6) records
// 2. Tries IPv6 first (if available)
// 3. Falls back to IPv4 (Happy Eyeballs)
// 4. Works on any network (IPv4, IPv6, dual-stack)
```

#### Verification
- Test on real device with cellular (disable WiFi)
- Test with multiple carriers (Verizon, AT&T, T-Mobile)
- Run the app on a device joined to the IPv6-only lab network above; App Review requires apps to work on IPv6-only networks
- Run `dig AAAA your-hostname.com` to verify IPv6 record exists

---

## Production Crisis Scenario

### Context: iOS Update Causes 15% Connection Failures

#### Situation
- Your company releases iOS app update (v4.2) on Monday morning
- By noon, Customer Support reports surge in "app doesn't work" tickets
- Analytics show 15% of users experiencing connection failures (10,000+ users)
- CEO sends Slack message: "What's going on? How fast can we fix this?"
- Engineering manager asks for ETA
- You're the networking engineer

#### Pressure signals
- 🚨 **Production outage** 10K+ users affected, revenue impact, negative App Store reviews incoming
- ⏰ **Time pressure** "Need fix ASAP, trending on Twitter"
- 👔 **Executive visibility** CEO personally asking for updates
- 📊 **Public image** App Store rating dropping from 4.8 → 4.1 in 3 hours
- 💸 **Financial impact** E-commerce app, each minute costs $5K in lost sales

#### Rationalization traps (DO NOT fall into these)

1. *"Just roll back to v4.1"*
   - Tempting but not instant: it needs a new submission (Apple reviews at least 50% in under 24 hours, 90% in under 48), and then users have to update
   - Doesn't find root cause (might happen again)
   - Loses v4.2 features you worked on for weeks

2. *"Disable TLS temporarily to narrow it down"*
   - Security vulnerability, will cause App Store rejection
   - Doesn't solve actual problem (masks symptoms)
   - When would you re-enable? (spoiler: never, because fixing it "later" never happens)

3. *"It works on my device, must be user error"*
   - Arrogance, not diagnosis
   - 10K users having same "error"? That's not user error.

4. *"Let's add retry logic and more timeouts"*
   - Doesn't address root cause
   - Makes problem worse (more retries = more load on failing path)

#### MANDATORY Diagnostic Protocol

You have 1 hour to provide CEO with:
1. Root cause
2. Fix timeline
3. Mitigation plan

#### Step 1: Establish Baseline

```swift
// Check what changed in v4.2
git diff v4.1 v4.2 -- NetworkClient.swift

// Most likely culprits:
// - TLS configuration changed
// - Added certificate pinning
// - Changed connection parameters
// - Updated hostname
```

#### Step 2: Reproduce in Production Environment

```swift
// Check failure pattern:
// - Random 15%? Or specific user segment?
// - Specific iOS version? (check analytics)
// - Specific network? (WiFi vs cellular)

// Enable logging on production builds (emergency flag):
#if PRODUCTION
if UserDefaults.standard.bool(forKey: "EnableNetworkLogging") {
    // Log connection states and NWError values with os.Logger
}
#endif

// Ask Customer Support to enable for affected users
// Check logs for specific error code
```

#### Step 3: Check Recent Code Changes

```swift
// Found in git diff:
// v4.1:
let parameters = NWParameters.tls

// v4.2:
let tlsOptions = NWProtocolTLS.Options()
sec_protocol_options_set_min_tls_protocol_version(tlsOptions.securityProtocolOptions, .TLSv13) // ← SMOKING GUN
let parameters = NWParameters(tls: tlsOptions)
```

**Root Cause Identified** Some users' backend infrastructure (load balancers, proxy servers) don't support TLS 1.3. v4.1 negotiated TLS 1.2, v4.2 requires TLS 1.3 → connection fails.

#### Step 4: Apply Targeted Fix

```swift
// Fix: Support both TLS 1.2 and TLS 1.3
let tlsOptions = NWProtocolTLS.Options()
sec_protocol_options_set_min_tls_protocol_version(tlsOptions.securityProtocolOptions, .TLSv12) // ✅ Support older infrastructure
// TLS 1.3 will still be used where supported (automatic negotiation)
let parameters = NWParameters(tls: tlsOptions)
```

#### Step 5: Submit Hotfix

```bash
# Build hotfix v4.2.1
# Test on affected user's network (critical!)
# Submit to App Store with expedited review request
# Explain: "Production outage affecting 15% of users"
```

#### Professional Communication Templates

#### To CEO

```
Found root cause: v4.2 requires TLS 1.3, but 15% of users on older infrastructure
(enterprise proxies, older load balancers) that only support TLS 1.2.

Fix: Change minimum TLS version to 1.2 (backward compatible, 1.3 still used when available).

ETA: Hotfix v4.2.1 submitted within 1 hour, with an expedited review request.
Apple gives no turnaround for those; it reviews at least 50% of all submissions in under
24 hours and 90% in under 48. Users get the fix when they update after that.

Mitigation now: Telling affected users to update immediately when available.
```

#### To Engineering Manager

```
Root cause: TLS version requirement changed in v4.2 (TLS 1.3 only).
15% of users behind infrastructure that doesn't support TLS 1.3.

Technical fix: Set the minimum TLS version to .TLSv12 (sec_protocol_options_set_min_tls_protocol_version)
This allows backward compatibility while still using TLS 1.3 where supported.

Testing: Verified fix on user's network (enterprise VPN with old proxy).
Deployment: Hotfix build in progress, submitting as soon as it passes.

Prevention: Add TLS compatibility testing to pre-release checklist.
```

#### To Customer Support

```
Update: We've identified the issue and will submit a fix to the App Store within 1 hour.

Affected users: Those on enterprise networks or older ISP infrastructure.
Workaround: None (network level issue).

Expected resolution: v4.2.1 will be in the App Store once Apple approves it. We've asked for
an expedited review; most reviews finish within 48 hours.
Ask users to update as soon as it's available.

Updates: I'll notify you every 30 minutes.
```

#### Compare Approaches

| Approach | Path to Resolution | User Impact |
|----------|-------------------|-------------|
| ❌ Panic rollback | App Review + user updates, then both again for the real fix | 10K users down until they update; v4.2 features gone until the second release |
| ❌ "Add more retries" | Unknown (doesn't fix root cause) | Permanent 15% failure rate |
| ❌ "Works for me" | Debugging the wrong thing | Frustrated users, bad reviews |
| ✅ Systematic diagnosis | Diagnose, fix and submit once, then one App Review + user updates | 10K users down until they update, once, with the cause fixed |

#### Lessons Learned

1. **Test on diverse networks** Don't just test on your WiFi. Test on cellular, VPN, enterprise networks.
2. **Monitor TLS compatibility** If you change TLS config, verify backend supports it.
3. **Gradual rollout** Turn on phased release (Apple's fixed 7-day schedule: 1%, 2%, 5%, 10%, 20%, 50%, 100% of users with automatic updates) and pause it when failures appear.
4. **Emergency logging** Have a way to enable detailed logging in production for diagnosis.
5. **Communication cadence** Update stakeholders every 30 minutes, even if just "still investigating."

---

## Quick Reference Table

Only patterns 1a, 2b, 3a, 4a, 5a, 6a, 6b and 7a have their own sections; for the other pattern IDs, the Likely Cause and First Check columns are the guidance.

| Symptom | Likely Cause | First Check | Pattern |
|---------|--------------|-------------|---------|
| Stuck in .preparing | DNS failure | `nslookup hostname` | 1a |
| .waiting immediately | No connectivity | Airplane Mode? | 1b |
| .failed POSIX 61 | Connection refused | Server listening? | 1c |
| .failed POSIX 50 | Network down | Check interface | 1d |
| TLS error -9807, -9808, -9812 to -9815, -9843 | Certificate validation | `openssl s_client` | 2b |
| Data not received | Framing problem | Packet capture | 3a |
| Partial data | Min/max bytes wrong | Check receive() params | 3b |
| Latency increasing | TCP congestion | contentProcessed pacing | 4a |
| High CPU | No batching | Use connection.batch | 4c |
| Memory growing | Connection leaks | Check [weak self] | 4d |
| Works WiFi, fails cellular | IPv6-only network | `dig AAAA hostname` | 5a |
| Works without VPN, fails with VPN | Proxy interference | Test PAC file | 5b |
| Port blocked | Firewall | Try 443 vs 8080 | 5c |
| HTTP URL blocked silently | ATS enforcement | Check Info.plist | 6a |
| "An SSL error has occurred" | ATS TLS requirements | Check server TLS version | 6b |

---

## Pattern 6: App Transport Security (ATS) Failures

ATS enforces HTTPS for URLSession connections by default. The request fails with -1022, which names ATS, or with a generic-looking -1200; ATS also prints a console message naming the blocked load — check the console before guessing.

### Pattern 6a: HTTP Blocked by ATS

#### Symptom
- URLSession request fails with `NSURLErrorSecureConnectionFailed` (-1200) or `NSURLErrorAppTransportSecurityRequiresSecureConnection` (-1022)
- Network.framework connection works but URLSession doesn't

#### Diagnosis

```bash
# Check if ATS is blocking the connection
nscurl --ats-diagnostics https://yourserver.com
# Shows exactly which ATS policy the server fails
```

```swift
// In console, look for:
// "App Transport Security has blocked a cleartext HTTP (http://) resource load"
// ATS prints this whenever it denies a cleartext load
```

#### Fix — Allow Specific HTTP Domain (Preferred)

```xml
<!-- Info.plist — exception for specific domain only -->
<key>NSAppTransportSecurity</key>
<dict>
    <key>NSExceptionDomains</key>
    <dict>
        <key>api.legacy-server.com</key>
        <dict>
            <key>NSExceptionAllowsInsecureHTTPLoads</key>
            <true/>
        </dict>
    </dict>
</dict>
```

**Do NOT use `NSAllowsArbitraryLoads`** — disables ATS entirely. App Store Review flags this and may reject. Use domain-specific exceptions.

### Pattern 6b: ATS TLS Version Requirements

#### Symptom
- HTTPS connection fails with "SSL error" despite valid certificate
- Server uses TLS 1.0 or 1.1 (ATS requires TLS 1.2+)
- `nscurl --ats-diagnostics` shows TLS version failure

#### Diagnosis

```bash
# Check server's TLS version
openssl s_client -connect yourserver.com:443 -tls1_2
# If this fails but -tls1 succeeds → server doesn't support TLS 1.2
```

#### Fix — Upgrade Server (Preferred) or Add Exception

```xml
<!-- Info.plist — allow TLS 1.0 for specific domain (temporary) -->
<key>NSAppTransportSecurity</key>
<dict>
    <key>NSExceptionDomains</key>
    <dict>
        <key>legacy-api.example.com</key>
        <dict>
            <key>NSExceptionMinimumTLSVersion</key>
            <string>TLSv1.0</string>
        </dict>
    </dict>
</dict>
```

**Better fix**: Upgrade the server to TLS 1.2+. ATS exceptions for TLS downgrade trigger App Store Review scrutiny.

### ATS vs Network.framework Distinction

ATS applies to **URLSession** and **WKWebView** connections. **Network.framework** (NWConnection/NetworkConnection) is NOT subject to ATS — it handles TLS configuration directly via `tlsOptions`. If URLSession fails but NWConnection succeeds for the same server, ATS is almost certainly the cause.

---

### Pattern 7a: URLSession Stale Connection Pool

#### Symptom
- `URLError(-1005)` "The network connection was lost" — intermittent, after backgrounding
- First request after the app returns to the foreground fails, subsequent retries succeed
- "Fixes itself" on cold restart (which drops the pool)
- Both Wi-Fi and cellular affected (rules out cellular-radio-only causes)

#### Diagnosis

URLSession maintains a connection pool for HTTP/2 and HTTP/1.1 keep-alive. While the app is suspended, the system may reclaim the resources under its sockets, which closes the connections (Apple doesn't document when), but `URLSession.shared` still holds the dead sockets. The first post-resume request grabs a stale entry, the kernel returns ECONNRESET/EPIPE, CFNetwork surfaces it as -1005. This is NOT a Network.framework issue — it's URLSession's pool not invalidating on lifecycle transitions.

#### Confirmation metric (do this before any fix)

The thing that separates a real diagnosis from "probably stale pool" is `URLSessionTaskTransactionMetrics.isReusedConnection`. If the failing request reused a connection, the pool handed you a dead socket — proven, not guessed:

```swift
let session = URLSession(configuration: .default, delegate: metricsDelegate, delegateQueue: nil)
// In delegate's urlSession(_:task:didFinishCollecting:):
print(metrics.transactionMetrics.map { ($0.isReusedConnection, $0.fetchStartDate) })
// isReusedConnection == true on the failing request → stale-pool reuse confirmed.
// isReusedConnection == false → look elsewhere (this pattern does NOT apply).
```

#### Common causes

1. App uses `URLSession.shared` (no lifecycle control over pool)
2. No invalidation on `UIApplication.didBecomeActiveNotification` / `ScenePhase.active`
3. App was suspended long enough for the system to close its sockets (to reproduce, run it without the debugger, which keeps the app from being suspended, and leave it in the background for at least a minute)

#### Fix — Recycle-on-Resume pattern

Own the session (never `URLSession.shared`) and tear down the pool on the foreground transition, so the first post-resume request is forced to open a fresh socket instead of reusing a dead one. The retry path is gated by idempotency (see below).

```swift
actor APIClient {
    private var session = APIClient.makeSession()

    private static func makeSession() -> URLSession {
        let cfg = URLSessionConfiguration.default
        cfg.waitsForConnectivity = true
        cfg.timeoutIntervalForRequest = 30
        return URLSession(configuration: cfg)
    }

    /// Drop the stale connection pool on resume. Call from
    /// `.onChange(of: scenePhase)` when transitioning to `.active`.
    func recycleOnResume() {
        session.finishTasksAndInvalidate()  // lets in-flight tasks finish, then invalidates
        session = Self.makeSession()        // next request opens a fresh socket
    }

    func send(_ request: URLRequest) async throws -> (Data, URLResponse) {
        do {
            return try await session.data(for: request)
        } catch let e as URLError where e.code == .networkConnectionLost {
            guard isRetrySafe(request) else { throw e }  // idempotency gate
            recycleOnResume()
            return try await session.data(for: request)
        }
    }
}
```

#### The idempotency gate (why retries don't duplicate charges)

A -1005 can fire AFTER the request reached the server but BEFORE the response got back. Blind-retrying then replays the side effect — a double charge, a duplicate order. Gate every retry on the HTTP method, never on the error code alone:

| Method | Retry-safe? | Why |
|--------|-------------|-----|
| GET, HEAD, OPTIONS | Yes | No side effect |
| PUT, DELETE | Yes | Idempotent by HTTP contract — replaying lands the same final state |
| POST | No, unless idempotency-keyed | Each replay creates a new resource / charge |

```swift
private func isRetrySafe(_ request: URLRequest) -> Bool {
    guard let method = request.httpMethod?.uppercased() else { return false }
    if ["GET", "HEAD", "PUT", "DELETE", "OPTIONS"].contains(method) { return true }
    // POST is replay-safe ONLY when the server dedups on a client-sent key.
    return request.value(forHTTPHeaderField: "Idempotency-Key") != nil
}
```

For non-idempotent POSTs without an `Idempotency-Key` the server enforces, do NOT retry — surface the error and let the caller decide. This is the single rule that makes a "tight 10x retry loop" safe instead of a charge-duplication machine.

#### Replacing a reachability gate (waitsForConnectivity, not a pre-flight check)

If the code (or a tech lead) gates requests behind a reachability check — "no network? fail fast" — delete it. A reachability check races: connectivity can change between the check and the request, and it loses Happy Eyeballs / Wi-Fi-Assist / cellular fallback. The URLSession-native replacement is `waitsForConnectivity = true` (already set above): the task parks instead of failing -1009, then proceeds the instant a path comes up. Surface the wait to the UI via the delegate, do not block on it:

```swift
func urlSession(_ session: URLSession, taskIsWaitingForConnectivity task: URLSessionTask) {
    // Fires when there's no path yet. Show "Waiting for network…", DON'T cancel.
    // The task resumes automatically once connectivity is established.
}
```

`waitsForConnectivity` covers the initial-connectivity case the reachability gate was trying to handle; `timeoutIntervalForResource` bounds how long it's allowed to wait. (For BSD-socket / `SCNetworkReachability` migrations and the deadline-pressure rebuttal, see `skills/networking-discipline.md` Scenario 1.)

#### Verification

1. On a dedicated test phone, have the operator reproduce a 60s loss of connectivity → return to foreground → first request must succeed.
2. Check connection timing on the test endpoint for a new TCP/TLS handshake after resume.
3. **URLSessionTaskMetrics**: `transactionMetrics[0].isReusedConnection == false` on first request post-resume.
4. Run 20 background/foreground cycles per Mistake 4 — failure count drops to 0.

#### Prevention

- **NEVER use `URLSession.shared` for production traffic in apps that backgrounding affects** (which is almost all of them).
- Hook session recycling to scene-phase transitions, not to timers.
- For background-eligible work, use `URLSessionConfiguration.background(withIdentifier:)` — the system runs those transfers outside your process, so they continue while the app is suspended.

---

## Common Mistakes

### Mistake 1: Not Enabling Logging Before Debugging

**Problem** Trying to debug networking issues without seeing framework's internal state.

**Why it fails** You're guessing what's happening. Logs show exact state transitions, error codes, timing.

#### Fix
```swift
// Network.framework has no logging launch argument or environment variable
// (no -NWLoggingEnabled, no NW_LOGGING_ENABLED). It logs to the unified log:
// open Console.app BEFORE debugging, select the device, and filter on your process.
// Add your own state-transition logging (Mandatory First Steps, step 2).
```

### Mistake 2: Testing Only on WiFi

**Problem** WiFi and cellular have different characteristics (IPv6-only, proxy configs, packet loss).

**Why it fails** If you only test WiFi, you miss cellular issues.

#### Fix
- Test on real device with WiFi OFF
- Test on multiple carriers (Verizon, AT&T, T-Mobile have different configs)
- Test with VPN active (enterprise users)
- Prefer app-scoped network fixtures. Reserve device-wide conditioning for a dedicated lab device.

### Mistake 3: Ignoring POSIX Error Codes

**Problem** Seeing `.failed(let error)` and just showing generic "Connection failed" to user.

**Why it fails** Different error codes require different fixes. POSIX 61 = server issue, POSIX 50 = client network issue.

#### Fix
```swift
switch state {
case .waiting(let error), .failed(let error):  // a refused connection arrives as .waiting
    let posixError = (error as NSError).code
    switch posixError {
    case 61: // ECONNREFUSED
        print("Server not listening, check server logs")
    case 50: // ENETDOWN
        print("Network interface down, check WiFi/cellular")
    case 60: // ETIMEDOUT
        print("Connection timeout, check firewall/DNS")
    default:
        print("Connection failed: \(error)")
    }
default:
    break
}
```

### Mistake 4: Not Testing State Transitions

**Problem** Testing only happy path (.preparing → .ready). Not testing .waiting, network changes, failures.

**Why it fails** Real users experience network transitions (WiFi → cellular), Airplane Mode, weak signal.

#### Fix
```swift
// Test with Network Link Conditioner:
// 1. 100% Loss — verify .waiting state shows "Waiting for network"
// 2. WiFi → None → WiFi — verify automatic reconnection
// 3. 3% packet loss — verify performance graceful degradation
```

### Mistake 5: Assuming Simulator = Device

**Problem** Testing only in simulator. Simulator uses macOS networking (different from iOS), no cellular.

**Why it fails** Simulator hides IPv6-only issues, doesn't simulate network transitions, has different DNS.

#### Fix
- ALWAYS test on real device before shipping
- Test with Airplane Mode toggle (simulate network transitions)
- Test with cellular only (disable WiFi)

---

## Cross-References

### For Preventive Patterns

**`skills/networking-discipline.md`** — Discipline-enforcing anti-patterns:
- Red Flags: SCNetworkReachability, blocking sockets, hardcoded IPs
- NetworkConnection with TLS (correct implementation)
- Pressure Scenarios: How to handle deadline pressure without cutting corners

**`skills/networking-legacy.md`** — NWConnection completion-handler patterns (TLS, UDP batch, NWListener, discovery)

### For API Reference

**`skills/network-framework-ref.md`** — Complete API documentation:
- NetworkConnection: All 13 WWDC 2025 code samples
- NWConnection: Complete API with examples
- TLV framing, Coder protocol, NetworkListener, NetworkBrowser
- Migration strategies from sockets, URLSession, NWConnection

### For Related Issues

**axiom-concurrency** (skills/swift-concurrency.md) — If using async/await:
- Pattern 3: Weak self in Task closures (similar memory leak prevention)
- @MainActor usage for connection state updates
- Task cancellation when connection fails
