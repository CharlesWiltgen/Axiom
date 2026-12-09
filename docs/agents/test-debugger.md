# test-debugger

Closed-loop test debugging — analyzes test failures, suggests fixes, and re-runs the tests, up to 3 times before handing back to you. Combines test-runner with failure analysis.

## How to Use This Agent

**Natural language (automatic triggering):**
- "My LoginTests are failing, help me fix them"
- "Debug why testCheckout keeps timing out"
- "Fix my flaky UI tests"

**Explicit command:** Use natural language ("fix my failing tests") to trigger test-debugger. The `/axiom:run-tests` command invokes test-runner for execution only — test-debugger adds the fix-and-retry loop.

## What It Does

1. **Run failing tests** – Executes xcodebuild test for the specified target
2. **Analyze failures** – Parses .xcresult bundles for error details, and symbolicates any crash report the run produced first
3. **Suggest fixes** – Identifies root cause using the app's exported UI hierarchy, logs, and patterns; when the hierarchy shows the app never rendered the element, reports an app bug instead of rewriting the test
4. **Apply fixes** – Edits code one change at a time, after you confirm each
5. **Re-run tests** – Verifies each fix, repeating up to 3 times before handing back to you

## Related

- [test-runner](/agents/test-runner) – Runs tests and reports results without changing code; `/axiom:run-tests` launches it
- [test-failure-analyzer](/agents/test-failure-analyzer) – Diagnoses why a flaky test fails by reading the code, without running it
- [swift-testing](/skills/testing/swift-testing) – Modern Swift Testing framework patterns
- [ui-testing](/skills/ui-design/ui-testing) – XCUITest patterns and condition-based waiting
- [testing-async](/skills/testing/testing-async) – Async test patterns with confirmation
