# Hooks

Axiom ships **event-driven hooks**: small scripts that run automatically at points in a coding session to inject context, route you to the right skill, and point you at the right tool when a build or crash report needs it. They work in **Claude Code, Codex, Cursor, and Pi**, with some differences per assistant (see the matrix below).

## What Are Hooks

Unlike skills, which your assistant reads when they're relevant, and commands, which you run explicitly, hooks run on their own in response to events:

- **Session start** – Inject iOS and Xcode version ground truth, and report available helpers
- **Your prompt** – Route the request to the right Axiom skill
- **After a build or test command** – Flag a slow, failing or truncated `xcodebuild` run
- **Before reading a crash file** – Route it to the `xcsym` symbolicator
- **Subagent start** – Give spawned agents the same Axiom awareness

Every hook is advisory: it adds context for your assistant and never blocks an action. See [Hook Outputs](#hook-outputs).

Every hook stays silent outside an Apple project, so a web or Node project stays clean. See [Non-Apple Projects](/start/install#non-apple-projects) for how detection works and how to override it.

## Support by Assistant

Each assistant gets the same intent, but the surface differs. Codex has no `Read` tool, so it gets no crash-file routing.

| Hook (event) | Claude Code | Codex | Cursor | Pi |
|---|:---:|:---:|:---:|:---:|
| Skill routing (per prompt) | ✓ | ✓ | ✓ | session context instead |
| Session ground truth + helpers | ✓ | ✓ | ✓ | ✓ |
| Subagent skill injection | ✓ | ✓ | ✓ (delivery unverified) | — (no subagents) |
| Build and test hints (after a Bash command) | ✓ | — (no duration or exit status) | ✓ | — |
| Crash file → `xcsym` routing | ✓ | — (no `Read` tool) | ✓ (via the MCP server) | ✓ |
| **Enablement** | automatic | install + `features.hooks = true` | automatic (needs Python 3) | the `axiom-pi` extension |

- **Claude Code** – Bundled in the plugin; nothing to enable. Cowork in Claude Desktop runs the hooks too; chat doesn't. See the [Claude app guide](/start/claude-app-install).
- **Codex** – Install the full plugin (`codex plugin marketplace add CharlesWiltgen/Axiom`, then `codex plugin add axiom@axiom-marketplace`), set `features.hooks = true`, and approve the trust prompt. See the [Codex guide](/start/codex-install).
- **Cursor** – Registered by the Cursor plugin. See the [Cursor guide](/start/cursor-install#hooks).
- **Pi** – Delivered by the `axiom-pi` extension (`pi install git:github.com/CharlesWiltgen/Axiom`). See the [Pi guide](/start/pi-install#commands-and-hooks).

## The Hooks

### Skill Routing

**Event** – On each user prompt (Claude Code, Codex, Cursor)

Analyzes your message for Apple-platform intent and injects a specific skill recommendation before the model responds. It adds a direct pointer on top of your assistant's own skill choice, which it makes from the skills' descriptions. A quotation at the start of a line is skipped, because it usually repeats your assistant's earlier answer, unless it looks like an error message, is a short term, or is all you typed. A negative gate avoids false positives on non-Apple work such as TypeScript, React, or Python.

```
You type: "My SwiftUI view isn't updating when the data changes"
Hook injects: "Axiom: This prompt matches `axiom-swiftui`. Invoke it before responding."
```

Pi has no per-prompt hook; instead, Axiom injects a compact skill menu into the session context at start.

### Session Ground Truth + Helpers

**Event** – Session start (all assistants)

Injects iOS and Xcode version ground truth, so the model never insists that a newer OS "doesn't exist". It names the Xcode you've switched to (with `xcode-select` or `DEVELOPER_DIR`) and its iOS SDK. Claude Code, Codex, Cursor, and Pi receive the same text, and the MCP server includes it in its instructions. The hook also reports which of Axiom's bundled helpers, such as `xclog`, `xcsym`, and `axui`, are available, and in Claude Code it puts them on your `PATH`.

### Subagent Skill Injection

**Event** – Subagent start (Claude Code, Codex, Cursor)

Gives a spawned subagent the same compact Axiom skill menu, so it inherits Axiom's expertise instead of starting blind. It skips agent types that don't do Apple-platform work (beads, plugin-dev, and similar) to avoid wasting context.

An agent type whose name ends in `-noskills` never receives the menu. The suffix is reserved for agents that measure how a task goes without Axiom, so name your own agents something else.

### Build and Test Hints

**Event** – After a Bash command (Claude Code, Cursor)

Suggests a next step when a build or test run in the terminal goes badly:

| Situation | Suggestion |
|---|---|
| An `xcodebuild` build that runs over a minute and prints error output | Check for stuck `xcodebuild` processes, then `/axiom:fix-build` |
| An `xcodebuild` test run over 5 minutes | `axiom-testing` |
| A failed build whose output was truncated (Claude Code) | Read the saved log, and use `axbuild` for the next build |

It no longer maps error text to skills: compiler errors already name the problem, and that matching fired mostly on source and listings. Codex and Pi don't run it. Codex's hook payload carries no command duration or exit status, which every hint needs, so the Codex plugin leaves the hook out rather than start a process after every shell command.

### Crash-File Routing

**Event** – Before a `Read` of an `.ips`, legacy `.crash`, or `.xccrashpoint` file (Claude Code, Cursor, Pi)

Advises running `xcsym crash --format=summary <path>` first (in Cursor, the `axiom_xcsym_crash` MCP tool). `xcsym` symbolicates against local dSYMs and tags the crash pattern, so the model analyzes structured output instead of a raw, unsymbolicated file. It isn't available on Codex, which has no `Read` tool to intercept.

## Hook Outputs

In Claude Code and Codex, a hook returns `hookSpecificOutput.additionalContext`: advisory text added to your assistant's context, such as routing, build hints and crash-file guidance. Cursor and Pi deliver their hooks' advice through their own channels. No Axiom hook blocks an action, so your assistant weighs the advice without being forced.

## Disabling

- **Any assistant** – Set `AXIOM_SESSION_CONTEXT=never` in your shell profile or a project's `.envrc` to silence the hooks for that shell or project. Unlike edits to plugin files, this survives updates.
- **Claude Code** – Disable the plugin in `/plugin` to turn off everything, hooks included.
- **Codex** – Set `features.hooks = false`, or omit it, in `~/.codex/config.toml`.
- **Cursor** – Disable the Axiom plugin.
- **Pi** – Disable or uninstall the `axiom-pi` extension.
