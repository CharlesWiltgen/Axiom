
# Xcode MCP Tool Workflows

**Core principle**: Xcode MCP gives you programmatic IDE access. Use workflow loops, not isolated tool calls.

## Workspace Targeting (Critical Foundation)

**Read `tools/list` first: the identifier depends on the surface.** Xcode 27.3 beta 2 serves two:

| Surface | Identifier | Get it from |
|---|---|---|
| Headless service | `workspaceIdentifier` | `XcodeListWorkspaces`, or `XcodeOpenWorkspace`'s return |
| Attached to a running Xcode window | `tabIdentifier` | `XcodeListWindows` |

Measured on 27.3 beta 2: with the headless server running, plain `xcrun mcpbridge` reached the
headless service even while a project was open in Xcode; `MCP_XCODE_PID=<Xcode pid>` reached the
window. Don't assume either identifier — use the one the listed schemas take. The captures from
beta 6 through 27.3 beta 1 (headless) showed `workspaceIdentifier` only.

```
1. XcodeListWorkspaces (headless) or XcodeListWindows (attached) → identifiers and paths
2. Match the path to your project
3. Pass that identifier on every subsequent tool call
```

Real output — the identifier is a readable slug, not a UUID:

```
* workspaceIdentifier: workspace-Gxw7GRzGoI, workspacePath: /path/to/MyApp.xcodeproj
```

**It is required even when only one workspace is open.** From 27.3 beta 2 (27C5035i) every tool
that takes either identifier lists it in `required`. Through 27.3 beta 1 only `XcodeCloseWorkspace` did, so it
looked optional — it wasn't. Pass the identifier, not a workspace path. Calling `XcodeListSchemes` with no
arguments against a single open workspace returns:

```
Error: workspaceIdentifier is required for this action. Choose from the following open
workspaces, or open one with XcodeOpenWorkspace:
* workspaceIdentifier: workspace-Gxw7GRzGoI, workspacePath: /path/to/MyApp.xcodeproj
```

The error is self-documenting — it names the valid identifiers — so a missed identifier costs
one round trip, not a silent wrong-target write.

**Cache the mapping** for the session. Only re-fetch if a call reports an unknown identifier,
or you opened/closed a workspace.

The workflows below write `workspaceIdentifier`; on the attached surface pass `tabIdentifier` instead.

## Workspace Bootstrap (Headless)

Under the Xcode 27 headless server there may be no workspace open at all, and no human to open
one. `XcodeListWorkspaces` returning `No workspaces are currently open.` is a normal starting
state, not an error.

```
1. XcodeListWorkspaces → empty?
2a. Existing project → XcodeOpenWorkspace(path: "/abs/path/MyApp.xcodeproj")
2b. New project     → XcodeListTemplates(kind: "project", platformFilter: ["ios"]) → XcodeNewProject(...) → XcodeOpenWorkspace(path: <returned projectPath>)
3. Use the workspaceIdentifier from XcodeOpenWorkspace (or from step 1 if already open) for everything after
```

`XcodeOpenWorkspace` takes an **absolute** path to a `.xcworkspace` or `.xcodeproj` (not a
`Package.swift`) and returns the session context in one call:

```json
{"activeRunDestination":"My Mac","activeScheme":"HeadlessProbe",
 "workspaceIdentifier":"workspace-Gxw7GRzGoI","workspacePath":"/path/to/HeadlessProbe.xcodeproj"}
```

`XcodeNewProject` requires `templateIdentifier`, `productName`, and `destinationPath` — note
`productName`, not `projectName`, and `destinationPath`, not `outputPath`. Wrong names return
`The data couldn't be read because it is missing.` Discover templates with `XcodeListTemplates`,
which truncates inline results to 100 of 193 and writes the full list to a temp file whose path
it returns; inline `options` arrays are empty until you pass a filter or `templateIdentifier`.

`XcodeCloseWorkspace` releases the session when you're done.

## Workflow: BuildFix Loop

Iteratively build, diagnose, and fix until the project compiles.

```
1. BuildProject(workspaceIdentifier)
2. Check buildResult — if success, done
3. GetBuildLog(workspaceIdentifier, severity: "error") → project-wide diagnostics
4. XcodeRefreshCodeIssuesInFile(workspaceIdentifier, filePath) → per-file detail where needed
5. Patch each diagnostic with your own file-edit tool
6. Go to step 1 (max 5 iterations)
7. If same error persists after 3 attempts → fall back to axiom-build (skills/xcode-debugging.md)
```

**Filter the build log server-side**: `GetBuildLog` takes `severity` (`remark`, `warning` or
`error`, the default, meaning that level and above), `pattern` (regex against the message, task
description, command line and console output) and `glob` (issue path or build-task location).

**Project-wide vs per-file**: `GetBuildLog` is the project-wide diagnostics source.
`XcodeRefreshCodeIssuesInFile` **requires** `filePath` and returns current compiler diagnostics
for that one file — use it to re-check a file you just patched without a full rebuild.

**When to fall back to `axiom-build (skills/xcode-debugging.md)`**: When the error is environmental (zombie processes, stale Derived Data, simulator issues) rather than code-level. MCP tools operate on code; environment issues need CLI diagnostics.

## Workflow: TestFix Loop

Fast iteration on failing tests.

```
1. GetTestList(workspaceIdentifier) → discover available tests
2. RunSomeTests(workspaceIdentifier, tests: [{targetName, testIdentifier}, ...])
3. Parse failures → identify code to fix
4. Patch the code with your own file-edit tool
5. Go to step 2 (max 5 iterations per test)
6. RunAllTests(workspaceIdentifier) as final verification
7. GetCodeCoverage(workspaceIdentifier, target?, files?, symbols?) if coverage matters
```

**`GetCodeCoverage` is listed from 27.3 beta 2 (27C5035i)**; absent through 27.3 beta 1 despite
the 27.2 prerelease notes. It only reads the most recent test result — it never runs tests or
changes coverage settings. Empty data most likely means the tests never ran (build or launch
failure); check that before concluding coverage is off. `overallCoverage` is a 0–1 fraction;
per-function numbers are in the file at `fullReportPath`. On builds without it, use
`xcrun xccov view --report` on the `xcresultBundlePath` that `RunAllTests` returns.

**Why `RunSomeTests` first**: Running a single test takes seconds. Running all tests takes minutes. Iterate on the failing test, then verify the full suite once it passes.

**`tests` is an array of specifiers**, each with `targetName` and `testIdentifier` — not bare
test names. Source them from `GetTestList`.

**`GetTestList` caps inline output at 100 tests** and writes the complete list to
`fullTestListPath` in grep-friendly form. On a large suite, grep that file for `TEST_TARGET`,
`TEST_IDENTIFIER`, or `TEST_FILE_PATH` rather than assuming the inline list is everything.

**Parsing test results**: Read `counts.failed`, then each `results[]` entry's `state` and `errorMessages` (plain strings). `results` lists failures first and truncates at 100; `fullSummaryPath` holds the complete summary.

## Workflow: PreviewVerify

Render SwiftUI previews and verify UI changes visually.

```
1. RenderPreview(workspaceIdentifier, sourceFilePath, previewDefinitionIndexInFile: 0) → image path
2. Review the rendered image for correctness
3. If making changes: edit with your own file tool → RenderPreview again
4. Compare before/after for regressions
```

**Use cases**: Verifying layout changes, checking dark mode appearance, confirming Liquid Glass effects render correctly.

**Read the image path from the build's output schema.** From the Xcode 27.2 RC (27B48), the tool returns it as
`snapshot.path` and groups every supported override under `supportedOverrides`
(`canvasControls`, `localizations`, `previewVariants`, `renderDestinations`, `displayModes`).
Earlier 27 builds return `previewSnapshotPath` and top-level `supportedLocalizations`,
`supportedPreviewVariantOverrides`, and `supportedCanvasControlOverrides` — a client reading
the old names finds no snapshot path or override lists from the 27.2 RC on. The per-build table is in
`axiom-xcode-mcp (skills/xcode-mcp-ref.md)`.

`RenderPreview` also takes `previewLocalizationOverride` (a locale identifier), `previewVariantOverrides`, and `previewCanvasControlOverrides` — use values returned by a previous invocation rather than guessing (from the 27.3 RC, a multi-select variant group takes a list and child groups such as iPhone Duo's Inner Display Partially Open are listed; see `previewVariantGroups` in `axiom-xcode-mcp (skills/xcode-mcp-ref.md)`), and don't run calls in parallel while passing a localization override. Default `timeout` is 120s.

### Capture an Interactive Preview (Xcode 27.2 RC and Later)

Xcode 27.2 (from the RC) adds `displayMode`: `static` (the default) captures a static snapshot;
`interactive` runs the preview, then captures it after `snapshotDelay` seconds. Pass only a
mode listed in a prior call's `supportedOverrides.displayModes`. `snapshotDelay` is an
integer, counts against `timeout`, and must be at least 0 and less than `timeout`, or the
call fails. Builds before the 27.2 RC have neither input.

### Choose a Render Destination

**Check the live schema first.** From the Xcode 27.2 RC, destinations are in
`supportedOverrides.renderDestinations`; 27.2 beta 2 (27B5028f) returns them in
`availableRenderDestinations`. Both accept `preferredRenderDestination`. The 27.1 RC
(27A9275) has neither; use automatic rendering on that build.

First call `RenderPreview` without a preference. Use your project's workspace identifier
and source path in both examples:

```json
{
  "workspaceIdentifier": "workspace-Gxw7GRzGoI",
  "sourceFilePath": "MyApp/ContentView.swift",
  "previewDefinitionIndexInFile": 0
}
```

If destinations are returned, select an entry and use its exact `identifier` in a subsequent
`RenderPreview` call for the same active scheme. Replace the placeholder below with that
returned identifier:

```json
{
  "workspaceIdentifier": "workspace-Gxw7GRzGoI",
  "sourceFilePath": "MyApp/ContentView.swift",
  "previewDefinitionIndexInFile": 0,
  "preferredRenderDestination": {
    "identifier": "identifier-from-renderDestinations"
  }
}
```

You can also constrain `platformName`, `deviceModelName`, and `systemVersion` using returned
values; all specified fields must match. If destinations are unavailable, keep automatic
selection. The schema specifies automatic fallback plus an `errors` message when a preference
matches nothing. On every 27.2 build (beta 2, RC, release) `errors` is required by the output schema, and when the
optional `renderedDestination` object is present it includes a required `identifier`. Compare
that identifier with the selection and inspect errors to confirm the result.

For argument-based previews on 27.2 builds, `groupItems` (under
`supportedOverrides.canvasControls` on the RC and release, `supportedCanvasControlOverrides` on beta 2)
contains objects with required integer `index` and optional string `title`. Use the returned
`index` as `previewCanvasControlOverrides.groupItemIndex`; titles can repeat. The group-items
array can be omitted when the control is unavailable. The 27.1 RC declares integer entries
instead.

## Workflow: Debugger Inspection

Start with a debugger-attached process (`RunProject` with `attachDebugger: true` if needed).
Use `InvokeDebuggerCommand` with `command: "process status"` to check the process state before
issuing commands that require it to be stopped, unless that state is already known.
From 27.2 beta 2 the tool's description recommends `p` or `v` for variable inspection. Use `po` or
`expression` when you need function calls, casts, or arithmetic. These are LLDB commands
inside the `command` parameter, not additional MCP tools.

## Workflow: IssueTriage

Collect diagnostics from the build, then drill into individual files.

```
1. GetBuildLog(workspaceIdentifier, severity: "error") → project-wide errors
2. Widen to warnings once errors are clear; narrow with pattern or glob
3. For a specific file: XcodeRefreshCodeIssuesInFile(workspaceIdentifier, filePath)
   Attached on 27.3 beta 2: XcodeListNavigatorIssues(tabIdentifier, severity) shows the Issue
   Navigator, including package-resolution issues; `vitality: stale` may already be fixed
4. Fix errors first, rebuild, re-check
```

**Why this over grep-for-errors**: these are Xcode's live compiler diagnostics — type-check errors, missing imports, and constraint issues that only the compiler frontend surfaces — with severity filtering applied before the response is built.

## Workflow: DocumentationSearch

Query Apple's documentation corpus through MCP.

```
1. DocumentationSearch(query, frameworks: ["SwiftUI"]) → documentation results
2. Cross-reference with axiom-apple-docs for bundled Xcode guides
```

**Check that the tool is listed before calling it.** The server advertises
`capabilities.tools.listChanged: true`, and 27.2 beta 2 (27B5028f) leaves this tool out (per-build
lists: `axiom-xcode-mcp (skills/xcode-mcp-ref.md)`). A shorter list alone does not
establish a workspace or approval problem. Re-list and check the selected Xcode/build and
`xcrun mcp-server status`. When the tool is unavailable, use `axiom-apple-docs` for bundled
guides and SDK-first Apple documentation research.

`query` is required; `frameworks` is an optional array that scopes the search (all frameworks if omitted). Matching is semantic, not keyword.

**Note**: `DocumentationSearch` searches Apple's online documentation and WWDC transcripts. For the 20 for-LLM guides bundled inside Xcode, use `axiom-apple-docs` instead.

## File Operations

**Your own file tools work on every build and surface** — read, search, create and edit project
files with them, then use `BuildProject` or `XcodeRefreshCodeIssuesInFile` for diagnostics. That
keeps a workflow independent of which surface the bridge reached.

**On 27.3 beta 2 the Xcode file tools are attached-only.** `XcodeRead`, `XcodeWrite`,
`XcodeUpdate`, `XcodeGlob`, `XcodeGrep`, `XcodeLS`, `XcodeMakeDir` and `XcodeMV` are listed on the
attached surface (with `tabIdentifier`) and absent from the headless one; through 27.3 beta 1 they
were on every surface. `XcodeRM` is on both. Use them only when the live `tools/list` shows them.

| Operation | Tool | Notes |
|-----------|------|-------|
| Read | `XcodeRead` | Xcode's project view, including generated files and resolved packages |
| Active editor file and selection | `XcodeGetCurrentFile` | Attached only (27.3 beta 2) |
| Create or overwrite | `XcodeWrite` | Adds the file to the project. Overwrites an existing file wholesale — never use it to edit |
| Edit | `XcodeUpdate` | `oldString`/`newString`, one replacement unless `replaceAll: true` |
| Find files / search contents / list | `XcodeGlob` / `XcodeGrep` / `XcodeLS` | Project-relative paths |
| Create directory | `XcodeMakeDir` | Synchronized folder by default; `directoryKind: "group"` (27.2) for a classic group |
| Move or rename | `XcodeMV` | Destructive — confirm first; may break references |
| Delete | `XcodeRM` | Moves to Trash by default (`deleteFiles: true`) — confirm every call |

A new file in a synchronized (buildable) folder joins its target on its own. One in a classic group
does not; without `XcodeWrite` (headless), tell the user rather than hand-editing `project.pbxproj`.

## Workflow: Localize with String Catalogs (Xcode 27.3 beta 2+)

Redesigned in 27.3 beta 2 (27C5035i); parameters are in `axiom-xcode-mcp (skills/xcode-mcp-ref.md)`.

**Load Xcode's skills first — the tool descriptions say MUST.** `LocalizationPlanner` requires
`xcode-integration:translation-coordinator`; `StringCatalogTranslationContext` and
`StringCatalogWriteTranslation` require `xcode-integration:translation`. They are not exported
by `xcrun agent skills export`. Read them from
`<Xcode.app>/Contents/PlugIns/IDEXCStringsSupport.framework/Resources/Skills/<name>/SKILL.md.packaged`
(`xcode-select -p` gives `<Xcode.app>/Contents/Developer`).

**Two roles.** The coordinator (you) never translates and never reads the style guide. It
prepares, surveys, fetches keys and delegates. Each translator sub-agent loads
`xcode-integration:translation`, reads its locale's `translation/references/styleguide_<locale>.md.packaged` (Apple's skills link to reference files without `.packaged`)
in full, and translates its batch.

```
Coordinator:
1. Adding a language, or translating a project or feature (no locales = build and sync only).
   For a few named strings, skip steps 1–3 and confirm with StringCatalogRead instead of step 5.
   LocalizationPlanner(workspaceIdentifier, targetLocaleIdentifiers: ["de","fr"])  → adds languages, builds, syncs; localizableFiles
2. LocalizationStatus(workspaceIdentifier, queryKind: "translation")               → counts per catalog × locale, never keys
3. StringCatalogRead(workspaceIdentifier, filePath, locale, query: "translation.new") → keys; repeat with offset = nextOffset until it is absent
4. Batches of ≤30 keys (app-name keys first) → sub-agents, at most 3 running at once; give each the
   locale, catalog path, verbatim keys and the user's terminology (it outranks the style guide). Tell each to use
   xcode-integration:translation (outside Xcode, give the path to translation/SKILL.md.packaged), read
   references/styleguide_<locale>.md.packaged in full before the first string (every references/ link
   needs .packaged added; a missing style guide means the locale has none), translate only the listed
   keys, skip LocalizationPlanner and spawn no sub-agents
5. LocalizationStatus(queryKind: "translation") again → confirm counts moved
Translator sub-agent, per key: StringCatalogTranslationContext → read the code at usageLocations → StringCatalogWriteTranslation
```

With no sub-agent tool, play both roles in sequence: finish the coordinator steps, then
translate each batch as the translator would, style guide included.

- **Never edit `.xcstrings` directly** while using these tools — both Xcode skills forbid it.
- **Copy bucket labels** (`translation.new`, `validation.has_issues`) from `LocalizationStatus`
  output; pass keys verbatim, `\u2019` escaping included.
- **Translate `sourceValues`, not the key.** If `sourcePluralCasesToAdd` is present, vary the
  source first (`StringCatalogWriteTranslation` with the source locale), then the target.
- **Problems, not progress**: `LocalizationStatus(queryKind: "validation")`, then
  `StringCatalogReadMetadata` (≤50 keys, with `locale`) for each key's issues.
- **Manual strings, comments, review state, removal**: `StringCatalogWriteStrings` (≤50 keys).
  Strings used in code enter the catalog by building, not through this tool.

Through 27.3 beta 1 the tools were `StringCatalogContext`/`StringCatalogEdit`, `LocalizationPlanner`
took one `targetLocaleIdentifier`, and `StringCatalogRead` took `targetLocaleIdentifier` +
`requestedState`. Catalog format and plural rules: `axiom-integration (skills/localization.md)`.

## Code Snippets

### Execute Swift Code

```
RunCodeSnippet(workspaceIdentifier, codeSnippet: "print(MyModel.self)", sourceFilePath: "Sources/MyModel.swift", purpose: "inspect the model type")
```

Runs code in the context of a specific Swift file — has access to that file's `fileprivate` declarations. Not a generic REPL. No `language` parameter (Swift only).

`purpose` is **required**, and Apple's schema forbids the word "test" in it. The tool was named `ExecuteSnippet` in earlier 27 betas; that name no longer resolves.

## Gotchas and Anti-Patterns

### An Unapproved Agent Is Rejected `OS27`

Until an agent identity is approved, every `tools/call` fails with *"This agent isn't approved to
use Xcode's tools yet. Call XcodeOpenWorkspace or XcodeNewProject first…"* — while `initialize`
and `tools/list` still succeed, so a full tool list does not mean you can call anything. (Xcode 27
beta 5 and earlier hung on the call instead of failing.)

**Pre-flight check**: headless, confirm your agent appears under `Permitted agents` in
`xcrun mcp-server status`; if it doesn't, call `XcodeOpenWorkspace` or `XcodeNewProject` to raise
the approval prompt on the host, or `sudo xcrun mcp-server approve <id>`. Attached, approve Xcode's
dialog when the client connects; if you missed it, reconnect (a new PID prompts again).

**Unsigned agents can't hold durable trust.** Clicking "Always allow" for a shell-launched client
still yields a ~24-hour grant, matching `approve --help` ("`--always` — signed agents and folders
only"). Re-approval is the steady state; don't treat the re-prompt as a bug. Durable options: run the
client from a signed binary, or — only on an isolated machine — `sudo xcrun mcp-server enable
--unsafe-always-allow-all-agents`, which approves every agent indefinitely (see
`skills/xcode-mcp-setup.md` for the risk).

### Workspace Identifier Staleness

Workspace identifiers become invalid when the workspace is closed (`XcodeCloseWorkspace`), or the
headless server is restarted (`mcp-server stop`, then `mcp-server open <path>`).

**Fix**: Re-call `XcodeListWorkspaces` to get fresh identifiers. The "required" error also lists
the currently valid ones, so a stale call is self-correcting.

### Schema Compliance (Xcode 26.x only)

On Xcode 26.x, mcpbridge populated `content` but omitted `structuredContent` for tools declaring
`outputSchema`, breaking strict MCP clients (Cursor, some Zed configurations). The workaround was
[XcodeMCPWrapper](https://github.com/SoundBlaster/XcodeMCPWrapper) as a proxy.

**Fixed on Xcode 27** — every tool declares `outputSchema` and responses carry
`structuredContent`. Don't add the proxy on 27; if a strict client still rejects responses, the
cause is something else.

### Build After File Changes

After editing a file, the project may need a build to surface new diagnostics. Don't assume edits are correct without rebuilding.

## Anti-Rationalization

| Thought | Reality |
|---------|---------|
| "I'll just use xcodebuild" | MCP gives IDE state + navigator diagnostics + previews that CLI doesn't |
| "XcodeRead/XcodeUpdate will always be there" | 27.3 beta 2 lists them only on the attached surface. Your own file tools work everywhere; use MCP for build, test, preview and diagnostics |
| "Skip the identifier, I only have one project" | Required even with one workspace open — schema-required from 27.3 beta 2. Get `workspaceIdentifier` (headless) or `tabIdentifier` (attached) first. |
| "It's `workspaceIdentifier`, as last build" | 27.3 beta 2's attached surface takes `tabIdentifier`. Read the live schemas |
| "I'll translate the String Catalog by editing the JSON" | Read Xcode's `translation` skills, then use the String Catalog tools; Xcode's skills forbid direct `.xcstrings` edits |
| "No workspace is open, so MCP is broken" | Normal headless starting state. `XcodeOpenWorkspace` or `XcodeNewProject` — don't ask the user to open Xcode. |
| "tools/list worked, so I'm approved" | `tools/list` is not gated; only `tools/call` checks approval. Confirm your agent under `Permitted agents` first. |
| "Run all tests every time" | `RunSomeTests` for iteration, `RunAllTests` for verification — saves minutes per cycle |
| "I'll parse the build log for errors" | `GetBuildLog` filters by `severity`, `pattern`, and `glob` server-side — filter, don't post-process |
| "One tool call is enough" | Workflows (BuildFix, TestFix) use loops. Isolated calls miss the iteration pattern. |

## Resources

**Skills**: axiom-xcode-mcp (skills/xcode-mcp-setup.md), axiom-xcode-mcp (skills/xcode-mcp-ref.md), axiom-build (skills/xcode-debugging.md), axiom-integration (skills/localization.md)
