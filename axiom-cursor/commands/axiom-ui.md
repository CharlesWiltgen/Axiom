---
name: axiom-ui
description: "Drive and verify simulator UI with Axiom axui"
---

# Drive and Validate Simulator UI

In Cursor, use the native `axui` launcher from a separate Axiom repository checkout at `<axiom-checkout>/.claude-plugin/plugins/axiom/tools/axui`. The Cursor plugin does not bundle it, and there is no Axiom MCP wrapper. Keep the launcher and adjacent archive parts together. Verify the launcher is executable and run its absolute path with `--help`. Substitute that verified absolute path in the examples. Do not use the cached `axiom-cursor/` plugin directory as the checkout root. If the launcher is unavailable, stop UI automation and report the checkout requirement. Do not substitute AXe.

1. Read axiom-tools (skills/axui-ref.md). Select the exact simulator UUID and app bundle ID. Start with a scoped observation and use exact accessibility identifiers for input.
2. Verify transitions with a fresh observation. An accepted dispatch is not a verified effect. Do not replay an input with an unknown outcome. Close the session and check cleanup.
3. For system actions, use the separate display-scoped workflows in the reference. Treat simulator erase, delete, shutdown, and boot as state-changing actions and preserve the user's authorization boundary.
4. If UI automation is unavailable, continue with non-UI simulator and log checks that still answer the request. State which UI checks you could not perform.
