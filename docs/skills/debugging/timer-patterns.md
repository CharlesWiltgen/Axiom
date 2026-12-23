# Timer Safety Patterns

Production-safe timer patterns preventing DispatchSourceTimer crashes and RunLoop mode gotchas.

## When to Use

Use this skill when:
- Timer stops firing during scrolling
- EXC_BREAKPOINT (SIGTRAP) crash in timer code
- Choosing between Timer, DispatchSourceTimer, Combine, or async timer APIs
- Implementing a repeating timer with proper lifecycle management

## Example Prompts

- "My timer stops when the user scrolls the list"
- "I'm getting EXC_BREAKPOINT (SIGTRAP) in my DispatchSourceTimer code"
- "Should I use Timer or DispatchSourceTimer?"
- "How do I safely cancel a DispatchSourceTimer?"
- "What's the best timer API for a background polling task?"

## What This Skill Provides

- Timer vs DispatchSourceTimer vs Combine vs AsyncTimerSequence decision tree
- The 4 DispatchSourceTimer crash patterns (each traps the process — EXC_BREAKPOINT with SIGTRAP on arm64) with safe alternatives
- RunLoop mode explanation (why `.default` breaks during scrolling)
- Copy-paste SafeDispatchTimer wrapper class with state machine
- Swift 6 isolation for timer handlers that update the UI
- Common anti-patterns with their costs and fixes
- 3 pressure scenarios for deadline resistance

## Related

- [Timer Patterns Reference](/reference/timer-patterns-ref) – API reference for all timer APIs with lifecycle diagrams and LLDB commands
- [Memory Debugging](/skills/debugging/memory-debugging) – Timer as Pattern 1 memory leak (Timer retains target)
- [Energy Optimization](/skills/debugging/energy) – Timer tolerance and energy-efficient scheduling

## Resources

**WWDC**: 2017-706

**Skills**: axiom-integration, axiom-performance
