## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.


# LLDB Command Reference

Complete command reference for LLDB in Xcode. Organized by task so you can find the exact command you need.

For debugging workflows and decision trees, see axiom-build (skills/lldb.md).

The `# …` notes after commands below are explanations, not input. At the `(lldb)` prompt LLDB passes them to the command, which usually fails, so enter only what comes before the `#`.

---

## Part 1: Variable Inspection

### `v` / `frame variable`

Reads memory directly. No compilation. Most reliable for Swift values.

```
(lldb) v                              # All variables in current frame
(lldb) v self                         # Self in current context
(lldb) v self.propertyName            # Specific property
(lldb) v localVariable                # Local variable
(lldb) v self.array[0]               # Collection element
(lldb) v self.__showDetails           # SwiftUI @State storage, 27 SDK: private or fileprivate, with an initial value (an optional's implicit nil counts)
(lldb) v self._showDetails            # SwiftUI @State storage: any other @State
```

**Flags:**

| Flag | Effect |
|------|--------|
| `-d run-target` | Resolve dynamic types even if that means running code in the app (default: `no-run-target`) |
| `-T` | Show types |
| `-R` | Show raw (unformatted) output |
| `-D N` | Limit depth of nested types to N levels |
| `-P N` | Limit pointer depth to N levels |
| `-F` | Flat output (no hierarchy) |

**Limitations:** Cannot evaluate expressions, computed properties, or function calls. Use `p` for those.

### `p` / `dwim-print`

Reads a plain variable path directly, like `v`. Compiles and executes anything else. Shows formatted result.

```
(lldb) p self.computedProperty
(lldb) p items.count
(lldb) p someFunction()
(lldb) p String(describing: someValue)
(lldb) p (1...10).map { $0 * 2 }
```

`p` doesn't save its result. To reuse a value, use `expr`, which stores it in a numbered variable:

```
(lldb) expr someValue
(Int) $R0 = 42
(lldb) expr $R0 + 10
(Int) $R1 = 52
```

### `po` / `dwim-print -O`

Runs code in the app to print `debugDescription` (or `description`). A Swift struct or enum with neither prints a dump of its fields; a Swift class with neither prints only its type name and address.

```
(lldb) po myObject
(lldb) po error
(lldb) po notification.userInfo
(lldb) po NSHomeDirectory()
```

**When `po` adds value:** Classes with `CustomDebugStringConvertible`, `NSError`, `NSNotification`, collections of objects.

**When to use `v` instead:** Swift classes without a description, members of a protocol-typed value inside an expression that `p` or `po` has to compile, such as one with a subscript (`v` resolves the dynamic type at each step; the compiler sees only the protocol), and any value whose `po` expression fails to compile.

### `expression` (full form)

Full expression evaluation with all options.

```
(lldb) expression self.view.backgroundColor = UIColor.red
(lldb) expression self.debugFlag = true
(lldb) expression myArray.append("test")
(lldb) expression CATransaction.flush()           # Force UI update
(lldb) expression Self._printChanges()             # SwiftUI debug
```

**Flags:**

| Flag | Effect |
|------|--------|
| `-l objc` | Evaluate as Objective-C |
| `-l swift` | Evaluate as Swift (default in a Swift frame) |
| `-O` | Object description (same as `po`) |
| `-i false` | Stop on breakpoints hit during evaluation (default: ignore) |
| `--` | Separator between flags and expression |

**ObjC expressions for Swift debugging:**

```
(lldb) expr -l objc -O -- [[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow] recursiveDescription]
(lldb) expr -l objc -- (void)[CATransaction flush]
(lldb) expr -l objc -- (long)[[UIApplication sharedApplication] applicationState]   # 0 active, 1 inactive, 2 background
```

A `(void)` cast discards the result, so use `-O` when you want to see it.

`-[UIApplication keyWindow]` is API_DEPRECATED(ios(2.0,13.0)); use the scene-aware `-[UIWindowScene keyWindow]` reached via `connectedScenes`.

### `register read`

Low-level register inspection:

```
(lldb) register read
(lldb) register read x0 x1                # Specific registers (ARM64)
(lldb) register read --all                # All register sets
```

---

## Part 2: Breakpoints

### Setting Breakpoints

```
(lldb) breakpoint set -f File.swift -l 42                # File + line
(lldb) b File.swift:42                                    # Short form
(lldb) breakpoint set -n methodName                       # By function name
(lldb) breakpoint set -n "MyClass.myMethod"               # Qualified name
(lldb) breakpoint set -S layoutSubviews                   # ObjC selector
(lldb) breakpoint set -r "viewDid.*"                      # Regex on name
(lldb) breakpoint set -a 0x100abc123                      # Memory address
```

### Conditional Breakpoints

```
(lldb) breakpoint set -f File.swift -l 42 -c "value == nil"
(lldb) breakpoint set -f File.swift -l 42 -c "index > 100"
(lldb) breakpoint set -f File.swift -l 42 -c 'name == "test"'
```

### Ignore Count

```
(lldb) breakpoint set -f File.swift -l 42 -i 50          # Skip first 50 hits
```

### One-Shot Breakpoints

```
(lldb) breakpoint set -f File.swift -l 42 -o true        # Delete after first hit (-o needs a value)
```

### Breakpoint Commands (Logpoints)

Add commands that execute when breakpoint hits:

```
(lldb) breakpoint command add 1
> v self.state
> p self.items.count
> continue
> DONE
```

Or in one line:

```
(lldb) breakpoint command add 1 -o "v self.state"
```

### Exception Breakpoints

```
(lldb) breakpoint set -E swift                            # All Swift errors
(lldb) breakpoint set -E objc                             # All ObjC exceptions
(lldb) breakpoint set -E swift -O MyError                 # One Swift error type (-O is Swift only)
```

### Symbolic Breakpoints

```
(lldb) breakpoint set -n UIViewAlertForUnsatisfiableConstraints    # Auto Layout
(lldb) breakpoint set -n "-[UIApplication _run]"                    # App launch
(lldb) breakpoint set -n swift_willThrow                            # Swift throw
```

### Managing Breakpoints

```
(lldb) breakpoint list                     # List all
(lldb) breakpoint list -b                  # Brief format
(lldb) breakpoint enable 3                 # Enable breakpoint 3
(lldb) breakpoint disable 3                # Disable breakpoint 3
(lldb) breakpoint delete 3                 # Delete breakpoint 3
(lldb) breakpoint delete                   # Delete ALL (asks confirmation)
(lldb) breakpoint modify 3 -c "x > 10"    # Add condition to existing
```

### Watchpoints

Break when a variable's memory changes:

```
(lldb) watchpoint set variable self.count                  # Stop when the value changes (default: modify)
(lldb) watchpoint set variable -w write self.count         # Stop on every write, even of the same value
(lldb) watchpoint set variable -w read_write myGlobal      # Watch for read or write
(lldb) watchpoint set expression -- &myVariable            # Watch memory address (C/ObjC frames; not Swift syntax)
(lldb) watchpoint list                                     # List all
(lldb) watchpoint delete 1                                 # Delete watchpoint 1
(lldb) watchpoint modify 1 -c "self.count > 10"            # Add condition
```

**Note:** Hardware watchpoints are limited (~4 per process). Use sparingly.

---

## Part 3: Thread & Backtrace

### Backtraces

```
(lldb) bt                              # Current thread backtrace
(lldb) bt 10                           # Limit to 10 frames
(lldb) bt all                          # All threads
(lldb) thread backtrace all            # Same as bt all
```

### Thread Navigation

```
(lldb) thread list                     # List all threads with state
(lldb) thread info                     # Current thread details + stop reason
(lldb) thread select 3                 # Switch to thread 3
```

### Frame Navigation

```
(lldb) frame info                      # Current frame details
(lldb) frame select 5                  # Jump to frame 5
(lldb) up                              # Go up one frame (toward caller)
(lldb) down                            # Shortcut: go down one frame
```

### Thread Return (Skip Code)

Force an early return from the current function:

```
(lldb) thread return                   # Return void
(lldb) thread return 42                # Return specific value
```

**Use with caution** — skips cleanup code, can leave state inconsistent.

---

## Part 4: Expression Evaluation

### Swift Expressions

```
(lldb) expr let x = 42; print(x)
(lldb) expr self.view.backgroundColor = UIColor.red
(lldb) expr UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }.first { $0.isKeyWindow }?.rootViewController
(lldb) expr UserDefaults.standard.set(true, forKey: "debug")
```

### Objective-C Expressions

Switch to ObjC when Swift expression parser fails:

```
(lldb) expr -l objc -- (void)[CATransaction flush]
(lldb) expr -l objc -- (id)[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow]
(lldb) expr -l objc -- (void)[[NSNotificationCenter defaultCenter] postNotificationName:@"test" object:nil]
```

### UI Debugging Expressions

`recursiveDescription` and `_autolayoutTrace` are private methods, so call them from ObjC; Swift can't see them.

```
(lldb) expr -l objc -O -- [[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow] recursiveDescription]
(lldb) expr -l objc -O -- [[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow] _autolayoutTrace]
```

### SwiftUI Debugging

```
(lldb) expr Self._printChanges()                # Print what triggered body re-eval (inside view body only)
```

### Runtime Type Information

```
(lldb) expr type(of: someValue)
(lldb) expr String(describing: type(of: someValue))
```

---

## Part 5: Process Control

### Execution Control

```
(lldb) continue                        # Resume execution (c)
(lldb) c                               # Short form
(lldb) process interrupt               # Pause running process
(lldb) thread step-over                # Step over (n / next)
(lldb) n                               # Short form
(lldb) thread step-in                  # Step into (s / step)
(lldb) s                               # Short form
(lldb) thread step-out                 # Step out (finish)
(lldb) finish                          # Short form
(lldb) thread step-inst                # Step one instruction (assembly-level)
(lldb) ni                              # Step over one instruction
```

### Process Management

```
(lldb) process launch                  # Launch/restart
(lldb) process attach --pid 1234       # Attach to running process
(lldb) process attach --name MyApp     # Attach by name
(lldb) process detach                  # Detach without killing
(lldb) kill                            # Kill debugged process
```

---

## Part 6: Memory & Image

### Memory Reading

```
(lldb) memory read 0x100abc123                    # Read memory at address
(lldb) memory read -c 64 0x100abc123              # Read 64 bytes
(lldb) memory read -f x 0x100abc123               # Format as hex
(lldb) memory read -f s 0x100abc123               # Format as string
```

### Memory Search

```
(lldb) memory find -s "searchString" -- 0x100000000 0x200000000
```

### Image/Module Inspection

```
(lldb) image lookup -a 0x100abc123                # Lookup symbol at address
(lldb) image lookup -n myFunction                 # Find function by name
(lldb) image lookup -rn "MyClass.*"               # Regex search
(lldb) image list                                 # List all loaded images/frameworks
(lldb) image list -b                              # File names only
```

**Common use:** Finding which framework a crash address belongs to:

```
(lldb) image lookup -a 0x1a2b3c4d5
```

---

## Part 7: .lldbinit & Customization

### File Location

LLDB in Xcode reads `~/.lldbinit-Xcode` at startup, and `~/.lldbinit` only if that file doesn't exist. Per-project init files are also supported when configured in Xcode's scheme settings.

### Useful Aliases

Add to `~/.lldbinit`:

```
# Quick reload — flush UI changes made via expression
command alias flush expr -l objc -- (void)[CATransaction flush]

# Print view hierarchy (scene-aware key window — UIApplication.keyWindow is deprecated since iOS 13)
command alias views expr -l objc -O -- [[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow] recursiveDescription]

# Print auto layout trace (UIWindowScene.keyWindow)
command alias constraints expr -l objc -O -- [[[[[UIApplication sharedApplication] connectedScenes] anyObject] keyWindow] _autolayoutTrace]
```

### Custom Type Summaries

```
# Show CLLocationCoordinate2D as "lat, lon"
type summary add CLLocationCoordinate2D --summary-string "${var.latitude}, ${var.longitude}"
```

### Settings

```
(lldb) settings show target.language              # Current language
(lldb) settings set target.language swift          # Force Swift mode
(lldb) settings set target.max-children-count 100  # Show more collection items
```

### Per-Project .lldbinit

In Xcode: Edit Scheme → Run → Info → "LLDB Init File" field.

Put project-specific aliases and breakpoints in a `.lldbinit` file in your project root, then name it in that field (for example `$(SRCROOT)/.lldbinit`). LLDB doesn't load a project's file on its own.

---

## Part 8: Troubleshooting LLDB Itself

### "expression failed to parse"

**Cause:** Swift expression parser can't resolve types from the current module.

**Fixes:**
1. Use `v` instead (no compilation needed)
2. Simplify the expression
3. Try `expr -l objc -- ...` for ObjC-bridge types
4. Clean derived data and rebuild

### "variable not available"

**Cause:** The variable has no location at this instruction, usually because the compiler optimized it out.

**Fixes:**
1. Switch to Debug build configuration
2. Set the target's Optimization Level to `-Onone`, or mark the one function `@_optimize(none)` while debugging (Xcode ignores per-file compiler flags for Swift)
3. Use `register read` to check if the value is in a register

### Swift Expression Parsed as Another Language

**Cause:** LLDB parses an expression in the selected frame's language, so a Swift expression fails while a C or ObjC frame (a system framework, say) is selected.

**Fix:** Select a frame in your Swift code first (`frame select N`), or set the language:
```
(lldb) settings set target.language swift
(lldb) expr -l swift -- mySwiftExpression
```

### "The process has been returned to the state before expression evaluation"

**Cause:** The code your expression called crashed or hit an exception. LLDB unwinds the stack, but anything the code already changed stays changed.

**Fix:**
1. Don't evaluate expressions that modify state unless you intend to
2. Use `v` for read-only inspection
3. If the crash corrupted state, restart the debug session

### LLDB Hangs or Is Slow

**Cause:** Usually compiling a complex expression or resolving types in a large project.

**Fix:**
1. Use `v` instead of `po` or a `p` expression (no compilation)
2. Reduce expression complexity
3. If LLDB hangs during `po`, Ctrl+C to cancel and use `v` instead

### Breakpoint Not Hit

**Causes and fixes:**

| Cause | Fix |
|-------|-----|
| Wrong file/line (code moved) | Re-set breakpoint on current code |
| Breakpoint disabled | `breakpoint enable N` |
| Code not executed | Verify the code path is reached |
| Optimized out (Release) | Switch to Debug configuration |
| In a framework/SPM package | Set symbolic breakpoint by function name |

---

## Resources

**WWDC**: 2019-429, 2018-412, 2022-110370, 2015-402

**Docs**: /xcode/stepping-through-code-and-inspecting-variables-to-isolate-bugs, /xcode/setting-breakpoints-to-pause-your-running-app

**Skills**: axiom-build (skills/lldb.md), axiom-build (skills/xcode-debugging.md), axiom-tools (skills/axsym-ref.md)
