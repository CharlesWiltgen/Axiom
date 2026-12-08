# /axiom:optimize-build

Scans your Xcode project for what makes builds slow and recommends fixes, each with a way to measure the change. It launches the `build-optimizer` agent.

## Usage

```bash
/axiom:optimize-build
```

In Cursor and Pi, use `/axiom-optimize-build`. In Codex, ask for the `axiom-optimize-build` skill.

## What It Checks

1. **Build Settings** – Compilation mode, architecture settings, optimization levels, debug information format, compilation caching and script sandboxing, for Debug and Release
2. **Build Phase Scripts** – Scripts that run on every build because they don't declare inputs and outputs, and release-only scripts that also run in Debug
3. **Type Checking** – Whether the compiler's slow-type-check warnings are on, and which Swift functions take longest to type-check
4. **Package Build Plugins** – Swift package plugins that run before every build

Each finding comes with its evidence, the build it should speed up (clean, no-change rebuild or incremental), and how to measure the result before and after. The agent recommends changes and doesn't edit your project.

## When to Use

- Clean or incremental builds feel slower than they should
- A rebuild with no changes still takes noticeable time
- You want to check your project configuration against current Xcode guidance

## Related

- [build-optimizer](/agents/build-optimizer) – The agent this command launches
- [build-performance](/skills/debugging/build-performance) – The skill behind the agent, for measuring builds and working through a fix yourself
- [/axiom:audit build](/commands/build/audit-build) – Runs the same agent as part of Axiom's audit command
- [/axiom:fix-build](/commands/build/fix-build) – For builds that fail rather than builds that are slow
