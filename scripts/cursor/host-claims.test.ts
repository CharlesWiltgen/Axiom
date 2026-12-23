import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import {
  CURSOR_INVOCATION_REWRITES,
  assertHostClaimRewritesFired,
  resetHostClaimRewriteTracking,
  rewriteCursorInvocations,
  rewriteCursorMcpWorkflows,
  rewriteCursorSkillReferences,
} from "./references.ts";

test("a host-claim rewrite that matches no canonical prose fails the build", () => {
  // Simulates canonical wording drifting out from under a pinned pattern: with nothing
  // rewritten since the reset, every pattern is dead and the build must refuse to ship.
  resetHostClaimRewriteTracking();
  assert.throws(
    () => assertHostClaimRewritesFired(),
    /matched no canonical text/,
  );
});

test("an MCP workflow rewrite that matches no canonical text is named when the build fails", () => {
  resetHostClaimRewriteTracking();
  rewriteCursorMcpWorkflows("Do not hand-parse `.ips` JSON unless neither axsym nor the `axiom_axsym_crash` MCP tool is available.");
  assert.throws(() => assertHostClaimRewritesFired(), (err: Error) => /\bpreset-full-ios\b/.test(err.message) && !/\bhand-parse-boundary\b/.test(err.message));
});

test("an invocation rewrite that matches no canonical text is named when the build fails", () => {
  resetHostClaimRewriteTracking();
  rewriteCursorInvocations("Launch the **memory-auditor** agent.");
  const [fired] = CURSOR_INVOCATION_REWRITES.find(([pattern]) => /\\\*\\\*/.test(pattern.source))!;
  const unfired = CURSOR_INVOCATION_REWRITES.filter(([pattern]) => pattern !== fired);
  assert.throws(() => assertHostClaimRewritesFired(), (err: Error) =>
    unfired.every(([pattern]) => err.message.includes(`invocation ${pattern}`)) &&
    !err.message.includes(`invocation ${fired}`));
});

for (const name of ["xclog", "axsym", "axui", "xcprof"]) {
  test(`Cursor ${name} guidance excludes Codex package paths and Claude PATH claims`, () => {
    const source = fs.readFileSync(`.claude-plugin/plugins/axiom/skills/axiom-tools/skills/${name}-ref.md`, "utf8");
    const rewritten = rewriteCursorSkillReferences(source);
    assert.equal(/Codex plugin installs|<plugin-root>|\*\*(?:Claude Code|Codex|Pi)\*\*/.test(rewritten), false, `${name} retained another harness invocation`);
    assert.match(rewritten, /In Cursor,/);
  });
}

test("replaces only the marked axui host setup and preserves the native workflow", () => {
  const scoped = [
    "<!-- AXIOM_AXUI_INVOCATION_BEGIN -->",
    "On Claude Code, use axui under <plugin-root>.",
    "<!-- AXIOM_AXUI_INVOCATION_END -->",
    "Use `axui run --journey inspect.json --output inspect-out`.",
  ].join("\n");
  const rewritten = rewriteCursorSkillReferences(scoped);

  assert.match(rewritten, /In Cursor,[^\n]*\.claude-plugin\/plugins\/axiom\/tools\/axui/);
  assert.match(rewritten, /axui run --journey inspect\.json --output inspect-out/);
  assert.doesNotMatch(rewritten, /Claude Code|<plugin-root>|AXIOM_AXUI_INVOCATION_/);
});

test("rewrites named agent launches but leaves article phrases alone (Axiom-d7x2)", () => {
  const cases: Array<[string, string]> = [
    ["Launch the build-fixer agent now.", "Delegate to the `build-fixer` subagent now."],
    ["- Launching an agent via Xcode config (`xcrun mcpbridge run-agent`)", "- Launching an agent via Xcode config (`xcrun mcpbridge run-agent`)"],
    ["## Letting Xcode Launch the Agent (`run-agent`)", "## Letting Xcode Launch the Agent (`run-agent`)"],
    ["Do not launch the agent.", "Do not delegate to the subagent."],
    ["before launching the agent (it has no Bash tool)", "before delegating to the subagent (it has no Bash tool)"],
    ["Xcode launches a agent", "Xcode launches a agent"],
    ["Prompts that should launch this agent:", "Prompts that should delegate to this subagent:"],
    ["prepend it to every auditor's launch prompt verbatim", "prepend it to every auditor's delegation prompt verbatim"],
    ["append it to concurrency-auditor's launch prompt.", "append it to concurrency-auditor's delegation prompt."],
    ["launch the corresponding agent(s)", "delegate to the corresponding subagent(s)"],
    ["launch the appropriate agent.", "delegate to the appropriate subagent(s)."],
  ];
  for (const [input, expected] of cases) assert.equal(rewriteCursorInvocations(input), expected, input);
});
