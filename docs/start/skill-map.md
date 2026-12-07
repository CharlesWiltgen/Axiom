# Skill Map

Visual overview of Axiom's two-layer routing architecture. <!--ax:routers-->27<!--/ax--> routers organize <!--ax:skills-->290<!--/ax--> skills, <!--ax:agents-->44<!--/ax--> agents, and <!--ax:commands-->18<!--/ax--> commands into discoverable domains.

## How It Works

Axiom uses **progressive disclosure** — you never need to memorize skill names. Ask a question, and the right router activates automatically:

1. **Your question** hits one of <!--ax:routers-->27<!--/ax--> domain routers
2. The **router** selects the right specialized skill, agent, or command
3. You get **expert guidance** tailored to your specific issue

## Overview

<SkillMapGrid />

Each card is one router. **Discipline** skills teach idiomatic workflows and best practices. **Reference** skills provide complete API guides with code examples. **Diagnostic** skills offer troubleshooting decision trees for specific failure patterns. **Agents** scan your code autonomously and report issues; a card counts the agents its router can launch, so an agent shared by two routers appears on both. **Commands**, explicit `/axiom:` invocations for on-demand audits, appear in the totals below rather than on the cards.

**Apple Docs** also gives your assistant the official Apple guides and Swift compiler diagnostics bundled in your installed Xcode.

## Counts

| Category | Count |
|----------|-------|
| Routers | <!--ax:routers-->27<!--/ax--> |
| Skills | <!--ax:skills-->290<!--/ax--> |
| Agents | <!--ax:agents-->44<!--/ax--> |
| Commands | <!--ax:commands-->18<!--/ax--> |

