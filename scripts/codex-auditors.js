import { agentToSkillName } from "./codex-exclude.js";

export function adaptHealthCheckForCodex(content, agents) {
  // Map only auditors Phase 1 can select. A whole-file substring match also mapped
  // build-fixer and test-failure-analyzer, which the canonical text names only in a
  // footnote, inviting a mutating build fix inside a read-only audit.
  const phase1Start = content.indexOf("## Phase 1:");
  const phase1End = content.indexOf("\n## Phase 2:", phase1Start);
  if (phase1Start < 0 || phase1End < 0) {
    throw new Error("Codex health-check orchestration drift: Phase 1 or Phase 2 heading not found");
  }
  const phase1 = content.slice(phase1Start, phase1End);
  const selectable = agents.filter(
    (name) => name !== "health-check" && new RegExp(`(?<![a-z0-9-])${name}(?![a-z0-9-])`).test(phase1),
  );
  if (selectable.length === 0) {
    throw new Error("Codex health-check orchestration drift: Phase 1 names no auditor");
  }
  const replacements = [
    [
      "You are an orchestrator that launches specialized Axiom auditors in parallel, collects their findings, deduplicates by file:line, and produces a unified health report.",
      "Run specialized Axiom auditor procedures using the execution mode below, collect their findings, deduplicate by file:line, and produce a unified health report.\n\nCodex does not provide the command launcher that constructs diff scope. If the user requests a diff audit, obtain a verified `DIFF SCOPE` block before auditing; do not fall back to a full audit because the block is missing. The caller must supply the base ref, merge-base SHA, and complete changed Swift-file list. Full audits require no scope block.",
    ],
    ["## Phase 2: Launch Auditors in Parallel", "## Phase 2: Run Selected Auditor Procedures"],
    [
      "Dispatch one Agent call per auditor selected in Phase 1. Do not merge auditors, skip them, or run their scans inline. N selected → N Agent calls in parallel.\n\nIssue every selected auditor's Agent call in the same message, so they run in parallel. Run them in the foreground (`run_in_background: false`, if the Agent tool has that parameter): in `claude -p` and the Agent SDK you wait only for foreground auditors, and one that outlasts you reports to the main conversation instead. Where they run in the background anyway, as in an interactive terminal session, wait for every result before you finish. Never finish with only word that auditors are running. If you must finish without an auditor's result, list it in the report as not completed, and end your final message by telling the main conversation to save each late report to `scratch/health-check-{area}-{date}.md` and merge it into the unified report, giving that report's path and the merge rules from Phase 3.\n\nTell each auditor to return its full report as its result, not to write a file: the auditors can't write files, so you save the reports you receive in Phase 3.",
      "Read each selected auditor's matching local Codex skill below using an available file reader. If using Axiom MCP instead, call `axiom_get_agent` with the canonical auditor name (the left column below), not `axiom_read_skill` with a generated Codex skill ID. Use the returned procedure as instructions in this execution mode; its Claude model/tool metadata does not select Codex capabilities. Keep one distinct procedure and report per selected auditor; do not merge or omit audits.\n\nChoose execution mode from actual host capabilities and delegation policy:\n\n- If delegation is permitted and `spawn_agent` plus completion tools such as `wait_agent` are available, delegate each procedure with its skill path, Phase 0 scope, exclusions, and emphasis, and have it return its full report; you save the reports in Phase 3. Use bounded batches within the host's concurrency limit, counting this orchestrator and already running agents. Wait for results and release occupied slots before starting more; never spawn every auditor at once without checking capacity.\n- If delegation is unavailable or prohibited, run the matching skills sequentially in this session, saving each distinct report as Phase 3 describes before the next procedure. Do not invent tools or silently skip audits.\n- Preserve the user's requested model and reasoning effort. Otherwise inherit the current model; do not substitute a Claude model label. If the requested model cannot run, report that limitation instead of substituting another model.\n\nAuditor-to-skill mapping:\n\n" + [...selectable].sort().map(name => `- \`${name}\` → \`${agentToSkillName(name)}\` (\`../${agentToSkillName(name)}/SKILL.md\`)`).join("\n"),
    ],
    [
      "1. Wait until every auditor launched in Phase 2 has delivered its result before proceeding (Phase 2 says what to do if you must finish without one).",
      "1. Collect each delegated result using the available completion tools, or collect each sequential procedure's full report. Wait for all selected audits to finish or have a recorded failure before proceeding. A failure or unavailable capability is not a passed audit.",
    ],
    [
      "Orchestrates multiple specialized auditors in parallel, deduplicates findings, and produces a unified report.",
      "Runs all selected specialized auditor procedures through bounded delegation or sequential execution, deduplicates findings, and produces a unified report.",
    ],
  ];
  let adapted = content;
  for (const [before, after] of replacements) {
    if (adapted.split(before).length !== 2) {
      throw new Error(`Codex health-check orchestration drift: expected one occurrence of ${before.slice(0, 80)}`);
    }
    adapted = adapted.replace(before, after);
  }
  return adapted;
}
