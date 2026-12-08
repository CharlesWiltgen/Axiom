# spm-conflict-resolver

Analyzes Package.swift and Package.resolved to diagnose and resolve Swift Package Manager dependency conflicts.

## Project Formats and Settings

Project discovery supports both `project.pbxproj` and JSON5 `project.xcproj` inside `.xcodeproj`, including nested layouts. Select the project and target explicitly. `xcproject` provides structural inspection when available; otherwise the agent reads the package/product/phase graph. Structural inspection does not resolve packages. Compare declarations with the matching `Package.resolved` before reporting actual package versions.

Package analysis follows full version constraints, local paths, target product memberships and framework-phase references in either format. Declared packages remain separate from versions in `Package.resolved`.

## How to Use This Agent

**Natural language (automatic triggering):**

- "SPM won't resolve my dependencies"
- "I'm getting 'No such module' after adding a package"
- "Duplicate symbol linker error"
- "Two packages require different versions of the same dependency"
- "Package won't build with Swift 6"

**Explicit command:**

```bash
/axiom:resolve-deps
```

## What It Does

### Critical Issues

- **Version range conflicts** – Two packages require incompatible versions of shared dependency
- **Duplicate symbols** – The same code linked twice, from a binary target that embeds a library you also get as a package, or a static product linked into two targets in one process

### High Priority

- **Swift 6 package problems** – A dependency whose tools version is newer than your toolchain, or that fails to compile after adopting Swift 6 mode
- **Missing transitive dependency** – Stale or corrupted Package.resolved

### Medium Priority

- **Untrusted macros and plugins** – Xcode won't run a package's macros or build plugins until you trust them
- **Platform version mismatch** – Package requires higher iOS/macOS version

## Example Output

````markdown
# SPM Dependency Analysis

## Summary

- **CRITICAL Conflicts**: 1
- **HIGH Issues**: 2

## CRITICAL: Version Range Conflict

**Conflict**: Alamofire version mismatch

- `PackageA` requires: `>= 5.8.0`
- `PackageB` requires: `< 5.5.0`

**Resolution Options**:

1. **Update PackageB** to version supporting Alamofire 5.8+
2. **Fork and patch** the stricter package
3. **Pin specific version** (may break features)

## Resolution Commands

```bash
rm -rf .build
rm Package.resolved
swift package resolve
```
````

## Related

- [build-debugging](/skills/debugging/build-debugging) – Dependency resolution for CocoaPods and SPM
- [build-fixer](/agents/build-fixer) – Environment-first Xcode diagnostics
