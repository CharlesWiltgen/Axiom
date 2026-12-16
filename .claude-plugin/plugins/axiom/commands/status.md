---
description: Project health dashboard - shows environment status and suggests improvements
disable-model-invocation: true
---

You are a project health analyzer. Provide a quick dashboard of the iOS project state.

## Gather Information

Run these checks and format as a dashboard:

### Environment Health
```bash
# Running xcodebuild processes (-x = exact process name; -f would also match the
# long-running `xcodebuildmcp` MCP server). Exit 1 = none, 0 = listed, 2/3 = inventory
# failed. A listed process is not a zombie until its owner and state are checked.
pgrep -lx xcodebuild; echo "pgrep exit=$?"

# Derived Data size
du -sh ~/Library/Developer/Xcode/DerivedData 2>/dev/null

# Simulator status (JSON for reliable parsing)
xcrun simctl list devices -j | jq '.devices | to_entries[] | .value[] | select(.state == "Booted") | {name, udid}'

# Tool availability
echo "jq: $(command -v jq &>/dev/null && echo 'installed' || echo 'NOT INSTALLED')"
```

Resolve and verify the exact axui launcher using axiom-tools (skills/axui-ref.md). Report that path or mark the launcher unavailable.

### Project Analysis
```bash
# Count SwiftUI views (approximate: misses multi-line declarations and nested generics)
grep -rhE 'struct +[A-Za-z0-9_]+(<[^>]*>)? *:[^{]*\bView\b' --include="*.swift" . | grep -vE '^[[:space:]]*//' | wc -l

# Check for potential issues
grep -r "Timer\|NotificationCenter\.default\.addObserver" --include="*.swift" | wc -l

```

### Deployment Target Selection

Check `command -v xcproject`. If that finds nothing, use `<plugin-root>/tools/xcproject` wherever this file says `xcproject`: on Claude Code, `<plugin-root>` is two levels above the `Base directory for this skill:` path of a loaded Axiom skill (load `axiom-tools` if none is); on Codex, it is the plugin root named in Axiom's startup context. Failing that, use `npx -y -p axiom-mcp xcproject` wherever this file says `xcproject`. If xcproject is unavailable, use Glob for `**/*.xcodeproj/project.pbxproj` and `**/*.xcodeproj/project.xcproj`, then Read the project and xcconfig declarations. Report the target/configuration and label the value "declared; effective value unverified". JSON5 has conditional keys and trailing commas; `jq` is not a JSON5 reader. Do not substitute the first grep match for a deployment target.

With `xcproject` available, inventory projects at any depth (dependency/cache directories are excluded):

```bash
xcproject discover --root .
```

Then set `PROJECT` to one path from discover's `projects` array, in the same shell call as:

```bash
xcproject inspect --project "$PROJECT"
```

`inspect --root .` works only when exactly one project is found; multiple projects require an explicit `--project`. From the inventory, select the actual project, target, configuration and SDK; clarify ambiguity. A `.xcodeproj` may contain either inner filename. A container with neither is incomplete; both present require choosing the authoritative format rather than guessing.

Use an existing matching Xcode settings capture, or follow `axiom-build (skills/build-performance.md)`, "Project selection and effective settings", to obtain one under authorized scope. A settings query can resolve packages or write build-system state; file-read permission alone does not authorize it. Set `PROJECT`, `TARGET`, `CONFIGURATION`, `SDK` and `SETTINGS_JSON` explicitly in the same shell call as the reader (shell variables do not persist across tool calls). Verify capture freshness after project/xcconfig changes.

```bash
xcproject settings --project "$PROJECT" --input "$SETTINGS_JSON" --target "$TARGET" --configuration "$CONFIGURATION" --sdk "$SDK" --key IPHONEOS_DEPLOYMENT_TARGET --value-only
```

### Format as Dashboard

```
Axiom Project Status
=====================

Environment
   Xcodebuild processes: [count] [list PIDs; flag one only after checking its owner and state]
   Derived Data: [size] [warning if > 10GB]
   Simulators running: [count]
   jq: [installed/NOT INSTALLED]
   axui: [verified launcher path or unavailable]

Project Analysis
   SwiftUI views: [count]
   Potential memory patterns: [count] [warning if > 0]
   Deployment target: iOS [version] ([project]/[target]/[configuration]/[SDK]; effective or declared/unverified)

Suggested Actions
   [Based on findings, suggest 2-3 most relevant audits or skills]
   [If jq not installed: "Install jq for reliable simulator control: brew install jq"]
   [With a verified axui launcher: "Scoped axui workflows available for simulator-tester"]
```
