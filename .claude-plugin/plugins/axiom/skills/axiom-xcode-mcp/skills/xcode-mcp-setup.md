
# Xcode MCP Setup

## Prerequisites

- **Xcode 27.3**
- **macOS** with Xcode installed

Two modes, and they differ in what else you need:

| Mode | Needs | Xcode.app running? |
|------|-------|--------------------|
| Attached | a project open in Xcode, Intelligence toggle on | Yes |
| Headless | a one-time `sudo` opt-in | No |

Pick attached when a human is already working in Xcode. Pick headless for CI, for agents that
shouldn't depend on a GUI session, or when you simply don't want Xcode up.

## Step 1: Authorize external agents

Agents you launch *outside* Xcode (Claude Code, Codex in Terminal) reach your project through the
MCP server Xcode provides. Authorize them first — the path depends on your mode.

### Attached mode

1. Open Xcode **Settings** (Cmd+,)
2. Select **Intelligence** in the sidebar
3. Under **Model Context Protocol**, set **"Allow External Agents to Use Xcode Tools"** to **Always**

Without this, `xcrun mcpbridge` connects but Xcode exposes no tools. Xcode alerts you when an external agent connects and when it's active, so you always know when an agent is driving your project.

### Headless mode `OS27`

`xcrun mcp-server` runs the tool service with Xcode.app closed. Enabling is a one-time `sudo`
step; everything after is unprivileged.

```bash
sudo xcrun mcp-server enable          # turn headless mode on
xcrun mcp-server open /abs/MyApp.xcodeproj   # launch if needed, then open the project
xcrun mcp-server status               # verify; add --format json for machine-readable output
```

`open` requires a project or workspace path. There is no `mcp-server start` command; `open`
launches the service if needed.

Winding down:

```bash
xcrun mcp-server stop                 # terminate the service
sudo xcrun mcp-server disable         # turn headless mode off
```

`enable` also accepts `--unsafe-always-allow-all-agents`, which skips per-agent approval and
shows a red menu-bar warning. Don't use it on a machine with anything you care about — it grants
every connecting agent full tool access to permitted workspaces.

Check state at any time:

```
$ xcrun mcp-server status
Permission: enabled
Permitted agents:
  D4902C63-…: unsigned /bin/zsh 5dc76732… (expires 2026-08-15 17:53:03 +0000)
mcp-server: running
Open workspaces: none
```

`Open workspaces: none` is a normal starting state — see Workspace Bootstrap in
`axiom-xcode-mcp (skills/xcode-mcp-tools.md)`.

## Step 2: Connect Your MCP Client

### Claude Code

```bash
claude mcp add --transport stdio xcode -- xcrun mcpbridge
```

Verify: `claude mcp list` should show `xcode` server.

### Codex

```bash
codex mcp add xcode -- xcrun mcpbridge
```

### Cursor

Create or edit `.cursor/mcp.json` in your project root:

```json
{
  "mcpServers": {
    "xcode": {
      "command": "xcrun",
      "args": ["mcpbridge"]
    }
  }
}
```

**Cursor is a strict MCP client**, and it works with plain `xcrun mcpbridge`: every tool declares
`outputSchema` and every response carries `structuredContent`. Don't add a proxy such as
XcodeMCPWrapper; if a strict client still rejects responses, look elsewhere.

### VS Code + GitHub Copilot

Create or edit `.vscode/mcp.json`:

```json
{
  "servers": {
    "xcode": {
      "type": "stdio",
      "command": "xcrun",
      "args": ["mcpbridge"]
    }
  }
}
```

### Gemini CLI

```bash
gemini mcp add xcode xcrun mcpbridge          # this project
gemini mcp add -s user xcode xcrun mcpbridge  # all projects
```

No `--` before `xcrun`, unlike the `claude` and `codex` commands: Gemini CLI rejects it (`Not enough non-option arguments`).

## Step 3: Verify Connection

After configuration, read `tools/list`, then call `XcodeListWorkspaces` (headless) or, if that is
absent and `XcodeListWindows` is listed, `XcodeListWindows` (attached). Headless, you
should see:

```
* workspaceIdentifier: workspace-Gxw7GRzGoI, workspacePath: /path/to/YourProject.xcodeproj
```

`No workspaces are currently open.` means the connection works and nothing is loaded on the surface
you reached. `XcodeListWorkspaces` is headless-only, so you reached headless even if a project is
open in Xcode: set `MCP_XCODE_PID` to reach the window, or open the project headless with
`xcrun mcp-server open <path>` or `XcodeOpenWorkspace`.

If the call comes back rejected with *"This agent isn't approved to use Xcode's tools yet"*, see
Permissions below: the agent has not been approved.

## Permissions

### Attached mode

When an MCP client first connects, Xcode shows a **permission dialog** identifying the connecting
process by **PID** and asking to allow MCP tool access. It must be approved in Xcode's UI, not the
terminal. Permission is per-process, so a client restart (new PID) prompts again — expected.

### Headless mode `OS27`

Same consent model, different surface. The dialog is owned by `XcodeService`, and grants are
managed with `sudo`:

```bash
sudo xcrun mcp-server approve <id> --for-24-hours   # or --always
sudo xcrun mcp-server allow-folder /path/to/Projects --for-24-hours
sudo xcrun mcp-server deny <id>                     # pending request, agent, or folder
sudo xcrun mcp-server clear-permissions             # revoke everything
xcrun mcp-server show-logs                          # dump the agent activity log; prints its path
```

Get the `<id>` from `xcrun mcp-server status`. `sudo xcrun mcp-server reset-all` also exists: it deletes all stored permission state (every agent and folder grant, yours included) and kills the running server immediately, closing its open workspaces; the next use shows onboarding again. Ask the user before running it.

**An unapproved agent is rejected, not served.** `initialize` succeeds, then `tools/call` returns a
descriptive error that names the fix:

```
This agent isn't approved to use Xcode's tools yet. Call XcodeOpenWorkspace or XcodeNewProject
first: opening or creating a project is what asks the user to approve this agent, together with
access to that project's folder. Run `xcrun mcp-server status` to check it, then retry.
```

Two things follow. **`tools/list` is not gated** — it answers fully for an unapproved agent, so a
successful tool listing is not evidence you can call anything. And **approval is requested by
`XcodeOpenWorkspace` / `XcodeNewProject`**, not by connecting: opening or creating a project is the
act that prompts the user, and it grants the agent *and* that project's folder together.

**A missing tool is not proof of missing approval or a workspace.** The list depends on the build
and on the surface: 51 tools headless (no file tools except `XcodeRM`) or 58
attached. Per-surface lists are in `axiom-xcode-mcp (skills/xcode-mcp-ref.md)`. Compare the live schema before changing permissions or opening a workspace to recover an
absent tool.

**Before issuing tool calls, confirm your agent appears under `Permitted agents` in
`xcrun mcp-server status`.** Its output also lists `Permitted folders` and `Open workspaces`:

```
Permission: enabled
Permitted agents:
  328846EC-…: signed Q6L2SF6YDW com.anthropic.claude-code
Permitted folders:
  2BC53B43-…: /path/to/project
mcp-server: running
Open workspaces: none
```

**Unsigned agents cannot hold durable trust.** A shell-launched client (`/bin/zsh`, `/bin/bash`)
gets a time-boxed grant even when you click "Always allow" — matching `approve --help`, where
`--always` is documented as "signed agents and folders only". Expect to re-approve roughly daily;
that is not a bug. For unattended use, either run a signed agent binary or accept the
`--unsafe-always-allow-all-agents` tradeoff described in Step 1.

## Letting Xcode Launch the Agent (`run-agent`)

Instead of wiring the agent yourself (Step 2), have Xcode launch it *with Xcode's own configuration* — resolved binary path, auth tokens, environment, and the Xcode MCP tools, all injected for you. `run-agent` connects to the running Xcode (same `MCP_XCODE_PID` auto-detection as the bridge), fetches the agent's config, then `exec`s the agent with full terminal access.

```bash
# Launch Claude Code, configured by the running Xcode
xcrun mcpbridge run-agent claude

# Pass args straight through to the agent
xcrun mcpbridge run-agent claude --model opus -p "fix the failing test"

# Print the resolved command without running it
xcrun mcpbridge run-agent --dry-run claude

# Launch without injecting Xcode's MCP tools
xcrun mcpbridge run-agent --no-xcode-tools claude
```

**`xcrun agent` is a top-level alias for `xcrun mcpbridge run-agent`** `OS27`. Both spellings
work — `agent --help` reports its usage as `mcpbridge run-agent` — and Apple's own examples have
moved to the short form. Prefer `xcrun agent` in new material.

Use `run-agent` when you want one command that both authorizes and starts the agent against the open project, rather than maintaining a separate `mcp add` registration.

### Exporting Xcode's Skill Bundles `OS27`

Xcode ships built-in skill bundles — the expertise it injects for tasks like App Intents, SwiftUI and xctrace. Export every globally available `SKILL.md` bundle to disk to inspect what guidance Xcode's agent works from, or to reuse those bundles elsewhere:

```bash
xcrun agent skills export                                   # writes ./xcode-skills
xcrun agent skills export --output-dir ~/skills --replace-existing
```

**`--output-dir` must be absolute.** A relative path resolves against `/`, not the working
directory, so `--output-dir my-skills` fails with `NSFilePath=/my-skills` and *"the volume
'Macintosh HD' is read only"*. A missing directory is created for you, so absolute-and-nonexistent
is fine. The long form `xcrun mcpbridge run-agent skills export` remains valid.

The export writes 15 bundles, each a `SKILL.md`, most with a `references/` directory:

```
adopt-c-bounds-safety           app-intents-specialist    app-intents-whats-new-27
app-resizability                audit-xcode-security-settings
building-document-based-swiftui-applications              device-interaction
foundation-models-specialist    macos-touch-gestures      modernize-tests
siri-app-integration            siri-evaluations          swiftui-specialist
swiftui-whats-new-27            xctrace
```

`xctrace` carries an overview and a hangs-triage reference.

**The String Catalog skills are not exported.** The String Catalog tools require `translation` and `translation-coordinator` (both `xcode-integration:`); `localization` covers writing localizable code. All three ship as `SKILL.md.packaged` (plain Markdown) under `<Xcode.app>/Contents/PlugIns/IDEXCStringsSupport.framework/Resources/Skills/`. An external agent reads them there; see `axiom-xcode-mcp (skills/xcode-mcp-tools.md)`.

## Multi-Xcode Targeting

Applies to **attached mode**, where the bridge must pick an Xcode process. Under headless mode
there is no Xcode process to disambiguate — `mcp-server` is the single service, and you select the
*workspace* instead with `workspaceIdentifier` (see
`axiom-xcode-mcp (skills/xcode-mcp-tools.md)`).

**The bridge can reach headless even with Xcode open.** With the headless server enabled and
running, plain `xcrun mcpbridge` reached the headless service (51 tools) while a project
was open in the Xcode window; `MCP_XCODE_PID=<Xcode pid>` reached the window (58 tools,
`tabIdentifier`). The full routing rule is not established — check which surface you got from
`tools/list`, and set `MCP_XCODE_PID` when you need the window.

Set `DEVELOPER_DIR` in your client config when you need to pin which Xcode's `xcrun` is used —
that is the lever that matters when more than one Xcode is installed.

### Auto-Detection (default)

`mcpbridge --help` says the default connects to the Xcode selected by `xcode-select`. With the headless server enabled and running, it reached headless even with a project open in Xcode; set `MCP_XCODE_PID` to reach the window. Behavior with no server running was not measured.

### Manual PID Selection

Set `MCP_XCODE_PID` to target a specific instance:

```bash
# Find Xcode PIDs
pgrep -x Xcode

# Claude Code, resolving the PID at start: it changes every time Xcode launches (-n picks the newest).
# Start Xcode before the client; with several Xcodes running, name the PID.
claude mcp add --transport stdio xcode -- sh -c 'MCP_XCODE_PID=$(pgrep -nx Xcode) exec xcrun mcpbridge'
```

### Session ID (optional)

`MCP_XCODE_SESSION_ID` provides a stable UUID for tool sessions, useful when tracking interactions across reconnections.

## Troubleshooting

```dot
digraph troubleshoot {
    rankdir=TB;
    "Connection failed?" [shape=diamond];
    "tools/call rejected?" [shape=diamond];
    "tools/list empty?" [shape=diamond];
    "Wrong project?" [shape=diamond];
    "Repeated permission prompts?" [shape=diamond];

    "Headless: mcp-server open <path>" [shape=box];
    "Attached: launch Xcode + toggle on" [shape=box];
    "STOP: agent not approved" [shape=octagon];
    "XcodeOpenWorkspace to trigger the prompt" [shape=box];
    "Check mcp-server status Permitted agents" [shape=box];
    "Check service status and selected Xcode" [shape=box];
    "Pass workspaceIdentifier from XcodeListWorkspaces (attached: tabIdentifier from XcodeListWindows)" [shape=box];
    "Approve the dialog in Xcode (missed it: reconnect)" [shape=box];
    "Expected: unsigned agents get time-boxed grants" [shape=box];

    "Connection failed?" -> "Headless: mcp-server open <path>" [label="refused, headless"];
    "Connection failed?" -> "Attached: launch Xcode + toggle on" [label="refused, attached"];
    "Connection failed?" -> "tools/call rejected?" [label="connects OK"];
    "tools/call rejected?" -> "STOP: agent not approved" [label="'isn't approved'"];
    "STOP: agent not approved" -> "Approve the dialog in Xcode (missed it: reconnect)" [label="attached"];
    "STOP: agent not approved" -> "XcodeOpenWorkspace to trigger the prompt" [label="headless"];
    "XcodeOpenWorkspace to trigger the prompt" -> "Check mcp-server status Permitted agents";
    "tools/call rejected?" -> "tools/list empty?" [label="succeeds"];
    "tools/list empty?" -> "Check service status and selected Xcode" [label="no tools"];
    "tools/list empty?" -> "Wrong project?" [label="tools listed"];
    "Wrong project?" -> "Pass workspaceIdentifier from XcodeListWorkspaces (attached: tabIdentifier from XcodeListWindows)" [label="yes"];
    "Wrong project?" -> "Repeated permission prompts?" [label="no"];
    "Repeated permission prompts?" -> "Expected: unsigned agents get time-boxed grants" [label="yes"];
}
```

### Common Issues

| Symptom | Cause | Fix |
|---------|-------|-----|
| **`tools/call` rejected: "This agent isn't approved…"** | Agent not approved | Attached: approve the dialog in Xcode. Headless: call `XcodeOpenWorkspace` to trigger the prompt; confirm under `Permitted agents` in `xcrun mcp-server status`; or `sudo xcrun mcp-server approve <id>` |
| "Connection refused" (attached) | Xcode not running or MCP toggle off | Launch Xcode, enable MCP in Settings > Intelligence |
| "Connection refused" (headless) | Service not running, or headless never enabled | `xcrun mcp-server status`; then `xcrun mcp-server open <path>`, or `sudo xcrun mcp-server enable` first |
| tools/list returns empty | Cause not established by the empty list alone | Inspect errors, the selected Xcode and `xcrun mcp-server status`; re-list before changing permissions or workspaces |
| `DocumentationSearch` missing from tools/list | Not a workspace or approval requirement: it is listed on both surfaces with no workspace open | Re-list and check which Xcode `xcode-select` selects; use `axiom-apple-docs` for bundled guides and SDK-first research when absent |
| `GetCodeCoverage` not listed | It is on both surfaces, so the bridge likely reached a different Xcode | Re-list, then check which Xcode `xcode-select -p` selects; meanwhile `xcrun xccov view --report <bundle>.xcresult` reads the same coverage |
| `XcodeRead`/`XcodeUpdate`/`XcodeGrep` (or another file tool) missing | Listed only on the attached surface; the bridge reached headless | Use your own file tools, or `MCP_XCODE_PID=<Xcode pid>` for the attached surface. Not a permission or workspace problem |
| `XcodeListWorkspaces`/`XcodeOpenWorkspace` missing; tools want `tabIdentifier` | Attached surface | Get `tabIdentifier` from `XcodeListWindows` |
| "workspaceIdentifier is required" | Identifier omitted — required even with one workspace open (schema-required, as is attached `tabIdentifier`) | Use the identifier the error itself lists, or call `XcodeListWorkspaces` (`XcodeListWindows` attached) |
| Tools target wrong project | Multiple workspaces open | Call `XcodeListWorkspaces`, pass the right `workspaceIdentifier` (attached: `tabIdentifier` from `XcodeListWindows`) |
| Repeated permission prompts | Unsigned agents get time-boxed grants; "Always allow" still expires | Expected — re-approve, or run a signed agent binary |
| Cursor/strict client errors | Not missing `structuredContent`: every response carries it | Don't add a proxy; inspect the client's own error |
| `xcrun: error: unable to find utility "mcpbridge"` (or `"mcp-server"`) | `xcrun` resolves to an Xcode that lacks it (`mcp-server` first shipped in Xcode 27) | `xcode-select -p`; point it, or `DEVELOPER_DIR`, at Xcode 27.3 |
| Server unresponsive after a stuck call | A blocked call stalls the session | Confirm no other client needs the service, then `xcrun mcp-server stop` followed by `xcrun mcp-server open <path>`; reconnect and rediscover workspace identifiers |
| Slow tool calls | Large project indexing | Wait for indexing to complete |

## Extending the Agent That Runs Inside Xcode

Agents you launch *in* Xcode — the coding assistant, or one started with `run-agent` — can be customized beyond Intelligence settings. These customizations affect only Xcode-launched agents, **not** external clients you wired in Step 2.

**Per-agent config files** live in subfolders of `~/Library/Developer/Xcode/CodingAssistant` (a folder Xcode uses exclusively). Use them to set a default model, add your own MCP servers, or define skills:

```
~/Library/Developer/Xcode/CodingAssistant/ClaudeAgentConfig   # Claude
~/Library/Developer/Xcode/CodingAssistant/codex               # Codex
```

For Gemini, look for the folder before writing to it: Apple's page listed `CodingAssistant/gemini` in June 2026 and no longer does.

**Permissions** — Intelligence settings → **Agents → Permissions**. Add command-line tools under *Allowed Commands*; revoke tools under *Allowed Tools*. Anything you previously granted in the coding assistant appears here.

**Built-in skills via slash commands** — type `/` in the message field to list them. `/plan` enters plan mode (explore without editing code); `/exit` → `/exit-plan` leaves it. Xcode also invokes skills automatically from your prompt (e.g. a "translate" prompt triggers localization subagents).

**Plug-ins** — Intelligence settings → **Agents → Plug-ins → Add Plug-in**. A plug-in bundles additional subagents, MCP servers, and skills; "Add from URL" imports one, then you select which components to install.

## Resources

**Docs**: /xcode/giving-external-agents-access-to-xcode, /xcode/extending-and-customizing-agents, /xcode/coding-intelligence

**WWDC**: 2026-258, 2026-259

**Skills**: axiom-xcode-mcp (skills/xcode-mcp-tools.md), axiom-xcode-mcp (skills/xcode-mcp-ref.md)
