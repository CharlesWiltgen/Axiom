---
name: audit-testing
description: Scan test suites for flaky patterns, slow tests, Swift Testing migration opportunities, quality issues
---

# /axiom:audit testing

Scan test code for patterns that cause flakes, slow CI, or weak coverage — and surface migration opportunities from XCTest to Swift Testing.

## What This Command Does

Launches the **testing-auditor** agent to find tests that pass locally but fail in CI, tests that take too long, and tests that pass without actually verifying anything meaningful.

## What It Checks

1. **Flaky patterns** – `sleep()` calls, time-based waits, shared mutable state across tests, ordering dependencies
2. **Slow tests** – unit tests that launch a host app they don't need, logic tested in the app target instead of a Swift package, unit-style tests in the UI test target
3. **Swift Testing migration** – `XCTestCase` patterns that would simplify under `@Test` / `@Suite` / `#expect`
4. **Quality issues** – tests with no assertions, overly long `setUp`, force unwraps that turn a failure into a crash
5. **Concurrency issues** – `XCTestCase` subclasses under MainActor default isolation, tests touching `@MainActor` types without isolation or `await`

## Usage

```
/axiom:audit testing
```

In Cursor and Pi the command is `/axiom-audit testing`. In Codex, ask for the `axiom-audit-testing` skill. You can also just ask your assistant to check your test suite for flaky or slow tests.

## Related

- [testing-auditor](/agents/testing-auditor) – The agent that powers this command
- [audit-test-failures](/commands/testing/audit-test-failures) – Diagnose one failing test rather than surveying the suite
