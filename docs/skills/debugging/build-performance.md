---
name: build-performance
description: Measure and speed up Xcode builds that succeed but take too long
---

# Build Performance

Guidance for Xcode builds that work but take too long. The skill has your assistant measure first, find what actually holds up the build, and change one thing at a time.

## When to Use

Use this skill when:

- Builds have become slow, or slower than they used to be
- Incremental builds take too long after small edits
- A rebuild with no changes still takes noticeable time
- You want to read the Build Timeline
- Swift type checking is slow, or a deeply nested SwiftUI view fails with "unable to type-check this expression in reasonable time"
- CI builds take too long
- You want to turn on compilation caching
- The same module is built several times in one build

## Example Prompts

- "My builds are slow, how can I speed them up?"
- "How do I benchmark my build before and after a change?"
- "How do I analyze the Build Timeline?"
- "What is compilation caching, and how do I know it's working?"
- "Why is the same module being built multiple times?"
- "Why does Xcode re-run tasks when I haven't changed anything?"
- "How do I enable parallel script execution?"
- "Why does my deeply nested SwiftUI view fail to type-check in reasonable time?"
- "Does Xcode 27's ContentBuilder speed up SwiftUI type-checking if I still target iOS 26?"

## What This Skill Provides

### Reading Your Project's Settings

Your assistant reads both Xcode project formats, the classic `project.pbxproj` and the newer `project.xcproj`, for the project, target, configuration and SDK you're working on. To know a setting's real value, it asks Xcode for the resolved build settings, because a value can come from the project, the target, an xcconfig file or Xcode's defaults. Xcode may resolve packages while answering, so your assistant asks before running that query. Without it, values are reported as declared but unverified.

### Measuring Build Time

- **Repeated runs** – Three or more runs per build type after a warm-up, reported as a median and a range, so a real gain can be told from noise
- **Four build types** – Cold clean, clean (a warm-cache build when compilation caching is on), no-change rebuild (the fixed cost every build pays) and an incremental build after a small edit
- **Wall clock first** – The Build Timing Summary adds up tasks that ran in parallel, so its totals can exceed how long you actually waited

### Build Timeline Analysis

- **Critical path** – Find and shorten the longest chain of tasks that each wait on the one before
- **Reading the timeline** – Empty vertical space means idle cores; long horizontal bars are slow tasks
- **Parallelization gaps** – Spot targets that wait on each other without needing to

### 10 Optimization Patterns

| Pattern | What It Does | Speeds Up |
| --- | --- | --- |
| 1. Type Checking | Find slow functions and expressions with the `-warn-long-*` compiler warnings | Compiling the files the warnings name |
| 2. Build Phase Scripts | Declared inputs and outputs, Debug guards, sandboxing | Every no-change and incremental build |
| 3. Compilation Mode | Incremental (Debug) vs Whole Module (Release) | Incremental Debug builds |
| 4. Build Active Architecture | Only build for the current device in Debug | All Debug builds |
| 5. Debug Information | DWARF (Debug) vs DWARF with dSYM (Release) | Debug builds that relink |
| 6. Target Parallelization | Dependency Order builds, accurate target dependencies | Multi-target builds |
| 7. Emit Module | Automatic | Multi-target builds |
| 8. Eager Linking | Opt-in, for chains of Swift-only frameworks or dynamic libraries | Multi-target builds |
| 9. Compilation Caching | Opt-in reuse of earlier compilation results | Clean builds and branch switches |
| 10. Explicitly Built Modules | Three-phase build, fewer module variants | Clean and incremental builds |

### Build System and Compiler Features

**Compilation Caching:** Xcode reuses earlier compilation results, including those for local Swift packages, across clean builds and branch switches. It's off until you turn it on, and you can try it in your per-user project settings without committing anything:

```
Build Settings → Enable Compilation Caching (COMPILATION_CACHE_ENABLE_CACHING) → YES
```

To confirm it's working, also set `COMPILATION_CACHE_ENABLE_DIAGNOSTIC_REMARKS = YES`, build once to fill the cache, clean, and build again. That build reports a hit rate such as `4 hits / 4 cacheable tasks (100%)`.

**Explicitly Built Modules:** The default for Swift, C and Objective-C. Xcode splits each build into three phases: scan for imports, build the imported modules, then compile your sources. To find modules built more than once with different settings, choose Product → Perform Action → Build With Timing Summary, then type "modules report" in the build log's filter field.

**SwiftUI ContentBuilder:** Shared containers such as `Group`, `Section` and `ForEach` now use a single builder instead of a separate one for each kind of content. That removes much of the overload search that made deeply nested SwiftUI views slow to type-check, the code that tends to end in "unable to type-check this expression in reasonable time". Containers type-check faster at any deployment target, but a very deep mix of `Section`, `Group` and `ForEach` can still fail; moving the inner section into its own view fixes it. Long `if`/`else if` chains in a `Chart` can fail below an iOS 27 deployment target. Apple documents the rare source incompatibilities and their fixes in TN3211.

## Workflow

1. **Measure a baseline** – Three or more runs per build type, as a median and range
2. **Analyze the Build Timeline** – In the Report navigator, open the build, then show the Assistant editor beside the build log
3. **Find the bottleneck** – For slow no-change or incremental builds, first ask the build why each task ran (task backtraces), then look at scripts and compilation mode; compilation on the critical path points to type checking, caching and module variants; targets waiting on each other point to dependencies and eager linking
4. **Change one thing** – So each result can be traced to its cause
5. **Measure again** – Same commands and run count; a change counts only when its median falls outside the baseline range
6. **Check the Build Timeline** – The critical path should be shorter

## Documentation Scope

This page documents the `build-performance` skill (in the `axiom-build` suite), which your assistant loads when a build succeeds but takes too long. The skill holds the full benchmark commands, the decision tree, and each pattern's checks and fixes. To have an agent scan the project for you, run `/axiom:optimize-build`, which launches the build-optimizer agent; it recommends changes and the measurement for each, and doesn't edit your project.

## Related

- [build-optimizer](/agents/build-optimizer) – The agent behind `/axiom:optimize-build`, which scans settings, scripts, type checking and package plugins
- [build-debugging](/skills/debugging/build-debugging) – For builds that fail because of dependencies or build settings, rather than builds that are slow
- [xcode-debugging](/skills/debugging/xcode-debugging) – Environment checks such as stale DerivedData and stuck xcodebuild processes, which can also slow or stall builds

## Resources

**WWDC**: 2018-408, 2022-110364, 2024-10171, 2025-247, 2026-269

**Docs**: /xcode/improving-the-speed-of-incremental-builds, /xcode/improving-build-efficiency-with-good-coding-practices, /xcode/building-your-project-with-explicit-module-dependencies, /swiftui/contentbuilder, /technotes/tn3211-resolving-swiftui-source-incompatibilities-for-state-and-contentbuilder

**Tools**: Build Timeline, Modules Report, Build With Timing Summary (Product → Perform Action)
