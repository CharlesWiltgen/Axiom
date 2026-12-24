
# Network.framework API Reference

## Overview

Network.framework is Apple's modern networking API that replaces Berkeley sockets, providing smart connection establishment, user-space networking, built-in TLS support, and seamless mobility. It has two connection APIs: NWConnection (completion handlers, not deprecated) and NetworkConnection (async/await structured concurrency, TLV framing, Coder protocol, Wi-Fi Aware discovery). NWConnection superseded CFSocket, NSStream and SCNetworkReachability.

#### Key capabilities
- **Smart connection establishment** Happy Eyeballs (IPv4/IPv6 racing), proxy evaluation (PAC), VPN detection, WiFi Assist fallback
- **User-space networking** iOS and tvOS (per WWDC 2018): memory-mapped regions, reduced context switches (WWDC 2018 UDP demo: ~30% less receiver overhead than sockets)
- **Built-in security** TLS 1.3 by default, DTLS for UDP, certificate pinning support
- **Mobility** Automatic network transition handling (WiFi ↔ cellular), viability notifications, Multipath TCP
- **Performance** ECN (Explicit Congestion Notification), service class marking, TCP Fast Open, UDP batching

#### When to use vs URLSession
- **URLSession** HTTP, HTTPS, WebSocket, simple TCP/TLS streams → Use URLSession (optimized for these)
- **Network.framework** UDP, custom protocols, low-level control, peer-to-peer, gaming, streaming → Use Network.framework

#### Related Skills
- See `skills/networking-discipline.md` for anti-patterns, common patterns, pressure scenarios
- See `skills/networking-diag.md` for systematic troubleshooting of connection failures

---

## When to Use This Skill

Use this skill when:
- **Planning migration** from BSD sockets, CFSocket, NSStream, or SCNetworkReachability
- **Understanding API differences** between NWConnection (still available, not deprecated) and NetworkConnection
- **Implementing all 13 WWDC 2025 code samples** (TLS connection, TLV framing, Coder protocol, NetworkListener, Wi-Fi Aware)
- **Choosing protocols** (TCP, UDP, TLS, QUIC) for your use case
- **Peer-to-peer discovery** setup with NetworkBrowser and Wi-Fi Aware
- **Optimizing performance** with user-space networking, batching, pacing
- **Migrating** from completion handlers to async/await (NWConnection → NetworkConnection)

---

## API Comparison

### NWConnection vs NetworkConnection

NWConnection is open-ended and not deprecated; it remains fully supported alongside NetworkConnection.

| Feature | NWConnection | NetworkConnection |
|---------|-------------------------|----------------------------|
| **Async model** | Completion handlers | async/await structured concurrency |
| **State updates** | `stateUpdateHandler` callback | `onStateUpdate { conn, state in }` closure (returns Self) |
| **Send** | `send(content:completion:)` callback | `try await send(content)` suspending |
| **Receive** | `receive(minimumIncompleteLength:maximumLength:completion:)` | `try await receive(exactly:)` suspending |
| **Framing** | Manual or custom NWFramer | TLV built-in (`TLV { TLS() }`) |
| **Codable** | Manual JSON encode/decode | Coder protocol (`Coder(MyType.self, using: .json)`) |
| **Memory** | Requires `[weak self]` in all closures | No `[weak self]` needed (Task cancellation automatic) |
| **Error handling** | Check error in completion | `throws` with natural propagation |
| **State machine** | Callbacks on state changes | `connection.onStateUpdate { conn, state in }` |
| **Discovery** | NWBrowser (Bonjour, application services) | NetworkBrowser (Bonjour + Wi-Fi Aware) |

#### Recommendation
- New code: Use NetworkConnection (cleaner, safer)
- Existing NWConnection code: still available, not deprecated
- Migration: Both APIs coexist, migrate incrementally

---

## NetworkConnection Complete Reference

### 4.1 Creating Connections

NetworkConnection uses declarative protocol stack composition.

#### Example 1: Basic TLS Connection (WWDC 4:04)

```swift
import Network

// Basic connection with TLS (TCP and IP inferred)
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029)
) {
    TLS()
}

// Send and receive with async/await
public func sendAndReceiveWithTLS() async throws {
    let outgoingData = Data("Hello, world!".utf8)
    try await connection.send(outgoingData)

    let incomingData = try await connection.receive(exactly: 98).content
    print("Received data: \(incomingData)")
}
```

#### Key points
- `TLS()` infers `TCP()` and `IP()` automatically
- No explicit connection.start() needed (happens on first send/receive)
- Async/await eliminates callback nesting

#### Example 2: Custom IP Options (WWDC 4:41)

```swift
// Customize IP fragmentation
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029)
) {
    TLS {
        TCP {
            IP()
                .fragmentationDisabled(true) // Disable IP fragmentation (don't-fragment)
        }
    }
}
```

#### When to customize IP
- `.fragmentationDisabled(true)` — For protocols that handle fragmentation themselves (QUIC)
- `.version(.v6)` — Force IPv6 only (testing); `Version` cases are `.any`, `.v4`, `.v6`

#### Example 3: Custom Parameters (WWDC 5:07)

```swift
// Constrained paths (low data mode) + custom IP
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029),
    using: .parameters {
        TLS {
            TCP {
                IP()
                    .fragmentationDisabled(true)
            }
        }
    }
    .constrainedPathsProhibited(true) // Avoid interfaces in Low Data Mode
)
```

#### Common parameters
- `.constrainedPathsProhibited(true)` — Respect low data mode
- `.expensivePathsProhibited(true)` — Don't use cellular/hotspot
- `.multipathServiceType(.handover)` — Enable Multipath TCP

#### Endpoint Types

```swift
// Host + Port
.hostPort(host: "example.com", port: 443)

// Service (Bonjour)
.service(name: "MyPrinter", type: "_ipp._tcp", domain: "local.", interface: nil)

// Unix domain socket
.unix(path: "/tmp/my.sock")
```

#### Protocol Stack Composition

```swift
// TLS over TCP
TLS()

// QUIC (TLS + UDP, multiplexed streams; ALPN is required)
QUIC(alpn: ["myproto"])

// UDP (datagrams)
UDP()

// TCP (stream, no encryption)
TCP()

// WebSocket over TLS
WebSocket {
    TLS()
}

// Custom framing
TLV {
    TLS()
}
```

---

### 4.2 State Machine

NetworkConnection transitions through these states:

```
setup
  ↓
preparing (DNS, TCP handshake, TLS handshake)
  ↓
┌─ waiting (no network, retrying)
│    ↓
└→ ready (can send/receive)
     ↓
  failed (error) or cancelled
```

#### Monitoring States

```swift
// NetworkConnection has NO `states` async sequence. Observe state with the
// onStateUpdate closure modifier (returns Self, @discardableResult). The
// handler passes (connection, state).
connection.onStateUpdate { connection, state in
    switch state {
    case .preparing:
        print("Connecting...")
    case .waiting(let error):
        print("Waiting for network: \(error)")
    case .ready:
        print("Connected!")
    case .failed(let error):
        print("Failed: \(error)")
    case .cancelled:
        print("Cancelled")
    @unknown default:
        break
    }
}
```

Most code never observes state directly — `send`/`receive` suspend until ready and `throw` on failure. Use `onStateUpdate` only when you need explicit transitions, or read the synchronous `connection.state` property.

#### Key states
- **.preparing** DNS lookup, TCP SYN, TLS handshake
- **.waiting** No network available, framework retries automatically
- **.ready** Connection established, can send/receive
- **.failed** Unrecoverable error (server refused, TLS failed, timeout)
- **.cancelled** Task cancelled or connection.cancel() called

#### Path, viability & better-path monitoring

Beyond `onStateUpdate`, `NetworkConnection` offers path-level monitors (all `@discardableResult`, returning `Self`):

```swift
connection
    .onPathUpdate { connection, newPath in /* route changed */ }
    .onViabilityUpdate { connection, viable in /* network up/down */ }
    .onBetterPathUpdate { connection, better in if better { /* migrate */ } }
```

At iOS 26 these modifiers existed only on one-to-one connections. `OS27` extends them to **multiplexed** connections (`ApplicationProtocol: MultiplexProtocol`, e.g. QUIC) and to individual **QUIC streams** (`NetworkChannel where ApplicationProtocol == QUICStream`), so each stream can react to path changes independently.

A related `OS27` framer addition: `NWProtocolFramer.Instance.prependApplicationProtocolIgnoringReady(options:)` prepends a protocol without waiting for the ready handshake.

---

### 4.3 Send/Receive Patterns

#### Send: Basic

```swift
let data = Data("Hello".utf8)
try await connection.send(data)
```

#### Receive: Exact Byte Count (WWDC 7:30)

```swift
// Receive exactly 98 bytes
let incomingData = try await connection.receive(exactly: 98).content
print("Received \(incomingData.count) bytes")
```

#### Receive: Variable Length (WWDC 8:29)

```swift
// Read a UInt32 length prefix, then read that many bytes.
// receive(as:) reads any NetworkFixedWidthInteger (UInt8…UInt64, Int8…Int64) from a stream protocol.
let remaining32 = try await connection.receive(as: UInt32.self).content
guard var remaining = Int(exactly: remaining32) else { throw MyError.invalidLength }

while remaining > 0 {
    let chunk = try await connection.receive(atLeast: 1, atMost: remaining).content
    remaining -= chunk.count
    // Process chunk...
}
```

#### receive() variants
- `receive(exactly: n)` — Wait for exactly n bytes
- `receive(atLeast: min, atMost: max)` — Get between min and max bytes
- `receive(as: UInt32.self)` — Read one fixed-width integer (stream protocols)
- `receive()` — Read the next available message (for message-framed protocols)

---

### 4.4 TLV Framing

**TLV (Type-Length-Value)** solves message boundary problem on stream protocols (TCP/TLS).

#### Format
- Type: UInt32 (message identifier)
- Length: UInt32 (message size, automatic)
- Value: Message bytes

Both header fields are big-endian, so "hello" with type 7 goes out as `00 00 00 07 00 00 00 05 68 65 6c 6c 6f`. Those defaults were captured on macOS 27.3; Apple documents neither the widths nor the byte order, so before you write a parser for a server that isn't built on Network.framework, capture one message and check. For a protocol with smaller fields, set the widths: `TLV(type: UInt16.self, length: UInt8.self) { TCP() }`.

#### Example: GameMessage with TLV (WWDC 11:06, 11:24, 11:53)

```swift
import Network

// Define message types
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

// Send typed message
public func sendWithTLV() async throws {
    let characterData = try JSONEncoder().encode(GameCharacter(character: "🐨"))
    try await connection.send(characterData, type: GameMessage.selectedCharacter.rawValue)
}

// Receive typed message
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

#### Benefits
- Message boundaries preserved (send 3 messages → receive exactly 3)
- Type-safe message handling (enum-based routing)
- Minimal overhead (8 bytes per message: type + length)

#### When to use
- Mixed message types (chat + presence + typing)
- Existing protocols using TLV
- Need message boundaries without heavy framing

---

### 4.5 Coder Protocol

**Coder** eliminates manual JSON encoding/decoding boilerplate.

#### Example: GameMessage with Coder (WWDC 12:50, 13:13, 13:53)

```swift
import Network

// Define message types as Codable enum
enum GameMessage: Codable {
    case selectedCharacter(String)
    case move(row: Int, column: Int)
}

// Connection with Coder
let connection = NetworkConnection(
    to: .hostPort(host: "www.example.com", port: 1029)
) {
    Coder(GameMessage.self, using: .json) {
        TLS()
    }
}

// Send Codable directly (no encoding needed!)
public func sendWithCoder() async throws {
    let selectedCharacter: GameMessage = .selectedCharacter("🐨")
    try await connection.send(selectedCharacter)
}

// Receive Codable directly (no decoding needed!)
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
- `.json` — JSON encoding (human-readable, widely compatible)
- `.propertyList` — Property list (faster, smaller)

#### Benefits
- No JSON boilerplate (~50 lines → ~10 lines)
- Type-safe (compiler catches message structure changes)
- Automatic framing (handles message boundaries)

#### When to use
- App-to-app communication (you control both ends)
- Prototyping (fastest time to working code)
- Type-safe protocols

#### When NOT to use
- Interoperating with non-Swift servers
- Need custom wire format
- Performance-critical (prefer manual encoding for control)

---

### 4.6 NetworkListener

Listen for incoming connections with automatic subtask management.

#### Example: Listening for Connections (WWDC 15:16)

```swift
import Network

// Listener with Coder protocol
public func listenForIncomingConnections() async throws {
    try await NetworkListener {
        Coder(GameMessage.self, using: .json) {
            TLS()
        }
    }.run { connection in
        // Each connection gets its own subtask
        for try await (gameMessage, _) in connection.messages {
            switch gameMessage {
            case .selectedCharacter(let character):
                print("Player chose: \(character)")
            case .move(let row, let column):
                print("Player moved: (\(row), \(column))")
            }
        }
    }
}
```

#### Key features
- Automatic subtask per connection (no manual Task management)
- Structured concurrency (all subtasks cancelled when listener exits)
- `connection.messages` async sequence for receiving

#### Listener configuration

```swift
// Specify port (the initializers throw)
let fixedPort = try NetworkListener(using: .parameters { TLS() }.localPort(1029))

// Let system choose port
let anyPort = try NetworkListener { TLS() }

// Bonjour advertising
let advertised = try NetworkListener(for: .bonjour(name: "MyApp", type: "_myapp._tcp")) { TLS() }
```

---

### 4.7 NetworkBrowser & Wi-Fi Aware

`NetworkBrowser(for:)` takes a `BrowserProvider` — `.bonjour(...)` for local-network discovery, or `.wifiAware(...)` (from the WiFiAware framework) for peer-to-peer discovery of nearby paired devices. There is no `NWBrowser.Descriptor` here; the `NWBrowser(for: .bonjour(...))` descriptor API belongs to the older, still-available `NWBrowser` (see §5.6).

#### Prerequisites for Wi-Fi Aware

- **Declare services in `Info.plist`** under `WiFiAwareServices`, each with a `Publishable`/`Subscribable` role. Read them by name: the `allServices[name]` subscript returns an optional (`nil` if the service isn't declared) — `WASubscribableService.allServices[name]` / `WAPublishableService.allServices[name]`. Service names must follow the RFC 6335 §5.1 / RFC 6763 naming rules and be **≤15 characters** — Apple states flatly that an invalid service name in `Info.plist` **crashes the app**.
- **Devices must be paired first** via AccessorySetupKit (accessories) or DeviceDiscoveryUI (device to device). Enumerate paired devices with the `WAPairedDevice.allDevices` async sequence.
- **Entitlement**: `com.apple.developer.wifi-aware`, an array of `Publish` / `Subscribe`. It is **self-serve** — no Apple approval gate, App Store distribution allowed. iOS/iPadOS only: `WiFiAware.framework` is physically present in the macOS SDKs, but its interface marks all types `@available(macOS, unavailable)` — framework presence in an SDK is not platform support; the interface wins.

A convenience extension gives the leading-dot syntax used below:

```swift
// Force-unwrap is safe only because "_ttt._udp" is declared in Info.plist.
extension WASubscribableService {
    static var ticTacToe: WASubscribableService { allServices["_ttt._udp"]! }
}
extension WAPublishableService {
    static var ticTacToe: WAPublishableService { allServices["_ttt._udp"]! }
}
```

#### Subscriber — browse for a service, then connect (WWDC 17:39)

```swift
import Network
import WiFiAware

func joinGame() async throws {
    // Browse paired devices offering the service; finish on the first match.
    let endpoint = try await NetworkBrowser(
        for: .wifiAware(.connecting(to: .allPairedDevices, from: .ticTacToe))
    ).run { endpoints in
        .finish(endpoints.first!) // assumes at least one match was found
    }

    // Connect to the discovered WAEndpoint over Network.framework.
    let connection = NetworkConnection(to: endpoint) {
        Coder(GameMessage.self, using: .json) { TLS() }
    }
    _ = connection // ... then connection.run { ... }
}
```

#### Publisher — advertise a service and accept connections

`NetworkListener(for:)` accepts the `.wifiAware(...)` `ListenerProvider`. **Argument roles are reversed from the subscriber** — the publisher passes `connecting(to: myService, from: pairedDevices)`, the subscriber passes `connecting(to: pairedDevices, from: myService)`.

```swift
func hostGame() async throws {
    let listener = try NetworkListener(
        for: .wifiAware(.connecting(to: .ticTacToe, from: .allPairedDevices))
    ) { Coder(GameMessage.self, using: .json) { TLS() } }

    try await listener.run { connection in
        // Optional: derive a shared secret (connection.wifiAware requires 26.4).
        if #available(iOS 26.4, *) {
            let secret = await connection.wifiAware?.deriveSharedSecret(
                for: .tlsPSK, method: .kdfHash256)
            _ = secret
        }
    }
}
```

#### Device filters

Both `WASubscriberBrowser.Devices` and `WAPublisherListener.Devices` expose the same options. There is **no** `.pairedDevice(identifier:)` — scope to one device with `.selected([device])` or `.matching(_:)`.

| Filter | Meaning |
|--------|---------|
| `.allPairedDevices` | Every paired device offering the service |
| `.userSpecifiedDevices` | Devices the user picks in the system sheet |
| `.selected([device])` | A specific `Sequence<WAPairedDevice>` you choose |
| `.matching(#Predicate { … })` | Paired devices matching a `Foundation.Predicate` |

#### Performance forecast — decide before connecting `iOS27`

Before opening a datapath, ask whether the link will be fast enough and whether it would degrade the device's normal Wi-Fi. `WAEndpoint.performanceForecast` answers both — pre-connection, there was no other way to ask.

```swift
if #available(iOS 27, *) {
    let forecasts = endpoint.performanceForecast   // [WAPerformanceMode: WAPerformanceForecast]
    guard let forecast = forecasts[.bulk] else {   // EMPTY dict (not nil) when unestimable
        return  // system couldn't estimate — don't rely on the link
    }
    if let infraRemaining = forecast.localInfrastructureThroughputCapacityRatio {
        // Fraction (0.0–1.0) of normal Wi-Fi throughput still available while the
        // Aware link is up (1.0 = no impact) — the signal for whether to connect at all.
        _ = infraRemaining
    }
}
```

- **Empty dictionary, not `nil`, on failure.** `performanceForecast` returns `[:]` when the system can't estimate; a `nil`-check idiom silently misses it — check for the missing entry.
- **`WAPerformanceMode` must match on both sides.** `.bulk` (default) or `.realtime` — browser and listener must agree, "or the performance behavior is undefined."
- **Forecast is worst-case and pre-connection.** It makes pessimistic assumptions about the remote device; `WAPerformanceReport` remains the accurate **post-connection** measurement. `unavailabilityLatencyCeiling` covers only NAN-availability-window latency, not RF/channel conditions.
- `WAPerformanceForecast` is `Sendable` but **not** `Codable` (unlike 26's `WAPerformanceReport`).

#### Wi-Fi Aware features
- Peer-to-peer without infrastructure (no Wi-Fi router needed)
- Discovery limited to already-paired devices
- Low latency, high throughput
- Pre-connection performance forecast (iOS 27+)
- Connection-level `wifiAware` secret derivation from 26.4

---

## NWConnection Complete Reference

### 5.1 Creating Connections

NWConnection uses completion handlers (pre-async/await).

#### Basic TLS Connection (WWDC 2018 lines 133-166)

```swift
import Network

// Create connection
let connection = NWConnection(
    host: NWEndpoint.Host("mail.example.com"),
    port: NWEndpoint.Port(integerLiteral: 993),
    using: .tls // TCP inferred
)

// Handle connection state changes
connection.stateUpdateHandler = { [weak self] state in
    switch state {
    case .ready:
        print("Connection established")
        self?.sendData()

    case .waiting(let error):
        print("Waiting for network: \(error)")
        // Show "Waiting..." UI, don't fail immediately

    case .failed(let error):
        print("Connection failed: \(error)")

    case .cancelled:
        print("Connection cancelled")

    default:
        break
    }
}

// Start connection
connection.start(queue: .main)
```

**Critical** Always use `[weak self]` in stateUpdateHandler to prevent retain cycles. NWConnection handlers are `@Sendable` and nonisolated: in Swift 6 mode these snippets compile only when `self` is `Sendable` — for a `@MainActor` owner, see the Swift 6 pattern in `skills/networking-legacy.md`.

#### Custom Parameters

```swift
// Create custom parameters
let parameters = NWParameters.tls

// Prohibit expensive networks
parameters.prohibitExpensivePaths = true // Don't use cellular/hotspot

// Prohibit constrained networks
parameters.prohibitConstrainedPaths = true // Respect low data mode

// Require Wi-Fi
parameters.requiredInterfaceType = .wifi

// Require IPv6 (IP options live on the protocol stack)
if let ipOptions = parameters.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options {
    ipOptions.version = .v6
}

let connection = NWConnection(host: "example.com", port: 443, using: parameters)
```

---

### 5.2 State Handling

NWConnection state machine (same as NetworkConnection):

```
setup → preparing → waiting/ready → failed/cancelled
```

#### State handling best practices

```swift
connection.stateUpdateHandler = { [weak self] state in
    guard let self = self else { return }

    switch state {
    case .preparing:
        // DNS lookup, TCP SYN, TLS handshake in progress
        self.updateUI(.connecting)

    case .waiting(let error):
        // Network unavailable or blocked
        // DON'T fail immediately, framework retries automatically
        print("Waiting: \(error.localizedDescription)")
        self.updateUI(.waiting)

    case .ready:
        // Connection established, can send/receive
        self.updateUI(.connected)
        self.startSending()

    case .failed(let error):
        // Unrecoverable error after all retry attempts
        print("Failed: \(error.localizedDescription)")
        self.updateUI(.failed)

    case .cancelled:
        // connection.cancel() called
        self.updateUI(.disconnected)

    default:
        break
    }
}
```

---

### 5.3 Send/Receive with Callbacks

#### Send with Pacing (WWDC 2018 lines 320-341)

```swift
// Send with contentProcessed callback for pacing
func sendData() {
    let data = Data("Hello, world!".utf8)

    connection.send(content: data, completion: .contentProcessed { [weak self] error in
        if let error = error {
            print("Send error: \(error)")
            return
        }

        // contentProcessed = network stack consumed data
        // NOW send next chunk (pacing)
        self?.sendNextData()
    })
}
```

**contentProcessed callback** Invoked when network stack consumes your data (equivalent to when blocking socket call would return). Use this for pacing to avoid buffering excessive data.

#### Receive with Exact Byte Count

```swift
// Receive exactly 10 bytes
connection.receive(minimumIncompleteLength: 10, maximumLength: 10) { [weak self] (data, context, isComplete, error) in
    if let error = error {
        print("Receive error: \(error)")
        return
    }

    if let data = data {
        print("Received \(data.count) bytes")
        // Process data...

        // Continue receiving
        self?.receiveMore()
    }
}
```

#### Receive parameters
- `minimumIncompleteLength`: Minimum bytes before callback (1 = return any data)
- `maximumLength`: Maximum bytes per callback
- For "exactly n bytes": Set both to n

---

### 5.4 UDP Batching (WWDC 2018 lines 343-347)

#### Batch sending to coalesce datagrams into fewer syscalls

```swift
// UDP connection
let connection = NWConnection(
    host: NWEndpoint.Host("game-server.example.com"),
    port: NWEndpoint.Port(integerLiteral: 9000),
    using: .udp
)

connection.start(queue: .main)

// Batch multiple datagrams
func sendVideoFrames(_ frames: [Data]) {
    connection.batch {
        for frame in frames {
            connection.send(content: frame, completion: .contentProcessed { error in
                if let error = error {
                    print("Send error: \(error)")
                }
            })
        }
    }
    // Sends inside the block are coalesced — ideally one context switch into the kernel
}
```

**Without batch** 100 datagrams = 100 syscalls, copies and context switches
**With batch** 100 datagrams = ideally ~1 context switch. (WWDC 2018's 30% CPU figure measured user-space networking vs sockets on the receiver, not batching.)

---

### 5.5 NWListener (WWDC 2018 lines 233-293)

Accept incoming connections.

```swift
import Network

// Create listener on port 1029
let listener = try NWListener(using: .tcp, on: 1029)

// Advertise Bonjour service
listener.service = NWListener.Service(name: "MyApp", type: "_myapp._tcp")

// Handle service registration
listener.serviceRegistrationUpdateHandler = { update in
    switch update {
    case .add(let endpoint):
        if case .service(let name, let type, let domain, _) = endpoint {
            print("Advertising: \(name).\(type)\(domain)")
        }
    default:
        break
    }
}

// Handle new connections
listener.newConnectionHandler = { [weak self] newConnection in
    print("New connection from: \(newConnection.endpoint)")

    newConnection.stateUpdateHandler = { [weak self] state in // re-capture: Swift 6 rejects the outer weak var here
        if case .ready = state {
            print("Client connected")
            self?.handleClient(newConnection)
        }
    }

    newConnection.start(queue: .main)
}

// Handle listener state
listener.stateUpdateHandler = { state in
    switch state {
    case .ready:
        print("Listener ready on port \(listener.port ?? 0)")
    case .failed(let error):
        print("Listener failed: \(error)")
    default:
        break
    }
}

// Start listening
listener.start(queue: .main)
```

---

### 5.6 NWBrowser (Bonjour Discovery)

Discover services on local network.

```swift
import Network

// Browse for Bonjour services
let browser = NWBrowser(
    for: .bonjour(type: "_http._tcp", domain: nil),
    using: .tcp
)

// Handle discovered services
browser.browseResultsChangedHandler = { results, changes in
    for result in results {
        switch result.endpoint {
        case .service(let name, let type, let domain, _):
            print("Found service: \(name).\(type)\(domain)")

            // Connect to this service
            let connection = NWConnection(to: result.endpoint, using: .tcp)
            connection.start(queue: .main)

        default:
            break
        }
    }
}

// Handle browser state
browser.stateUpdateHandler = { state in
    switch state {
    case .ready:
        print("Browser ready")
    case .failed(let error):
        print("Browser failed: \(error)")
    default:
        break
    }
}

// Start browsing
browser.start(queue: .main)
```

---

## Mobility & Network Transitions

### Connection Viability (WWDC 2018 lines 453-463)

Viability = connection can send/receive data (has valid route).

```swift
connection.viabilityUpdateHandler = { isViable in
    if isViable {
        print("✅ Connection viable (can send/receive)")
    } else {
        print("⚠️ Connection not viable (no route)")
        // Don't tear down immediately, may recover
        // Show UI: "Connection interrupted"
    }
}
```

#### When viability changes
- Walk into elevator (WiFi signal lost) → not viable
- Walk out of elevator (WiFi returns) → viable again
- Switch WiFi → cellular → not viable briefly → viable on cellular

**Best practice** Don't tear down connection on viability loss. Framework will recover when network returns.

### Better Path Available (WWDC 2018 lines 464-477)

Better path = alternative network with better characteristics.

```swift
connection.betterPathUpdateHandler = { betterPathAvailable in
    if betterPathAvailable {
        print("📶 Better path available (e.g., WiFi while on cellular)")
        // Consider migrating to new connection
        self.migrateToNewConnection()
    }
}
```

#### Scenarios
- Connected on cellular, walk into building with WiFi → better path available
- Connected on WiFi, WiFi quality degrades, cellular available → better path available

#### Migration pattern

```swift
func migrateToNewConnection() {
    // Create new connection
    let newConnection = NWConnection(host: host, port: port, using: parameters)

    newConnection.stateUpdateHandler = { [weak self] state in
        if case .ready = state {
            // New connection ready, switch over
            self?.currentConnection?.cancel()
            self?.currentConnection = newConnection
        }
    }

    newConnection.start(queue: .main)

    // Keep old connection until new one ready
}
```

### Multipath TCP (WWDC 2018 lines 480-487)

Automatically migrate between networks without application intervention.

**Requires** the Multipath entitlement on iOS, iPadOS and visionOS (enable the Multipath capability in Xcode), and a server with MPTCP enabled.

```swift
let parameters = NWParameters.tcp
parameters.multipathServiceType = .handover // Seamless network transition

let connection = NWConnection(host: "example.com", port: 443, using: parameters)
```

#### Multipath TCP modes
- `.handover` — Only use the expensive interface when the primary one is not available
- `.interactive` — Use the expensive interface more aggressively to reduce latency
- `.aggregate` — Use all available interfaces for the highest throughput and lowest latency

#### Benefits
- Automatic network transition (the connection reports not viable only when no network is available)
- No connection interruption when switching networks
- Fallback to single-path if MPTCP unavailable

### NWPathMonitor (WWDC 2018 lines 489-496)

Monitor network state changes (replaces SCNetworkReachability).

```swift
import Network

let monitor = NWPathMonitor()

monitor.pathUpdateHandler = { path in
    if path.status == .satisfied {
        print("✅ Network available")

        // Check interface types
        if path.usesInterfaceType(.wifi) {
            print("Using WiFi")
        } else if path.usesInterfaceType(.cellular) {
            print("Using cellular")
        }

        // Check if expensive
        if path.isExpensive {
            print("⚠️ Expensive path (cellular/hotspot)")
        }

    } else {
        print("❌ No network")
    }
}

monitor.start(queue: .main)
```

#### Use cases
- Show "No network" UI when path.status == .unsatisfied
- Disable high-bandwidth features when path.isExpensive
- Adjust quality based on interface type

#### When to use
- Global network state monitoring
- When "waiting for connectivity" isn't enough
- Need to know available interfaces before connecting

#### When NOT to use
- Checking before connecting (use waiting state instead)
- Per-connection monitoring (use viability handlers instead)

---

## Security Configuration

### TLS Version

```swift
// TLS 1.2+ is required by default
let tlsOptions = NWProtocolTLS.Options()

// Allow TLS 1.2 and 1.3
sec_protocol_options_set_min_tls_protocol_version(tlsOptions.securityProtocolOptions, .TLSv12)

// Require TLS 1.3 only
sec_protocol_options_set_min_tls_protocol_version(tlsOptions.securityProtocolOptions, .TLSv13)

let parameters = NWParameters(tls: tlsOptions)
let connection = NWConnection(host: "example.com", port: 443, using: parameters)
```

### Certificate Pinning

```swift
// Certificate pinning: evaluate the chain, then compare the leaf certificate.
// (sec_protocol_metadata_copy_peer_public_key returns the key as DER SPKI, not a SecCertificate.)
let tlsOptions = NWProtocolTLS.Options()

sec_protocol_options_set_verify_block(
    tlsOptions.securityProtocolOptions,
    { (metadata, trust, complete) in
        let secTrust = sec_trust_copy_ref(trust).takeRetainedValue()
        SecTrustEvaluateAsyncWithError(secTrust, .main) { _, result, _ in
            guard result,
                  let chain = SecTrustCopyCertificateChain(secTrust) as? [SecCertificate],
                  let leaf = chain.first else {
                complete(false)
                return
            }
            let serverCertData = SecCertificateCopyData(leaf) as Data
            let pinnedCertData = Data(/* your pinned cert DER */)
            complete(serverCertData == pinnedCertData) // Reject non-pinned certs (prevents MITM)
        }
    },
    .main
)

let parameters = NWParameters(tls: tlsOptions)
```

### Certificate Pinning + Corporate Proxies

Corporate networks often use TLS inspection proxies that present their own certificates. Strict pinning breaks these environments.

**Strategy**: Pin against the public key (SPKI) rather than the full certificate, and provide a configuration escape hatch:

```swift
sec_protocol_options_set_verify_block(
    tlsOptions.securityProtocolOptions,
    { (metadata, trust, complete) in
        // 1. Check if system trusts the certificate chain (handles corporate CAs)
        let secTrust = sec_trust_copy_ref(trust).takeRetainedValue()
        SecTrustEvaluateAsyncWithError(secTrust, .main) { _, result, _ in
            guard result else { complete(false); return }

            // 2. If pinning enabled, also verify public key
            if PinningConfig.isEnabled {
                let serverKey = SecTrustCopyKey(secTrust)
                let matches = pinnedKeys.contains { $0 == serverKey }
                complete(matches)
            } else {
                complete(true) // System trust only (enterprise mode)
            }
        }
    },
    .main
)
```

**Rules**:
- Always validate system trust first (`SecTrustEvaluateAsyncWithError`) — this respects enterprise-installed root CAs
- Use public key pinning over certificate pinning (survives cert rotation)
- Provide a managed configuration (MDM profile or app config) to disable pinning in enterprise environments
- Pin at least 2 keys (current + backup) to survive rotation

### Cipher Suites

```swift
let tlsOptions = NWProtocolTLS.Options()

// Specify allowed cipher suites
sec_protocol_options_append_tls_ciphersuite(tlsOptions.securityProtocolOptions, .AES_128_GCM_SHA256) // 0x1301
sec_protocol_options_append_tls_ciphersuite(tlsOptions.securityProtocolOptions, .AES_256_GCM_SHA384) // 0x1302

// iOS defaults to secure modern ciphers, only customize if required
```

---

## Performance Optimization

### User-Space Networking (WWDC 2018 lines 409-441)

**Automatic on iOS/tvOS.** Network.framework moves TCP/UDP stack into your app process.

#### Benefits
- ~30% lower CPU overhead on the receiver (WWDC 2018 UDP video demo)
- No kernel→userspace copy (memory-mapped regions)
- Reduced context switches

#### Legacy vs User-Space

| Traditional Sockets | User-Space Networking |
|---------------------|----------------------|
| Packet → driver → kernel → copy → userspace | Packet → driver → memory-mapped region → userspace (no copy) |

**WWDC demo** Live UDP video streaming showed ~30% less receiver overhead with Network.framework than with sockets; Apple called it one example, not what every app will see. Batching (`connection.batch`) is a separate mechanism that cuts per-datagram syscalls.

### ECN for UDP (WWDC 2018 lines 365-378)

Explicit Congestion Notification for smooth UDP transmission.

```swift
// Create IP metadata with ECN
let ipMetadata = NWProtocolIP.Metadata()
ipMetadata.ecn = .ect0 // ECN-capable transport; also .ect1, .ce, .nonECT

// Attach to send context
let context = NWConnection.ContentContext(
    identifier: "video_frame",
    metadata: [ipMetadata]
)

connection.send(content: data, contentContext: context, completion: .contentProcessed { _ in })
```

#### ECN flags
- `.ect0` / `.ect1` — ECN-capable transport
- `.ce` — Congestion Experienced
- `.nonECT` — Not ECN-capable

ECN is on by default for TCP; UDP needs this per-packet metadata.

**Benefits** Network can signal congestion without dropping packets.

### Service Class (WWDC 2018 lines 379-388)

Mark traffic priority.

```swift
// Connection-wide service class
let parameters = NWParameters.tcp
parameters.serviceClass = .background // Low priority

let connection = NWConnection(host: "example.com", port: 443, using: parameters)

// Per-packet service class (UDP)
let ipMetadata = NWProtocolIP.Metadata()
ipMetadata.serviceClass = .interactiveVoice // High priority (voice)

let context = NWConnection.ContentContext(identifier: "voip", metadata: [ipMetadata])
connection.send(content: audioData, contentContext: context, completion: .contentProcessed { _ in })
```

#### Service classes
- `.background` — Bulk traffic that can yield to foreground traffic (large downloads, sync)
- `.bestEffort` — Default priority
- `.responsiveData` — Responsive data (API calls)
- `.interactiveVideo` / `.interactiveVoice` — Time-sensitive video or voice
- `.signaling` — Signaling traffic

### TCP Fast Open (WWDC 2018 lines 389-406)

Send initial data in TCP SYN packet (saves round trip).

```swift
let parameters = NWParameters.tcp
parameters.allowFastOpen = true

let connection = NWConnection(host: "example.com", port: 443, using: parameters)

// Send initial data BEFORE calling start()
let initialData = Data("GET / HTTP/1.1\r\n".utf8)
connection.send(
    content: initialData,
    contentContext: .defaultMessage,
    isComplete: false,
    completion: .idempotent // Data is safe to replay
)

// Now start connection (initial data sent in SYN)
connection.start(queue: .main)
```

**Benefits** Reduces connection establishment time by 1 RTT.
**Requirements** Data must be idempotent (safe to replay if SYN retransmitted).

---

## Migration Strategies

### From BSD Sockets to NWConnection

| BSD Sockets | NWConnection | Notes |
|-------------|--------------|-------|
| `socket() + connect()` | `NWConnection(host:port:using:) + start()` | Non-blocking by default |
| `send() / sendto()` | `connection.send(content:completion:)` | Async callback |
| `recv() / recvfrom()` | `connection.receive(min:max:completion:)` | Async callback |
| `bind() + listen()` | `NWListener(using:on:)` | Automatic port binding |
| `accept()` | `listener.newConnectionHandler` | Callback per connection |
| `getaddrinfo()` | Use `NWEndpoint.Host(hostname)` | DNS automatic |
| `SCNetworkReachability` | `connection.stateUpdateHandler` waiting state | No race conditions |
| `setsockopt()` | `NWParameters` | Type-safe options |

#### Migration example

#### Before (blocking sockets)
```c
int sock = socket(AF_INET, SOCK_STREAM, 0);
connect(sock, &addr, addrlen); // BLOCKS
send(sock, data, len, 0);
```

#### After (NWConnection)
```swift
let connection = NWConnection(host: "example.com", port: 443, using: .tls)
connection.stateUpdateHandler = { state in
    if case .ready = state {
        connection.send(content: data, completion: .contentProcessed { _ in })
    }
}
connection.start(queue: .main)
```

### From URLSession StreamTask to NetworkConnection

#### When to migrate
- Need UDP (StreamTask only supports TCP)
- Need custom protocols
- Need low-level control

#### When to STAY with URLSession
- HTTP/HTTPS (URLSession optimized for this)
- WebSocket support
- Built-in caching, cookies

#### Migration example

#### Before (URLSession StreamTask)
```swift
let task = URLSession.shared.streamTask(withHostName: "example.com", port: 443)
task.resume()
task.write(Data("Hello".utf8), timeout: 10) { _ in }
```

#### After (NetworkConnection)
```swift
let connection = NetworkConnection(to: .hostPort(host: "example.com", port: 443)) { TLS() }
try await connection.send(Data("Hello".utf8))
```

### From NWConnection to NetworkConnection

#### Benefits of migration
- Async/await (no callback nesting)
- No `[weak self]` needed
- TLV framing built-in
- Coder protocol for Codable types

#### Migration mapping

| NWConnection | NetworkConnection |
|--------------|-------------------|
| `connection.stateUpdateHandler = { }` | `connection.onStateUpdate { conn, state in }` |
| `connection.send(content:completion:)` | `try await connection.send(content)` |
| `connection.receive(min:max:completion:)` | `try await connection.receive(exactly:)` |
| Manual JSON | `Coder(MyType.self, using: .json)` |
| Custom framer | `TLV { TLS() }` |
| `[weak self]` everywhere | No `[weak self]` needed |

#### Migration example

#### Before (NWConnection)
```swift
connection.stateUpdateHandler = { [weak self] state in
    if case .ready = state {
        self?.sendData()
    }
}

func sendData() {
    connection.send(content: data, completion: .contentProcessed { [weak self] error in
        self?.receiveData()
    })
}
```

#### After (NetworkConnection)
```swift
// send/receive suspend until ready and throw on failure — no state loop needed
try await connection.send(data)
let received = try await connection.receive(exactly: 10).content

// Observe transitions explicitly only when needed (returns Self):
connection.onStateUpdate { connection, state in
    if case .ready = state { print("Ready") }
}
```

---

## Testing Checklist

Before shipping networking code:

### Device Testing
- [ ] Tested on real device (not just simulator)
- [ ] Tested on iPhone and iPad (different network characteristics)

### Network Conditions
- [ ] WiFi (home network)
- [ ] Cellular (disable WiFi)
- [ ] Airplane Mode → WiFi (test waiting state)
- [ ] WiFi → cellular transition (walk out of building)
- [ ] Cellular → WiFi transition (walk into building)
- [ ] Weak signal (basement, elevator)
- [ ] Network Link Conditioner (100ms latency, 3% packet loss)

### Network Types
- [ ] IPv4-only network
- [ ] IPv6-only network (some cellular carriers)
- [ ] Dual-stack (IPv4 + IPv6)
- [ ] Corporate VPN active
- [ ] Personal hotspot (expensive path)

### Performance
- [ ] Connection establishment time checked in logs (rule of thumb: < 500ms; compare with your own baseline)
- [ ] Using batch for UDP (verify with Instruments)
- [ ] Using contentProcessed for pacing (check send timing)
- [ ] Profiled with Instruments Network template
- [ ] CPU usage acceptable (rule of thumb: < 10% for networking; measure with Time Profiler)
- [ ] Memory stable (no leaks, check [weak self])

### Error Handling
- [ ] Handling .waiting state (show "Waiting..." UI)
- [ ] Handling .failed state (specific error messages)
- [ ] TLS handshake errors logged
- [ ] Timeout handling (don't wait forever)
- [ ] User-facing errors actionable ("Check network" not "POSIX 61")

### NetworkConnection Features (if using it)
- [ ] Using TLV framing if need message boundaries
- [ ] Using Coder protocol if sending Codable types
- [ ] Using NetworkListener instead of NWListener
- [ ] Using NetworkBrowser for Wi-Fi Aware if peer-to-peer

---

## API Quick Reference

### NetworkConnection

```swift
// Create connection
NetworkConnection(to: .hostPort(host: "example.com", port: 443)) { TLS() }

// Send
try await connection.send(data)

// Receive
try await connection.receive(exactly: n).content

// States (closure modifier, returns Self — NO `states` async sequence)
connection.onStateUpdate { conn, state in }

// TLV framing
NetworkConnection(to: endpoint) { TLV { TLS() } }

// Coder protocol
NetworkConnection(to: endpoint) { Coder(MyType.self, using: .json) { TLS() } }

// Listener
NetworkListener { TLS() }.run { connection in }

// Browser
NetworkBrowser(for: .wifiAware(...)).run { endpoints in }
```

### NWConnection

```swift
// Create connection
let connection = NWConnection(host: "example.com", port: 443, using: .tls)

// State handler
connection.stateUpdateHandler = { [weak self] state in }

// Start
connection.start(queue: .main)

// Send
connection.send(content: data, completion: .contentProcessed { [weak self] error in })

// Receive
connection.receive(minimumIncompleteLength: min, maximumLength: max) { [weak self] data, context, isComplete, error in }

// Viability
connection.viabilityUpdateHandler = { isViable in }

// Better path
connection.betterPathUpdateHandler = { betterPathAvailable in }

// Cancel
connection.cancel()
```

### NWListener

```swift
let listener = try NWListener(using: .tcp, on: 1029)
listener.newConnectionHandler = { newConnection in }
listener.start(queue: .main)
```

### NWBrowser

```swift
let browser = NWBrowser(for: .bonjour(type: "_http._tcp", domain: nil), using: .tcp)
browser.browseResultsChangedHandler = { results, changes in }
browser.start(queue: .main)
```

### NWPathMonitor

```swift
let monitor = NWPathMonitor()
monitor.pathUpdateHandler = { path in }
monitor.start(queue: .main)
```

---

## Resources

**WWDC**: 2018-715, 2025-250

**Docs**: /network, /network/nwconnection, /network/networkconnection

**Skills**: See `skills/networking-discipline.md`, `skills/networking-diag.md`

---

**Coverage** NWConnection, NetworkConnection, all 13 WWDC 2025 code samples
