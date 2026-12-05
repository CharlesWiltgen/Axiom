import assert from "node:assert/strict";
import fs from "node:fs";
import matter from "gray-matter";
import { readPluginTreeSync } from "../axiom-mcp/src/loader/plugin-tree.ts";
import test from "node:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FOOTPRINT_CEILINGS,
  measureFootprints,
  reportFootprints,
  SESSION_START_SPAN_CEILING,
  sessionStartSpanChars,
} from "./always-on-footprint.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tree = readPluginTreeSync(path.join(root, ".claude-plugin/plugins/axiom"));

// "Always-on" = what Axiom puts in the model's context before the user has said
// anything. The skill listing is only ~10% of it on Claude Code; agent
// descriptions dominate. Measuring only the listing hid that for a long time.
test("measures every harness Axiom ships to", () => {
  const names = measureFootprints(root, tree).map((f) => f.harness).sort();
  assert.deepEqual(names, ["claude-code", "codex", "cursor", "mcp"]);
});

test("every harness reports parts that sum to its total", () => {
  for (const f of measureFootprints(root, tree)) {
    assert.equal(
      f.total,
      f.parts.reduce((n, p) => n + p.chars, 0),
      `${f.harness} parts do not sum to total`,
    );
    assert.ok(f.total > 0, `${f.harness} measured zero`);
  }
});

// Agent descriptions are `description: |` block scalars. A reader that only
// handles single-line values would score them at ~1 char each and report the
// listing as negligible. The floor is well under the real value (Axiom-2fa cut
// it to ~6k) and far over what a single-line reader can produce.
test("reads block-scalar agent descriptions, not just the sigil", () => {
  const cc = measureFootprints(root, tree).find((f) => f.harness === "claude-code");
  const agents = cc!.parts.find((p) => p.label === "agent listing");
  assert.ok(agents, "claude-code should measure an agent listing");
  assert.ok(
    agents.chars > 4_000,
    `agent listing measured ${agents.chars} — block scalars are being missed`,
  );
});

// Every skill writes its description inline (`description: Use when …`), which is
// the opposite shape from the agents. The reader handles both, but only the
// block-scalar case was guarded — and an inline-blind reader scores 27 skill
// descriptions at a handful of chars and reports the listing as free. This
// computes the expectation from the files so the guard cannot drift with the
// reader. (Axiom-dylr; the same silent-zero class bit run.py's hook path and an
// ad-hoc crash-triage check on 2026-09-15.)
test("reads the inline skill descriptions every SKILL.md uses", () => {
  const cc = measureFootprints(root, tree).find((f) => f.harness === "claude-code");
  const skills = cc!.parts.find((p) => p.label === "skill listing");
  assert.ok(skills, "claude-code should measure a skill listing");

  const dir = path.join(root, ".claude-plugin/plugins/axiom/skills");
  let expected = 0;
  let counted = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(dir, entry.name, "SKILL.md");
    if (!fs.existsSync(file)) continue;
    // Parse with YAML, not with a copy of the reader's own regex: a second
    // regex over the same shape agrees with the reader even when both are
    // wrong (a quoted value keeps its quotes; a continuation line is dropped).
    const raw = fs.readFileSync(file, "utf8");
    const { data } = matter(raw);
    const value = String(data.description ?? "").trim();
    if (!value) continue;
    // Assert the SHAPE against the file text, not against the parsed value.
    // gray-matter resolves a block scalar to its content — `description: |` with
    // two indented lines gives "line one\nline two\n" — so a check on the parsed
    // value can only fire when a description's literal text is "|". A skill that
    // adopts a block scalar changes the byte count summed below, and the guard
    // that exists to notice exactly that could never fire.
    assert.doesNotMatch(
      raw.split(/^---[ \t]*$/m)[1] ?? "",
      /^description:[ \t]*[|>][-+]?[ \t]*$/m,
      `${entry.name}: block-scalar skill descriptions need this test extended`,
    );
    expected += value.length;
    counted += 1;
  }

  assert.ok(
    counted >= 20,
    `only ${counted} inline skill descriptions found — this guard would be vacuous`,
  );
  assert.equal(
    skills.chars,
    expected,
    "skill listing must equal the parsed sum of the skill descriptions",
  );
});

// Claude Code and Cursor carry the same 42 agents, and since Axiom-2fa both ship
// the first sentence only. Near-parity is the invariant that keeps it that way:
// it was 6.4x before the frontmatter examples moved into the agent bodies, so
// restoring examples to the frontmatter (or any other listing growth) breaks
// this ratio rather than silently costing every session ~33k chars.
test("claude-code and cursor carry the same agents for about the same cost", () => {
  const by = Object.fromEntries(
    measureFootprints(root, tree).map((f) => [f.harness, f]),
  );
  const ccAgents = by["claude-code"].parts.find((p) => p.label === "agent listing")!;
  const cursorAgents = by["cursor"].parts.find((p) => p.label === "agent listing")!;
  const drift = Math.abs(ccAgents.chars - cursorAgents.chars) / ccAgents.chars;
  assert.ok(
    drift < 0.1,
    `claude-code agents (${ccAgents.chars}) and cursor agents (${cursorAgents.chars}) ` +
      `differ by ${(drift * 100).toFixed(0)}% — the same agents should cost about the same`,
  );
});

// The ratchet. These only ever move DOWN. Raising one to make a build pass
// silently re-opens the growth this file exists to catch.
test("no harness exceeds its tracked ceiling", () => {
  for (const f of measureFootprints(root, tree)) {
    const ceiling = FOOTPRINT_CEILINGS[f.harness];
    assert.ok(ceiling, `${f.harness} has no ceiling`);
    assert.ok(
      f.total <= ceiling,
      `${f.harness} always-on footprint ${f.total} exceeds ceiling ${ceiling} — ` +
        `reduce the footprint; do not raise the ceiling`,
    );
  }
});

// The session-start hook injects only the AXIOM_SESSION_START span of
// axiom-tools/SKILL.md. Counting the whole file would overstate it, and a
// missing marker would silently put the whole file back in every session.
test("counts only the marked span the session-start hook injects", () => {
  const skill = path.join(root, ".claude-plugin/plugins/axiom/skills/axiom-tools/SKILL.md");
  const whole = fs.readFileSync(skill, "utf8").length;
  const span = sessionStartSpanChars(skill);
  assert.ok(span > 0, "the span should not be empty");
  assert.ok(span < whole, `span ${span} should be smaller than the whole skill ${whole}; are the markers missing?`);
  assert.ok(
    span <= SESSION_START_SPAN_CEILING,
    `session-start span ${span} exceeds ${SESSION_START_SPAN_CEILING}: with the hook's run-time facts ` +
      `it would pass Claude Code's 10,000-char hook limit — shrink the span`,
  );
  const cc = measureFootprints(root, tree).find((f) => f.harness === "claude-code")!;
  assert.equal(cc.parts.find((p) => p.label === "session-start hook injection")!.chars, span);
});

test("report names each harness and its token estimate", () => {
  const out = reportFootprints(root);
  for (const h of ["claude-code", "cursor", "codex", "mcp"]) {
    assert.match(out, new RegExp(h));
  }
  assert.match(out, /tokens/);
});
