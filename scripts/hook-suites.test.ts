import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { execSyncFailureOutput, ERROR_WITH_DETAILS, failureDetail, phase2FailureReport, runHookSuites } from "./hook-suites.ts";

function pluginWithSuite(name: string, body: string): string {
  const plugin = fs.mkdtempSync(path.join(os.tmpdir(), "axiom-hook-suites-"));
  fs.mkdirSync(path.join(plugin, "hooks"));
  fs.writeFileSync(path.join(plugin, "hooks", name), body);
  return plugin;
}

test("runHookSuites reports a suite that exceeds its time limit as timed out, keeping what it printed", () => {
  // execSync never sets `killed`; a timeout surfaces as code ETIMEDOUT, and was
  // reported as an ordinary FAILED with partial output.
  const plugin = pluginWithSuite(
    "slow_test.py",
    "import sys, time, unittest\n\nclass T(unittest.TestCase):\n    def test_slow(self):\n        print('BEFORE-HANG', file=sys.stderr, flush=True)\n        time.sleep(3)\n",
  );
  try {
    const { failures } = runHookSuites(plugin, 1500);
    assert.equal(failures.length, 1);
    assert.match(failures[0].message, /^slow_test\.py timed out after 1\.5s\n[\s\S]*BEFORE-HANG/);
  } finally {
    fs.rmSync(plugin, { recursive: true, force: true });
  }
});

test("runHookSuites reports a failing suite with its output", () => {
  const plugin = pluginWithSuite(
    "broken_test.py",
    "import unittest\n\nclass T(unittest.TestCase):\n    def test_broken(self):\n        self.assertEqual(1, 2)\n",
  );
  try {
    const { runs, failures } = runHookSuites(plugin, 30_000);
    assert.deepEqual(
      { runs, failures: failures.map((f) => f.message.split("\n")[0]) },
      { runs: [], failures: ["broken_test.py FAILED:"] },
    );
  } finally {
    fs.rmSync(plugin, { recursive: true, force: true });
  }
});

test("execSyncFailureOutput names a timeout and keeps a real failure's output", () => {
  const failure = (cmd: string, timeout: number): unknown => {
    try {
      execSync(cmd, { stdio: "pipe", timeout });
    } catch (e) {
      return e;
    }
    throw new Error(`${cmd} did not fail`);
  };
  assert.deepEqual(
    [
      execSyncFailureOutput(failure("sleep 3", 200), 200).split("\n")[0],
      execSyncFailureOutput(failure("echo broken; exit 1", 5000), 5000).trim(),
    ],
    ["timed out after 0.2s", "broken"],
  );
});

function failureOf(command: string, options: { cwd?: string; maxBuffer?: number; timeout?: number } = {}): string {
  try {
    execSync(command, { stdio: "pipe", ...options });
  } catch (e: unknown) {
    return execSyncFailureOutput(e, options.timeout ?? 0);
  }
  throw new Error(`expected "${command}" to fail`);
}

test("execSyncFailureOutput keeps stderr when stdout has text too, errors first", () => {
  assert.equal(failureOf("echo banner; echo 'REAL REASON' >&2; exit 1"), "REAL REASON\nbanner");
});

test("execSyncFailureOutput names a failure that left no useful output", () => {
  assert.deepEqual(
    [
      failureOf("true", { cwd: "/no/such/folder" }),
      failureOf("exit 3"),
      failureOf("kill -HUP $$"),
      failureOf("echo partial; exec sleep 20", { timeout: 2000 }),
      failureOf("printf 'xxxxxxxxxxxxxxxxxxxx'", { maxBuffer: 4 }).split("\n")[0],
    ],
    [
      "could not finish: spawnSync /bin/sh ENOENT",
      "Command failed: exit 3",
      "killed by SIGHUP",
      "timed out after 2s\npartial",
      "could not finish: spawnSync /bin/sh ENOBUFS",
    ],
  );
});

test("failureDetail picks the failing lines out of colored output and says how many it left out", () => {
  const vitest = "\u001b[31m FAIL \u001b[39m src/a.test.ts > waits\nnoise\n\u001b[2m      Tests \u001b[22m \u001b[31m1 failed\u001b[39m";
  const pattern = /Tests\s+\d+.*|FAIL.*/gm;
  const many = Array.from({ length: 14 }, (_, i) => `FAIL ${i}`).join("\n");
  assert.deepEqual(
    [
      failureDetail(vitest, pattern),
      failureDetail("ERR_PNPM_X no install", pattern),
      failureDetail(many, pattern).split("\n    ").slice(-2),
    ],
    ["FAIL  src/a.test.ts > waits\n    Tests  1 failed", "ERR_PNPM_X no install", ["FAIL 11", "… and 2 more"]],
  );
});

test("failureDetail always keeps the notice saying why a command stopped", () => {
  for (const notice of ["timed out after 60s", "killed by SIGKILL", "could not finish: spawnSync /bin/sh ENOBUFS"]) {
    assert.equal(failureDetail(`${notice}\nnoise\nFAIL a`, /FAIL.*/gm), `${notice}\n    FAIL a`);
    assert.equal(failureDetail(notice, /FAIL.*/gm), notice);
  }
});

test("phase2FailureReport prints every recorded error before the instruction", () => {
  assert.equal(phase2FailureReport(["  ✗ [a] one", "  ✗ [b] two"], "Fix it."), "  ✗ [a] one\n  ✗ [b] two\n\n✗ Phase 2 FAILED. Fix it.");
});

test("ERROR_WITH_DETAILS keeps the indented lines an error lists, not its stack", () => {
  const thrown = "throw new Error(x)\n\nError: Codex labels:\n  missing: axiom-foo\n  stale: axiom-bar\n    at main (build.ts:89:9)\n    at node:internal";
  assert.equal(failureDetail(thrown, ERROR_WITH_DETAILS), "Error: Codex labels:\n  missing: axiom-foo\n  stale: axiom-bar");
});

test("failureDetail shows both ends of long output when nothing matches", () => {
  const detail = failureDetail(`usage: REAL REASON\n${"noise ".repeat(300)}LAST LINE`, /FAIL.*/gm);
  assert.match(detail, /^usage: REAL REASON[\s\S]*\n…\n[\s\S]*LAST LINE$/);
  assert.ok(detail.length < 700);
});
