# /axiom:ui

Drive or inspect a scoped UI with axui. Use the command to check a simulator app without adding a test target to your project. For a specific Mac window, use the [axui reference](/reference/axui-ref).

## What It Does

- Confirms the launcher works and identifies the app and surface before sending input.
- Reads the current UI and locates controls by an exact accessibility identifier, or by exact name and role when there is none.
- Sends supported input and waits for an explicit change, such as the appearance of a confirmation view.
- Runs separate native audit, VoiceOver, permission dialog, and Control Center workflows on supported simulators.
- Reports the observed result, any input it could not verify, and whether the session cleaned up.

## Usage

```
/axiom:ui
```

Then describe the target and the result you expect. For example, "On my test simulator, open Settings in `com.example.app` and verify that the account row appears." Your assistant may ask for the simulator or app if the target is unclear.

For a visual change, ask for a before-and-after capture of the same surface. A report that the command accepted input does not prove the UI changed.

## Related

- [axui Reference](/reference/axui-ref) – Native UI workflows, evidence, and tool availability.
- [simulator-tester](/agents/simulator-tester) – An agent that sets up scenarios and verifies behavior across UI, screenshots, and logs.
- [/axiom:test-simulator](/commands/testing/test-simulator) – Scenario setup for location, push, and deep links.
