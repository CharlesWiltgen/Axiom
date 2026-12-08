import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";
import { HELPERS, HANDLERS, HOOK_DEPENDENCIES, inspectInstallation } from "./codex-doctor.mjs";

const helpers = Object.keys(HELPERS);
const version = "27.1.2";
const healthyHelper = "#!/bin/sh\nprintf 'Usage: helper\\n'\n";

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "axiom-doctor-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const directory of [
    ".codex-plugin",
    "skills/axiom-build",
    "hooks",
    "tools",
    "nested/cwd",
  ]) {
    await fs.mkdir(path.join(root, directory), { recursive: true });
  }
  await fs.writeFile(
    path.join(root, ".codex-plugin/plugin.json"),
    JSON.stringify({
      name: "axiom",
      version,
      skills: "./skills/",
      mcpServers: "./.mcp.json",
    }),
  );
  await fs.writeFile(
    path.join(root, "skills/axiom-build/SKILL.md"),
    "---\nname: axiom-build\ndescription: Build guidance\n---\n",
  );
  await fs.writeFile(path.join(root, "hooks/session-start.sh"), healthyHelper, {
    mode: 0o755,
  });
  for (const dependency of HOOK_DEPENDENCIES["session-start.sh"]) {
    await fs.writeFile(
      path.join(root, "hooks", dependency),
      "# synthetic hook dependency\n",
    );
  }
  await fs.writeFile(
    path.join(root, "hooks/hooks.json"),
    JSON.stringify({
      hooks: {
        SessionStart: [
          {
            hooks: [
              {
                type: "command",
                command:
                  'AXIOM_HARNESS=codex "${PLUGIN_ROOT}/hooks/session-start.sh"',
                statusMessage: "Axiom: SessionStart onboarding",
              },
            ],
          },
        ],
      },
    }),
  );
  await fs.writeFile(
    path.join(root, ".mcp.json"),
    JSON.stringify({
      mcpServers: {
        axiom: { command: "npx", args: ["-y", `axiom-mcp@${version}`] },
      },
    }),
  );
  for (const helper of helpers.filter(name => name !== "axui"))
    await fs.writeFile(path.join(root, "tools", helper), healthyHelper, {
      mode: 0o755,
    });
  await packedAxui(root);
  return root;
}

const PART_LIMIT = 4 * 1024 * 1024;

async function packedAxui(root: string, payloads = [Buffer.from("synthetic archive")]) {
  const tools = path.join(root, "tools");
  const archive = createHash("sha256");
  const names = [];
  for (const [index, bytes] of payloads.entries()) {
    const name = `.axui.zip.${String(index).padStart(4, "0")}`;
    archive.update(bytes);
    await fs.writeFile(path.join(tools, name), bytes, { mode: 0o644 });
    names.push(name);
  }
  const template = await fs.readFile(new URL("./axui-codex-launcher.sh", import.meta.url), "utf8");
  const launcher = template.replace("@ARCHIVE_PARTS@", names.join(" "))
    .replace("@ARCHIVE_SHA256@", archive.digest("hex"))
    .replace("@ENTRY@", "axui");
  await fs.writeFile(path.join(tools, "axui"), launcher, { mode: 0o755 });
  return { launcher, names, tools };
}

describe("packed axui doctor", () => {
  it("should refuse a shell impostor without executing it", async (t) => {
    const root = await fixture(t);
    const file = path.join(root, "tools/axui");
    await fs.writeFile(file, "#!/bin/sh\nprintf executed > launcher-marker\nexit 0\n");

    const report = await inspectInstallation({ packageRoot: root, platform: "darwin", arch: "arm64" });
    const executed = await fs.stat(path.join(root, "launcher-marker")).then(() => true, () => false);
    assert.deepEqual([report.helpers.axui, executed], [{ status: "invalid" }, false]);
  });

  for (const [platform, arch, status] of [
    ["darwin", "arm64", "package_verified"],
    ["linux", "arm64", "unsupported_platform"],
    ["darwin", "x64", "wrong_architecture"],
  ] as const) {
    it(`should report ${status} for an intact archive on ${platform}/${arch}`, async (t) => {
      const root = await fixture(t);
      await packedAxui(root, [Buffer.alloc(PART_LIMIT, 1), Buffer.from("last")]);
      const report = await inspectInstallation({ packageRoot: root, platform, arch });
      assert.deepEqual(report.helpers.axui, { status });
    });
  }

  for (const [mutation, expected] of [
    ["missing launcher", "missing"],
    ["non-executable launcher", "not_executable"],
    ["linked launcher", "invalid"],
    ["changed launcher", "invalid"],
    ["missing part", "invalid"],
    ["extra part", "invalid"],
    ["reordered parts", "invalid"],
    ["short middle part", "invalid"],
    ["oversized final part", "invalid"],
    ["linked part", "invalid"],
    ["changed digest", "invalid"],
  ] as const) {
    it(`should reject ${mutation} without spawning axui`, async (t) => {
      const root = await fixture(t);
      const { launcher, names, tools } = await packedAxui(root, [Buffer.alloc(PART_LIMIT, 1), Buffer.from("last")]);
      const entry = path.join(tools, "axui");
      const first = path.join(tools, names[0]);
      const second = path.join(tools, names[1]);
      switch (mutation) {
      case "missing launcher": await fs.unlink(entry); break;
      case "non-executable launcher": await fs.chmod(entry, 0o644); break;
      case "linked launcher":
        await fs.rename(entry, path.join(tools, "not-the-launcher"));
        await fs.symlink("not-the-launcher", entry);
        break;
      case "changed launcher": await fs.writeFile(entry, launcher + "# not canonical\n"); break;
      case "missing part": await fs.unlink(first); break;
      case "extra part": await fs.writeFile(path.join(tools, ".axui.zip.0002"), "extra"); break;
      case "reordered parts":
        await fs.writeFile(entry, launcher.replace(names.join(" "), [...names].reverse().join(" ")));
        break;
      case "short middle part": await fs.truncate(first, PART_LIMIT - 1); break;
      case "oversized final part": await fs.truncate(second, PART_LIMIT + 1); break;
      case "linked part":
        await fs.rename(second, path.join(tools, "not-a-part"));
        await fs.symlink("not-a-part", second);
        break;
      case "changed digest": await fs.writeFile(second, "diff"); break;
      }
      const report = await inspectInstallation({ packageRoot: root, platform: "darwin", arch: "arm64" });
      assert.deepEqual(report.helpers.axui, { status: expected });
    });
  }
});

describe("inspectInstallation", () => {
  it("should probe exactly the helpers the plugin ships", async () => {
    assert.deepEqual(
      Object.keys(HELPERS).sort(),
      (await fs.readdir(".claude-plugin/plugins/axiom/tools")).filter((name) => !name.startsWith(".")).sort(),
    );
  });

  it(
    "should reject a metadata pipe without blocking",
    { skip: process.platform === "win32" },
    async (t) => {
      const root = await fixture(t);
      const metadata = path.join(root, "metadata-pipe");
      assert.equal(spawnSync("mkfifo", [metadata]).status, 0);
      const result = spawnSync(
        process.execPath,
        [
          path.resolve("axiom-codex/scripts/doctor.mjs"),
          "--package-root",
          root,
          "--host-metadata",
          metadata,
        ],
        { encoding: "utf8", timeout: 10_000 },
      );
      assert.ifError(result.error);
      assert.equal(result.status, 1, result.stderr);
      assert.equal(JSON.parse(result.stdout).host.status, "invalid");
    },
  );
  for (const dependency of HOOK_DEPENDENCIES["session-start.sh"]) {
    it(`should report missing SessionStart dependency ${dependency}`, async (t) => {
      const root = await fixture(t);
      await fs.unlink(path.join(root, "hooks", dependency));
      assert.equal(
        (await inspectInstallation({ packageRoot: root })).hooks.status,
        "missing_handler",
      );
    });
  }

  it("should accept optional nested host metadata fields", async (t) => {
    const root = await fixture(t);
    const report = await inspectInstallation({
      packageRoot: root,
      hostMetadata: { hookTrust: "trusted", mcp: { version }, xcode: {} },
    });
    assert.deepEqual(
      [
        report.host.status,
        report.hooks.trust,
        report.mcp.connection,
        report.mcp.versionMatch,
        report.xcode,
      ],
      [
        "caller_supplied",
        "trusted",
        "unknown",
        "match",
        { status: "unknown", version: null },
      ],
    );
  });

  it("should run the generated doctor through a symlinked package path", async (t) => {
    const root = await fixture(t);
    await fs.symlink(path.resolve("axiom-codex"), path.join(root, "installed"));
    const result = spawnSync(
      process.execPath,
      [path.join(root, "installed/scripts/doctor.mjs")],
      { cwd: path.join(root, "nested/cwd"), encoding: "utf8", timeout: 20000 },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).package.status, "ok");
  });
  it("should distinguish package integrity from unobserved host capabilities", async (t) => {
    const root = await fixture(t);
    const report = await inspectInstallation({ packageRoot: root, platform: "darwin", arch: "arm64" });
    assert.deepEqual(report, {
      schemaVersion: 1,
      package: { status: "ok", version },
      skills: { status: "ok", count: 1 },
      hooks: {
        status: "ok",
        count: 1,
        events: ["SessionStart"],
        trust: "unknown",
      },
      mcp: {
        status: "pinned",
        configuredVersion: version,
        observedVersion: null,
        connection: "unknown",
        versionMatch: "unknown",
      },
      helpers: Object.fromEntries(
        helpers.map((name) => [name, { status: name === "axui" ? "package_verified" : "available" }]),
      ),
      host: { status: "not_supplied", version: null },
      xcode: { status: "unknown", version: null },
    });
  });

  for (const [name, mode, expected] of [
    ["missing", "missing", "missing"],
    ["non-executable", "permissions", "not_executable"],
    ["wrong architecture", "architecture", "wrong_architecture"],
    ["unsupported platform", "platform", "unsupported_platform"],
    ["failed help", "failed", "help_failed"],
    ["timed-out help", "timeout", "timeout"],
    ["invalid executable", "invalid", "launch_error"],
  ]) {
    it(`should report ${name} without leaking helper output`, async (t) => {
      const root = await fixture(t);
      const helperPath = path.join(root, "tools/xcsym");
      if (mode === "missing") await fs.unlink(helperPath);
      if (mode === "permissions") await fs.chmod(helperPath, 0o644);
      if (mode === "architecture" || mode === "platform") {
        const header = Buffer.alloc(32);
        header.writeUInt32LE(0xfeedfacf, 0);
        header.writeUInt32LE(0x01000007, 4);
        await fs.writeFile(helperPath, header);
      }
      if (mode === "failed")
        await fs.writeFile(
          helperPath,
          "#!/bin/sh\necho secret-path >&2\nexit 3\n",
        );
      if (mode === "timeout")
        await fs.writeFile(helperPath, "#!/bin/sh\nwhile :; do :; done\n");
      if (mode === "invalid")
        await fs.writeFile(helperPath, "#!/nonexistent/axiom-interpreter\n");
      const report = await inspectInstallation({
        packageRoot: root,
        platform: mode === "platform" ? "linux" : "darwin",
        arch: "arm64",
        timeoutMs: mode === "timeout" ? 150 : 3000,
      });
      assert.deepEqual(report.helpers.xcsym, { status: expected });
      assert.doesNotMatch(
        JSON.stringify(report),
        /secret-path|axiom-doctor-test|nonexistent/,
      );
    });
  }

  it("should read only allowlisted caller-supplied host metadata", async (t) => {
    const root = await fixture(t);
    const report = await inspectInstallation({
      packageRoot: root,
      hostMetadata: {
        runtimeVersion: "0.154.0-alpha.6.2",
        hookTrust: "untrusted",
        mcp: { version: "27.1.1", status: "connected" },
        xcode: { status: "unavailable", version: null },
        secret: "do-not-retain",
        env: { TOKEN: "do-not-retain" },
      },
    });
    assert.deepEqual(
      [report.host, report.hooks.trust, report.mcp, report.xcode],
      [
        { status: "caller_supplied", version: "0.154.0-alpha.6.2" },
        "untrusted",
        {
          status: "pinned",
          configuredVersion: version,
          observedVersion: "27.1.1",
          connection: "connected",
          versionMatch: "mismatch",
        },
        { status: "unavailable", version: null },
      ],
    );
    assert.doesNotMatch(JSON.stringify(report), /do-not-retain|TOKEN|secret/);
  });

  it("should reject malformed capability values without echoing them", async (t) => {
    const root = await fixture(t);
    const report = await inspectInstallation({
      packageRoot: root,
      hostMetadata: {
        runtimeVersion: "private-path",
        hookTrust: "private-path",
        mcp: { version: "private-path", status: "private-path" },
        xcode: { status: "private-path", version: "private-path" },
      },
    });
    assert.deepEqual(
      [
        report.host,
        report.hooks.trust,
        report.mcp.connection,
        report.mcp.observedVersion,
        report.xcode,
      ],
      [
        { status: "invalid", version: null },
        "unknown",
        "unknown",
        null,
        { status: "unknown", version: null },
      ],
    );
    assert.doesNotMatch(JSON.stringify(report), /private-path/);
  });

  for (const [target, content, field] of [
    [".codex-plugin/plugin.json", "{", "package"],
    ["hooks/hooks.json", '{"hooks":[]}', "hooks"],
    [".mcp.json", '{"mcpServers":null}', "mcp"],
  ]) {
    it(`should report invalid ${field} metadata`, async (t) => {
      const root = await fixture(t);
      await fs.writeFile(path.join(root, target), content);
      const report = await inspectInstallation({ packageRoot: root });
      assert.equal(report[field].status, "invalid");
    });
  }

  it("should report a missing hook handler as broken package integrity", async (t) => {
    const root = await fixture(t);
    await fs.unlink(path.join(root, "hooks/session-start.sh"));
    assert.equal(
      (await inspectInstallation({ packageRoot: root })).hooks.status,
      "missing_handler",
    );
  });

  it("should distinguish an unpinned server from unknown live availability", async (t) => {
    const root = await fixture(t);
    await fs.writeFile(
      path.join(root, ".mcp.json"),
      JSON.stringify({
        mcpServers: { axiom: { command: "npx", args: ["-y", "axiom-mcp"] } },
      }),
    );
    assert.deepEqual((await inspectInstallation({ packageRoot: root })).mcp, {
      status: "unpinned",
      configuredVersion: null,
      observedVersion: null,
      connection: "unknown",
      versionMatch: "unknown",
    });
  });

  it("should run the generated doctor from a clean unrelated cwd", async () => {
    const script = path.resolve("axiom-codex/scripts/doctor.mjs");
    const result = spawnSync(process.execPath, [script], {
      cwd: os.tmpdir(),
      encoding: "utf8",
      timeout: 20000,
    });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.package.status, "ok");
    const manifest = JSON.parse(await fs.readFile(path.join("axiom-codex", "hooks/hooks.json"), "utf8"));
    assert.equal(report.hooks.count, Object.values(manifest.hooks).flat().flatMap((group: { hooks: unknown[] }) => group.hooks).length);
    assert.equal(report.host.status, "not_supplied");
    if (process.platform === "darwin")
      assert.deepEqual(
        report.helpers,
        Object.fromEntries(
          helpers.map((name) => [name, { status: name === "axui" ? "package_verified" : "available" }]),
        ),
      );
  });

  for (const [configuration, mcpFile, exitStatus] of [
    ["unpinned", { mcpServers: { axiom: { command: "npx", args: ["-y", "axiom-mcp"] } } }, 0],
    ["pinned", { mcpServers: { axiom: { command: "npx", args: ["-y", `axiom-mcp@${version}`] } } }, 0],
    ["invalid", { mcpServers: null }, 1],
    ["missing", null, 1],
  ] as const) {
    it(`should exit ${exitStatus} for an otherwise healthy package with ${configuration} MCP startup`, async (t) => {
      const root = await fixture(t);
      const target = path.join(root, ".mcp.json");
      if (mcpFile === null) await fs.unlink(target);
      else await fs.writeFile(target, JSON.stringify(mcpFile));
      const result = spawnSync(
        process.execPath,
        [path.resolve("scripts/codex-doctor.mjs"), "--package-root", root],
        { encoding: "utf8", timeout: 20000 },
      );
      assert.deepEqual(
        [result.status, JSON.parse(result.stdout).mcp.status],
        [exitStatus, configuration],
      );
    });
  }

  it("should configure generated MCP startup unpinned so it resolves the latest published server", async () => {
    const manifest = JSON.parse(
      await fs.readFile("axiom-codex/.mcp.json", "utf8"),
    );
    assert.deepEqual(manifest.mcpServers.axiom, {
      command: "npx",
      args: ["-y", "axiom-mcp"],
    });
  });
});

const hooksDirectory = ".claude-plugin/plugins/axiom/hooks";

function fileExists(target: string) {
  return fs.stat(target).then(
    () => true,
    () => false,
  );
}

// Derive what a handler really needs from the hooks' own source: a shell
// wrapper needs the .py payloads it runs, and a .py handler needs every
// sibling module it imports — top-level, lazy, or guarded alike, because a
// healthy package ships them all. The scan skips `"""` blocks, so docstring
// prose cannot contribute an import, and counts an import as local exactly
// when the sibling file exists — which drops stdlib and `__future__` names.
async function derivedDependencies(handler: string): Promise<string[]> {
  const queue = [handler];
  const closure = new Set<string>();
  while (queue.length) {
    const current = queue.pop();
    if (current === undefined || closure.has(current)) continue;
    closure.add(current);
    const source = await fs.readFile(path.join(hooksDirectory, current), "utf8");
    if (current.endsWith(".sh")) {
      for (const line of source.split("\n")) {
        if (!/\bpython3?\b/.test(line)) continue;
        for (const reference of line.matchAll(/[A-Za-z0-9_-]+\.py\b/g))
          if (await fileExists(path.join(hooksDirectory, reference[0])))
            queue.push(reference[0]);
      }
      continue;
    }
    let inDocstring = false;
    for (const line of source.split("\n")) {
      const delimiters = line.match(/"""/g)?.length ?? 0;
      if (inDocstring) {
        if (delimiters > 0) inDocstring = false;
        continue;
      }
      if (line.trimStart().startsWith('"""')) {
        if (delimiters < 2) inDocstring = true;
        continue;
      }
      const from = line.match(/^\s*from\s+([A-Za-z_]\w*)\s+import\b/);
      const plain = from === null ? line.match(/^\s*import\s+(.+)$/) : null;
      const imports = from
        ? [from[1]]
        : (plain?.[1] ?? "")
            .split(",")
            .map((part) => part.replace(/\s*#.*$/, "").trim());
      for (const imported of imports) {
        const name = imported.match(
          /^([A-Za-z_]\w*)(?:\.\w+)*(?:\s+as\s+\w+)?$/,
        )?.[1];
        if (name === undefined) continue;
        const candidate = `${name}.py`;
        if (await fileExists(path.join(hooksDirectory, candidate)))
          queue.push(candidate);
      }
    }
  }
  return [...closure].filter((name) => name !== handler).sort();
}

describe("HOOK_DEPENDENCIES", () => {
  it("should declare exactly the known handlers", () => {
    assert.deepEqual(
      Object.keys(HOOK_DEPENDENCIES).sort(),
      Object.keys(HANDLERS).sort(),
    );
  });

  for (const handler of Object.keys(HANDLERS).sort()) {
    it(`should match the dependencies derived from ${handler}`, async () => {
      assert.deepEqual(
        [...HOOK_DEPENDENCIES[handler]].sort(),
        await derivedDependencies(handler),
        `${handler}: list every sibling file the hooks' imports need, and nothing else`,
      );
    });
  }
});
