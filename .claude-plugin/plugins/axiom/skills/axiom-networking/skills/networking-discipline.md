
# Network.framework Networking

## When to Use This Skill

Use when:
- Implementing UDP/TCP connections for gaming, streaming, or messaging apps
- Migrating from BSD sockets, CFSocket, NSStream, or SCNetworkReachability
- Debugging connection timeouts or TLS handshake failures
- Supporting network transitions (WiFi ↔ cellular) gracefully
- Adopting structured concurrency networking patterns (NetworkConnection)
- Implementing custom protocols over TLS/QUIC
- Choosing between URLSession, Network.framework, and gRPC Swift for a service you control
- Requesting code review of networking implementation before shipping

#### Related Skills
- See `skills/networking-diag.md` for systematic troubleshooting of connection failures, timeouts, and performance issues
- See `skills/network-framework-ref.md` for comprehensive API reference with all WWDC examples

## Example Prompts

#### 1. "How do I migrate from SCNetworkReachability? My app checks connectivity before connecting."
#### 2. "My connection times out after 60 seconds. How do I debug this?"
#### 3. "Should I use NWConnection or NetworkConnection? What's the difference?"

---

## Red Flags — Anti-Patterns to Prevent

If you're doing ANY of these, STOP and use the patterns in this skill:

### ❌ CRITICAL — Never Do These

#### 1. Using SCNetworkReachability to check connectivity before connecting
```swift
// ❌ WRONG — Race condition
if SCNetworkReachabilityGetFlags(reachability, &flags) {
    connection.start() // Network may change between check and start
}
```
**Why this fails** Network state changes between reachability check and connect(). You miss Network.framework's smart connection establishment (Happy Eyeballs, proxy handling, WiFi Assist). Apple told developers to move off it at WWDC 2018 and deprecated it in iOS 17.4 / macOS 14.4.

#### 2. Blocking socket operations on main thread
```swift
// ❌ WRONG — Blocks the main thread (watchdog termination risk)
let socket = socket(AF_INET, SOCK_STREAM, 0)
connect(socket, &addr, addrlen) // Blocks main thread
```
**Why this fails** Main thread hang → frozen UI → watchdog termination risk (0x8badf00d). Even "quick" connects take 200-500ms.

#### 3. Manual DNS resolution with getaddrinfo
```swift
// ❌ WRONG — Misses Happy Eyeballs, proxies, VPN
var hints = addrinfo(...)
getaddrinfo("example.com", "443", &hints, &results)
// Now manually try each address...
```
**Why this fails** You reimplement 10+ years of Apple's connection logic poorly. Misses IPv4/IPv6 racing, proxy evaluation, VPN detection.

#### 4. Hardcoded IP addresses instead of hostnames
```swift
// ❌ WRONG — Breaks proxy/VPN compatibility
let host = "192.168.1.1" // or any IP literal
```
**Why this fails** Proxy auto-configuration (PAC) needs hostname to evaluate rules. VPNs can't route properly. DNS-based load balancing broken.

#### 5. Ignoring waiting state — not handling lack of connectivity
```swift
// ❌ WRONG — Poor UX
connection.stateUpdateHandler = { state in
    if case .ready = state {
        // Handle ready
    }
    // Missing: .waiting case
}
```
**Why this fails** User sees "Connection failed" in Airplane Mode instead of "Waiting for network." No automatic retry when WiFi returns.

#### 6. Not using [weak self] in NWConnection completion handlers
```swift
// ❌ WRONG — Memory leak
connection.send(content: data, completion: .contentProcessed { error in
    self.handleSend(error) // Retain cycle: connection → handler → self → connection
})
```
**Why this fails** Connection retains completion handler, handler captures self strongly, self retains connection → memory leak.

#### 7. Mixing async/await and completion handlers in NetworkConnection
```swift
// ❌ WRONG — porting NWConnection habits onto NetworkConnection
Task {
    let connection = NetworkConnection(...)
    connection.send(data) // missing try await — send is async throws
    connection.stateUpdateHandler = { ... } // NWConnection-only; doesn't exist on NetworkConnection
}
```
**Why this fails** NetworkConnection's `send`/`receive` are `async throws` and suspend until ready. Observe state with `connection.onStateUpdate { connection, state in }`, never by porting NWConnection's `stateUpdateHandler` or callback-style sends.

#### 8. Not supporting network transitions
```swift
// ❌ WRONG — Connection fails on WiFi → cellular transition
// No viabilityUpdateHandler, no betterPathUpdateHandler
// User walks out of building → connection dies
```
**Why this fails** Modern apps must handle network changes gracefully. 40% of connection failures happen during network transitions.

---

## Mandatory First Steps

**ALWAYS complete these steps** before writing any networking code:

```swift
// Step 1: Identify your use case
// Record: "UDP gaming" vs "TLS messaging" vs "Custom protocol over QUIC"
// Ask: What data am I sending? Real-time? Reliable delivery needed?

// Step 2: Check if URLSession is sufficient
// URLSession handles: HTTP, HTTPS, WebSocket, TCP/TLS streams (via StreamTask)
// Network.framework handles: UDP, custom protocols, low-level control, peer-to-peer

// If HTTP/HTTPS/WebSocket → STOP, use URLSession instead
// Example:
URLSession.shared.dataTask(with: url) { ... } // ✅ Correct for HTTP

// Step 3: Choose the connection API
// New code → NetworkConnection (structured concurrency, async/await)
//   TLV framing built-in, Coder protocol for Codable types
// Existing completion-handler code → NWConnection (still supported)
//   Manual framing or custom framers

// Step 4: Verify you're NOT using deprecated or legacy APIs
// (SCNetworkReachability is deprecated; NSNetService and the CFStream/NSStream
// socket creators are marked to-be-deprecated; CFSocket and getaddrinfo are unmarked)
// Search your codebase for these:
// - SCNetworkReachability → Use connection waiting state
// - CFSocket → Use NWConnection
// - NSStream, CFStream → Use NWConnection
// - NSNetService → Use NWBrowser or NetworkBrowser
// - getaddrinfo → Let Network.framework handle DNS

// To search:
// grep -rn "SCNetworkReachability\|CFSocket\|NSStream\|getaddrinfo" .
```

#### What this tells you
- If HTTP/HTTPS: Use URLSession, not Network.framework
- New code: Use NetworkConnection with async/await
- Existing NWConnection code: keep completion handlers or migrate incrementally
- If any of these are found: plan the migration (Guideline 2.5.1 asks apps to phase out deprecated APIs)

---

## Decision Tree

Use this to select the correct pattern in 2 minutes:

```
Need networking?
├─ HTTP, HTTPS, or WebSocket?
│  └─ YES → Use URLSession (NOT Network.framework)
│     ✅ URLSession.shared.dataTask(with: url)
│     ✅ URLSession.webSocketTask(with: url)
│     ✅ URLSession.streamTask(withHostName:port:) for TCP/TLS
│
├─ New code, can use structured concurrency?
│  └─ YES → NetworkConnection path (async/await)
│     ├─ TCP with TLS security?
│     │  └─ Pattern 1a: NetworkConnection + TLS
│     │     Time: 10-15 minutes
│     │
│     ├─ UDP for gaming/streaming?
│     │  └─ Pattern 1b: NetworkConnection + UDP
│     │     Time: 10-15 minutes
│     │
│     ├─ Need message boundaries (framing)?
│     │  └─ Pattern 1c: TLV Framing
│     │     Type-Length-Value for mixed message types
│     │     Time: 15-20 minutes
│     │
│     └─ Send/receive Codable objects directly?
│        └─ Pattern 1d: Coder Protocol
│           No manual JSON encoding needed
│           Time: 10-15 minutes
│
└─ Existing NWConnection code or need completion handlers?
   └─ YES → NWConnection path (callbacks)
      ├─ TCP with TLS security?
      │  └─ Pattern 2a: NWConnection + TLS
      │     stateUpdateHandler, completion-based send/receive
      │     Time: 15-20 minutes
      │
      ├─ UDP streaming with batching?
      │  └─ Pattern 2b: NWConnection + UDP Batch
      │     connection.batch to coalesce sends into fewer syscalls
      │     Time: 10-15 minutes
      │
      ├─ Listening for incoming connections?
      │  └─ Pattern 2c: NWListener
      │     Accept inbound connections, newConnectionHandler
      │     Time: 20-25 minutes
      │
      └─ Network discovery (Bonjour)?
         └─ Pattern 2d: NWBrowser
            Discover services on local network
            Time: 25-30 minutes
```

#### Quick selection guide
- Gaming (low latency, some loss OK) → UDP patterns (1b or 2b)
- Messaging (reliable, ordered) → TLS patterns (1a or 2a)
- Mixed message types → TLV or Coder (1c or 1d)
- Peer-to-peer → Discovery patterns (2d) + incoming (2c)
- Typed RPC + streaming against a service you control → gRPC Swift (see "gRPC with Swift" below)

---

## Common Patterns

### Pattern 1a: NetworkConnection with TLS

**Use when** Need reliable TCP with TLS security, want async/await

**Time cost** 10-15 minutes

#### ❌ BAD: Manual DNS, Blocking Socket
```swift
// WRONG — Don't do this
var hints = addrinfo(...)
getaddrinfo("www.example.com", "1029", &hints, &results)
let sock = socket(AF_INET, SOCK_STREAM, 0)
connect(sock, results.pointee.ai_addr, results.pointee.ai_addrlen) // Blocks!
```

#### ✅ GOOD: NetworkConnection with Declarative Stack

```swift
import Network

// Basic connection with TLS
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029)
) {
    TLS() // TCP and IP inferred automatically
}

// Send and receive with async/await
public func sendAndReceiveWithTLS() async throws {
    let outgoingData = Data("Hello, world!".utf8)
    try await connection.send(outgoingData)

    let incomingData = try await connection.receive(exactly: 98).content
    print("Received data: \(incomingData)")
}

// Optional: observe connection state for UI updates.
// NetworkConnection has NO `states` async sequence — use onStateUpdate
// (@discardableResult; the handler passes (connection, state)).
connection.onStateUpdate { connection, state in
    switch state {
    case .preparing:
        print("Establishing connection...")
    case .ready:
        print("Connected!")
    case .waiting(let error):
        print("Waiting for network: \(error)")
    case .failed(let error):
        print("Connection failed: \(error)")
    case .cancelled:
        print("Connection cancelled")
    @unknown default:
        break
    }
}
```

#### Custom parameters for low data mode

```swift
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029),
    using: .parameters {
        TLS {
            TCP {
                IP()
                    .fragmentationDisabled(true) // WWDC's .fragmentationEnabled(false) did not ship
            }
        }
    }
    .constrainedPathsProhibited(true) // Avoid interfaces in Low Data Mode
)
```

#### When to use
- Secure messaging, email protocols (IMAP, SMTP)
- Custom protocols requiring encryption
- APIs using non-HTTP protocols

#### Performance characteristics
- Smart connection establishment: Happy Eyeballs (IPv4/IPv6 racing), proxy evaluation, VPN detection
- TLS 1.3 by default (faster handshake)
- User-space networking (iOS and tvOS, per WWDC 2018): packets reach the app through a memory-mapped region, without the socket layer's copy and context switch

#### Debugging
- Read Network.framework's own logging in Console.app (unified log); there is no `-NWLoggingEnabled` launch argument
- Observe state transitions via `connection.onStateUpdate { conn, state in }` (NetworkConnection has no `states` async sequence)
- Test on real device with Airplane Mode toggle

---

### Pattern 1b: NetworkConnection UDP

**Use when** Need UDP datagrams for gaming or real-time streaming, want async/await

**Time cost** 10-15 minutes

#### ❌ BAD: Blocking UDP Socket
```swift
// WRONG — Don't do this
let sock = socket(AF_INET, SOCK_DGRAM, 0)
let sent = sendto(sock, buffer, length, 0, &addr, addrlen)
// Blocks, no batching, high CPU overhead
```

#### ✅ GOOD: NetworkConnection with UDP

```swift
import Network

// UDP connection for real-time data
let connection = NetworkConnection(
    to: .hostPort(host: "game-server.example.com", port: 9000)
) {
    UDP()
}

// Send game state update
public func sendGameUpdate() async throws {
    let gameState = Data("player_position:100,50".utf8)
    try await connection.send(gameState)
}

// Receive game updates
public func receiveGameUpdates() async throws {
    while true {
        let (data, _) = try await connection.receive()
        processGameState(data)
    }
}

// Several datagrams in sequence. NetworkConnection has no batch API —
// NWConnection.batch is the only way to coalesce sends into fewer syscalls.
public func sendMultipleUpdates(_ updates: [Data]) async throws {
    for update in updates {
        try await connection.send(update)
    }
}
```

#### When to use
- Real-time gaming (player position, game state)
- Live streaming (video/audio frames where some loss is acceptable)
- IoT telemetry (sensor data)

#### Performance characteristics
- User-space networking (iOS and tvOS, per WWDC 2018; its UDP demo: ~30% less receiver overhead than sockets)
- No batch API here; use NWConnection.batch when per-datagram syscall cost matters
- ECN is automatic only for TCP; for UDP set it per packet with `NWProtocolIP.Metadata`

#### Debugging
- Use Instruments Network template to profile datagram throughput
- Check for packet loss with receive timeouts
- Test on cellular network (higher latency/loss)

---

### Pattern 1c: TLV Framing

**Use when** Need message boundaries on stream protocols (TCP/TLS), have mixed message types, want type-safe message handling

**Time cost** 15-20 minutes

**Background** Stream protocols (TCP/TLS) don't preserve message boundaries. If you send 3 chunks, receiver might get them 1 byte at a time, or all at once. TLV (Type-Length-Value) solves this by encoding each message with its type and length.

#### ❌ BAD: Manual Length Prefix Parsing
```swift
// WRONG — Error-prone, boilerplate-heavy
let lengthData = try await connection.receive(exactly: 4).content
let length = lengthData.withUnsafeBytes { $0.load(as: UInt32.self) }
let messageData = try await connection.receive(exactly: Int(length)).content
// Now decode manually...
```

#### ✅ GOOD: TLV Framing with Type Safety

```swift
import Network

// Define your message types
enum GameMessage: Int {
    case selectedCharacter = 0
    case move = 1
}

struct GameCharacter: Codable {
    let character: String
}

struct GameMove: Codable {
    let row: Int
    let column: Int
}

// Connection with TLV framing
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029)
) {
    TLV {
        TLS()
    }
}

// Send typed messages
public func sendWithTLV() async throws {
    let characterData = try JSONEncoder().encode(GameCharacter(character: "🐨"))
    try await connection.send(characterData, type: GameMessage.selectedCharacter.rawValue)
}

// Receive typed messages
public func receiveWithTLV() async throws {
    let (incomingData, metadata) = try await connection.receive()

    switch GameMessage(rawValue: metadata.type) {
    case .selectedCharacter:
        let character = try JSONDecoder().decode(GameCharacter.self, from: incomingData)
        print("Character selected: \(character)")
    case .move:
        let move = try JSONDecoder().decode(GameMove.self, from: incomingData)
        print("Move: row=\(move.row), column=\(move.column)")
    case .none:
        print("Unknown message type: \(metadata.type)")
    }
}
```

#### When to use
- Mixed message types in same connection (chat + presence + typing indicators)
- Existing protocols using TLV (many custom protocols)
- Need message boundaries without heavy framing overhead

#### How it works
- Type: UInt32 message identifier (your enum raw value)
- Length: UInt32 message size (automatic)
- Value: Actual message bytes

#### Performance characteristics
- Minimal overhead: 8 bytes per message (type + length)
- No manual parsing: Framework handles framing
- Type-safe: Compiler catches message type errors

---

### Pattern 1d: Coder Protocol

**Use when** Sending/receiving Codable types, want to eliminate JSON boilerplate, need type-safe message handling

**Time cost** 10-15 minutes

**Background** Most apps manually encode Codable types to JSON, send bytes, receive bytes, decode JSON. Coder protocol eliminates this boilerplate by handling serialization automatically.

#### ❌ BAD: Manual JSON Encoding/Decoding
```swift
// WRONG — Boilerplate-heavy, error-prone
let encoder = JSONEncoder()
let data = try encoder.encode(message)
try await connection.send(data)

let receivedData = try await connection.receive().content
let decoder = JSONDecoder()
let message = try decoder.decode(GameMessage.self, from: receivedData)
```

#### ✅ GOOD: Coder Protocol for Direct Codable Send/Receive

```swift
import Network

// Define message types as Codable enum
enum GameMessage: Codable {
    case selectedCharacter(String)
    case move(row: Int, column: Int)
}

// Connection with Coder protocol
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029)
) {
    Coder(GameMessage.self, using: .json) {
        TLS()
    }
}

// Send Codable types directly
public func sendWithCoder() async throws {
    let selectedCharacter: GameMessage = .selectedCharacter("🐨")
    try await connection.send(selectedCharacter) // No encoding needed!
}

// Receive Codable types directly
public func receiveWithCoder() async throws {
    let gameMessage = try await connection.receive().content // Returns GameMessage!

    switch gameMessage {
    case .selectedCharacter(let character):
        print("Character selected: \(character)")
    case .move(let row, let column):
        print("Move: (\(row), \(column))")
    }
}
```

#### Supported formats
- `.json` — JSON encoding (most common, human-readable)
- `.propertyList` — Property list encoding (smaller, faster)

#### When to use
- App-to-app communication (you control both ends)
- Prototyping (fastest time to working code)
- Type-safe protocols (compiler catches message structure changes)

#### When NOT to use
- Interoperating with non-Swift servers
- Need custom wire format
- Performance-critical (prefer TLV with manual encoding for control)

#### Benefits
- No JSON boilerplate: ~50 lines → ~10 lines
- Type-safe: Compiler catches message structure changes
- Automatic framing: Handles message boundaries

---

## gRPC with Swift

For typed request/response APIs and streaming services, **gRPC Swift v2** — the Swift Server team's structured-concurrency rewrite shown at WWDC 2026 — is a first-class option alongside URLSession/REST and raw Network.framework. It generates a typed client (and server) from a `.proto` schema and runs over HTTP/2.

gRPC is an **SPM package, not an OS-gated framework** — it back-deploys per its own `Package.swift` platform requirements and does **not** require iOS/macOS 27 (so no `OS27` marker). It is a 27-cycle *ecosystem* addition, not an SDK API.

#### Choosing a layer

| Need | Use |
|------|-----|
| REST/JSON against an existing HTTP API | URLSession |
| Custom TCP/UDP/TLS/QUIC wire protocol, peer-to-peer, lowest latency | Network.framework / NetworkConnection |
| Typed RPC + bidirectional streaming against a service you control | **gRPC Swift** |
| An OpenAPI-described HTTP service | Swift OpenAPI Generator |

#### Setup

Add two package dependencies: **`grpc-swift-nio-transport`** (HTTP/2 networking on SwiftNIO) and **`grpc-swift-protobuf`** (the `GRPCProtobufGenerator` build plugin that compiles `.proto` files to Swift). At runtime you import **`GRPCCore`**, a transport such as **`GRPCNIOTransportHTTP2`**, and **`SwiftProtobuf`** for messages.

#### Client — the common iOS case

```swift
import GRPCCore
import GRPCNIOTransportHTTP2

try await withGRPCClient(
    transport: .http2NIOTS(
        target: .dns(host: "api.example.com"),
        transportSecurity: .tls
    )
) { client in
    let service = SwiftKartService.Client(wrapping: client)   // generated from .proto
    let response = try await service.listRaces(ListRacesRequest())
    // ...
}
```

`withGRPCClient` owns the connection for the closure's lifetime — don't let `client` escape it. Use `.plaintext` only for local development; ship `.tls`.

#### Streaming

gRPC supports four call shapes: unary, client-streaming, server-streaming, and bidirectional. A bidirectional handler reads an `RPCAsyncSequence<Request, any Error>` and writes to an `RPCWriter<Response>`; surface failures with `RPCError(code:message:)`.

```swift
try await service.followRace { requestStream in
    for await update in localUpdates { try await requestStream.write(update) }
} onResponse: { responseStream in
    for try await message in responseStream.messages { render(message) }
}
```

The server side (`GRPCServer(transport:services:)`, conforming a type to the generated `SwiftKartService.SimpleServiceProtocol`) is server-side-Swift territory — deploy it in a Linux container, not in the app. WWDC 2026-265 walks through the full server + Cloud Run path.

---

## NWConnection Patterns

For completion-handler code built on NWConnection, see `skills/networking-legacy.md`:
- Pattern 2a: NWConnection with TLS (completion handlers)
- Pattern 2b: NWConnection UDP Batch (fewer syscalls per datagram)
- Pattern 2c: NWListener (accepting connections, Bonjour)
- Pattern 2d: Network Discovery (NWBrowser for service discovery)

## Pressure Scenarios

### Scenario 1: Reachability Race Condition Under App Store Deadline

#### Context

You're 3 days from App Store submission. QA reports connection failures on cellular networks (15% failure rate). Your PM reviews the code and suggests: "Just add a reachability check before connecting. If there's no network, show an error immediately instead of timing out."

#### Pressure signals
- ⏰ **Deadline pressure** "App Store deadline is Friday. We need this fixed by EOD Wednesday."
- 👔 **Authority pressure** PM (non-technical) suggesting specific implementation
- 💸 **Sunk cost** Already spent 2 hours debugging connection logs, found nothing obvious
- 📊 **Customer impact** "15% of users affected, mostly on cellular"

#### Rationalization trap

*"SCNetworkReachability is Apple's API, it must be correct. I've seen it in Stack Overflow answers with 500+ upvotes. Adding a quick reachability check will fix the issue today, and I can refactor it properly after launch. The deadline is more important than perfect code right now."*

#### Why this fails

1. **Race condition** Network state changes between reachability check and connection start. You check "WiFi available" at 10:00:00.000, but WiFi disconnects at 10:00:00.050, then you call connection.start() at 10:00:00.100. Connection fails, but reachability said it was available.

2. **Misses smart connection establishment** Network.framework tries multiple strategies (IPv4, IPv6, proxies, WiFi Assist fallback to cellular). SCNetworkReachability gives you "yes/no" but doesn't tell you which strategy will work.

3. **Deprecated API** Apple told developers to stop using SCNetworkReachability at WWDC 2018 and deprecated it in iOS 17.4 / macOS 14.4. Guideline 2.5.1 asks apps to phase out deprecated APIs.

4. **Doesn't solve actual problem** 15% cellular failures likely caused by not handling waiting state, not by absence of reachability check.

#### MANDATORY response

```swift
// ❌ NEVER check reachability before connecting
/*
if SCNetworkReachabilityGetFlags(reachability, &flags) {
    if flags.contains(.reachable) {
        connection.start()
    } else {
        showError("No network") // RACE CONDITION
    }
}
*/

// ✅ ALWAYS let Network.framework handle waiting state
let connection = NWConnection(
    host: NWEndpoint.Host("api.example.com"),
    port: NWEndpoint.Port(integerLiteral: 443),
    using: .tls
)

connection.stateUpdateHandler = { [weak self] state in
    switch state {
    case .preparing:
        // Show: "Connecting..."
        self?.showStatus("Connecting...")

    case .ready:
        // Connection established
        self?.hideStatus()
        self?.sendRequest()

    case .waiting(let error):
        // CRITICAL: Don't fail here, show "Waiting for network"
        // Network.framework will automatically retry when network returns
        print("Waiting for network: \(error)")
        self?.showStatus("Waiting for network...")
        // User walks out of elevator → WiFi returns → automatic retry

    case .failed(let error):
        // Only fail after framework exhausts all options
        // (tried IPv4, IPv6, proxies, WiFi Assist, waited for network)
        print("Connection failed: \(error)")
        self?.showError("Connection failed. Please check your network.")

    case .cancelled:
        self?.hideStatus()

    @unknown default:
        break
    }
}

connection.start(queue: .main)
```

#### Professional push-back template

*"I understand the deadline pressure. However, adding SCNetworkReachability will create a race condition that will make the 15% failure rate worse, not better. Apple has steered developers off this API since WWDC 2018 and deprecated it in iOS 17.4.*

*The correct fix is to handle the waiting state properly, which Network.framework provides. This will actually solve the cellular failures because the framework will automatically retry when network becomes available (e.g., user walks out of elevator, WiFi returns).*

*Implementation time: 15 minutes to add waiting state handler vs 2-4 hours debugging reachability race conditions. The waiting state approach is both faster AND more reliable."*

#### Time saved
- **Reachability approach** 30 min to implement + 2-4 hours debugging race conditions + potential App Store rejection = 3-5 hours total
- **Waiting state approach** 15 minutes to implement + 0 hours debugging = 15 minutes total
- **Savings** 2.5-4.5 hours + avoiding App Store review issues

#### Actual root cause of 15% cellular failures

Likely missing waiting state handler. When user is in area with weak cellular, connection moves to waiting state. Without handler, app shows "Connection failed" instead of "Waiting for network," so user force-quits and reports "doesn't work on cellular."

---

### Scenario 2: Blocking Socket Call Causing Main Thread Hang

#### Context

Your app has 1-star reviews: "App freezes for 5-10 seconds randomly." After investigation, you find a "quick" socket connect() call on the main thread. Your tech lead says: "This is a legacy code path from 2015. It only connects to localhost (127.0.0.1), so it should be instant. The real fix is a 3-week refactor to move all networking to a background queue, but we don't have time. Just leave it for now."

#### Pressure signals
- ⏰ **Time pressure** "3-week refactor, we're in feature freeze for 2.0 launch"
- 💸 **Sunk cost** "This code has worked for 8 years, why change it now?"
- 🎯 **Scope pressure** "It's just localhost, not a real network call"
- 📊 **Low frequency** "Only 2% of users see this freeze"

#### Rationalization trap

*"Connecting to localhost is basically instant. The freeze must be caused by something else. Besides, refactoring this legacy code is risky—what if I break something? Better to leave working code alone and focus on the new features for 2.0."*

#### Why this fails

1. **Even localhost can block** If the app has many threads, the kernel may schedule other work before returning from connect(). Even 50-100ms is visible to users as a stutter.

2. **Watchdog termination** The system watchdog terminates apps that block the main thread for a significant time (crash code 0x8badf00d). This explains "random" crashes.

3. **Localhost isn't always available** If VPN is active, localhost routing can be delayed. If device is under memory pressure, kernel scheduling is slower.

#### MANDATORY response

```swift
// ❌ NEVER call blocking socket APIs on main thread
/*
let sock = socket(AF_INET, SOCK_STREAM, 0)
connect(sock, &addr, addrlen) // BLOCKS MAIN THREAD → watchdog risk
*/

// ✅ ALWAYS use async connection, even for localhost
func connectToLocalhost() {
    let connection = NWConnection(
        host: "127.0.0.1",
        port: 8080,
        using: .tcp
    )

    connection.stateUpdateHandler = { [weak self] state in
        switch state {
        case .ready:
            print("Connected to localhost")
            self?.sendRequest(on: connection)
        case .failed(let error):
            print("Localhost connection failed: \(error)")
        default:
            break
        }
    }

    // Non-blocking, returns immediately
    connection.start(queue: .main)
}
```

#### Alternative: If you must keep legacy socket code (not recommended)

```swift
// Move blocking call to background queue (minimum viable fix)
DispatchQueue.global(qos: .userInitiated).async {
    let sock = socket(AF_INET, SOCK_STREAM, 0)
    connect(sock, &addr, addrlen) // Still blocks, but not main thread

    DispatchQueue.main.async {
        // Update UI after connection
    }
}
```

#### Professional push-back template

*"I understand this code has been stable for 8 years. However, a blocking call on the main thread is exactly what the watchdog terminates apps for (crash code 0x8badf00d), and Apple lists synchronous networking as the first cause. That's the "random" freeze in our reviews.*

*The fix doesn't require a 3-week refactor. I can wrap the existing socket code in a background queue dispatch in 30 minutes. Or, I can replace it with NWConnection (non-blocking) in 45 minutes, which also eliminates the socket management code entirely.*

*Neither approach requires touching other parts of the codebase. We can ship 2.0 on schedule AND fix the watchdog crashes."*

#### Time saved
- **Leave it alone** 0 hours upfront + 4-8 hours chasing watchdog crash reports + user churn from 1-star reviews
- **Background queue fix** 30 minutes = main thread safe
- **NWConnection fix** 45 minutes = main thread safe + eliminates socket management
- **Savings** 3-7 hours + avoiding watchdog terminations (0x8badf00d)

---

### Scenario 3: Design Review Pressure — "Use WebSockets for Everything"

#### Context

Your team is building a multiplayer game with real-time player positions (20 updates/second). In architecture review, the senior architect says: "All our other apps use WebSockets for networking. We should use WebSockets here too for consistency. It's production-proven, and the backend team already knows how to deploy WebSocket servers."

#### Pressure signals
- 👔 **Authority pressure** Senior architect with 15 years experience
- 🏢 **Org consistency** "All other apps use WebSockets"
- 💼 **Backend expertise** "Backend team doesn't know UDP"
- 📊 **Proven technology** "WebSockets are battle-tested"

#### Rationalization trap

*"The architect has way more experience than me. If WebSockets work for the other apps, they'll work here too. UDP sounds complicated and risky. Better to stick with proven technology than introduce something new that might break in production."*

#### Why this fails for real-time gaming

1. **Head-of-line blocking** WebSockets use TCP. If one packet is lost, TCP blocks ALL subsequent packets until retransmission succeeds. In a game, this means old player position (frame 100) blocks new position (frame 120), causing stutter.

2. **Unnecessary reliability** Game position updates don't need guaranteed delivery. If frame 100 is lost, frame 101 (50ms later) makes it obsolete. TCP retransmits frame 100, wasting bandwidth.

3. **Connection establishment** WebSockets need the TCP 3-way handshake (SYN, SYN-ACK, ACK), a TLS handshake for `wss://`, and an HTTP upgrade request before data transfer — once per connection, not per update. UDP starts sending immediately.

#### MANDATORY response

```swift
// ❌ WRONG for real-time gaming
/*
let webSocket = URLSession.shared.webSocketTask(with: url)
webSocket.resume()
webSocket.send(.data(positionUpdate)) { error in
    // TCP guarantees delivery but blocks on loss
    // Old position blocks new position → stutter
}
*/

// ✅ CORRECT for real-time gaming
let connection = NWConnection(
    host: NWEndpoint.Host("game-server.example.com"),
    port: NWEndpoint.Port(integerLiteral: 9000),
    using: .udp
)

connection.stateUpdateHandler = { state in
    if case .ready = state {
        print("Ready to send game updates")
    }
}

connection.start(queue: .main)

// Send player position updates (20/second)
func sendPosition(_ position: PlayerPosition) {
    let data = encodePosition(position)
    connection.send(content: data, completion: .contentProcessed { error in
        // Fire and forget, no blocking
        // If this frame is lost, next frame (50ms later) makes it obsolete
    })
}
```

#### Technical comparison table

| Aspect | WebSocket (TCP) | UDP |
|--------|----------------|-----|
| Latency (typical) | 50-150ms | 10-30ms |
| Head-of-line blocking | Yes (old data blocks new) | No |
| Connection setup | TCP + TLS + HTTP upgrade handshakes, once per connection | 0 round trips |
| Packet loss handling | Blocks until retransmit | Continues with next packet |
| Bandwidth (20 updates/sec) | ~40 KB/s | ~20 KB/s |
| Best for | Chat, API calls | Gaming, streaming |

#### Professional push-back template

*"I appreciate the concern about consistency and proven technology. WebSockets are excellent for our other apps because they're doing chat, notifications, and API calls—use cases where guaranteed delivery matters.*

*However, real-time gaming has different requirements. Let me explain with a concrete example:*

*Player moves from position A to B to C (3 updates in 150ms). With WebSockets:*
*- Frame A sent*
*- Frame A packet lost*
*- Frame B sent, but TCP blocks it (waiting for Frame A retransmit)*
*- Frame C sent, also blocked*
*- Frame A retransmits, arrives 200ms later*
*- Frames B and C finally delivered*
*- Result: 200ms of frozen player position, then sudden jump to C*

*With UDP:*
*- Frame A sent and lost*
*- Frame B sent and delivered (50ms later)*
*- Frame C sent and delivered (50ms later)*
*- Result: Smooth position updates, no freeze*

*The backend team doesn't need to learn UDP from scratch — server-side Swift can serve UDP with SwiftNIO, the stack under Vapor and Hummingbird (Network.framework itself runs only on Apple platforms). Implementation time is the same.*

*I'm happy to do a proof-of-concept this week showing latency comparison. We can measure both approaches with real data."*

#### When WebSockets ARE correct
- Chat applications (message delivery must be reliable)
- Turn-based games (moves must arrive in order)
- API calls over persistent connection
- Live notifications/updates

#### Time saved
- **WebSocket approach** 2 days implementation + 1-2 weeks debugging stutter/lag issues + potential rewrite = 3-4 weeks
- **UDP approach** 2 days implementation + smooth gameplay = 2 days
- **Savings** 2-3 weeks + better user experience

---

## Migration Guides

For detailed migration guides from legacy networking APIs, see `skills/networking-migration.md`:
- Migration 1: BSD Sockets → NWConnection
- Migration 2: NWConnection → NetworkConnection
- Migration 3: URLSession StreamTask → NetworkConnection

## Checklist

Before shipping networking code, verify:

### Deprecated and Legacy API Check
- [ ] Not using SCNetworkReachability anywhere in codebase
- [ ] Not using CFSocket or BSD sockets directly
- [ ] Not using NSStream or CFStream
- [ ] Not using NSNetService (use NWBrowser instead)
- [ ] Not calling getaddrinfo for manual DNS resolution

### Connection Configuration
- [ ] Using hostname, NOT hardcoded IP address
- [ ] TLS enabled for sensitive data (passwords, tokens, user content)
- [ ] Handling waiting state with user feedback ("Waiting for network...")
- [ ] Not checking reachability before calling connection.start()

### Memory Management
- [ ] Using [weak self] in all NWConnection completion handlers
- [ ] Or using NetworkConnection with async/await (no [weak self] needed)
- [ ] Calling connection.cancel() when done to free resources

### Network Transitions
- [ ] Supporting network changes (WiFi → cellular, or vice versa)
- [ ] Using viabilityUpdateHandler or betterPathUpdateHandler (NWConnection)
- [ ] Or observing state via `connection.onStateUpdate { }` (NetworkConnection)
- [ ] NOT tearing down connection immediately on viability change

### Testing on Real Devices
- [ ] Tested on real device (not just simulator)
- [ ] Tested WiFi → cellular transition (walk out of building)
- [ ] Tested Airplane Mode toggle (enable → disable)
- [ ] Tested on IPv6-only network (some cellular carriers)
- [ ] Tested with corporate VPN active
- [ ] Tested with low signal (basement, elevator)

### Performance
- [ ] Using connection.batch for multiple UDP datagrams (NWConnection; fewer syscalls)
- [ ] Using contentProcessed completion for send pacing (not sleep())
- [ ] Profiled with Instruments Network template
- [ ] Connection establishment < 500ms (check with logging)

### Error Handling
- [ ] Handling .failed state with specific error
- [ ] Timeout handling (don't wait forever in .preparing)
- [ ] TLS handshake errors logged for debugging
- [ ] User-facing errors are actionable ("Check network" not "POSIX error 61")

### NetworkConnection Features (if using it)
- [ ] Using TLV framing if need message boundaries
- [ ] Using Coder protocol if sending Codable types
- [ ] Using NetworkListener instead of NWListener
- [ ] Using NetworkBrowser with Wi-Fi Aware for peer-to-peer

---

## Real-World Impact

### User-Space Networking

**WWDC 2018 Demo** Live UDP video streaming: the Network.framework receiver showed ~30% less overhead than the sockets receiver. Apple called it one example, not what every app will see.

**Why** Traditional sockets copy data kernel → userspace with a context switch per read. User-space networking (iOS and tvOS, per WWDC 2018) moves TCP/UDP into the app and delivers packets through a memory-mapped region, with no copy and no extra context switch.

#### Impact for your app
- Lower battery drain (less CPU per packet)
- Smoother gameplay (more CPU for rendering)
- Cooler device (less thermal throttling)

### Smart Connection Establishment: 50% Faster

#### Traditional approach
1. Call getaddrinfo (100-300ms DNS lookup)
2. Try first IPv6 address, wait 5 seconds for timeout
3. Try IPv4 address, finally connects

#### Network.framework (Happy Eyeballs)
1. Start DNS lookup in background
2. As soon as first address arrives, try connecting
3. Start second connection attempt 50ms later
4. Use whichever connects first

**Result** 50% faster connection establishment in dual-stack environments (measured by Apple)

### Proper State Handling: 10x Crash Reduction

**Customer report** App crash rate dropped from 5% → 0.5% after implementing waiting state handler.

**Before** App showed "Connection failed" when no network, users force-quit app → crash report.

**After** App showed "Waiting for network" and automatically retried when WiFi returned → users saw seamless reconnection.

---

## Resources

**WWDC**: 2018-715, 2025-250, 2026-265

**Skills**: See `skills/networking-diag.md`, `skills/network-framework-ref.md`
