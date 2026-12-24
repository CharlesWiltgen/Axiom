# /axiom:audit swiftui-performance

Scan SwiftUI code for performance anti-patterns that cause frame drops (launches `swiftui-performance-analyzer` agent).

## Usage

```bash
/axiom:audit swiftui-performance
```

## What It Checks

### Critical Impact (Frame Drops)
- **File I/O in body** – Blocking the main thread during render
- **Expensive Formatters** – `DateFormatter` or `NumberFormatter` created and used inside view body, formatting again on every update

### High Impact
- **Image Processing** – Resizing/filtering images inside the body (should be backgrounded)
- **Collection Dependencies** – `.contains`, `.filter`, or `.first(where:)` in the body, so the view updates when any item changes
- **Navigation Performance** – `NavigationPath` recreated in the body, or large values passed through navigation state
- **Heavy Per-Row State** – Decoded images, `Data` or large arrays in `@State` inside lazy rows — memory that grows with rows visited through iOS 26, and state that silently resets when iOS 27 evicts the row

### Medium Impact
- **Lazy Loading** – Missing `LazyVStack`/`LazyHStack` in scroll views
- **Environment Churn** – Per-frame values (scroll offset, gesture state) passed through `.environment`, re-checked by every view that reads them
- **Identity Churn** – `ForEach` identities that change with the data (`id: \.self`, indices, a fresh `.id(...)`), rebuilding rows and resetting their state
- **Timer Leaks** – Timers or observers in views with no cleanup

### Low Impact
- **ObservableObject** – `ObservableObject`/`@Published` where `@Observable` tracks per property

## When to Use
- Scrolling is janky or stutters
- Animations drop frames
- View updates feel sluggish
- Device gets hot during simple usage

## Related
- [/axiom:audit swiftui-nav](./audit-swiftui-nav.md) – Check navigation correctness
- [swiftui-performance](../../skills/ui-design/swiftui-performance.md) – Optimization guide
