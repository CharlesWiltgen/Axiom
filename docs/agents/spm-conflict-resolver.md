# spm-conflict-resolver

Analyzes Package.swift and Package.resolved to diagnose and resolve Swift Package Manager dependency conflicts.

## Project Formats and Settings

The agent finds your project in either format (`project.pbxproj` or the newer `project.xcproj`), including nested projects, and checks one project and target at a time. Reading which packages each target declares and links doesn't resolve them, so it checks `Package.resolved` before it reports a version.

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
- **Duplicate symbols** – The same code linked twice, from a binary target that embeds a library you also get as a package, two packages that vendor the same C sources, or a static product linked into two targets in one process

### High Priority

- **Swift 6 package problems** – A dependency whose tools version is newer than your toolchain, or that fails to compile after adopting Swift 6 mode
- **Undeclared module** – A target imports a module without declaring the package product that provides it, which gives "no such module"
- **Out-of-date or corrupt Package.resolved** – The file doesn't match the manifest, or SwiftPM can't read it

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

Pinning Alamofire doesn't help: an `exact:` version is one more constraint, not an override.

## Resolution Commands

```bash
# Re-resolve against the existing pins first
rm -rf .build
swift package resolve
```
````

## Related

- [build-debugging](/skills/debugging/build-debugging) – Dependency resolution for CocoaPods and SPM
- [build-fixer](/agents/build-fixer) – Environment-first Xcode diagnostics
