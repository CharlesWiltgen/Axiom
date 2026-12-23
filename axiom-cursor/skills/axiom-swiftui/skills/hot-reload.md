## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.

## Cursor UI Tool Availability

In Cursor, use the native `axui` launcher from a separate Axiom repository checkout at `<axiom-checkout>/.claude-plugin/plugins/axiom/tools/axui`. The Cursor plugin does not bundle it, and there is no Axiom MCP wrapper. Keep the launcher and adjacent archive parts together. Verify the launcher is executable and run its absolute path with `--help`. Substitute that verified absolute path in the examples. Do not use the cached `axiom-cursor/` plugin directory as the checkout root. If the launcher is unavailable, stop UI automation and report the checkout requirement. Do not substitute AXe.


# Hot Reload — Live-Editing a Running App (InjectionNext + Inject)

## Overview

**This skill covers editing a *running* app in place** — change a view body, save, and watch the live app update on the simulator or a real device with state preserved, no rebuild and no relaunch. For the *preview* canvas loop see `skills/previews.md`; for the agent-driven build/drive/screenshot loop see the `axui` tool + `simulator-tester` agent.

**Core principle**: hot reload is the tightest loop for iterating on a view *inside its real app context* — real navigation depth, real model state, real device sensors — exactly what the preview canvas isolates away. It is a **debug-only** development tool and never ships in a release build.

**This is third-party**, not an Apple feature. Apple's native motion is toward untethered device *control* (Device Hub / `devicectl`, Xcode 27 — see `axiom-tools (skills/device-control-ref.md)`) and agent-driven iteration, not in-place code injection. For genuine "edit the running app," InjectionNext is the current tool.

## The Two Layers — Keep Them Straight

Debugging is miserable if you conflate these:

| Layer | What it is | Role |
|---|---|---|
| **Engine — `InjectionNext.app`** | John Holdsworth's current-gen injection engine (successor to `InjectionIII` / `HotReloading`) | Watches saved files, recompiles the one changed file, injects it into the running process via the `-interposable` linker feature |
| **Ergonomics — `Inject` SPM package** | Krzysztof Zabłocki's thin wrapper (`@ObserveInjection`, `.enableInjection()`) | Makes SwiftUI views re-render on injection; optional but recommended |

**Naming-lag caveat**: the `Inject` README still says "the heavy lifting is done by" InjectionIII. `Inject` also works with **InjectionNext**, whose own README recommends it — do not install the legacy InjectionIII because a doc said so.

## Setup — Engine (InjectionNext)

1. Install `InjectionNext.app` (download a release, or build from the repo's `App/` dir). Move it to `/Applications`, quit Xcode, run it.
2. **Launch Xcode from InjectionNext's "Launch Xcode" menu item** — this is how it hooks the build. Skip it only in file-watcher mode (step 7).
3. **Add the InjectionNext repo as a Swift package dependency** of the app (`https://github.com/johnno1962/InjectionNext`). Its client code connects the app to `InjectionNext.app`, and it compiles only into Debug builds. The alternative to the package is a Run Script phase that runs `/Applications/InjectionNext.app/Contents/Resources/copy_bundle.sh`, with user script sandboxing off. The copied bundle loads by itself only if the app also uses `Inject` (or HotSwiftUI); without one, load it at startup under `#if DEBUG` (snippet in the InjectionNext README). A physical device needs one of the two: `Inject` finds the client by itself only on the simulator and the Mac, by loading a bundle from the app in `/Applications`.
4. Add to **Other Linker Flags, Debug configuration only** (two separate entries):
   ```
   -Xlinker
   -interposable
   ```
5. For a local Swift Package target, put the flag in `Package.swift` instead:
   ```swift
   linkerSettings: [
       .unsafeFlags(["-Xlinker", "-interposable"], .when(configuration: .debug))
   ]
   ```
6. **If the package flag leaks into Release** — InjectionNext's README reports an Xcode bug (seen in 16.2) that ignores `.when(configuration: .debug)` for a local package's linker settings. Its workaround gates the flag on an environment variable that InjectionNext sets when it launches Xcode:
   ```swift
   var linkerSettings: [LinkerSetting] {
       let running = ProcessInfo.processInfo.environment["RUNNING_VIA_INJECTION_NEXT"] != nil
       return running ? [.unsafeFlags(["-Xlinker", "-interposable"])] : []
   }
   ```
7. **File-watcher mode only** (editing in Cursor or VS Code) — don't launch Xcode from the app. Build once in Xcode, choose **Watch Project…** in the InjectionNext menu, and add a user-defined build setting `EMIT_FRONTEND_COMMAND_LINES = YES`, which this log-parsing mode needs with Xcode 16.3 and later. Injection doesn't work with `COMPILATION_CACHE_ENABLE_CACHING` on.

**Menu-bar icon = engine status** (InjectionNext 2.0.1): blue (idle) → green (Xcode launched via the app) → orange (client app connected, or last injection succeeded) → purple (recompiling a save) → red (failed). The README still lists older colors, so when in doubt read the **Status** line in the menu: Idle, Ready, OK, Busy, or Error.

## Setup — Device Flow (the part that differs from simulator)

Injecting into a **physical device** needs two things the simulator does not:

1. InjectionNext menu → **Settings… → Devices → Enable Device Injection** (the README and console messages call it "Enable Devices").
2. In the same pane, set **Codesigning Identity** to your project's "expanded codesigning identity" (read it from the codesigning phase of your build logs).
3. Run the app, accept the network permission prompt on the device → the icon turns **orange**.

**Don't confuse this with on-device *test* injection.** **On-Device Test Injection → Enable Device Testing** is a separate toggle for injecting XCTest bundles: turning it on puts a `copy_bundle.sh` snippet on your clipboard to paste into your target as a **Run Script build phase**. Leave it off unless you add that phase — with the toggle on and `copy_bundle.sh` not shipping the frameworks, an app that doesn't itself link XCTest crashes at `dlopen` (`Library not loaded: @rpath/XCTest.framework/XCTest`).

**Why the codesigning step matters**: the dylibs InjectionNext injects must be signed to match the running app, so the Debug build needs a **valid development identity** (the same one the project uses). Signing happens at each save, after the app has connected, so an orange icon doesn't prove it's right: with the wrong identity, the injection fails and the icon turns red.

**Never turns orange?** That's the connection, not signing: check Enable Device Injection, the network permission prompt on the device, and that the app includes the InjectionNext package or loads the copied bundle (Engine step 3). From the docs: *"Sometimes a device will not connect to the app first time after unlocking it. If at first it doesn't succeed, try again."*

## Setup — Ergonomics (Inject, for SwiftUI)

1. Add the `Inject` Swift package.
2. In each view you want live:
   ```swift
   import Inject

   struct ProductView: View {
       @ObserveInjection var inject
       var body: some View {
           VStack { /* ... */ }
           .enableInjection()        // last modifier in body
       }
   }
   ```
3. **No `#if DEBUG` needed** — `Inject` compiles to no-op inlined code that LLVM strips in non-debug builds, so it's safe to leave in permanently.

## Verification via `xclog` (don't fly blind)

Setup fails *quietly*: a flag on the wrong config, a missing package or run-script, or wrong signing leaves the app running normally — it just never injects. Verify with InjectionNext's own signals; the agent does not need to ask "is the icon orange?":

- The injected code prints **`🔥`-prefixed** messages to the *running app's console* — `🔥 Platform connected: iPhoneSimulator` (or `iPhoneOS` on a device) when the app connects, `🔥 Recompiling: /path/to/File.swift` on each save — and compile failures as **`🔥 ⚠️ …`**. That console stream is exactly what **`xclog` captures**.
- **Verify loop**: start `xclog` on the running app → edit a view body → save → watch for the `🔥 Recompiling:` line. No `🔥` after a save = injection isn't wired (check the gotchas below). A `🔥 ⚠️ Failed compilation` or `Recompile failed` line = the edit is bad, not the setup; `🔥 ⚠️ Codesign failed` = the device identity.
- **Key on the `🔥` prefix**, not exact strings — markers can shift between versions; the prefix is the stable convention, and the menu's Status line is the human fallback. The `💉` marker in older InjectionIII writeups belongs to that engine, not this one.

## What Injects vs What Forces a Rebuild

| Injects live | Forces a normal rebuild |
|---|---|
| View `body` changes, layout, modifiers | Adding/removing/renaming **stored properties** |
| Logic inside an existing method | **Adding or reordering methods** in a non-`final` class |
| Constant/literal values | **Changing a function signature** |
| New code paths in an existing function | New types, new protocol conformances |

When an edit doesn't take and the console shows no compile error, assume you changed something in the right column — rebuild once, then resume injecting.

## Gotchas

| Gotcha | Symptom | Fix |
|---|---|---|
| Flag on Release (or all configs) | Release build keeps interposable symbols and skips those optimizations | `-Xlinker -interposable` on **Debug only** |
| InjectionNext client not in the app, or its copied bundle never loaded | Icon never turns orange; no `🔥` lines | Add the package, or the `copy_bundle.sh` phase plus something that loads the bundle (Engine step 3) |
| Flag missing from SPM target | Views in that package never inject | Add `unsafeFlags` to the package target (Engine step 5) |
| Wrong/absent codesigning identity (device) | App connects, but each save fails and the icon turns red | Select the project's expanded dev identity (Device step 2) |
| `@ObserveInjection` without `.enableInjection()` | Code injects but view doesn't refresh | Add `.enableInjection()` as the last modifier |
| Expecting a stored-property/signature change to inject | Save has no visible effect; the console may say `Symbols altered, this may not be supported` | Rebuild once (see table above) |
| Missing `EMIT_FRONTEND_COMMAND_LINES` in file-watcher mode | Saves don't recompile (Xcode 16.3+) | Add the user-defined build setting (Engine step 7) |
| Installed legacy InjectionIII per the Inject README | Outdated engine | Use **InjectionNext**; `Inject` works on it |

## When to Reach for Hot Reload

Match the loop to the task — they are complementary, not competing:

| You're iterating on… | Best loop |
|---|---|
| A leaf view's look in isolation | **Previews canvas** (`skills/previews.md`) |
| A view that needs real sensors / perf / Dynamic Type on hardware | **On-device previews** (`skills/previews.md`) or hot reload |
| A view *inside the running app* with real navigation + model state | **Hot reload** (this skill) |
| Untethered device control + diagnostics (no code injection) | **Device Hub / `devicectl`** (`axiom-tools (skills/device-control-ref.md)`) |
| Agent drives the app and screenshots each change | **`axui` + `simulator-tester` + `xclog`** |

## Resources

**Tools**: github.com/johnno1962/InjectionNext, github.com/krzysztofzablocki/Inject

**Skills**: skills/previews.md, axiom-tools (device-control-ref.md — Device Hub / devicectl), axiom-tools (xclog)
