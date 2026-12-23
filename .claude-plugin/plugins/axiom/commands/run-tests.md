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
  {{#if args.scheme}}
  Run the UI tests for scheme "{{args.scheme}}"{{#if args.target}} targeting {{args.target}}{{/if}}.
  {{else}}
  Discover available test schemes and run UI tests. Ask which scheme to use if multiple are available.
  {{/if}}

  After running tests:
  1. Parse results with xcresulttool
  2. Export failure attachments
  3. Analyze failures and provide specific fixes
  4. Show how to rerun just the failing tests
</Task>
