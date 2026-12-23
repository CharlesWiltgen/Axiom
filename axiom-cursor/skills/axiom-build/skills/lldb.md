## Cursor MCP Tool Boundary

The `xclog`, `axsym`, and `xcprof` examples below are reference syntax, not executable commands for Cursor. Map each subcommand to the same-named MCP tool—for example, `xclog launch` to `axiom_xclog_launch`, `axsym crash` to `axiom_axsym_crash`, and `xcprof record` to `axiom_xcprof_record`—and preserve its arguments as structured fields. Do not run a bare helper binary. If a required MCP tool is unavailable, stop and report that the Axiom MCP integration is missing; do not fall back to a same-named executable.


# LLDB Debugging

Interactive debugging with LLDB. The debugger freezes time so you can interrogate your running app — inspect variables, evaluate expressions, navigate threads, and understand exactly why something went wrong.

**Core insight:** "LLDB is useless" really means "I don't know which command to use for Swift types." This is a knowledge-gap problem, not a tool problem.

## Red Flags — Check This Skill When

| Symptom | This Skill Applies |
|---------|-------------------|
| Need to inspect a variable at runtime | Yes — breakpoint + inspect |
| Crash you can reproduce locally | Yes — breakpoint before crash site |
| Wrong value at runtime but code looks correct | Yes — step through and inspect |
| Need to understand thread state during hang | Yes — pause + thread backtrace |
| `po` doesn't work / shows garbage | Yes — Playbook 3 has alternatives |
| Crash log analyzed, need to reproduce | Yes — set breakpoints from crash context (symbolicate with axsym first — see axiom-tools (skills/axsym-ref.md)) |
| Need to test a fix without rebuilding | Yes — expression evaluation |
| Want to break on all exceptions | Yes — exception breakpoints |
| App feels slow but responsive | No — use axiom-performance (skills/performance-profiling.md) |
| Memory grows over time | No — use axiom-performance (skills/memory-debugging.md) first |
| App completely frozen | Maybe — use axiom-performance (skills/hang-diagnostics.md) first, then LLDB for thread inspection |
| Crash in production, no local repro | No — symbolicate with axiom-tools (skills/axsym-ref.md) to get `pattern_tag`, then axiom-shipping (skills/testflight-triage.md) |
| Have a `.ips`, MetricKit, or `.crash` text file | No — run `axsym crash` first for full pipeline (parse → symbolicate → categorize) |

## LLDB vs Other Tools

```dot
digraph tool_selection {
    "What do you need?" [shape=diamond];

    "axiom-tools (skills/axsym-ref.md)" [shape=box];
    "axiom-shipping (skills/testflight-triage.md)" [shape=box];
    "axiom-performance (skills/hang-diagnostics.md)" [shape=box];
    "axiom-performance (skills/memory-debugging.md)" [shape=box];
    "axiom-performance (skills/performance-profiling.md)" [shape=box];
    "LLDB (this skill)" [shape=box, style=bold];

    "What do you need?" -> "axiom-tools (skills/axsym-ref.md)" [label="Have a .ips, MetricKit,\nor .crash file"];
    "What do you need?" -> "axiom-shipping (skills/testflight-triage.md)" [label="Field crash,\nalready symbolicated"];
    "What do you need?" -> "axiom-performance (skills/hang-diagnostics.md)" [label="App frozen,\nneed diagnosis approach"];
    "What do you need?" -> "axiom-performance (skills/memory-debugging.md)" [label="Memory growing,\nneed leak pattern"];
    "What do you need?" -> "axiom-performance (skills/performance-profiling.md)" [label="Need to measure\nCPU/memory over time"];
    "What do you need?" -> "LLDB (this skill)" [label="Need to inspect state\nat a specific moment"];
}
```

**Rule of thumb:** Instruments *measures*. LLDB *inspects*. If you need to understand what's happening at a specific moment in time, use LLDB. If you need to understand trends over time, use Instruments.

## Response Format

When helping with LLDB debugging, structure your output as:

1. **Immediate diagnosis** (1-3 bullets, confidence-tagged: HIGH/MEDIUM/LOW)
2. **Commands to run** (numbered, copy-paste ready, with `(lldb)` prefix)
3. **What to look for** (command → expected output → interpretation)
4. **Likely root causes** (ranked by probability)
5. **Next breakpoint plan** (catch it earlier next time)
6. **If no debugger attached** (crash-log-only fallback path)

---

## Playbook 1: Crash Triage

**Goal:** Understand why the app crashed, starting from the stop point.

### Step 1: Read the Stop Reason

When the debugger stops, the first thing to check:

```
(lldb) thread info
```

This shows the stop reason. Common stop reasons:

| Stop Reason | Meaning | Next Step |
|-------------|---------|-----------|
| `EXC_BAD_ACCESS (code=1, address=0x…)` | Accessed unmapped memory (null pointer, dangling reference) | Check the address — `0x0` to `0x10` = nil dereference |
| `EXC_BAD_ACCESS (code=2, address=0x…)` | The address is mapped but the access isn't allowed (writing read-only memory, or running off the end of the stack) | Check `bt` for a repeating frame: runaway recursion overflows into the stack guard. Otherwise suspect C interop or an unsafe pointer |
| `EXC_BREAKPOINT (code=…, subcode=0x…)`, or the message itself (`Fatal error: …`) | Hit a trap — Swift runtime check failed | Check for `fatalError()`, `preconditionFailure()`, force-unwrap of nil, array out of bounds |
| `signal SIGABRT` | Deliberate abort — C assertion or uncaught exception | Read the message printed in the console just before the stop |
| `breakpoint` | Your breakpoint was hit | Normal — inspect state |

Crash reports write these differently: `EXC_BAD_ACCESS (SIGSEGV)`, `EXC_BREAKPOINT (SIGTRAP)`, `EXC_CRASH (SIGABRT)`, with the message under "Application Specific Information".

### Step 2: Get the Backtrace

```
(lldb) bt
```

Read top-to-bottom. Find the first frame in YOUR code (not system frameworks). That's where to start investigating.

```
(lldb) bt 10
```

Limit to 10 frames if the full trace is noisy.

### Step 3: Navigate to Your Frame

```
(lldb) frame select 3
```

Jump to frame 3 (or whichever frame is in your code).

### Step 4: Inspect State

```
(lldb) v
(lldb) v self.someProperty
(lldb) v localVariable
```

Use `v` (not `po`) for reliable Swift value inspection. See Playbook 3 for details.

### Step 5: Classify and Fix

| Exception Type | Typical Cause | Fix Pattern |
|----------------|---------------|-------------|
| `EXC_BAD_ACCESS` at low address | Null dereference through an unsafe pointer, `unowned(unsafe)` reference or C/ObjC interop (a Swift `!` on nil traps as `EXC_BREAKPOINT` instead) | Find the nil source; check the pointer or reference before use |
| `EXC_BAD_ACCESS` at high address | Use-after-free / dangling pointer | Check object lifetime, `[weak self]` |
| `EXC_BREAKPOINT` | Swift runtime trap (bounds, unwrap, precondition) | Fix the violated precondition |
| `SIGABRT` | Uncaught ObjC exception or a C `assert()`/`abort()` (Swift's `fatalError()` traps as `EXC_BREAKPOINT` instead) | Read the exception message, fix the root cause |

### Step 6: Set a Conditional Breakpoint to Catch It Earlier

```
(lldb) breakpoint set -f MyFile.swift -l 42 -c "value == nil"
```

This breaks only when `value` is nil at line 42 — catches the problem before the crash.

---

## Playbook 2: Hang/Deadlock Diagnosis

**Goal:** Understand why the app is frozen by inspecting all thread states.

### Step 1: Pause the App

If the app is hung, press the pause button in Xcode (⌃⌘Y) or:

```
(lldb) process interrupt
```

### Step 2: Get All Thread Backtraces

```
(lldb) thread backtrace all
```

Or the shorthand:

```
(lldb) bt all
```

### Step 3: Classify Thread States

Look at `thread #1`, the main thread (LLDB counts from 1; crash reports call it Thread 0) — it processes all UI events. If it's blocked, the app is frozen.

**Main thread blocked on synchronous wait:**
```
frame #0: libsystem_kernel.dylib`__psynch_mutexwait
frame #1: libsystem_pthread.dylib`_pthread_mutex_firstfit_lock_wait
...
frame #5: MyApp`ViewController.viewDidLoad()
```
Translation: Main thread is waiting for a mutex lock. Something else holds it.

**Main thread blocked on dispatch_sync:**
```
frame #0: libsystem_kernel.dylib`__ulock_wait
...
frame #3: libdispatch.dylib`__DISPATCH_WAIT_FOR_QUEUE__
frame #4: libdispatch.dylib`_dispatch_sync_f_slow
...
frame #7: MyApp`DataManager.fetchData()
```
Translation: The main thread called `sync` on another queue that is still busy. Find the thread running that queue's work: if it is slow, the main thread waits it out; if it is itself waiting on the main thread (`DispatchQueue.main.sync`, say), that's a deadlock. (Calling `DispatchQueue.main.sync` *on* the main thread doesn't hang; libdispatch traps.)

**Main thread busy (CPU-bound):**
```
frame #0: MyApp`ImageProcessor.processAllImages()
frame #1: MyApp`ViewController.viewDidLoad()
```
Translation: Expensive work on main thread. Move to background.

### Step 4: Check for Deadlocks

Two threads deadlock when each waits on something the other holds:

```
(lldb) bt all
```

LLDB has no "waiting" thread state, so read the top frames: look for several threads stopped in a wait (`__psynch_mutexwait`, `__ulock_wait`, `semaphore_wait_trap`), then use the frames below to work out which lock or queue each one holds and which it wants.

### Step 5: Inspect Specific Thread

```
(lldb) thread select 3
(lldb) bt
(lldb) v
```

Switch to another thread to inspect its state.

**Cross-reference:** For fix patterns once you've identified the hang cause → See axiom-performance (skills/hang-diagnostics.md)

---

## Playbook 3: Swift Value Inspection

**This is the core value of this skill.** Developers often give up on LLDB because `po` doesn't work reliably with Swift types. Here's what actually works.

### The Four Print Commands

| Command | Full Form | What It Does | Best For |
|---------|-----------|--------------|----------|
| `v` | `frame variable` | Reads memory directly, no compilation | Swift structs, enums, locals — **your default** |
| `p` | `dwim-print` | Reads a plain variable path like `v`; compiles anything else | Computed properties, function calls |
| `po` | `dwim-print -O` | Runs the value's `debugDescription` in your app | Classes with `CustomDebugStringConvertible` |
| `expr` | `expression` | Evaluates arbitrary code, saves the result as `$R0` | Calling methods, modifying state |

### When to Use Each

**Start with `v`** — it's fastest and most reliable for stored properties:

```
(lldb) v self.userName
(lldb) v self.items[0]
(lldb) v localStruct
```

`v` works by reading memory directly. It doesn't compile anything, so it can't fail due to expression compilation errors.

**`v` limitation:** It only reads stored properties — computed properties, `lazy var` (before first access), and property wrapper projected values (`$binding`) won't show meaningful values. If a field looks wrong or missing with `v`, try `p` instead.

**Use `p` when `v` can't reach it:**

```
(lldb) p self.computedProperty
(lldb) p self.items.count
(lldb) p someFunction()
```

For anything beyond a plain variable path, `p` compiles and executes the expression. Needed for computed properties and function calls.

**Use `po` for class descriptions:**

```
(lldb) po myObject
(lldb) po error
(lldb) po notification
```

`po` calls `debugDescription` on the result. Best for objects that have meaningful descriptions (NSError, Notification, etc.).

### The "LLDB Is Broken" Moments

| What You See | Why | Fix |
|--------------|-----|-----|
| `<uninitialized>` | Nothing has been stored in the variable yet at this line | Step past its initialization, then inspect again |
| `cannot find type 'X' in scope` | Swift expression parser can't resolve the type | Try `expr -l objc -- (id)0x12345` for ObjC objects, or use `v` |
| `<variable not available>` | Compiler optimized it out (Release build) | Rebuild with Debug, set the target to `-Onone`, or `register read` as last resort |
| `Couldn't apply expression side effects : …` | The expression ran, but LLDB couldn't read its result or changed variables back | Try a simpler expression; avoid mutating state |
| `po` shows memory address instead of value | Object is a class with no `debugDescription` or `description` | Use `v` or `p` for its properties, or adopt `CustomDebugStringConvertible` |
| `cannot find 'self' in scope` | Breakpoint is in a context without `self` (static, closure) | Use `v` with the explicit variable name |
| `p` works but `po` fails | `po` adds a description step that runs in your app and can fail | Use `p` when it works |

### Inspecting Optionals

```
(lldb) v optionalValue
```
Shows: `(String?) optionalValue = "hello"` or `(String?) optionalValue = nil`

Prefer this to `po optionalValue`: it reads the value without running code in your app.

### Inspecting Collections

```
(lldb) v myArray
(lldb) v myArray[2]
(lldb) v myDict
```

For large collections, limit output:

```
(lldb) p Array(myArray.prefix(5))
```

### Inspecting SwiftUI State

For the current value, ask for the property itself:

```
(lldb) p self.isPresented
```

`v` can't read it, because `@State` turns the property into a computed one. Its storage has an underscored name that depends on the declaration. Built with the 27 SDK, a `private` or `fileprivate` `@State` with an initial value gets two underscores: `@State private var isPresented = false` is stored in `__isPresented`. The implicit `nil` of an optional counts, so `@State private var selection: Item?` is stored in `__selection`. A `@State` that isn't private, or a non-optional one with no initial value, gets one underscore, such as `_items`:

```
(lldb) v self.__isPresented
(lldb) v self._items
```

`@Observable` also makes properties computed. Add an underscore to read the storage:

```
(lldb) v self.viewModel._propertyName
```

**Diagnosing "view doesn't update":** If a property changes (confirmed with `v`) but the SwiftUI view doesn't re-render, check which thread the mutation happens on with `bt`. Keep a model that views read on `@MainActor`: `@Observable` doesn't add isolation, so changing it from a background thread while a view reads it is a data race. Use `Self._printChanges()` inside a view body to see which property triggered (or didn't trigger) a re-render:

```
(lldb) expr Self._printChanges()
```

For the full observation diagnostic tree → `/skill axiom-swiftui` (debugging reference)

### Inspecting Actors

Actor state is best inspected with `v`, which reads memory directly without isolation concerns:

```
(lldb) v actor
```

Shows all stored properties. This works because LLDB pauses the entire process — you can read any memory regardless of actor isolation, which limits what your code may run, not what a debugger may read.

### Modifying Values at Runtime

```
(lldb) expr self.debugFlag = true
(lldb) expr myArray.append("test")
(lldb) expr self.view.backgroundColor = UIColor.red
```

Modify values without rebuilding. Useful for testing theories.

### Triggering Background Tasks (BGTaskScheduler)

Use a device: Simulator doesn't support background processing, so `submit(_:)` fails there with `BGTaskScheduler.Error.unavailable`. Once a request has been submitted, pause the app in the debugger and drive the handler by hand:

```
(lldb) e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"com.yourapp.refresh"]
(lldb) e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateExpirationForTaskWithIdentifier:@"com.yourapp.refresh"]
```

Set a breakpoint in the task handler first, run the launch command, then `continue`. See axiom-integration (skills/background-processing.md) for the full app-refresh testing workflow.

### Referencing Previous Results

`expr` stores each result in a variable (`$R0`, `$R1`, etc.); `p` doesn't:

```
(lldb) expr someValue
(Int) $R0 = 42
(lldb) expr $R0 + 10
(Int) $R1 = 52
```

---

## Playbook 4: Breakpoint Strategies

### Source Breakpoints (Basic)

```
(lldb) breakpoint set -f ViewController.swift -l 42
(lldb) b ViewController.swift:42
```

Short form `b` works for simple cases.

### Conditional Breakpoints

Break only when a condition is true:

```
(lldb) breakpoint set -f MyFile.swift -l 42 -c "index > 100"
(lldb) breakpoint set -f MyFile.swift -l 42 -c "name == \"test\""
```

**Iteration-based:** Break after N hits:

```
(lldb) breakpoint set -f MyFile.swift -l 42 -i 50
```

Ignores the first 50 hits, then breaks.

### Logpoints (Action + Auto-Continue)

Log without stopping — like a print statement but no rebuild needed:

```
(lldb) breakpoint set -f MyFile.swift -l 42
(lldb) breakpoint command add 1
> v self.value
> continue
> DONE
```

Or in Xcode: Edit breakpoint → Add Action → "Log Message" → use `@self.value@` token syntax → Check "Automatically continue"

### Symbolic Breakpoints

Break on ANY call to a method by name:

```
(lldb) breakpoint set -n viewDidLoad
(lldb) breakpoint set -n "MyClass.myMethod"
```

Break on all ObjC messages to a selector:

```
(lldb) breakpoint set -S "layoutSubviews"
```

### Exception Breakpoints

**Swift errors (break on throw):**
```
(lldb) breakpoint set -E swift
```

**Objective-C exceptions (break on throw):**
```
(lldb) breakpoint set -E objc
```

**In Xcode:** Breakpoint Navigator → + → Swift Error Breakpoint / Exception Breakpoint

This is the single most useful breakpoint for crash debugging. It stops at the throw site instead of the catch/crash site.

### Watchpoints

Break when a variable's value changes:

```
(lldb) watchpoint set variable self.count
(lldb) watchpoint set variable -w read_write myGlobal
```

Watchpoints are hardware-backed — limited to ~4 per process but very fast.

### One-Shot Breakpoints

Break once, then auto-delete:

```
(lldb) breakpoint set -f MyFile.swift -l 42 -o true
```

### Managing Breakpoints

```
(lldb) breakpoint list
(lldb) breakpoint disable 3
(lldb) breakpoint enable 3
(lldb) breakpoint delete 3
(lldb) breakpoint delete
```

---

## Playbook 5: Async/Concurrency Debugging

### Identifying Async Frames

Swift concurrency backtraces are noisy — expect `swift_job_run`, dispatch worker frames and executor internals below your code. Focus on frames from YOUR module, the ones prefixed with your module name (`MyApp` below):

```
Thread 3:
frame #0: MyApp`MyActor.doWork()
frame #1: MyApp`closure #1 in ViewController.loadData()
```

LLDB follows the task's async context, so the callers awaiting the current function appear in `bt` even though they are suspended and not on the thread's real stack.

### Inspecting Task State

A thread backtrace shows only tasks that are running now. A suspended task has no thread, so use LLDB's task commands:

```
(lldb) language swift task info
(lldb) language swift task tree
(lldb) language swift task backtrace myTask
```

`info` describes the task on the current thread. `tree` prints the parent and child tasks LLDB can find; it can miss unstructured tasks that aren't running and that no found task is waiting on. `backtrace` takes a `Task` variable or a task address and works for suspended tasks.

### Actor-Isolated Code

When stopped inside an actor:

```
(lldb) v self
```

Shows all actor state. This works because LLDB pauses the entire process and reads memory directly, so isolation doesn't get in its way.

### Task Group Inspection

When debugging task groups, break inside the group closure and inspect:

```
(lldb) v
(lldb) bt
```

Child tasks share a small pool of threads, so `bt all` shows only the ones running now. Use `language swift task tree` to see the suspended ones too.

**Cross-reference:** For Swift concurrency patterns and fix strategies → `/skill axiom-concurrency`. For profiling async performance → `/skill axiom-concurrency`

---

## Pressure Scenarios

### Scenario 1: "Release-Only Crash — LLDB Is Useless in Release"

**Situation:** Crash happens in Release builds but not Debug. Team says "we can't debug it."

**Why this fails:** Release optimizations change timing, memory layout, and can eliminate variables — making the crash non-reproducible in Debug.

**Correct approach:**

1. Build with Debug configuration but Release-like settings:
   - Optimization Level: `-O` (not `-Onone`)
   - Still include debug symbols (`DEBUG_INFORMATION_FORMAT = dwarf-with-dsym`)
2. Enable Address Sanitizer (Edit Scheme → Run → Diagnostics) — catches memory errors, at 2-3x the memory and a 2-5x slowdown
3. Use the crash report to set breakpoints at the crash site
4. Set exception breakpoints to catch the error before the crash:
   ```
   (lldb) breakpoint set -E swift
   (lldb) breakpoint set -E objc
   ```
5. If variable shows `<variable not available>`, reduce optimization where it lives:
   - Mark the function `@_optimize(none)` while debugging, or set that module's Optimization Level to `-Onone`. Xcode ignores per-file compiler flags for Swift
6. Last resort — read register values directly (variables live in registers before being optimized out):
   ```
   (lldb) register read
   (lldb) register read x0 x1 x2
   ```
   On ARM64, at the start of a function: a Swift method has `self` in `x20` (class instances) and its arguments from `x0` up; an ObjC method has `self` in `x0`, the selector in `x1` and its arguments from `x2` up. See axiom-build (skills/lldb-ref.md) Part 1 for more register commands.

### Scenario 2: "Just Add Print Statements"

**Situation:** Developer adds `print()` calls to debug, rebuilds, runs, reads console. Repeat.

**Why this fails:** Each print-debug cycle repeats edit → build → run → navigate to state → read output, often minutes. An LLDB breakpoint needs no rebuild.

**Correct approach:**

1. Set a breakpoint at the line you'd add a `print()`:
   ```
   (lldb) b MyFile.swift:42
   ```
2. Add a logpoint for "print-like" behavior without rebuilding:
   - Edit breakpoint → Add Action → Log Message → Check "Auto continue"
3. Inspect variables directly: `v self.someValue`
4. Modify variables at runtime to test theories: `expr self.debugMode = true`
5. **One breakpoint session replaces several print-debug cycles.**

**Time comparison** (rough estimates; the rebuild dominates):
| Approach | Per investigation | 5 variables |
|----------|-------------------|-------------|
| print() statements | 3-5 min (build + run) | 15-25 min |
| LLDB breakpoint | 30 sec (set + inspect) | 2.5 min |

**Exception:** In tight loops (thousands of hits/sec), logpoints add per-hit overhead. Use `-i` to skip to the iteration you care about, or use a temporary `print()` for that specific loop.

### Scenario 3: "po Doesn't Work So LLDB Is Broken"

**Situation:** Developer types `po myStruct` and gets garbage. Concludes LLDB is broken for Swift. Goes back to print debugging.

**This is a common reason developers abandon LLDB.**

**Why `po` fails:** `po` runs the value's description in your app through a compiled expression. That can fail on missing type metadata, generics, or module resolution issues. When it does work, a struct without a description prints as a field dump, and a class without one prints only its type and address.

**Correct approach:**

1. Use `v` instead of `po` — reads memory directly, no compilation:
   ```
   (lldb) v myStruct
   (lldb) v myStruct.propertyName
   ```
2. Use `p` for computed properties:
   ```
   (lldb) p myStruct.computedValue
   ```
3. Use `po` only for classes with `CustomDebugStringConvertible`
4. If `p` also fails, try specifying the language:
   ```
   (lldb) expr -l objc -- (id)0x12345
   ```
5. If everything fails, use `v self` inside a method. It compiles nothing.

---

## Anti-Patterns

| Anti-Pattern | Why It's Wrong | Better Alternative |
|---|---|---|
| `po` everything | Runs code in the app, which can fail or have side effects | `v` for values, `po` for objects with a description |
| Print-debug cycles | A rebuild per question; a breakpoint needs none | Breakpoints with logpoint actions |
| "LLDB doesn't work with Swift" | It does — wrong command choice | `v` is designed for Swift values |
| Ignoring backtraces | Jumping to guesses instead of reading the trace | `bt` first, then navigate frames |
| Conditional breakpoints on every hit | Slows execution if condition is expensive | Use `-i` (ignore count) when possible |
| Debugging optimized (Release) builds | Variables missing, code reordered | Debug configuration, or `-Onone` for the target |
| Force-continuing past exceptions | Hides the real error | Fix the exception, don't suppress it |
| No exception breakpoints set | Crashes land in system code, not throw site | Always add Swift Error + ObjC Exception breakpoints |

## Debugging Checklist

Before starting a debug session:

- [ ] Debug build configuration (not Release)
- [ ] Exception breakpoints enabled (Swift Error + ObjC Exception)
- [ ] Breakpoint set before suspected problem area
- [ ] Know which command to use: `v` for values, `p` for computed, `po` for descriptions

During debug session:

- [ ] Read stop reason (`thread info`) before anything else
- [ ] Get backtrace (`bt`) — find your frame
- [ ] Navigate to your frame (`frame select N`)
- [ ] Inspect relevant state (`v self`, `v localVar`)
- [ ] Understand the cause before writing any fix

After finding the issue:

- [ ] Set conditional breakpoint to catch recurrence
- [ ] Consider adding assertion/precondition for this case
- [ ] Remove temporary breakpoints

## Resources

**WWDC**: 2019-429, 2018-412, 2022-110370

**Docs**: /xcode/stepping-through-code-and-inspecting-variables-to-isolate-bugs, /xcode/setting-breakpoints-to-pause-your-running-app, /xcode/diagnosing-memory-thread-and-crash-issues-early

**Skills**: axiom-build (skills/lldb-ref.md), axiom-tools (skills/axsym-ref.md), axiom-shipping (skills/testflight-triage.md), axiom-performance (skills/hang-diagnostics.md), axiom-performance (skills/memory-debugging.md), axiom-integration (skills/background-processing.md), axiom-concurrency
