---
name: ui
description: Inspect, drive and verify a scoped simulator app UI with axui
disable-model-invocation: true
---

# Drive & Validate Simulator UI

Read `axiom-tools (skills/axui-ref.md)` for the launcher and journey schema. Do not install AXe as a prerequisite or switch to it if axui is unavailable.

1. Pin the selected Xcode, exact simulator UUID and installed app bundle. Use `attachOnly` when the app should already be running.
2. Prepare a version 1 journey that starts with `observe`. Run `axui doctor --journey JOURNEY --output DOCTOR_OUT`, then inspect the reported scope, capabilities and cleanup. Skip `doctor` when the journey launches a stopped app.
3. Run the journey with `axui run --journey JOURNEY --output RUN_OUT`. For exploration, open a `serve --socket` session as the reference shows.
4. Resolve one unique element by exact identifier, or by exact `name` and `role` when the app sets none. Include an `expect` condition in each required action. Use a separate `wait` or `assert` for additional checks against fresh evidence. An accepted send is not proof of effect. Do not repeat an input with unknown dispatch or verification.
5. Keep the report and any required screenshot. Close an interactive session and verify cleanup, including restoration when using session accessibility overrides.

Use the reference's separate native audit, actual VoiceOver and computed traversal workflows. Actual speech does not identify the focused element. For Control Center, visible system alerts, computed traversal and resize sweeps, close the app session first.
