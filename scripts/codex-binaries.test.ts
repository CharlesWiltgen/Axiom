import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { HELPERS } from "./codex-doctor.mjs";
import { axuiExecutables } from "./swift-tool.ts";

const helpers = Object.entries(HELPERS).map(([name, args]) => ({ name, args }));

describe("generated Codex helpers", () => {
  it("ships executable canonical helpers and the xcproject license", () => {
    for (const { name } of helpers) {
      const source = path.resolve(".claude-plugin/plugins/axiom/tools", name);
      const shipped = path.resolve("axiom-codex/tools", name);
      assert.equal(
        fs.existsSync(shipped),
        true,
        `${name} missing from Codex package`,
      );
      assert.deepEqual(fs.readFileSync(shipped), fs.readFileSync(source));
      assert.equal(
        fs.statSync(shipped).mode & 0o777,
        fs.statSync(source).mode & 0o777,
      );
      assert.ok(fs.statSync(shipped).mode & 0o111, `${name} is not executable`);
    }
    assert.deepEqual(
      fs.readFileSync("axiom-codex/licenses/xcproject.txt"),
      fs.readFileSync(".claude-plugin/plugins/axiom/licenses/xcproject.txt"),
    );
  });
  it("runs help for executable-probed helpers from outside the project", {
    skip: process.platform !== "darwin",
  }, () => {
    for (const { name, args } of helpers) {
      if (args === null) continue;
      const shipped = path.resolve("axiom-codex/tools", name);
      const result = spawnSync(shipped, args, {
        cwd: "/private/tmp",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(
        result.status,
        0,
        `${name} help failed: ${result.error?.message ?? result.stderr}`,
      );
      assert.ok(
        (result.stdout + result.stderr).length > 0,
        `${name} help was empty`,
      );
    }
  });
  // The packed runtime is verified statically elsewhere; only running it proves that it
  // loads, is signed, and matches the audit assets its host pins.
  for (const directory of [".claude-plugin/plugins/axiom/tools", "axiom-codex/tools"]) {
    it(`runs the packed axui runtime from ${directory}`, {
      skip: process.platform !== "darwin" || process.arch !== "arm64",
    }, () => {
      const temp = fs.mkdtempSync(path.join(os.tmpdir(), "axui-shipped-"));
      try {
        const launcher = path.resolve(directory, "axui");
        const run = (...args: string[]) => spawnSync(launcher, args, {
          cwd: "/private/tmp", encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: temp },
        });
        const help = run("--help");
        assert.equal(help.status, 0, help.stderr);
        assert.match(help.stdout + help.stderr, /axui run --journey/);
        const audit = run("doctor", "--verify-native-audit-package");
        assert.equal(audit.status, 0, audit.stdout + audit.stderr);
        const cache = path.join(temp, `axiom-axui-${process.getuid!()}`);
        const published = fs.readdirSync(cache).find((name) => /^[a-f\d]{64}$/.test(name));
        assert.ok(published);
        const runtime = fs.realpathSync(path.join(cache, published));
        for (const name of axuiExecutables) {
          const signature = spawnSync("/usr/bin/codesign", ["--verify", "--strict", path.join(runtime, name)], { encoding: "utf8" });
          assert.equal(signature.status, 0, `${name}: ${signature.stderr}`);
        }
        // Each refuses to start without its supervisor; a library that cannot load kills it instead.
        // Stdin is a FIFO this process holds open, as a supervisor's pipe would be. With stdin at
        // /dev/null the parent-EOF watchdog raced the usage check and exited 74 instead of 64 in
        // about 1% of launches (measured 13 of 1,200; 0 of 1,200 with the FIFO). The child inherits
        // the read-write handle, so it never sees end-of-input: SIGKILL keeps the timeout a real bound.
        // The race itself is in the workers, which start the watchdog before the usage check.
        const fifo = path.join(temp, "worker-stdin");
        assert.equal(spawnSync("/usr/bin/mkfifo", [fifo]).status, 0);
        const stdin = fs.openSync(fifo, "r+");
        try {
          for (const [name, status] of [["axui-mac-worker", 64], ["axui-simulator-worker", 64], ["axui-legacy-tree-worker", 2]] as const) {
            const worker = spawnSync(path.join(runtime, name), [], { encoding: "utf8", timeout: 30_000, stdio: [stdin, "pipe", "pipe"], killSignal: "SIGKILL" });
            assert.deepEqual([worker.status, worker.signal], [status, null], `${name}: ${worker.stderr}`);
          }
        } finally {
          fs.closeSync(stdin);
        }
        for (const name of ["axui", "axui-legacy-tree-worker", "axui-mac-worker", "axui-simulator-worker", "axui-computed-voiceover"]) {
          const archs = spawnSync("/usr/bin/lipo", ["-archs", path.join(runtime, name)], { encoding: "utf8" });
          assert.match(archs.stdout, /\barm64\b/, name);
        }
      } finally {
        fs.rmSync(temp, { recursive: true, force: true });
      }
    });
  }
});
