---
name: resolve-deps
description: Diagnose and resolve Swift Package Manager dependency conflicts (launches spm-conflict-resolver agent)
disable-model-invocation: true
---

# Resolve Dependency Conflicts

Launches the **spm-conflict-resolver** agent to diagnose Swift Package Manager resolution failures, version conflicts, and the link errors they cause.

## What It Does

The agent will:
1. Read `Package.swift` and `Package.resolved` to map the declared and resolved dependency graphs
2. Identify version conflicts where two packages require incompatible versions of a shared dependency
3. Trace "No such module" errors back to a product the importing target doesn't declare, or an import that uses the product's name instead of the module's
4. Diagnose duplicate symbols and classes caused by code that reaches one link, or one process, twice (a binary target that embeds a library you also get as a package, two packages that vendor the same C sources, or a static product linked into two targets that load together)
5. Check Swift 6 compatibility: tools versions against the installed toolchain, and dependencies that fail in Swift 6 mode
6. Propose concrete version pins or `Package.swift` edits, with the tradeoff of each

## Prefer Natural Language?

You can also trigger this agent by saying:
- "SPM won't resolve my dependencies"
- "I'm getting 'No such module' after adding a package"
- "Duplicate symbol linker error"
- "Two packages require different versions of the same dependency"
- "This package won't build with Swift 6"
