---
name: run-tests
description: Run XCUITests and parse results using the test-runner agent
disable-model-invocation: true
argument-hint: "[scheme] [test-class-or-method]"
allowed-tools: Task
---

# Run Tests Command

Runs XCUITests using the test-runner agent.

## Usage

```
/axiom:run-tests [scheme] [target]
```

## Examples

```
/axiom:run-tests
/axiom:run-tests MyApp
/axiom:run-tests MyApp MyAppUITests/LoginTests
/axiom:run-tests MyApp MyAppUITests/LoginTests/testLoginWithValidCredentials
```

## Instructions

Launch the test-runner agent to:

1. **Discover schemes** if not provided
2. **Run tests** with the specified scheme/target
3. **Parse results** using xcresulttool
4. **Export failure attachments** (UI hierarchy, query descriptions, recordings)
5. **Provide analysis** with actionable fixes

<Task>
subagent_type: axiom:test-runner
prompt: |
  Arguments (scheme, then test class or method; may be empty): $ARGUMENTS

  If the user provided a scheme argument, run the UI tests for that scheme.
  If the user also provided a target argument, limit the run to that test class or method.
  If the user did not provide a scheme argument, discover available test schemes and run UI tests. Ask which scheme to use if multiple are available.

  After running tests:
  1. Parse results with xcresulttool
  2. Export failure attachments
  3. Analyze failures and provide specific fixes
  4. Show how to rerun just the failing tests
</Task>
