# /axiom:audit swiftui-performance

Scan SwiftUI code for performance anti-patterns that cause frame drops (launches `swiftui-performance-analyzer` agent).

## Command

```bash
/axiom:audit swiftui-performance
```

## What It Checks

### Critical Impact (Frame Drops)
- **File I/O in body**: Blocking the main thread during render
- **Expensive Formatters**: `DateFormatter` or `NumberFormatter` created and used inside view body, formatting again on every update

### High Impact
- **Image Processing**: Resizing/filtering images inside the body (should be backgrounded)
- **Collection Dependencies**: `.contains`, `.filter`, or `.first(where:)` in the body, so the view updates when any item changes

### Medium Impact
- **Lazy Loading**: Missing `LazyVStack`/`LazyHStack` in scroll views
- **Environment Churn**: Per-frame values (scroll offset, gesture state) passed through `.environment`, re-checked by every view that reads them
- **Identity Churn**: `ForEach` identities that change with the data (`id: \.self`, indices, a fresh `.id(...)`), rebuilding rows and resetting their state

## When to Use
- Scrolling is janky or stutters
- Animations drop frames
- View updates feel sluggish
- Device gets hot during simple usage

## Related
- [/axiom:audit swiftui-nav](./audit-swiftui-nav.md) – Check navigation correctness
- [swiftui-performance](../../skills/ui-design/swiftui-performance.md) – Optimization guide
