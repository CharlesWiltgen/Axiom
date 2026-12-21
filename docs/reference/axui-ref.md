---
name: axui-ref
description: Axiom's native UI and accessibility CLI for scoped simulator and Mac journeys, audits, VoiceOver checks, dialogs, and simulator resize sweeps
---

# axui Reference

Use axui to inspect and exercise a specific app on an iOS simulator or in a Mac window. It doesn't work with physical devices. Axiom's native CLI saves the evidence behind each check, including whether input was sent, the expected change was observed, and the session cleaned up.

## When to Use This Reference

- Observe an app, then interact with a uniquely identified control and check what changed.
- Test a simulator app with temporary accessibility settings, run a native audit, or verify computed traversal order.
- Read live VoiceOver speech or request one relative move on a supported simulator.
- Respond to a visible system dialog, verify Control Center, or test a supported simulator at several window sizes.

## Example Prompts

- "On this simulator, tap `submitOrder` and verify that the confirmation appears."
- "Run a native accessibility audit on this screen and show me the findings."
- "Save this screen's computed VoiceOver traversal so I can check it after the change."
- "Move the live VoiceOver cursor forward once and tell me what it says."

## What's Covered

### Sessions and input

- Explicit simulator UUID and app bundle, or Mac process ID and window ID
- Journey files, attach-only checks, and interactive sessions over a private socket or stdio
- Screen observations, exact selectors (identifier, or name and role), and captured evidence
- Waits and assertions on either platform
- Touch, keyboard input, and bounded scroll searches on simulators
- Native accessibility press on the selected foreground Mac window
- Dispatch, effect verification, and cleanup in the report

### Accessibility

| Check | Evidence |
| --- | --- |
| Native audit | Findings from XCTest on the scoped simulator app |
| Actual VoiceOver | Speech returned by XCTest on an already-speaking, supported iOS 27 or later simulator. Not available on iPhone Duo |
| Computed traversal | An ordered sequence built from the foreground app's accessibility tree, with save and compare commands |
| Temporary settings | The test state and restoration of the original settings when the session closes |

Speech is not proof of which element has focus. To identify a named focused element, use independent VoiceOver-specific evidence or verify it manually. Older runtimes that cannot supply actual speech report it as unsupported. Computed traversal never substitutes for a request to read speech.

### Separate simulator workflows

- App-scoped permission grants and display-scoped responses to visible system dialogs
- Control Center on a supported iPhone or iPad simulator. Use the integrated display UUID on iOS 27.3 or legacy `main` on iOS 26.5, and verify the overlay independently.
- Resize sweeps with effective sizes, display-specific captures, and restoration checks

## Availability

The Claude Code and full Codex plugins include axui for Apple Silicon Macs running macOS 26 or later. Pi uses the launcher in its Git-installed checkout or a verified link on `PATH`. Cursor needs the launcher in a separate Axiom checkout. Skills-only and MCP-only installs don't include the executable. There is no axui MCP wrapper. Keep the launcher and its archive parts together. AXe is not required.

## Documentation Scope

This page documents the `axui-ref` skill in the `axiom-tools` suite. The skill includes the CLI syntax, journey fields, and evidence checks in full.

- For UI checks on a physical iPhone or iPad, see [UI Testing](/skills/ui-design/ui-testing), which runs on the device.
- For device lifecycle, named display captures, or persistent simulator settings, see [Device Control](/reference/device-control-ref).

## Related

- [/axiom:ui](/commands/testing/ui) – Start a guided UI or accessibility check.
- [simulator-tester](/agents/simulator-tester) – Set up a simulator scenario and collect evidence across UI checks, logs, and captures.
- [Tools](/tools/) – Find Axiom's build, console, project, profiling, and crash diagnostics.
- [Migrating from xcui](/reference/xcui-ref) – Find the replacement for older simulator scripts.
