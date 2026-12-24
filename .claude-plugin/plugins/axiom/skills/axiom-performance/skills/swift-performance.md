
# Swift Performance Optimization

## Purpose

**Core Principle**: Optimize Swift code by understanding language-level performance characteristics—value semantics, ARC behavior, generic specialization, and memory layout—to write fast, efficient code without premature micro-optimization.

**Swift Version**: Swift 6.2+ (for InlineArray, Span, `@concurrent`)
**Xcode**: 26+

**Related Skills**:
- `axiom-performance (skills/performance-profiling.md)` — Use Instruments to measure (do this first!)
- `axiom-swiftui` (performance reference) — SwiftUI-specific optimizations
- `axiom-build (skills/build-performance.md)` — Compilation speed
- `axiom-concurrency` — Correctness-focused concurrency patterns

## When to Use This Skill

### ✅ Use this skill when

- App profiling shows Swift code as the bottleneck (Time Profiler hotspots)
- Excessive memory allocations or retain/release traffic
- Implementing performance-critical algorithms or data structures
- Writing framework or library code with performance requirements
- Optimizing tight loops or frequently called methods
- Dealing with large data structures or collections
- Code review identifying performance anti-patterns

## Quick Decision Tree

```
Performance issue identified?
│
├─ Profiler shows excessive copying?
│  └─ → Part 1: Noncopyable Types
│  └─ → Part 2: Copy-on-Write
│
├─ Retain/release overhead in Time Profiler?
│  └─ → Part 4: ARC Optimization
│
├─ Generic code in hot path?
│  └─ → Part 5: Generics & Specialization
│
├─ Collection operations slow?
│  └─ → Part 7: Collection Performance
│
├─ Async/await overhead visible?
│  └─ → Part 8: Concurrency Performance
│
├─ Struct vs class decision?
│  └─ → Part 3: Value vs Reference
│
└─ Memory layout concerns?
   └─ → Part 9: Memory Layout
```

---

## The Four Principles of Swift Performance

From WWDC 2024-10217: Swift's low-level performance characteristics come down to four areas. Each maps to a Part in this skill.

| Principle | What It Costs | Skill Coverage |
|-----------|--------------|----------------|
| **Function Calls** | Dispatch overhead, optimization barriers | Part 5 (Generics), Part 6 (Inlining) |
| **Memory Allocation** | Stack vs heap, allocation frequency | Part 3 (Value vs Reference), Part 7 (Collections) |
| **Memory Layout** | Cache locality, padding, contiguity | Part 9 (Memory Layout), Part 11 (Span) |
| **Value Copying** | COW triggers, defensive copies, ARC traffic | Part 1 (Noncopyable), Part 2 (COW), Part 4 (ARC) |

Understanding which principle is causing your bottleneck determines which Part to use.

---

## Part 1: Noncopyable Types (~Copyable)

**Swift 5.9+** introduces noncopyable types (noncopyable generics: Swift 6.0) for performance-critical scenarios where you want to avoid implicit copies.

### When to Use

- Large types that should never be copied (file handles, GPU buffers)
- Types with ownership semantics (one owner at a time; moved, never copied)
- Performance-critical code where copies are expensive

### Basic Pattern

```swift
// Noncopyable type
struct FileHandle: ~Copyable {
    private let fd: Int32

    init(path: String) throws {
        self.fd = open(path, O_RDONLY)
        guard fd != -1 else { throw FileError.openFailed }
    }

    deinit {
        Darwin.close(fd)  // module-qualified: bare close(fd) resolves to the method below
    }

    // Optional: ends the handle's lifetime early (deinit closes fd)
    consuming func close() {
        _ = consume self
    }
}

// Usage
func processFile() throws {
    let handle = try FileHandle(path: "/data.txt")
    // handle is automatically consumed at end of scope
    // Cannot accidentally copy handle
}
```

### Ownership Annotations

```swift
// consuming - the callee owns the value; a caller passing its last use moves it
// in, otherwise the caller copies (a copyable value stays usable by the caller)
func process(_ data: consuming [UInt8]) {
    data.append(0)  // a consuming parameter is mutable in the callee
}

// borrowing - read-only access with the default calling convention, but the
// body cannot implicitly copy `data` (write `copy data` when a copy is intended)
func validate(_ data: borrowing [UInt8]) -> Bool {
    data.count > 0
}

// inout - mutable access, written back to the caller
func modify(_ data: inout [UInt8]) {
    data.append(0)
}
```

### Performance Impact

- **Eliminates implicit copies**: Compiler error instead of runtime copy
- **No class overhead**: Unique ownership without the heap allocation and reference counting a class would need
- **Use when**: Type is expensive to copy (rule of thumb: >64 bytes) and copies are rare

---

## Part 2: Copy-on-Write (COW)

Swift collections use COW for efficient memory sharing. Understanding when copies happen is critical for performance.

### How COW Works

```swift
var array1 = [1, 2, 3]  // Single allocation
var array2 = array1     // Share storage (no copy)
array2.append(4)        // Now copies: array2 gets its own storage, array1 is unchanged
```

For custom COW implementation, see Copy-Paste Pattern 1 (COW Wrapper) below.

### Performance Tips

```swift
// A mutation copies only when the storage is shared, and only once:
for i in 0..<array.count {
    array[i] = transform(array[i])  // first write copies if shared; later writes don't
}

// ❌ Multiple mutations trigger multiple uniqueness checks
array.append(1)
array.append(2)
array.append(3)

// ✅ One call: one uniqueness check, at most one reallocation
array.append(contentsOf: [1, 2, 3])
```

Don't call `reserveCapacity(count + n)` before each small append: it allocates only what you ask for (padded to a round value), defeating the array's geometric growth (Apple's `reserveCapacity(_:)` docs warn about this).

### Defensive Copies

From WWDC 2024-10217: Swift sometimes inserts *defensive copies* when it cannot prove a value won't be mutated through a shared reference.

```swift
class DataStore {
    var items: [Item] = []  // COW type stored in class
}

func process(_ store: DataStore) {
    for item in store.items {
        // Swift may defensively copy `items` because:
        // 1. store.items is a class property (another reference could mutate it)
        // 2. The loop needs a stable snapshot
        handle(item)
    }
}
```

**What it costs**: copying a COW collection copies its inline representation — a retain of the buffer, not of the elements. `for-in` reads `store.items` once, so hoisting it into a local `let` first compiles to the same code at `-O`; it is not a fix.

**In profiler**: Defensive copies appear as unexpected `swift_retain`/`swift_release` pairs.

---

## Part 3: Value vs Reference Semantics

Choosing between `struct` and `class` has significant performance implications.

### Decision Matrix

The 64-byte line is a rule of thumb, not a compiler or ABI limit. If a type near it is on a hot path, compare both versions in Time Profiler.

| Factor | Use Struct | Use Class |
|--------|-----------|-----------|
| **Size** | ≤ 64 bytes inline | > 64 bytes inline (an `Array` counts 8 bytes, a `String` 16, whatever they hold) |
| **Identity** | No identity needed | Needs identity (===) |
| **Inheritance** | Not needed | Inheritance required |
| **Mutation** | Infrequent | Frequent in-place updates |
| **Sharing** | No sharing needed | Must be shared across scope |

### Small Structs (Fast)

```swift
// ✅ Fast - fits in registers, no heap allocation
struct Point {
    var x: Double  // 8 bytes
    var y: Double  // 8 bytes
}  // Total: 16 bytes - excellent for struct

struct Color {
    var r, g, b, a: UInt8  // 4 bytes total - perfect for struct
}
```

### Large Structs

A struct's copy cost is its inline size, not the size of the storage its COW properties point to:

```swift
struct HugeData {
    var buffer: [UInt8]  // 1MB of elements, but 8 bytes inline: a reference to COW storage
    var metadata: String // 16 bytes inline
}  // MemoryLayout<HugeData>.size == 24: a copy is 24 bytes plus retains, never the 1MB

func process(_ data: HugeData) {  // parameters are borrowed by default
    // ...
}
```

Inline size grows with what a struct stores directly — many stored properties, tuples, `InlineArray`. When a struct like that is copied often (assigned, captured, mutated through a copy), use a `final class` or the COW Wrapper below.

### Indirect Storage for Flexibility

For large data that needs value semantics externally with reference storage internally, use the COW Wrapper pattern — see Copy-Paste Pattern 1 below.

---

## Part 4: ARC Optimization

Automatic Reference Counting adds overhead. Minimize it where possible.

### Weak vs Unowned Performance

```swift
class Parent {
    var child: Child?
}

class Child {
    // ❌ Weak adds overhead (optional, thread-safe zeroing)
    weak var parent: Parent?
}

// ✅ Unowned when you know lifetime guarantees
class Child {
    unowned let parent: Parent  // No side table; traps if parent deallocated
}
```

**Performance**: `unowned` is cheaper than `weak` — no side-table entry for the object and no `swift_weakLoadStrong` on each read — but not free: it still does atomic reference counting (`swift_unownedRetain` when stored, `swift_unownedRetainStrong` on each read).

**Use when**: Child lifetime < Parent lifetime (guaranteed).

### Closure Capture Optimization

```swift
class DataProcessor {
    var data: [Int]

    // ❌ Captures self (weakly) just to read one property - weak-reference overhead
    func process(completion: @escaping () -> Void) {
        DispatchQueue.global().async { [weak self] in
            guard let self else { return }
            self.data.forEach { print($0) }
            completion()
        }
    }

    // ✅ Capture only what you need
    func process(completion: @escaping () -> Void) {
        let data = self.data  // Copy value type
        DispatchQueue.global().async {
            data.forEach { print($0) }  // No self captured
            completion()
        }
    }
}
```

### Closure Capture Costs

From WWDC 2024-10217: Closures have different performance profiles depending on whether they escape.

```swift
// Non-escaping closure — stack-allocated context, zero ARC overhead
func processItems(_ items: [Item], using transform: (Item) -> Result) -> [Result] {
    items.map(transform)  // Closure context lives on stack
}

// Escaping closure — heap-allocated context, ARC on every captured reference
func processItemsLater(_ items: [Item], transform: @escaping (Item) -> Result) {
    // Closure context heap-allocated as anonymous class instance
    // Each captured reference gets retain/release
    self.pending = { items.map(transform) }
}
```

**Why this matters**: `Task { }` takes an `@escaping` operation closure, so every Task heap-allocates its capture context. (`@Sendable` alone does not make a closure escaping.)

**In hot paths**: Prefer non-escaping closures. If you see `swift_allocObject` in Time Profiler for closure contexts, look for escaping closures that could be non-escaping.

### Observable Object Lifetimes

**From WWDC 2021-10216**: Object lifetimes end at **last use**, not at closing brace.

```swift
// ❌ Relying on observed lifetime is fragile
class Traveler {
    deinit {
        print("Deinitialized")  // May run BEFORE expected with ARC optimizations!
    }
}

class Account {
    weak var traveler: Traveler?  // weak: doesn't keep traveler alive
    init(traveler: Traveler) { self.traveler = traveler }
    func printSummary() { print(traveler != nil ? "traveler alive" : "traveler gone") }
}

func test() {
    let traveler = Traveler()
    let account = Account(traveler: traveler)
    // traveler's last use is above - may deallocate here!
    account.printSummary()  // weak reference may be nil!
}

// ✅ Explicitly extend lifetime when needed
func test() {
    let traveler = Traveler()
    let account = Account(traveler: traveler)

    withExtendedLifetime(traveler) {
        account.printSummary()  // traveler guaranteed to live
    }
}
```

Object lifetimes can change between Xcode versions, Debug vs Release, and unrelated code changes.

---

## Part 5: Generics & Specialization

Generic code can be fast or slow depending on specialization.

### Specialization Basics

```swift
// Generic function
func process<T>(_ value: T) {
    print(value)
}

// Calling with concrete type
process(42)  // Compiler specializes: process_Int(42)
process("hello")  // Compiler specializes: process_String("hello")
```

### Existential Overhead

```swift
protocol Drawable {
    func draw()
}

// ❌ Existential container - expensive (heap allocation, indirection)
func drawAll(shapes: [any Drawable]) {
    for shape in shapes {
        shape.draw()  // Dynamic dispatch through witness table
    }
}

// ✅ Generic with constraint - can specialize
func drawAll<T: Drawable>(shapes: [T]) {
    for shape in shapes {
        shape.draw()  // Static dispatch after specialization
    }
}
```

**Performance**: the specialized generic version dispatches statically and can inline `draw()`; measure the gain in your hot path rather than assuming one.

### Existential Container Overhead

**From WWDC 2016-416**: `any Protocol` uses a 40-byte existential container (5 words on 64-bit). The container stores type metadata + protocol witness table (16 bytes) plus a 24-byte inline value buffer; values that fit in it are stored inline, larger ones are boxed on the heap behind a pointer. The runtime's full rule is stricter than the session's: inline storage needs ≤24 bytes, at most 8-byte alignment, and a bitwise-takable type, which a `weak` reference rules out. `some Protocol` (not covered in that 2016 session) avoids the container entirely.

**When `some` isn't available** (heterogeneous collections require `any`):
- **Reduce type sizes to ≤24 bytes** — keep protocol-conforming types small enough for inline storage (3 words: e.g., `Point { x, y, z: Double }` fits exactly; a 16-byte `SIMD4<Float>` is 16-aligned and still boxed, and so is an 8-byte struct holding a `weak var`)
- **Use enum dispatch instead** — eliminates containers entirely, trades open extensibility for performance:

```swift
// ❌ Existential: 40 bytes/element, witness table dispatch
let shapes: [any Drawable] = [circle, rect]

// ✅ Enum: value-sized, static dispatch via switch
enum Shape { case circle(Circle), rect(Rect) }
func draw(_ shape: Shape) {
    switch shape {
    case .circle(let c): c.draw()
    case .rect(let r): r.draw()
    }
}
```

- **Batch operations** — amortize per-element existential overhead by processing in chunks rather than one-at-a-time
- **Measure first** — existential overhead only matters in tight loops; for UI-level code it's negligible

### `@_specialize` Attribute

Force specialization for common types when the compiler doesn't do it automatically:

```swift
@_specialize(where T == Int)
@_specialize(where T == String)
func process<T: Comparable>(_ value: T) -> T { value }
// Generates specialized versions + generic fallback
```

---

## Part 6: Inlining

Inlining eliminates function call overhead but increases code size.

### When to Inline

```swift
// ✅ Small, frequently called functions
@inlinable
public func fastAdd(_ a: Int, _ b: Int) -> Int {
    return a + b
}

// ❌ Large functions - code bloat
@inlinable  // Don't do this!
public func complexAlgorithm() {
    // 100 lines of code...
}
```

### Cross-Module Optimization

```swift
// Framework code
public struct Point {
    public var x: Double
    public var y: Double

    // A public struct's memberwise init is internal; clients need a public one
    public init(x: Double, y: Double) { self.x = x; self.y = y }

    // ✅ Inlinable for cross-module optimization
    @inlinable
    public func distance(to other: Point) -> Double {
        let dx = x - other.x
        let dy = y - other.y
        return sqrt(dx*dx + dy*dy)
    }
}

// Client code
let p1 = Point(x: 0, y: 0)
let p2 = Point(x: 3, y: 4)
let d = p1.distance(to: p2)  // Inlined across module boundary
```

### `@usableFromInline`

```swift
// Internal helper that can be inlined
@usableFromInline
internal func helperFunction() { }

// Public API that uses it
@inlinable
public func publicAPI() {
    helperFunction()  // Can inline internal function
}
```

**Trade-off**: `@inlinable` exposes implementation, prevents future optimization.

---

## Part 7: Collection Performance

Choosing the right collection and using it correctly matters.

### Array vs ContiguousArray

```swift
// Array<T> - may be backed by an NSArray when T is a class or @objc protocol
let array: Array<MyClass> = [a, b, c]

// ContiguousArray<T> - always native contiguous storage (no bridging checks)
let array: ContiguousArray<MyClass> = [a, b, c]
```

**Use `ContiguousArray` when**: the element is a class or `@objc` protocol and the array never bridges to `NSArray`. For struct and enum elements (`Int`, `String`, your structs) Apple's docs say `Array` and `ContiguousArray` have similar efficiency.

### Reserve Capacity

```swift
// ❌ Multiple reallocations
var array: [Int] = []
for i in 0..<10000 {
    array.append(i)  // Reallocates ~14 times
}

// ✅ Single allocation
var array: [Int] = []
array.reserveCapacity(10000)
for i in 0..<10000 {
    array.append(i)  // No reallocations
}
```

### Dictionary Hashing

```swift
struct BadKey: Hashable {
    var data: [Int]

    // ❌ Expensive hash (iterates entire array)
    func hash(into hasher: inout Hasher) {
        for element in data {
            hasher.combine(element)
        }
    }
}

struct GoodKey: Hashable {
    var id: UUID  // Fast hash
    var data: [Int]  // Not hashed

    // ✅ Hash only the unique identifier
    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }
}
```

### InlineArray (Swift 6.2)

Fixed-size arrays stored inline (on the stack for a local, inside the enclosing value otherwise)—no separate heap allocation, no COW overhead. Uses value generics to encode size in the type.

```swift
// Traditional Array - heap allocated, COW overhead
var sprites: [Sprite] = Array(repeating: .default, count: 40)

// InlineArray - stored inline, no COW (value generic syntax)
var sprites = InlineArray<40, Sprite>(repeating: .default)
```

**Conformances**: `BitwiseCopyable`, `Sendable` (both conditional). Supports `~Copyable` element types. InlineArray is **not** a `Collection`/`Sequence`: it is eagerly copied (no COW), so SE-0453 left those conformances out to avoid hidden copies through generic algorithms. Use index-based access (`count`, `indices`, subscript) or `.span`/`.mutableSpan` instead; `map`/`filter` are not available directly. `for-in` needs OS 27 (Swift 6.4's `Iterable`): below an OS 27 deployment target, put it behind `if #available(anyAppleOS 27, *)` or `@available(anyAppleOS 27, *)` (`#available(iOS 27, *)` gates only iOS, so builds for every other platform still fail).

**When to Use InlineArray**:
- Fixed size known at compile time
- Performance-critical paths (tight loops, hot paths)
- Want to avoid heap allocation entirely
- Small to medium sizes: a local `InlineArray` takes stack space, and secondary threads get 512 KB by default, so keep a local one to a few KB (rule of thumb)

InlineArray needs no separate allocation (it lives wherever its owner lives), is eagerly copied (not COW), and provides `.span`/`.mutableSpan` for zero-copy access. Measure your own benchmarks for allocation/copy/mutation trade-offs vs Array.

**Copy Semantics Warning**:
```swift
// ❌ Unexpected: InlineArray copies eagerly
func processLarge(_ data: InlineArray<1000, UInt8>) {
    // Debug builds copy all 1000 bytes per call; -O may pass a borrow, but nothing guarantees it
}

// ✅ Use Span to avoid copy
func processLarge(_ data: Span<UInt8>) {
    // Zero-copy view, no matter the size
}

// Best practice: Store InlineArray, pass Span
struct Buffer {
    var storage = InlineArray<1000, UInt8>(repeating: 0)

    func process() {
        helper(storage.span)  // Pass view, not copy
    }
}
```

**When NOT to Use InlineArray**:
- Dynamic sizes (use Array)
- Large data in local variables, especially in recursive code (stack space is limited)
- Frequently passed by value (use Span instead)
- Need COW semantics (use Array)

### Lazy Sequences

```swift
// ❌ Eager evaluation - processes entire array
let result = array
    .map { expensive($0) }
    .filter { $0 > 0 }
    .first  // Only need first element!

// ✅ Lazy evaluation - stops at first match
let result = array
    .lazy
    .map { expensive($0) }
    .filter { $0 > 0 }
    .first  // Only evaluates until first match
```

---

## Part 8: Concurrency Performance

Async/await and actors add overhead. Use appropriately.

### Actor Isolation Overhead

```swift
actor Counter {
    private var value = 0

    // ❌ Actor call overhead for simple operation
    func increment() {
        value += 1
    }
}

// Calling from different isolation domain
for _ in 0..<10000 {
    await counter.increment()  // 10,000 actor hops!
}

// ✅ Batch operations to reduce actor overhead
actor Counter {
    private var value = 0

    func incrementBatch(_ count: Int) {
        value += count
    }
}

await counter.incrementBatch(10000)  // Single actor hop
```

### Async Overhead

Each suspension and resumption is real scheduling work. Keep synchronous operations synchronous—don't mark a function `async` if it doesn't need to await.

### Task Creation Cost

```swift
// ❌ Creating task per item (an allocation and scheduling cost each)
for item in items {
    Task {
        await process(item)
    }
}

// ✅ Single task for batch
Task {
    for item in items {
        await process(item)
    }
}

// ✅ Or use TaskGroup for parallelism
await withTaskGroup(of: Void.self) { group in
    for item in items {
        group.addTask {
            await process(item)
        }
    }
}
```

### `@concurrent` Attribute (Swift 6.2)

```swift
// Force background execution (@concurrent requires an async function)
@concurrent
func expensiveComputation() async -> Int {
    // Runs on the concurrent pool, even if called from MainActor
    return complexCalculation()
}

// Safe to call from main actor without blocking
@MainActor
func updateUI() async {
    let result = await expensiveComputation()  // Guaranteed off main thread
    label.text = "\(result)"
}
```

For `nonisolated` performance patterns and detailed actor isolation guidance, see `axiom-concurrency` (swift-concurrency reference).

---

## Part 9: Memory Layout

Understanding memory layout helps optimize cache performance and reduce allocations.

### Struct Padding

```swift
// ❌ Poor layout (24-byte stride due to padding)
struct BadLayout {
    var a: Bool    // 1 byte + 7 padding
    var b: Int64   // 8 bytes
    var c: Bool    // 1 byte + 7 padding (stride only)
}
print(MemoryLayout<BadLayout>.stride)  // 24 bytes (.size is 17)

// ✅ Optimized layout (16-byte stride)
struct GoodLayout {
    var b: Int64   // 8 bytes
    var a: Bool    // 1 byte
    var c: Bool    // 1 byte + 6 padding (stride only)
}
print(MemoryLayout<GoodLayout>.stride)  // 16 bytes (.size is 10)
```

### Alignment

```swift
// Query alignment
print(MemoryLayout<Double>.alignment)  // 8
print(MemoryLayout<Int32>.alignment)   // 4

// Structs align to largest member
struct Mixed {
    var int32: Int32   // 4 bytes, 4-byte aligned
    var double: Double // 8 bytes, 8-byte aligned
}
print(MemoryLayout<Mixed>.alignment)  // 8 (largest member)
```

### Cache-Friendly Data Structures

```swift
// ❌ Poor cache locality
struct PointerBased {
    var next: UnsafeMutablePointer<Node>?  // Pointer chasing
}

// ✅ Array-based for cache locality
struct ArrayBased {
    var data: ContiguousArray<Int>  // Contiguous memory
}

// Contiguous iteration benefits from cache prefetching; pointer chasing doesn't
```

### Exclusivity Checks

From WWDC 2025-312: Runtime exclusivity enforcement (`swift_beginAccess`/`swift_endAccess`) appears in Time Profiler when the compiler cannot prove memory safety statically.

**What they are**: Swift enforces that no two accesses to the same variable overlap if one is a write. Accesses to a local struct variable, or to `self` in a `mutating` method, are checked at compile time; class stored properties, global and static variables, and variables captured by escaping closures get runtime checks.

**How to identify**: Look for `swift_beginAccess` and `swift_endAccess` in Time Profiler or Processor Trace flame graphs.

```swift
// ❌ Class properties require runtime exclusivity checks
class Parser {
    var state: ParserState
    var cache: [Int: Pixel]

    func parse() {
        state.advance()         // swift_beginAccess / swift_endAccess
        cache[key] = pixel      // swift_beginAccess / swift_endAccess
    }
}

// ✅ Struct properties checked at compile time — zero runtime cost
struct Parser {
    var state: ParserState
    var cache: InlineArray<64, Pixel>

    mutating func parse() {
        state.advance()         // No runtime check
        cache[key] = pixel      // No runtime check
    }
}
```

**Real-world impact**: In WWDC 2025-312's QOI image parser, moving properties from a class to a struct eliminated all runtime exclusivity checks, contributing to a measurable speedup as part of a >700x total improvement.

---

## Part 10: Typed Throws (Swift 6)

Typed throws can be faster than untyped by avoiding existential overhead.

### Untyped vs Typed

```swift
// Untyped - existential container for error
func fetchData() throws -> Data {
    // Can throw any Error
    throw NetworkError.timeout
}

// Typed - concrete error type
func fetchData() throws(NetworkError) -> Data {
    // Can only throw NetworkError
    throw NetworkError.timeout
}
```

### Performance Impact

```swift
// Measure with tight loop
func untypedThrows() throws -> Int {
    throw GenericError.failed
}

func typedThrows() throws(GenericError) -> Int {
    throw GenericError.failed
}

// Untyped: each throw heap-allocates an `any Error` box; typed: no box
```

### When to Use

- **Typed**: Library code with well-defined error types, hot paths
- **Untyped**: Application code, error types unknown at compile time

---

## Part 11: Span Types

**Swift 6.2+** introduces Span—a non-escapable, non-owning view into memory that provides safe, efficient access to contiguous data.

### What is Span?

Span is a modern replacement for `UnsafeBufferPointer` that provides:
- **Spatial safety**: Bounds-checked operations prevent out-of-bounds access
- **Temporal safety**: Lifetime inherited from source, preventing use-after-free
- **Zero overhead**: No heap allocation, no reference counting
- **Non-escapable**: Cannot outlive the data it references

```swift
// Traditional unsafe approach
func processUnsafe(_ data: UnsafeMutableBufferPointer<UInt8>) {
    data[100] = 0  // Bounds-checked only in debug builds; -O writes out of bounds silently
}

// Safe Span approach
func processSafe(_ data: inout MutableSpan<UInt8>) {
    data[100] = 0  // Traps with clear error if out of bounds
}
```

### When to Use Span vs Array vs UnsafeBufferPointer

| Use Case | Recommendation |
|----------|---------------|
| **Own the data** | Array (full ownership, COW) |
| **Temporary view for reading** | Span (safe, fast) |
| **Temporary view for writing** | MutableSpan (safe, fast) |
| **C interop, performance-critical** | RawSpan (untyped bytes) |
| **Unsafe performance** | UnsafeBufferPointer (legacy, avoid) |

### Basic Span Usage

```swift
let array = [1, 2, 3, 4, 5]
let span = array.span        // Read-only view
print(span[0])               // Subscript access
for i in span.indices {      // Iterate by index — Span is not a Sequence/Collection
    let element = span[i]    // (`for element in span` needs OS 27: gate it below an OS 27 deployment target)
}
let slice = span.extracting(1..<3)  // Span slice, no copy
```

### MutableSpan for Modifications

```swift
var array = [10, 20, 30, 40, 50]
var mutableSpan = array.mutableSpan
mutableSpan[0] = 100  // Modifies array in-place, bounds-checked
```

### RawSpan for Untyped Bytes

```swift
func parsePacket(_ data: RawSpan) -> PacketHeader? {
    guard data.byteCount >= MemoryLayout<PacketHeader>.size else { return nil }
    // Safe, bounds-checked byte access via subscript (a byte offset)
    return PacketHeader(version: data[0], flags: data[1],
        length: UInt16(data[3]) << 8 | UInt16(data[2]))
}

let header = parsePacket(bytes.span.bytes)  // [UInt8] → Span<UInt8> → RawSpan
```

`Array`, `ArraySlice`, `ContiguousArray`, `InlineArray` and `UnsafeBufferPointer` (migration path) provide `.span`, and their mutable forms `.mutableSpan`; `Span.bytes` gives the `RawSpan` view. Dictionary and Set provide neither.

### Non-Escapable Lifetime Safety

Span's lifetime is bound to its source. The compiler prevents returning a Span from a function where the source would be deallocated — unlike `UnsafeBufferPointer`, which allows this bug silently.

```swift
func dangerousSpan() -> Span<Int> {  // ❌ error: a function cannot return a ~Escapable result
    let array = [1, 2, 3]
    return array.span
}
```

InlineArray also provides `.span`/`.mutableSpan` — see Part 7 for InlineArray usage and copy-avoidance via Span.

### Migration from UnsafeBufferPointer

```swift
// ❌ Old: unsafe, no bounds checking
func parseLegacy(_ buffer: UnsafeBufferPointer<UInt8>) -> Header {
    Header(magic: buffer[0], version: buffer[1])  // OOB read unchecked in -O builds
}

// ✅ New: safe, bounds-checked, same performance
func parseModern(_ span: Span<UInt8>) -> Header {
    Header(magic: span[0], version: span[1])  // Traps on OOB
}

// Bridge: existing UnsafeBufferPointer → Span
let span = buffer.span  // Wrap unsafe in safe span
parseModern(span)
```

### OutputSpan — Safe Initialization

OutputSpan/OutputRawSpan replace `UnsafeMutableBufferPointer` for initializing new collections without intermediate allocations.

```swift
// Binary serialization: write header bytes safely
func writeHeader(to output: inout OutputRawSpan) {
    output.append(0x01)       // version (UInt8 overload, safe)
    output.append(0x00)       // flags (UInt8 overload, safe)
    // Integers are ConvertibleToBytes, so `append(_:as:)` is safe for them; only
    // arbitrary BitwiseCopyable types hit the @unsafe overload
    output.append(UInt16(42), as: UInt16.self) // length
}
```

Use for building byte arrays, binary serialization, image pixel data. Apple's Swift Binary Parsing library (apple/swift-binary-parsing) is built entirely on Span types.

### Temporary Allocation

`withTemporaryAllocation(of:capacity:)` / `(byteCount:alignment:)` is the safe successor to `withUnsafeTemporaryAllocation`: same scoped, stack-or-heap temporary storage, but the closure receives an `OutputSpan`/`OutputRawSpan` instead of a raw buffer pointer. It needs the Xcode 27 toolchain, not an OS 27 runtime: it is `@_alwaysEmitIntoClient`, emitted into your binary, and `OutputSpan`/`OutputRawSpan` are back-deployed, so it needs no `@available` gate.

```swift
func fill(keeping capacity: Int) -> Int {
    withTemporaryAllocation(of: Int.self, capacity: capacity) { buffer in
        for i in 0..<capacity { buffer.append(i) }
        return buffer.count     // initialized element count
    }
}
```

### When NOT to Use Span

- **Ownership**: Span can't be stored in a class or struct (a `~Escapable` struct field, like a Span-returning property, needs the experimental `Lifetimes` feature) — use Array for owned data and pass its `.span` to callees, or expose a `withSpan { }` closure
- **Return values**: Span is non-escapable — process in scope, return owned data
- **Long-lived references**: Span lifetime is bound to source — use Array if data must outlive the current scope

---

## Copy-Paste Patterns

### Pattern 1: COW Wrapper

```swift
final class Storage<T> {
    var value: T
    init(_ value: T) { self.value = value }
}

struct COWWrapper<T> {
    private var storage: Storage<T>

    init(_ value: T) {
        storage = Storage(value)
    }

    var value: T {
        get { storage.value }
        set {
            if !isKnownUniquelyReferenced(&storage) {
                storage = Storage(newValue)
            } else {
                storage.value = newValue
            }
        }
    }
}
```

### Pattern 2: Performance-Critical Loop

```swift
func processLargeArray(_ input: [Int]) -> [Int] {
    var result: [Int] = []  // Int elements: Array is as efficient as ContiguousArray
    result.reserveCapacity(input.count)

    for element in input {
        result.append(transform(element))
    }

    return result
}
```

---

## Anti-Patterns

| Anti-Pattern | Problem | Fix |
|---|---|---|
| **Premature optimization** | Complex COW/ContiguousArray with no profiling data | Start simple, profile, optimize what matters |
| **Weak everywhere** | `weak` in a hot path (side-table load on every read) | Use `unowned` when lifetime is guaranteed (see Part 4) |
| **Actor for everything** | Actor isolation on simple counters (a hop per call from outside) | Use lock-free atomics (`Atomic` from the Synchronization module) for simple sync data |

---

## Compiler Performance Hints

The compiler can flag several of the anti-patterns above for you. Build with `-Wwarning PerformanceHints` (off by default) to surface them:

| Hint | Flags | See |
|---|---|---|
| `ExistentialType` | `any P` returns/params forcing heap allocation + dynamic dispatch | Part 5 |
| `ReturnTypeImplicitCopy` | Returning an array/large value that triggers implicit copies | Part 7 |
| `UntypedThrows` | Untyped `throws` (heap-allocates the error box per `throw`) | Part 10 |

```bash
swiftc -Wwarning PerformanceHints …    # surface as warnings
swiftc -Werror PerformanceHints …      # fail the build on them
```

Scope it to hot modules — these patterns are negligible in UI-level code (see Part 5's measure-first note). Diagnostics name the hint as `PerformanceHints::<hint>`.

---

## Code Review Checklist

### Memory Management
- [ ] Large structs (rule of thumb: >64 bytes inline) use indirect storage or are classes
- [ ] COW types use `isKnownUniquelyReferenced` before mutation
- [ ] Collections use `reserveCapacity` when size is known
- [ ] Weak references only where needed (prefer unowned when safe)

### Generics
- [ ] Protocol types use `some` instead of `any` where possible
- [ ] Hot paths use concrete types or `@_specialize`
- [ ] Generic constraints are as specific as possible

### Collections
- [ ] Arrays of class elements that never bridge to `NSArray` use `ContiguousArray`
- [ ] Dictionary keys have efficient `hash(into:)` implementations
- [ ] Lazy evaluation used for short-circuit operations
- [ ] Hot-path `==` on large CoW collections evaluated for the `isTriviallyIdentical(to:)` O(1) fast path (Swift 6.4, SE-0494; `false` ≠ not-equal, fresh-built inputs pessimize — see `axiom-swift (skills/swift-modern.md)`)

### Concurrency
- [ ] Synchronous operations don't use `async`
- [ ] Actor calls are batched when possible
- [ ] Task creation is minimized (batch work per task; a TaskGroup still creates one child task per `addTask`)
- [ ] CPU-intensive work uses `@concurrent` (Swift 6.2)

### Optimization
- [ ] Profiling data exists before optimization
- [ ] Inlining only for small, frequently called functions
- [ ] Memory layout optimized for cache locality (large structs)

---

## Pressure Scenarios

### Scenario 1: "Just make it faster, we ship tomorrow"

**The Pressure**: Manager sees "slow" in profiler, demands immediate action.

**Red Flags**:
- No baseline measurements
- No Time Profiler data showing hotspots
- "Make everything faster" without targets

**Cost Comparison**:
- Premature optimization: work spread over code that isn't the bottleneck, and no baseline to show it helped
- Profile-guided optimization: one profiling session, then work only on the actual bottleneck, with before and after numbers

**How to Push Back Professionally**:
```
"I want to optimize effectively. Let me profile with Instruments first
to find the actual bottleneck. This prevents wasting time on code that's
not the problem."
```

### Scenario 2: "Use actors everywhere for thread safety"

**The Pressure**: Team adopts Swift 6, decides "everything should be an actor."

**Red Flags**:
- Actor for simple value types
- Actor for synchronous-only operations
- Async overhead in tight loops

**Cost Comparison**:
- Actor everywhere: an actor hop (and often a suspension) on every operation, in tight loops too
- Appropriate isolation: hops only where shared mutable state needs them

**How to Push Back Professionally**:
```
"Actors are great for isolation, but they add overhead. For this simple
counter, a lock-free atomic avoids the actor hop entirely. Let's use actors
where we need them—shared mutable state—and avoid them for pure value types."
```

### Scenario 3: "Inline everything for speed"

**The Pressure**: Someone reads that inlining is faster, marks everything `@inlinable`.

**Red Flags**:
- Large functions marked `@inlinable`
- Internal implementation details exposed
- Binary size grows with each inlined copy

**Cost Comparison**:
- Inline everything: Code bloat, larger binary, exposed implementation details
- Selective inlining: actual hotspots optimized, binary size contained

**How to Push Back Professionally**:
```
"Inlining trades code size for speed. The compiler already inlines when
beneficial. Manual @inlinable should be for small, frequently called
functions. Let's profile and inline the 3 actual hotspots, not everything."
```

---

## Real-World Examples

### Example: Generic Specialization

**Problem**: Protocol-based rendering is slow.

**Investigation**:
```swift
// Original - existential overhead
func render(shapes: [any Shape]) {
    for shape in shapes {
        shape.draw()  // Dynamic dispatch
    }
}
```

**Solution**:
```swift
// Specialized generic
func render<S: Shape>(shapes: [S]) {
    for shape in shapes {
        shape.draw()  // Static dispatch after specialization
    }
}

// Or use @_specialize
@_specialize(where S == Circle)
@_specialize(where S == Rectangle)
func render<S: Shape>(shapes: [S]) { }
```

**Result**: static dispatch with no witness-table lookups, for a homogeneous array (heterogeneous shapes still need `any` or an enum — Part 5). Confirm the gain in Time Profiler.

---

## Resources

**WWDC**: 2025-312, 2024-10217, 2024-10170, 2021-10216, 2016-416

**Docs**: /swift/inlinearray, /swift/span, /swift/outputspan

**Skills**: axiom-performance (skills/performance-profiling.md), axiom-concurrency, axiom-swiftui

---
