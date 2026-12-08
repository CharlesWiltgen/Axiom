---
name: xcode-mcp-ref
description: Tool parameters, return shapes, and build-specific behavior for Xcode's MCP server, verified against the Xcode 27.3 RC
---

# Xcode MCP Tool Reference

Reference for Xcode's Model Context Protocol server, which lets an AI assistant drive Xcode directly. Covers both tool surfaces of the Xcode 27.3 RC (27C47, server version 25540), which lists the same tools as 27.3 beta 2: 51 from the headless service and 58 when attached to a running Xcode window. It keeps the tools and fields that Xcode 27.0 through 27.3 beta 1 serve.

## When to Use This Reference

Use this reference when:
- Looking up the exact parameter list for a specific MCP tool
- Checking the return-shape contract for `BuildProject`, `RunAllTests`, `RenderPreview`, or any other tool
- Verifying which parameters are required versus optional
- Working out why a call failed with `workspaceIdentifier is required for this action`
- Choosing between near-equivalent tools (`RunAllTests` vs `RunSomeTests`, `GetBuildLog` vs `XcodeRefreshCodeIssuesInFile`, `StringCatalogReadMetadata` vs `StringCatalogTranslationContext`)
- Bootstrapping a headless session — opening, creating, or listing workspaces
- Wondering why a tool you expected is missing from `tools/list`
- Checking what changes in the Xcode 27.3 betas: the two tool surfaces and their identifiers, the redesigned String Catalog tools, code coverage, build-setting filters, and simulator-only device interaction

## Example Prompts

- "What parameters does BuildProject take?"
- "What does GetBuildLog return?"
- "How do I open a project when Xcode isn't running?"
- "What's the difference between RunSomeTests and RunAllTests?"
- "Why does my tool call say workspaceIdentifier is required when only one project is open?"
- "Why can't I find DocumentationSearch in the tool list?"
- "Why don't I see XcodeRead and XcodeUpdate?"
- "Why does this tool want a tabIdentifier?"
- "How do I list the untranslated strings in my String Catalog?"
- "How do I get code coverage from my last test run?"
- "What does XcodeNewProject need — projectName or productName?"
- "How do I choose a RenderPreview destination or render an interactive preview?"
- "Where did previewSnapshotPath go in RenderPreview's output?"
- "How do I add App Transport Security settings with AddInfoPlist?"
- "Does XcodeMakeDir create a group or a folder?"
- "Which LLDB commands does InvokeDebuggerCommand recommend for inspecting variables?"
- "How do I fetch just a few build settings with GetTargetBuildSettings instead of the whole dump?"
- "Can the device-interaction tools still drive a physical device on Xcode 27.3?"

## What's Covered

### Workspaces & projects
`XcodeListWindows` (attached), `XcodeListWorkspaces`, `XcodeOpenWorkspace`, `XcodeCloseWorkspace`, `XcodeNewProject`, `XcodeListTemplates`, `XcodeNewTarget`, `XcodeListTargets`

### File operations
`XcodeRM`, `XcodeRead`, `XcodeWrite`, `XcodeUpdate`, `XcodeGlob`, `XcodeGrep`, `XcodeLS`, `XcodeMakeDir`, `XcodeMV`, `XcodeGetCurrentFile`, and which of them each Xcode 27.3 beta 2 surface lists

### Build
`BuildProject`, `GetBuildLog`, `XcodeRefreshCodeIssuesInFile`, `XcodeListNavigatorIssues` (attached), `GetTargetBuildSettings` (with `buildSettingNames` and `notFound` on the Xcode 27.3 beta), `UpdateTargetBuildSetting`, `GetFileCompilerFlags`, `UpdateFileCompilerFlags`

### Run & debug
`RunProject`, `StopProject`, `GetConsoleOutput`, `InvokeDebuggerCommand`, `RunCodeSnippet`

### Testing
`GetTestList`, `RunAllTests`, `RunSomeTests`, `GetCodeCoverage` (from Xcode 27.3 beta 2), `XcodeListTestPlans`, `XcodeSwitchTestPlan`

### Schemes & run destinations
`XcodeListSchemes`, `XcodeSwitchScheme`, `XcodeListRunDestinations`, `XcodeSwitchRunDestination`

### Previews
`RenderPreview`, `displayMode`, `snapshotDelay`, `preferredRenderDestination`, `snapshot.path`, `supportedOverrides`, `renderedDestination.identifier`, `groupItems`, `producibleOutputsByMode` (Xcode 27.3 beta), `previewVariantGroups` and multi-select `previewVariantOverrides` (Xcode 27.3 RC), field names by build

### Device interaction
`DeviceInteractionStartSession`, `DeviceInteractionStartWorkspaceSession`, `DeviceInteractionInstallAndRun`, `DeviceInteractionSynthesize`, `DeviceInteractionEndSession`, and the Xcode 27.3 beta's move to simulator-only sessions and a hinge-angle command for foldable devices

### Crash & field diagnostics
`GetTopCrashIssues`, `GetCrashIssueLogs`, `GetTopFieldPerformanceIssues`, `GetFieldPerformanceIssueLogs`

### Localization & string catalogs
`LocalizationPlanner`, `LocalizationStatus`, `StringCatalogRead`, `StringCatalogReadMetadata`, `StringCatalogTranslationContext`, `StringCatalogWriteTranslation`, `StringCatalogWriteStrings`, the Xcode skills these tools require, and the older `StringCatalogContext` and `StringCatalogEdit` (27.3 beta 1 and earlier)

### Project configuration
`AddEntitlement`, `AddInfoPlist` (including the `dictionary` value type on Xcode 27.2)

### Xcode messages
`XcodeMessageSend` (from Xcode 27.3 beta 2)

### Documentation
`DocumentationSearch` (absent in Xcode 27.2 beta 2)

Each tool entry adds notes on caveats that Apple's schema descriptions bury, among them the word "test" being forbidden in `RunCodeSnippet`'s `purpose`, `XcodeRM` moving files to the Trash by default, `XcodeListTemplates` truncating to 100 of 193 templates, and `GetTestList` capping inline output at 100 tests. The full reference also covers `XcodeMakeDir`'s choice between a synchronized folder and a classic group, preview-destination selection, the debugger-command recommendations added in 27.2 beta 2, and the `GetCodeCoverage` tool that 27.2's prerelease notes announced but that first appears in Xcode 27.3 beta 2.

## Two Things That Trip Everyone Up

**The tools depend on the build and the surface.** From Xcode 27.3 beta 2 (and on the RC), Xcode serves two. The headless service lists 51 tools. Attached to a running Xcode window, the bridge lists 58, adding the file and window tools but not the workspace-opening ones. With the headless server running, a plain `xcrun mcpbridge` connection reached the headless service even with a project open in Xcode; setting `MCP_XCODE_PID` to Xcode's process ID reached the window. Check the live list before calling a tool. A shorter list alone doesn't mean a workspace or approval problem.

**Always pass the workspace identifier.** The headless surface takes `workspaceIdentifier`, from `XcodeOpenWorkspace` or `XcodeListWorkspaces`. The attached surface takes `tabIdentifier`, from `XcodeListWindows`. From 27.0 through 27.3 beta 1 only `XcodeCloseWorkspace` listed `workspaceIdentifier` as required, but other tools still demanded it, even with a single workspace open. The error names the valid identifiers, so a missed one costs a round trip rather than a wrong-target write. Code written for one surface breaks on the other.

## Documentation Scope

This page documents the `xcode-mcp-ref` reference skill (in the `axiom-xcode-mcp` suite). For setup and connection guidance, including the headless server, see [Xcode MCP Setup](/skills/xcode-mcp/xcode-mcp-setup). For workflow patterns (workspace bootstrap, BuildFix loop, TestFix loop), see [Xcode MCP Tools](/skills/xcode-mcp/xcode-mcp-tools).

## Related

- [Xcode Debugging](/skills/debugging/xcode-debugging) – Environment diagnostics outside MCP (Derived Data, zombie `xcodebuild` processes), for when the problem is the Xcode environment rather than a tool call
- [Apple Documentation Access](/skills/integration/apple-docs) – The for-LLM guides bundled inside Xcode, a separate resource from the `DocumentationSearch` tool and the fallback when that tool is missing
- [Device Control](/reference/device-control-ref) – Drives simulators and devices from the command line without MCP
