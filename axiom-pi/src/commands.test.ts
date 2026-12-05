import { describe, it, expect } from "vitest";
import { AXIOM_COMMANDS, AUDIT_AREAS } from "./commands.ts";

describe("AXIOM_COMMANDS", () => {
  // Parity with the plugin's commands/*.md is pre-deploy check 12k (validatePiCommands);
  // a hand-kept list here would be a third copy of the set.
  it("registers unique /axiom-* command names", () => {
    const names = AXIOM_COMMANDS.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => !/^axiom-[a-z-]+$/.test(n))).toEqual([]);
  });

  it("gives every command a non-empty prompt for both empty and non-empty args", () => {
    for (const cmd of AXIOM_COMMANDS) {
      expect(cmd.prompt("").length).toBeGreaterThan(0);
      expect(cmd.prompt("Foo.swift").length).toBeGreaterThan(0);
    }
  });
});

describe("axiom-fix-build prompt", () => {
  const fixBuild = AXIOM_COMMANDS.find((c) => c.name === "axiom-fix-build")!;

  it("asks before anything destructive instead of applying fixes outright", () => {
    expect(fixBuild.prompt("")).toContain("asking before anything destructive");
    expect(fixBuild.prompt("")).not.toContain("apply the fix");
  });
});

describe("axiom-audit prompt", () => {
  const audit = AXIOM_COMMANDS.find((c) => c.name === "axiom-audit")!;

  it("names the area when one is given", () => {
    expect(audit.prompt("memory")).toContain("memory");
  });

  it("routes 'all' to a full health check", () => {
    expect(audit.prompt("all")).toContain("health check");
  });

  it("suggests audits when no area is given", () => {
    expect(audit.prompt("")).toContain("which Axiom audits");
  });

  it("offers the audit areas as completions", () => {
    expect(audit.completions).toBe(AUDIT_AREAS);
  });
});

describe("axiom-analyze-crash prompt", () => {
  it("includes the crash file path argument", () => {
    const cmd = AXIOM_COMMANDS.find((c) => c.name === "axiom-analyze-crash")!;
    expect(cmd.prompt("/tmp/foo.ips")).toContain("/tmp/foo.ips");
  });
});

describe("native UI commands", () => {
  it.each(["axiom-ui", "axiom-test-simulator"])("routes %s to axui with explicit scope and no fallback", (name) => {
    const cmd = AXIOM_COMMANDS.find((c) => c.name === name)!;
    const prompt = cmd.prompt("inspect the Save button");
    expect(prompt).toContain("inspect the Save button");
    expect(prompt).toContain("Read axiom-tools (axui-ref) first and follow its launcher selection rules.");
    expect(prompt).not.toContain("`axui --help`");
    expect(prompt).toContain("exact simulator UUID and app bundle ID");
    expect(prompt).toContain("Do not substitute AXe");
    expect(prompt).not.toMatch(/\bxcui\b|axiom_axui_/);
  });
});

// Axiom-muad: these three were added to Claude Code after the Pi port and never followed.
describe("axiom-resolve-deps prompt", () => {
  const cmd = AXIOM_COMMANDS.find((c) => c.name === "axiom-resolve-deps")!;
  it("maps both dependency graphs and asks before editing Package.swift", () => {
    expect(cmd.prompt("")).toContain("Package.resolved");
    expect(cmd.prompt("")).toContain("asking before changing or deleting any file or clearing a cache");
    expect(cmd.prompt("")).toContain("skills/build-debugging.md");
  });
});

describe("axiom-modernize prompt", () => {
  const cmd = AXIOM_COMMANDS.find((c) => c.name === "axiom-modernize")!;
  it("runs the modernization audit with a migration path per finding", () => {
    expect(cmd.prompt("")).toContain("modernization");
    expect(cmd.prompt("")).toContain("@Observable");
  });
});

describe("axiom-siri prompt", () => {
  const cmd = AXIOM_COMMANDS.find((c) => c.name === "axiom-siri")!;
  it("runs the readiness loop through the metadata analyzer, naming the scheme when given", () => {
    expect(cmd.prompt("")).toContain("sirimetadataanalyzer");
    expect(cmd.prompt("MyApp")).toContain("MyApp");
  });
  it("keeps the canonical safeguards", () => {
    const prompt = cmd.prompt("");
    for (const clause of ["ask before selecting another Xcode", "ask before using any device", "only the source audit and stop",
      "fix CRITICAL findings before building", "xcodebuild inventory first", "ExtractAppIntentsMetadata",
      "-showBuildSettings", "newer than this build's start", "extract.actionsdata"]) {
      expect(prompt).toContain(clause);
    }
  });
});
