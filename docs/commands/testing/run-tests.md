# /axiom:run-tests

Run XCUITests and parse results using the test-runner agent.

## Command

```bash
/axiom:run-tests [scheme] [target]
```

## What It Does

1. **Discover schemes** – Finds available test targets in the project
2. **Run tests** – Executes xcodebuild test with proper configuration
3. **Parse results** – Extracts structured data from .xcresult bundles
4. **Report failures** – Shows failure messages with file:line locations
5. **Export attachments** – Saves each failed test's attachments, such as the app's UI hierarchy, a failed query's description, a screen recording, and any screenshot the test attached

## When to Use

- You want to run UI tests and see what failed
- You need to run a specific test scheme or class
- You want to export a failed test's attachments from a test run

## Related

- [test-runner](/agents/test-runner) – The agent that runs and reports test results
- [test-debugger](/agents/test-debugger) – Closed-loop debugging that fixes failing tests
- [xctest-automation](/skills/testing/xctest-automation) – Writing and stabilizing the XCUITests this command runs
