---
name: xcode-mcp-setup
description: Setup for Xcode's built-in MCP server — attached and headless modes, per-client config, agent approval, skills export, and connection troubleshooting.
---

# Xcode MCP Setup

Xcode's MCP (Model Context Protocol) server lets an AI client such as Claude Code, Cursor, or Codex build, test, and read your project through Xcode. This skill covers connecting a client to that server, approving the agent, and fixing a connection that fails.

## When to Use

Use this skill when:
- Setting up Xcode MCP on a machine for the first time
- Configuring a new MCP client (Claude Code, Cursor, Codex, VS Code, Gemini CLI)
- Running MCP in CI, or on a machine where you don't want Xcode open
- A tool call is rejected with "This agent isn't approved to use Xcode's tools yet"
- A client connects but `tools/list` returns empty
- `XcodeRead` and the other file tools are missing because the connection reached the headless service, or another expected tool is missing from the list
- `xcrun mcpbridge` reports "Connection refused"
- Permission prompts reappear every session
- Targeting one of multiple running Xcode instances

## Example Prompts

- "How do I set up Xcode MCP with Claude Code?"
- "How do I run Xcode MCP without keeping Xcode open?"
- "Why does Xcode say my agent isn't approved to use its tools?"
- "My mcpbridge connection keeps failing"
- "Why do I have to re-approve my agent every day?"
- "Where do I enable MCP in Xcode Settings?"
- "How do I let Xcode launch Claude Code with my project's config?"
- "How do I export Xcode's built-in skills?"
- "Is a missing tool in my tool list an approval problem?"
- "Why is GetCodeCoverage missing from my tool list?"

## What This Skill Provides

- **Mode selection** – What attached and headless modes each require, and which to pick
- **Headless lifecycle** – `mcp-server enable`, `open <path>` to launch the service and load a project, `status`, `stop`, `disable`, and what `--unsafe-always-allow-all-agents` actually grants
- **Per-client config** – Claude Code, Codex, Cursor, VS Code with GitHub Copilot, and Gemini CLI, including why Cursor needs no proxy
- **Connection verification** – Calling `XcodeListWorkspaces`, and how to read an empty result
- **Approval and the unapproved-agent trap** – Attached-mode dialogs, headless `sudo` grants, time-boxed trust for unsigned agents, the `Permitted agents` check, and the error an unapproved agent's calls return
- **Multi-Xcode targeting** – The default connection, plus `MCP_XCODE_PID`, `MCP_XCODE_SESSION_ID`, and `DEVELOPER_DIR`
- **Troubleshooting decision tree and table** – Rejected calls, connection failures, empty tool lists, wrong workspace, repeated prompts
- **Two tool surfaces** – Why the headless and attached surfaces list different tools, and how `MCP_XCODE_PID` selects the Xcode window
- **Letting Xcode launch the agent** – `xcrun agent` (an alias for `xcrun mcpbridge run-agent`) starts an agent with Xcode's resolved config; `xcrun agent skills export` writes Xcode's 15 built-in skill bundles to disk, and where the String Catalog skills that the export leaves out live
- **Extending Xcode's agent** – Per-agent config folders (Claude Agent, Codex, Gemini) for custom models, MCP servers, and skills, plus built-in slash commands and the Agents → Permissions and Plug-ins settings

## Two Modes

Which setup you need depends on whether a human is at the keyboard.

| Mode | Needs | Xcode.app running? |
|------|-------|--------------------|
| Attached | A project open in Xcode, and external agents allowed in Settings → Intelligence | Yes |
| Headless | A one-time `sudo` opt-in | No |

Attached mode suits a developer already working in Xcode. Headless mode suits CI, agents that shouldn't depend on a GUI session, or anyone who'd rather not keep Xcode open. Either way, your client runs the same command, `xcrun mcpbridge`, which relays its requests to Xcode or to the headless `xcrun mcp-server`. When the headless server is running, set `MCP_XCODE_PID` to reach the Xcode window.

## Documentation Scope

This page documents the `xcode-mcp-setup` skill in the `axiom-xcode-mcp` suite. The skill file holds the full guidance your assistant draws on, including each client's configuration, the headless permission commands, and the troubleshooting decision tree.

## Related

- [Xcode MCP Tools](/skills/xcode-mcp/xcode-mcp-tools) – Once setup works, this skill covers workspace bootstrap, workflow patterns, and tool gotchas
- [Xcode MCP Reference](/reference/xcode-mcp-ref) – Parameters and return shapes for both Xcode 27.3 tool surfaces
- [Xcode Debugging](/skills/debugging/xcode-debugging) – Environment diagnostics for problems that aren't MCP-related (Derived Data, zombie xcodebuild processes, simulators)
- [Device Control](/reference/device-control-ref) – Driving simulators and devices without MCP at all
