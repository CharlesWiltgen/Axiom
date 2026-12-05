---
name: optimize-build
description: Scan Xcode project for build performance optimizations (launches build-optimizer agent)
disable-model-invocation: true
---

# Optimize Build Performance

Launches the **build-optimizer** agent to scan your Xcode project for build performance optimization opportunities.

## What It Does

The agent will:
1. Scan build settings for quick wins (compilation mode, architecture settings)
2. Check build phase scripts for conditional execution
3. Identify type checking performance issues
4. Find package build plugins that run before every build
5. Provide specific fixes, each with the build type it affects and how to measure the change

## Expected Results

Gains depend on the project, so the report states measured savings only. Each finding names the build it should speed up (clean, zero-change or incremental) and the before/after measurement to confirm it.

## Prefer Natural Language?

Instead of using this command, you can simply say:
- "My builds are slow"
- "How can I speed up build times?"
- "Optimize my Xcode build performance"
- "Builds are taking forever"

The build-optimizer agent will automatically trigger.

## Deep Dive

For comprehensive build analysis and optimization workflows, use:
`axiom-build (skills/build-performance.md)`: the repeated-run benchmark protocol, Build Timeline interpretation, type-checking diagnosis, compilation caching and module variants.
