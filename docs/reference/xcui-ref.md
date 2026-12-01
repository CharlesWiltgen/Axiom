# Migrating from xcui

Axiom replaced its simulator UI command `xcui` with [axui](/reference/axui-ref). Older scripts need to change. axui uses explicit app or display targets and native workflows, with no AXe dependency.

## Command Map

| xcui | axui |
|---|---|
| `wait --for-element`, `--gone`, `--idle` | `wait` step with `present` or `absent`; `waitForStability` step |
| `assert` | `assert` step |
| `tap`, `type`, `swipe`, `slider`, `drag`, `button`, `key` | `act` step |
| `screenshot` | Screenshot in an `observe` capture, or `devicectl` named capture |
| `a11y set` | `setup.accessibilityOverrides` |
| `a11y reset` | Closing a session restores its overrides; reset persistent settings with `devicectl` ([Device Control](/reference/device-control-ref)) |
| `dialog accept`, `dialog dismiss` | `dialog respond` with the button to press |
| `dialog pregrant` | `setup.pregrants`, or `simctl privacy` |
| `voiceover traverse`, `voiceover assert` | `voiceover computed traverse`, `voiceover computed assert` |
| `resize sweep` | `resize sweep` with explicit `--udid`, `--bundle-id`, and `--output` |

## Where to Start

- To wait for a control, interact with it, or assert a state, use an app-scoped journey.
- To inspect accessibility, choose a native audit, actual spoken output on a supported simulator, or computed traversal. Each yields different evidence.
- To respond to a visible system dialog or open Control Center, target the display explicitly.

Ask your assistant to migrate the behavior your script verifies. Use [/axiom:ui](/commands/testing/ui) to run the replacement workflow and check its report.
