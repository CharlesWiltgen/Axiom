---
name: audit-build
description: Scan the project for build-time problems — build settings, script phases, slow type checking and package plugins
---

# /axiom:audit build

Scans your Xcode project for what makes builds slow, as the `build` area of `/axiom:audit`. It launches the `build-optimizer` agent, the same agent as [/axiom:optimize-build](/commands/build/optimize-build).

## Usage

```bash
/axiom:audit build
```

In Cursor and Pi, use `/axiom-audit build`. In Codex, ask for the `axiom-optimize-build` skill.

## What It Checks

1. **Build Settings** – Compilation mode, architecture settings, optimization levels, debug information format, compilation caching and script sandboxing, for Debug and Release
2. **Build Phase Scripts** – Scripts that run on every build because they don't declare inputs and outputs, and release-only scripts that also run in Debug
3. **Type Checking** – Whether the compiler's slow-type-check warnings are on, and which Swift functions take longest to type-check
4. **Package Build Plugins** – Swift package plugins that run before every build

Each finding comes with its evidence, the build it should speed up (clean, no-change rebuild or incremental), and how to measure the result before and after. The agent recommends changes and doesn't edit your project, and since savings depend on the project, it doesn't promise a percentage.

## Related

- [build-optimizer](/agents/build-optimizer) – The agent that powers this command
- [build-performance](/skills/debugging/build-performance) – The skill behind the agent, for measuring builds and working through a fix yourself
