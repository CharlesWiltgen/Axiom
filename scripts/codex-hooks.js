// Single source of truth for translating Axiom's Claude Code hooks manifest into
// the Codex plugin's hooks.json. Imported by scripts/build-codex.ts (the builder)
// and exercised by scripts/codex-hooks.test.ts — mirroring the codex-exclude.js
// precedent: a .js module imported with an explicit `.js` extension, because root
// scripts run under bare-node type-stripping.
//
// Codex hooks (codex-rs/hooks/) are deliberately Claude-Code-compatible: same
// hooks.json shape, same event names, same hookSpecificOutput.additionalContext
// output contract (verified 2026-06-24 — see bd axiom-25ll). So the manifest
// translation is mechanical:
//   1. Rewrite the plugin-root variable ${CLAUDE_PLUGIN_ROOT} -> ${PLUGIN_ROOT}
//      (Codex runs hook commands through `sh -lc`, so $PLUGIN_ROOT shell-expands).
//   2. Drop groups that run only CODEX_EXCLUDED_HOOK_SCRIPTS (see below), and
//      matcher groups Codex can't fire: matcher "Read" has no Codex tool
//      (canonical hookable tools are apply_patch [aliases Write/Edit], Bash,
//      spawn_agent, MCP tools). crash-route (matcher "Read") is excluded here;
//      re-triggering it via UserPromptSubmit is a documented follow-up.
//   3. Drop `matcher` on events where Codex doesn't support it (UserPromptSubmit, Stop).
//
// Generated commands select the Codex protocol with AXIOM_HARNESS=codex.

// Tool matchers with no Codex equivalent → their hook groups are dropped. Codex's
// canonical hookable tools are apply_patch (matcher aliases Write/Edit), Bash,
// spawn_agent (alias Agent), and MCP tools — there is no Read tool, so a group
// matched solely by "Read" (Axiom's crash-route) can never fire and is excluded.
// Exported so the L5 pre-deploy fidelity gate computes expected coverage without drift.
export const UNSUPPORTED_TOOL_MATCHERS = new Set(['Read']);

// Events where Codex does not support a `matcher` field (any matcher is stripped).
export const MATCHERLESS_EVENTS = new Set(['UserPromptSubmit', 'Stop']);

// Source events left out of the Codex manifest because Codex firing them is unverified.
// PostToolUseFailure carries Claude Code's failing-command output (captured 2026-10-28,
// Claude Code 2.1.312); Codex's own failure event is not captured, so it isn't emitted.
export const UNSUPPORTED_EVENTS = new Set(['PostToolUseFailure']);

// Hook SCRIPTS the Codex build leaves out: a group that runs only these is dropped from
// the manifest, and the hooks/ copy skips them.
// - pretool-crash-route.py backs the "Read" PreToolUse group; Codex has no Read tool.
// - posttool-bash-hints.py has no hint Codex can trigger: Codex's PostToolUse payload
//   (captured 2026-12-08, codex-cli 0.172.0) carries no duration_ms and no failure
//   status, which every one of its hints needs, so it would only spawn python3 after
//   every shell command (bd Axiom-3v1x). To restore it once Codex sends a duration or
//   status: drop it from this set, teach normalize_build_completion Codex's
//   tool_response shape again (removed with this exclusion), add it back to
//   codex-doctor.mjs HANDLERS/HOOK_DEPENDENCIES and the purposes map below, re-add its
//   'Axiom: PostToolUse terminal hints' label to codex-lifecycle.py HANDLERS, and invert
//   codex-lifecycle.py's shell_command_runs_no_axiom_hook check.
export const CODEX_EXCLUDED_HOOK_SCRIPTS = new Set(['pretool-crash-route.py', 'posttool-bash-hints.py']);

// True when every command in a hook group runs a script the Codex build leaves out.
function runsOnlyExcludedScripts(group) {
  const hooks = group.hooks ?? [];
  return hooks.length > 0 && hooks.every((entry) =>
    typeof entry.command === 'string' &&
    [...CODEX_EXCLUDED_HOOK_SCRIPTS].some((script) => entry.command.includes(`/hooks/${script}"`)));
}

// Codex injects $PLUGIN_ROOT for plugin-bundled hooks and runs the command via
// `sh -lc`, so the variable shell-expands exactly like Claude Code's ${CLAUDE_PLUGIN_ROOT}.
function rewriteCommand(command) {
  return `AXIOM_HARNESS=codex ${command.replaceAll('CLAUDE_PLUGIN_ROOT', 'PLUGIN_ROOT')}`;
}

/**
 * @typedef {{ type: string, command?: string }} HookEntry
 * @typedef {{ matcher?: string, hooks: HookEntry[] }} HookGroup
 * @typedef {{ hooks: Record<string, HookGroup[]> }} HooksManifest
 */

/**
 * Translate a Claude Code hooks manifest into its Codex plugin equivalent.
 * @param {HooksManifest} ccHooks
 * @returns {HooksManifest}
 */
export function translateHooksToCodex(ccHooks) {
  /** @type {Record<string, HookGroup[]>} */
  const outHooks = {};
  for (const [event, groups] of Object.entries(ccHooks.hooks ?? {})) {
    if (UNSUPPORTED_EVENTS.has(event)) continue;
    const translatedGroups = [];
    for (const group of groups) {
      // Drop groups Codex can't fire (matcher names a tool with no Codex equivalent).
      if (group.matcher !== undefined && UNSUPPORTED_TOOL_MATCHERS.has(group.matcher)) {
        continue;
      }
      if (runsOnlyExcludedScripts(group)) continue;
      const newGroup = {};
      // Keep the matcher unless this event doesn't support one.
      if (group.matcher !== undefined && !MATCHERLESS_EVENTS.has(event)) {
        newGroup.matcher = group.matcher;
      }
      newGroup.hooks = (group.hooks ?? []).map((entry) => {
        if (typeof entry.command !== 'string') return { ...entry };
        const purposes = {
          'session-start.sh': 'onboarding',
          'user-prompt-submit.py': 'routing',
          'subagent-start.py': 'subagent guidance',
        };
        const handler = Object.keys(purposes).find(name => entry.command.includes(`/hooks/${name}"`));
        return {
          ...entry,
          command: rewriteCommand(entry.command),
          ...(handler ? { statusMessage: `Axiom: ${event} ${purposes[handler]}` } : {}),
        };
      });
      translatedGroups.push(newGroup);
    }
    // Drop an event whose groups were all excluded (e.g. PreToolUse → only "Read").
    if (translatedGroups.length > 0) {
      outHooks[event] = translatedGroups;
    }
  }
  return { hooks: outHooks };
}

/**
 * True if a file in the source hooks/ directory should be copied into the Codex
 * plugin: a runtime .py/.sh script, excluding test files and scripts that back only
 * dropped hooks. Used as a DENYLIST so transitive deps (session-start.py,
 * project_detect.py — pulled in by session-start.sh but absent from hooks.json) are
 * copied automatically.
 * @param {string} filename
 * @param {Set<string>} [excluded]
 * @returns {boolean}
 */
export function shouldCopyHookScript(filename, excluded = CODEX_EXCLUDED_HOOK_SCRIPTS) {
  if (excluded.has(filename)) return false;
  if (filename.endsWith('_test.py')) return false;
  return filename.endsWith('.py') || filename.endsWith('.sh');
}
