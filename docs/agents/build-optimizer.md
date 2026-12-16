# build-optimizer

Scans your Xcode project for what makes builds slow and recommends fixes, each with the build it should speed up and how to measure the change. It reads your project and recommends; it doesn't edit project files.

## What It Does

- Finds your project, including nested projects and both project formats (`project.pbxproj` and the newer `project.xcproj`), and asks which project, target and configuration to check when there's more than one
- Checks Debug and Release build settings, such as compilation mode, active architecture, debug information format, compilation caching and script sandboxing. It asks before querying Xcode for the resolved values, because the query can resolve packages; without that query it labels values as unconfirmed
- Finds build phase scripts that run on every build because they don't declare inputs and outputs, and release-only scripts that also run in Debug
- Checks whether the compiler's slow-type-check warnings are on and, when you allow a build, ranks the slowest Swift functions
- Finds Swift package build plugins that run before every build
- When you allow a build, records task backtraces to show why tasks re-run in no-change and incremental builds
- Reports each finding with its evidence, the build it affects (clean, no-change rebuild or incremental), its risk, and how to measure the result before and after. Savings depend on the project, so it reports only measured numbers, never a promised percentage

## How to Use This Agent

**Natural language (automatic triggering):**

- "My builds are slow"
- "How can I speed up build times?"
- "Optimize my Xcode build performance"
- "Builds are taking forever"
- "Can you make my builds faster?"

**Explicit command:**

```bash
/axiom:optimize-build
```

In Cursor and Pi, use `/axiom-optimize-build`. In Codex, ask for the `axiom-optimize-build` skill.

## Related

- [build-performance](/skills/debugging/build-performance) – The skill the agent works from: the benchmark protocol, Build Timeline analysis and every optimization pattern, for when you want to work through a fix yourself
- [/axiom:optimize-build](/commands/build/optimize-build) – The command that launches this agent
- [/axiom:audit build](/commands/build/audit-build) – Runs this agent as the `build` area of Axiom's audit command
- [build-fixer](/agents/build-fixer) – For builds that fail rather than builds that are slow
