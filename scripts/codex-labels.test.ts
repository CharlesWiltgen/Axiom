/**
 * Tests for scripts/codex-labels.js — the hand-written Codex `short_description`
 * labels (Axiom-fzke). Codex's skill-creator spec (references/openai_yaml.md) calls
 * the field a "human-facing short UI blurb (25–64 chars) for quick scanning".
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CODEX_SHORT_DESCRIPTIONS, codexShortDescription, validateCodexLabels } from "./codex-labels.js";

const CODEX_SKILLS_DIR = path.join(import.meta.dirname, "..", "axiom-codex", "skills");
const GOOD = "Find and fix what makes Xcode builds slow";

describe("codexShortDescription", () => {
  it("names the skill and the file to edit when a label is missing", () => {
    assert.throws(() => codexShortDescription("axiom-no-such-skill"), /axiom-no-such-skill.*scripts\/codex-labels\.js/s);
  });
});

describe("validateCodexLabels", () => {
  const emitted = [{ name: "axiom-a", source: "agents/a-auditor.md" }];

  it("accepts a complete map of in-range imperative labels", () => {
    assert.deepEqual(validateCodexLabels(emitted, { "axiom-a": GOOD }), []);
  });

  it("reports a missing label with the agent or suite it comes from", () => {
    assert.deepEqual(validateCodexLabels(emitted, {}), ["missing: axiom-a (from agents/a-auditor.md) has no label"]);
  });

  it("reports a label for a skill the build no longer emits", () => {
    assert.deepEqual(validateCodexLabels([], { "axiom-gone": GOOD }), ["stale: axiom-gone is not a Codex skill any more"]);
  });

  const outOfRange: [label: string, length: number][] = [
    ["x".repeat(24), 24],
    ["x".repeat(65), 65],
  ];
  for (const [label, length] of outOfRange) {
    it(`reports a ${length}-char label as outside 25–64`, () => {
      assert.deepEqual(validateCodexLabels(emitted, { "axiom-a": label }), [`length: axiom-a is ${length} chars ("${label}")`]);
    });
  }

  const badWording = [
    `${GOOD}...`,
    `${GOOD}…`,
    "Use when an Xcode build is slow to finish",
    "The user mentions slow Xcode builds a lot",
    `Find "slow" Xcode builds and fix them now`,
    "Find slow Xcode builds\\and fix them today",
    "Find slow Xcode builds\nand fix them today",
  ];
  for (const label of badWording) {
    it(`reports ${JSON.stringify(label)} as truncated, trigger wording or unsafe in YAML`, () => {
      assert.equal(validateCodexLabels(emitted, { "axiom-a": label }).filter((p) => p.startsWith("wording:")).length, 1);
    });
  }
});

describe("CODEX_SHORT_DESCRIPTIONS", () => {
  it("labels exactly the skills the committed Codex variant contains", () => {
    const emitted = fs
      .readdirSync(CODEX_SKILLS_DIR)
      .filter((name) => fs.existsSync(path.join(CODEX_SKILLS_DIR, name, "agents", "openai.yaml")))
      .map((name) => ({ name, source: `axiom-codex/skills/${name}` }));
    assert.deepEqual(validateCodexLabels(emitted), [], "fix scripts/codex-labels.js, then run npm run build:codex");
  });

  it("is what every generated openai.yaml carries", () => {
    const mismatched = Object.entries(CODEX_SHORT_DESCRIPTIONS)
      .filter(([name, label]) => {
        const file = path.join(CODEX_SKILLS_DIR, name, "agents", "openai.yaml");
        return !fs.existsSync(file) || !fs.readFileSync(file, "utf8").includes(`  short_description: ${JSON.stringify(label)}\n`);
      })
      .map(([name]) => name);
    assert.deepEqual(mismatched, [], "run npm run build:codex");
  });
});
