---
name: resolve-deps
description: Diagnose Swift Package Manager resolution failures, version conflicts, and the link errors they cause
---

# /axiom:resolve-deps

Diagnose why Swift Package Manager won't resolve, or why a package that resolved still won't build.

## What This Command Does

Launches the **spm-conflict-resolver** agent. It reads `Package.swift` and `Package.resolved` to reconstruct the declared and resolved dependency graphs, then explains the conflict rather than just reporting that one exists.

## What It Checks

1. **Version conflicts** – two packages requiring incompatible versions of a shared transitive dependency
2. **"No such module"** – a target that imports a module without declaring the package product that provides it
3. **Duplicate symbols and classes** – a binary target that embeds a library you also get as a package, two packages that vendor the same C sources, or a static product linked into two targets in one process
4. **Swift 6 compatibility** – dependencies whose tools version is newer than your toolchain, or that fail to compile after adopting Swift 6 mode
5. **Resolution vs. build failures** – distinguishing "SPM cannot pick versions" from "SPM picked versions that don't compile together"

## Usage

```
/axiom:resolve-deps
```

## Related

- [spm-conflict-resolver](/agents/spm-conflict-resolver) – The agent that powers this command
- [fix-build](/commands/build/fix-build) – Start here if the build fails for reasons unrelated to packages; it checks environment causes first
