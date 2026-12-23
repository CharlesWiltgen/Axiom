# test-failure-analyzer

Diagnoses WHY tests fail, especially intermittent/flaky failures in Swift Testing with focus on async patterns, race conditions, and CI-specific issues.

## How to Use This Agent

**Natural language (automatic triggering):**
- "My tests fail randomly in CI"
- "This test passes locally but fails in CI"
- "I have a flaky test that fails 20% of the time"
- "My Swift Testing tests have race conditions"
- "Test passes individually, fails when run with others"

**Explicit command:**
```bash
/axiom:audit test-failures
```

## What It Does

### Critical (Will Fail)
- **Missing `await confirmation`** – Async callback without proper waiting
- **Missing `@MainActor`** – Tests that call your own `@MainActor` types without `@MainActor` or `await` (a build failure in every Swift mode, not a flake)
- **Test-generated crashes** – A test that crashes the process; the agent reads the `.ips` crash report before the source

### High Priority (Parallel Execution Failures)
- **Shared mutable state** – `static var` in test suites causing race conditions
- **Order-dependent tests** – Tests that only pass in specific order

### Medium Priority (Timing Issues)
- **`Task.sleep` in assertions** – Arbitrary waits that fail in CI
- **Missing `.serialized` trait** – Tests with shared resources run in parallel

### Low Priority (Edge Cases)
- **Date comparisons** – Assertions against a fresh `Date()`, a reference that moves while the test runs

## Example Output

````markdown
# Test Failure Analysis Results

## Summary
- **CRITICAL Issues**: 2
- **HIGH Issues**: 1
- **Flakiness Risk Score**: HIGH

### CRITICAL: Missing `await confirmation`
- `Tests/NetworkTests.swift:45`
  ```swift
  @Test func fetchUser() async {
      var user: User?
      api.fetchUser { user = $0 }
      #expect(user != nil)  // FLAKY!
  }
  ```
  - **Root cause**: Test completes before async callback
  - **Fix**: Run the callback inside `await confirmation { ... }`, bridged with `withCheckedContinuation`; `confirmation` doesn't wait for a callback that fires after its closure returns

### HIGH: Shared Mutable State
- `Tests/CacheTests.swift:12` – `static var testCache`
  - **Root cause**: Parallel tests mutate same collection
  - **Fix**: Use instance property instead
````

## Verification

After fixes, verify stability:
```bash
# XCTest: run in parallel (--num-workers is XCTest-only;
# Swift Testing already runs tests in parallel, in one process, by default)
swift test --parallel --num-workers 8

# Run specific test repeatedly
swift test --filter "TestName" --maximum-repetitions 100
```

## Related

- [testing-auditor](/agents/testing-auditor) – Broader test quality audit
- [swift-testing](/skills/testing/swift-testing) – Swift Testing patterns and best practices
- [testing-async](/skills/testing/testing-async) – Async testing patterns
