import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import * as swiftTool from "./swift-tool.ts";
import {
  checkCodexToolArtifacts,
  checkSwiftToolBuild,
  recordSwiftToolBuild,
  swiftToolInputs,
} from "./swift-tool.ts";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swift-tool-"));
  const files = [
    "tools/xcproject/Package.swift",
    "tools/xcproject/Package.resolved",
    "tools/xcproject/Makefile",
    "tools/xcproject/Sources/xcproject/main.swift",
    "tools/xcproject/THIRD_PARTY_LICENSE.txt",
    "scripts/swift-tool.ts",
    ".claude-plugin/plugins/axiom/tools/xcproject",
    ".claude-plugin/plugins/axiom/licenses/xcproject.txt",
  ];
  for (const file of files) {
    const dest = path.join(root, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(
      dest,
      file.endsWith("Package.swift")
        ? '.executableTarget(name: "xcproject")'
        : "fixture",
    );
  }
  fs.chmodSync(
    path.join(root, ".claude-plugin/plugins/axiom/tools/xcproject"),
    0o755,
  );
  return root;
}

describe("Swift tool build provenance", () => {
  it("records only the files that build xcproject, not the checker that reads the record", () => {
    // Listing the checker made any edit to it demand a rebuild of an unchanged binary.
    assert.deepEqual(
      Object.keys(swiftToolInputs(process.cwd())).filter((file) =>
        !file.startsWith("tools/xcproject/")
      ),
      [],
    );
  });

  for (
    const mutation of [
      "clean",
      "manifest-deleted",
      "library-manifest",
      "source-deleted",
      "source-changed",
      "binary-changed",
      "license-changed",
      "record-missing",
      "record-invalid",
      "mtime-only",
      "identical-rebuild",
    ] as const
  ) {
    it(`validates ${mutation} against the recorded build inputs`, () => {
      const root = fixture();
      try {
        recordSwiftToolBuild(root, swiftToolInputs(root));
        const source = path.join(
          root,
          "tools/xcproject/Sources/xcproject/main.swift",
        );
        const manifest = path.join(root, "tools/xcproject/Package.swift");
        const record = path.join(
          root,
          ".claude-plugin/plugins/axiom/build-info/xcproject.json",
        );
        if (mutation === "manifest-deleted") fs.unlinkSync(manifest);
        if (mutation === "library-manifest") {
          fs.writeFileSync(manifest, '.target(name: "xcproject")');
        }
        if (mutation === "source-deleted") fs.unlinkSync(source);
        if (mutation === "source-changed") {
          fs.writeFileSync(source, "changed source");
        }
        if (mutation === "binary-changed") {
          fs.writeFileSync(
            path.join(root, ".claude-plugin/plugins/axiom/tools/xcproject"),
            "changed binary",
          );
        }
        if (mutation === "license-changed") {
          fs.writeFileSync(
            path.join(
              root,
              ".claude-plugin/plugins/axiom/licenses/xcproject.txt",
            ),
            "changed license",
          );
        }
        if (mutation === "record-missing") fs.unlinkSync(record);
        if (mutation === "record-invalid") fs.writeFileSync(record, "{}");
        if (mutation === "mtime-only") fs.utimesSync(source, 1, 1);
        if (mutation === "identical-rebuild") {
          fs.appendFileSync(
            path.join(root, "tools/xcproject/Makefile"),
            "\n# comment",
          );
          recordSwiftToolBuild(root, swiftToolInputs(root));
        }
        const problems = checkSwiftToolBuild(root);
        if (["clean", "mtime-only", "identical-rebuild"].includes(mutation)) {
          assert.deepEqual(problems, []);
        } else {assert.ok(
            problems.length > 0,
            `${mutation} must fail build validation`,
          );}
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
  it("rejects sources changed while a build was running", () => {
    const root = fixture();
    try {
      const snapshot = swiftToolInputs(root);
      fs.appendFileSync(
        path.join(root, "tools/xcproject/Sources/xcproject/main.swift"),
        "changed",
      );
      assert.throws(
        () => recordSwiftToolBuild(root, snapshot),
        /inputs.*changed/i,
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("checkCodexToolArtifacts", () => {
  for (
    const mutation of [
      "clean",
      "finder-dotfile",
      "missing",
      "changed",
      "unstaged",
      "staged-mode",
      "staged-license",
      "staged-binary",
      "both-staged-nonexec",
      "generated-symlink",
    ] as const
  ) {
    it(`checks ${mutation} Codex artifact parity`, () => {
      const root = fixture();
      const binary = "axiom-codex/tools/xcproject";
      const license = "axiom-codex/licenses/xcproject.txt";
      try {
        fs.mkdirSync(path.join(root, "axiom-codex/tools"), { recursive: true });
        fs.mkdirSync(path.join(root, "axiom-codex/licenses"));
        fs.copyFileSync(
          path.join(root, ".claude-plugin/plugins/axiom/tools/xcproject"),
          path.join(root, binary),
        );
        fs.copyFileSync(
          path.join(
            root,
            ".claude-plugin/plugins/axiom/licenses/xcproject.txt",
          ),
          path.join(root, license),
        );
        execFileSync("git", ["init", "-q", root]);
        execFileSync("git", ["-C", root, "add", "."]);
        if (mutation === "missing") fs.unlinkSync(path.join(root, binary));
        if (mutation === "changed") {
          fs.appendFileSync(path.join(root, binary), "changed");
        }
        if (mutation === "unstaged") {
          execFileSync("git", ["-C", root, "rm", "--cached", binary]);
        }
        if (mutation === "staged-mode") {
          execFileSync("git", [
            "-C",
            root,
            "update-index",
            "--chmod=-x",
            binary,
          ]);
        }
        if (mutation === "both-staged-nonexec") {
          execFileSync("git", [
            "-C",
            root,
            "update-index",
            "--chmod=-x",
            binary,
            ".claude-plugin/plugins/axiom/tools/xcproject",
          ]);
        }
        if (mutation === "staged-license") {
          fs.appendFileSync(path.join(root, license), "changed");
          execFileSync("git", ["-C", root, "add", license]);
          fs.copyFileSync(
            path.join(
              root,
              ".claude-plugin/plugins/axiom/licenses/xcproject.txt",
            ),
            path.join(root, license),
          );
        }
        if (mutation === "finder-dotfile") {
          // Gitignored, so Finder can create it unseen; it is not a helper.
          fs.writeFileSync(
            path.join(root, ".claude-plugin/plugins/axiom/tools/.DS_Store"),
            "finder",
          );
        }
        if (mutation === "staged-binary") {
          fs.appendFileSync(path.join(root, binary), "changed");
          execFileSync("git", ["-C", root, "add", binary]);
          fs.copyFileSync(
            path.join(root, ".claude-plugin/plugins/axiom/tools/xcproject"),
            path.join(root, binary),
          );
        }
        if (mutation === "generated-symlink") {
          fs.unlinkSync(path.join(root, binary));
          fs.symlinkSync(path.join(root, ".claude-plugin/plugins/axiom/tools/xcproject"), path.join(root, binary));
        }
        const problems = checkCodexToolArtifacts(root, mutation !== "generated-symlink");
        if (mutation === "clean" || mutation === "finder-dotfile") {
          assert.deepEqual(problems, []);
        } else {assert.ok(
            problems.length > 0,
            `${mutation} must fail distribution validation`,
          );}
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
});

describe("bundled axui runtime", () => {
  const canonical = ".claude-plugin/plugins/axiom/tools";
  const generated = "axiom-codex/tools";
  const asset = ".axui/Stub.framework/Versions/A/Stub";
  const frameworkLink = ".axui/Stub.framework/Versions/Current";
  const archive = ".axui.zip";

  for (const link of ["absolute", "relative"]) {
    it(`runs axui through a PATH symlink (${link} target) and checks the adjacent archive`, () => {
      const root = fixture();
      try {
        const installed = path.join(root, canonical);
        const stage = path.join(root, "signed stage");
        const bin = path.join(root, "user bin");
        fs.mkdirSync(stage);
        fs.mkdirSync(bin);
        fs.writeFileSync(path.join(stage, "axui"), '#!/bin/sh\nprintf "%s\\n" "$1"\n', { mode: 0o755 });
        swiftTool.packageAxuiRuntime(stage, installed);
        const launcher = path.join(installed, "axui");
        fs.symlinkSync(link === "relative" ? path.relative(bin, launcher) : launcher, path.join(bin, "axui"));
        const invoke = () => spawnSync("axui", ["argument with spaces"], {
          cwd: root, encoding: "utf8", env: { ...process.env, PATH: `${bin}:/usr/bin:/bin`, TMPDIR: root },
        });
        const intact = invoke();
        assert.deepEqual([intact.status, intact.stdout, intact.stderr], [0, "argument with spaces\n", ""]);
        fs.appendFileSync(path.join(installed, `${archive}.0000`), "damaged part");
        const damaged = invoke();
        assert.deepEqual([damaged.status, damaged.stdout, damaged.stderr], [1, "", "axui: runtime archive is missing or has the wrong checksum\n"]);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }

  it("installs the same checksum-pinned size-bounded runtime in both marketplaces", () => {
    const root = fixture();
    const source = path.join(root, canonical);
    const shipped = path.join(root, generated);
    const stage = path.join(root, "signed stage");
    const limit = 5 * 1024 * 1024;
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    try {
      fs.mkdirSync(path.join(stage, "Versions/A"), { recursive: true });
      fs.symlinkSync("A", path.join(stage, "Versions/Current"));
      fs.writeFileSync(path.join(stage, "Versions/A/image"), Buffer.alloc(limit, 42));
      fs.writeFileSync(path.join(stage, "axui"), '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nreadlink Versions/Current\nwc -c < Versions/Current/image\n', { mode: 0o755 });
      fs.writeFileSync(path.join(source, "xcui"), "legacy xcui", { mode: 0o755 });
      const stageLink = path.join(root, "stage alias");
      fs.symlinkSync(stage, stageLink);
      assert.throws(() => swiftTool.packageAxuiRuntime(stageLink, source), /real stage directory/);
      swiftTool.packageAxuiRuntime(stage, source);
      const parts = fs.readdirSync(source).filter((name) => name.startsWith(`${archive}.`)).sort();
      assert.deepEqual(parts, [`${archive}.0000`, `${archive}.0001`]);
      assert.ok(parts.every((name) => fs.statSync(path.join(source, name)).size <= limit));
      assert.equal(fs.existsSync(path.join(source, ".axui")), false);
      assert.equal(fs.existsSync(path.join(source, archive)), false);
      swiftTool.copyCodexTools(source, shipped);
      for (const name of ["axui", "xcui", ...parts]) {
        assert.deepEqual(fs.readFileSync(path.join(shipped, name)), fs.readFileSync(path.join(source, name)));
      }
      fs.mkdirSync(path.join(root, "axiom-codex/licenses"));
      fs.copyFileSync(path.join(source, "../licenses/xcproject.txt"), path.join(root, "axiom-codex/licenses/xcproject.txt"));
      git("init", "-q");
      git("add", ".");
      assert.deepEqual(checkCodexToolArtifacts(root, true), []);
      const checkout = path.join(root, "fresh checkout");
      fs.mkdirSync(checkout);
      git("checkout-index", "--all", `--prefix=${checkout}/`);
      const invoke = (dir: string, temp = root) => spawnSync(path.join(dir, "axui"), {
        encoding: "utf8", env: { ...process.env, TMPDIR: temp },
      });
      for (const dir of [canonical, generated]) {
        const run = invoke(path.join(checkout, dir), fs.mkdtempSync(path.join(root, "fresh cache-")));
        assert.deepEqual([run.status, run.stdout.trim().split(/\s+/), run.stderr], [0, ["A", String(limit)], ""]);
      }
      const tail = path.join(source, parts[1]);
      const tailBytes = fs.readFileSync(tail);
      fs.appendFileSync(tail, "damaged part");
      git("add", path.relative(root, tail));
      let run = invoke(source);
      assert.deepEqual([run.status, run.stdout], [1, ""]);
      assert.match(run.stderr, /runtime archive.*checksum/);
      fs.writeFileSync(tail, tailBytes);
      assert.match(checkCodexToolArtifacts(root, true).join("\n"), /\.axui\.zip\.0001.*Git index/);
      fs.renameSync(tail, path.join(source, `${archive}.0002`));
      assert.match(checkCodexToolArtifacts(root, false).join("\n"), /\.axui\.zip.*order/);
      run = invoke(source);
      assert.deepEqual([run.status, run.stdout], [1, ""]);
      assert.match(run.stderr, /runtime archive.*checksum/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  for (const mutation of ["none", "missing asset", "extra asset", "changed asset", "staged asset", "staged extra", "staged alias", "staged missing", "staged both nonexec", "staged-only xcui alias"]) {
    it(`preserves and verifies the installed layout with ${mutation}`, () => {
      const root = fixture();
      const source = (file: string) => path.join(root, canonical, file);
      const shipped = (file: string) => path.join(root, generated, file);
      const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
      try {
        fs.mkdirSync(path.dirname(source(asset)), { recursive: true });
        fs.writeFileSync(source(asset), "signed framework bytes");
        fs.symlinkSync("A", source(frameworkLink));
        fs.symlinkSync("Versions/Current/Stub", source(".axui/Stub.framework/Stub"));
        fs.writeFileSync(source(".axui/axui"), "#!/bin/sh\ncd \"$(dirname \"$0\")\" || exit 1\nreadlink Stub.framework/Versions/Current\nreadlink Stub.framework/Stub\ncat Stub.framework/Stub\nprintf '\\n%s\\n' \"$1\"\ncat\nexit 23\n", { mode: 0o755 });
        fs.symlinkSync(".axui/axui", source("axui"));
        fs.copyFileSync(source(".axui/axui"), source(".axui/xcui"));
        fs.symlinkSync(".axui/xcui", source("xcui"));
        assert.equal(typeof swiftTool.copyCodexTools, "function");
        swiftTool.copyCodexTools(source(""), shipped(""));
        assert.ok(fs.lstatSync(shipped("axui")).isFile(), "Codex drops symlinks during marketplace installation");
        assert.ok(fs.lstatSync(shipped("xcui")).isFile());
        assert.ok(fs.lstatSync(shipped(archive)).isFile());
        assert.equal(fs.existsSync(shipped(".axui")), false);
        fs.mkdirSync(path.join(root, "axiom-codex/licenses"));
        fs.copyFileSync(path.join(root, canonical, "../licenses/xcproject.txt"), path.join(root, "axiom-codex/licenses/xcproject.txt"));
        git("init", "-q");
        git("add", ".");
        if (mutation === "missing asset") fs.unlinkSync(shipped(archive));
        if (mutation === "extra asset") {
          fs.mkdirSync(shipped(".axui"));
          fs.writeFileSync(shipped(".axui/extra"), "stray");
        }
        if (mutation === "changed asset") fs.appendFileSync(shipped(archive), "different bytes");
        if (mutation === "staged asset") {
          const original = fs.readFileSync(shipped(archive));
          fs.appendFileSync(shipped(archive), "different bytes");
          git("add", `${generated}/${archive}`);
          fs.writeFileSync(shipped(archive), original);
        }
        if (mutation === "staged extra") {
          fs.mkdirSync(shipped(".axui"));
          fs.writeFileSync(shipped(".axui/extra"), "stray");
          git("add", `${generated}/.axui/extra`);
          fs.unlinkSync(shipped(".axui/extra"));
        }
        if (mutation === "staged alias") {
          const original = fs.readFileSync(shipped("axui"));
          fs.copyFileSync(source(".axui/axui"), shipped("axui"));
          git("add", `${generated}/axui`);
          fs.writeFileSync(shipped("axui"), original);
        }
        if (mutation === "staged missing") git("rm", "--cached", `${generated}/${archive}`);
        if (mutation === "staged both nonexec") git("update-index", "--chmod=-x", `${canonical}/.axui/axui`, `${generated}/axui`);
        if (mutation === "staged-only xcui alias") {
          fs.unlinkSync(source("xcui"));
          fs.unlinkSync(shipped("xcui"));
        }
        const problems = checkCodexToolArtifacts(root, true);
        if (mutation === "none") {
          assert.deepEqual(problems, []);
          const relocated = path.join(root, "fresh checkout");
          fs.mkdirSync(relocated);
          execFileSync("/bin/sh", ["-c", 'umask 077; exec git checkout-index --all --prefix="$1/"', "sh", relocated], { cwd: root });
          const rebuilt = path.join(root, "rebuilt");
          swiftTool.copyCodexTools(path.join(relocated, canonical), rebuilt);
          assert.deepEqual(fs.readFileSync(path.join(rebuilt, archive)), fs.readFileSync(shipped(archive)));
          const launcher = path.join(relocated, generated, "axui");
          const env = { ...process.env, TMPDIR: root, UNZIP: "-j", UNZIPOPT: "-a" };
          const invoke = () => spawnSync(launcher, ["argument with spaces"], {
            cwd: os.tmpdir(), input: "stdio\n", encoding: "utf8", env,
          });
          const expected = [23, "A\nVersions/Current/Stub\nsigned framework bytes\nargument with spaces\nstdio\n"];
          const run = invoke();
          assert.deepEqual([run.status, run.stdout, run.stderr], [...expected, ""]);
          const cache = path.join(root, `axiom-axui-${process.getuid!()}`);
          const cached = fs.readdirSync(cache).find((name) => /^[a-f\d]{64}$/.test(name));
          assert.ok(cached);
          fs.unlinkSync(path.join(fs.realpathSync(path.join(cache, cached)), "axui"));
          const recovered = invoke();
          assert.deepEqual([recovered.status, recovered.stdout, recovered.stderr], [...expected, ""]);
          const unsafeTemp = path.join(root, "nonsticky shared temp");
          fs.mkdirSync(unsafeTemp);
          fs.chmodSync(unsafeTemp, 0o777);
          const nestedTemp = path.join(unsafeTemp, "private child");
          fs.mkdirSync(nestedTemp, { mode: 0o700 });
          const unsafeTemps = [unsafeTemp, nestedTemp];
          if (process.platform === "darwin") {
            const aclTemp = path.join(root, "shared by ACL");
            fs.mkdirSync(aclTemp, { mode: 0o700 });
            execFileSync("/bin/chmod", ["+a", "nobody allow add_file,delete_child,search", aclTemp]);
            unsafeTemps.push(aclTemp);
          }
          for (const temp of unsafeTemps) {
            const unsafe = spawnSync(launcher, { encoding: "utf8", env: { ...env, TMPDIR: temp } });
            assert.deepEqual([unsafe.status, unsafe.stdout], [1, ""]);
            assert.match(unsafe.stderr, /temporary directory/);
          }
          fs.appendFileSync(path.join(relocated, generated, archive), "damaged archive");
          const damaged = invoke();
          assert.equal(damaged.stdout, "");
          assert.match(damaged.stderr, /runtime archive.*checksum/);
          assert.notEqual(damaged.status, 0);
        } else {
          assert.ok(problems.some((problem) => /\.axui|tools\/(axui|xcui)/.test(problem)), problems.join("\n"));
        }
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }

  for (const [location, target] of [
    ["axui", "xcproject"],
    ["other-helper", "xcproject"],
    [".axui/escape", "../xcproject"],
    [".axui/absolute", "/usr/bin/true"],
    [".axui/dangling", "missing"],
  ]) {
    it(`refuses the unapproved link ${location} -> ${target}`, () => {
      const root = fixture();
      const source = path.join(root, canonical);
      const shipped = path.join(root, generated);
      try {
        fs.mkdirSync(path.join(source, ".axui"));
        fs.copyFileSync(path.join(source, "xcproject"), path.join(source, ".axui/axui"));
        if (location !== "axui") fs.symlinkSync(".axui/axui", path.join(source, "axui"));
        fs.symlinkSync(target, path.join(source, location));
        assert.equal(typeof swiftTool.copyCodexTools, "function");
        assert.throws(() => swiftTool.copyCodexTools(source, shipped), new RegExp(location));
        assert.equal(fs.existsSync(path.join(shipped, ".axui")), false);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
});

describe("checkSwiftToolBuild index", () => {
  for (
    const mutation of [
      "clean",
      "large-clean",
      "source",
      "added-source",
      "binary",
      "license",
      "record",
    ] as const
  ) {
    it(`validates ${mutation} against the staged build record`, () => {
      const root = fixture();
      try {
        if (mutation === "large-clean") {
          fs.writeFileSync(
            path.join(root, ".claude-plugin/plugins/axiom/tools/xcproject"),
            Buffer.alloc(2 * 1024 * 1024, 17),
          );
        }
        recordSwiftToolBuild(root, swiftToolInputs(root));
        execFileSync("git", ["init", "-q", root]);
        execFileSync("git", ["-C", root, "add", "."]);
        const file = {
          source: "tools/xcproject/Sources/xcproject/main.swift",
          "added-source": "tools/xcproject/Sources/xcproject/extra.swift",
          binary: ".claude-plugin/plugins/axiom/tools/xcproject",
          license: ".claude-plugin/plugins/axiom/licenses/xcproject.txt",
          record: ".claude-plugin/plugins/axiom/build-info/xcproject.json",
          clean: "",
          "large-clean": "",
        }[mutation];
        if (file) {
          const target = path.join(root, file);
          const previous = fs.existsSync(target)
            ? fs.readFileSync(target)
            : null;
          fs.writeFileSync(target, "staged change");
          execFileSync("git", ["-C", root, "add", file]);
          if (previous) fs.writeFileSync(target, previous);
          else fs.unlinkSync(target);
        }
        assert.deepEqual(checkSwiftToolBuild(root), []);
        const problems = checkSwiftToolBuild(root, true);
        if (!file) assert.deepEqual(problems, []);
        else {assert.ok(
            problems.length > 0,
            `${mutation} index must fail independently of working tree`,
          );}
        if (mutation === "large-clean") {
          fs.mkdirSync(path.join(root, "axiom-codex/tools"), { recursive: true });
          fs.mkdirSync(path.join(root, "axiom-codex/licenses"));
          fs.copyFileSync(
            path.join(root, ".claude-plugin/plugins/axiom/tools/xcproject"),
            path.join(root, "axiom-codex/tools/xcproject"),
          );
          fs.copyFileSync(
            path.join(
              root,
              ".claude-plugin/plugins/axiom/licenses/xcproject.txt",
            ),
            path.join(root, "axiom-codex/licenses/xcproject.txt"),
          );
          execFileSync("git", ["-C", root, "add", "axiom-codex"]);
          assert.deepEqual(checkCodexToolArtifacts(root, true), []);
        }
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
  it("reports a missing canonical tools directory as a validation problem", () => {
    const root = fixture();
    try {
      fs.rmSync(path.join(root, ".claude-plugin/plugins/axiom/tools"), {
        recursive: true,
      });
      assert.ok(checkCodexToolArtifacts(root, false).length > 0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

function axbuildFixture() {
  const root = fixture();
  for (
    const file of [
      "Package.swift",
      "Makefile",
      "Sources/AxBuildCore/Domain.swift",
      "Sources/AxBuildCore/Domain.test.swift",
      "Sources/AxBuildCore/Fixtures/example.swift",
      "Sources/axbuild/main.swift",
    ]
  ) {
    const destination = path.join(root, "tools/axbuild", file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(
      destination,
      file === "Package.swift"
        ? '.executableTarget(name: "axbuild")'
        : "axbuild fixture",
    );
  }
  const binary = path.join(root, ".claude-plugin/plugins/axiom/tools/axbuild");
  fs.writeFileSync(binary, "axbuild binary");
  fs.chmodSync(binary, 0o755);
  return root;
}

describe("axbuild build provenance", () => {
  it("tracks each tool independently and excludes pure tests and fixtures", () => {
    const root = axbuildFixture();
    try {
      const original = swiftToolInputs(root);
      assert.deepEqual(Object.keys(swiftToolInputs(root, "axbuild")), [
        "tools/axbuild/Makefile",
        "tools/axbuild/Package.swift",
        "tools/axbuild/Sources/AxBuildCore/Domain.swift",
        "tools/axbuild/Sources/axbuild/main.swift",
      ]);
      fs.appendFileSync(
        path.join(root, "tools/axbuild/Sources/AxBuildCore/Domain.swift"),
        "changed",
      );
      assert.deepEqual(swiftToolInputs(root), original);
      recordSwiftToolBuild(root, swiftToolInputs(root, "axbuild"), "axbuild");
      assert.deepEqual(checkSwiftToolBuild(root, false, "axbuild"), []);
      const record = JSON.parse(
        fs.readFileSync(
          path.join(
            root,
            ".claude-plugin/plugins/axiom/build-info/axbuild.json",
          ),
          "utf8",
        ),
      );
      assert.equal(record.license, undefined);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  for (
    const mutation of [
      "clean",
      "source-changed",
      "source-deleted",
      "source-added",
      "test-changed",
      "fixture-changed",
      "binary-changed",
      "nonexecutable",
    ] as const
  ) {
    it(`checks axbuild ${mutation} without license placeholders`, () => {
      const root = axbuildFixture();
      try {
        recordSwiftToolBuild(root, swiftToolInputs(root, "axbuild"), "axbuild");
        const source = path.join(
          root,
          "tools/axbuild/Sources/AxBuildCore/Domain.swift",
        );
        if (mutation === "source-changed") fs.appendFileSync(source, "changed");
        if (mutation === "source-deleted") fs.unlinkSync(source);
        if (mutation === "source-added") {
          fs.writeFileSync(source.replace("Domain", "Extra"), "new source");
        }
        if (mutation === "test-changed") {
          fs.appendFileSync(
            source.replace(".swift", ".test.swift"),
            "test changed",
          );
        }
        if (mutation === "fixture-changed") {
          fs.appendFileSync(
            path.join(
              root,
              "tools/axbuild/Sources/AxBuildCore/Fixtures/example.swift",
            ),
            "fixture changed",
          );
        }
        if (mutation === "binary-changed") {
          fs.appendFileSync(
            path.join(root, ".claude-plugin/plugins/axiom/tools/axbuild"),
            "binary changed",
          );
        }
        if (mutation === "nonexecutable") {
          fs.chmodSync(
            path.join(root, ".claude-plugin/plugins/axiom/tools/axbuild"),
            0o644,
          );
        }
        const problems = checkSwiftToolBuild(root, false, "axbuild");
        if (["clean", "test-changed", "fixture-changed"].includes(mutation)) {
          assert.deepEqual(problems, []);
        } else assert.ok(problems.length > 0, mutation);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
  it("refuses changed inputs mid-build and retains xcproject license validation", () => {
    const root = axbuildFixture();
    try {
      const snapshot = swiftToolInputs(root, "axbuild");
      fs.appendFileSync(
        path.join(root, "tools/axbuild/Sources/axbuild/main.swift"),
        "changed",
      );
      assert.throws(
        () => recordSwiftToolBuild(root, snapshot, "axbuild"),
        /axbuild.*inputs.*changed/,
      );
      fs.writeFileSync(
        path.join(root, ".claude-plugin/plugins/axiom/licenses/xcproject.txt"),
        "wrong",
      );
      assert.throws(
        () => recordSwiftToolBuild(root, swiftToolInputs(root)),
        /license/,
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  for (
    const mutation of [
      "staged-source",
      "working-source-deleted",
      "staged-mode",
    ] as const
  ) {
    it(`checks ${mutation} from the correct source view`, () => {
      const root = axbuildFixture();
      try {
        recordSwiftToolBuild(root, swiftToolInputs(root, "axbuild"), "axbuild");
        execFileSync("git", ["init", "-q", root]);
        execFileSync("git", ["-C", root, "add", "."]);
        const source = path.join(
          root,
          "tools/axbuild/Sources/AxBuildCore/Domain.swift",
        );
        if (mutation === "staged-source") {
          fs.appendFileSync(source, "changed");
          execFileSync("git", ["-C", root, "add", source]);
          fs.writeFileSync(source, "axbuild fixture");
        }
        if (mutation === "working-source-deleted") fs.unlinkSync(source);
        if (mutation === "staged-mode") {
          execFileSync("git", [
            "-C",
            root,
            "update-index",
            "--chmod=-x",
            ".claude-plugin/plugins/axiom/tools/axbuild",
          ]);
        }
        const staged = checkSwiftToolBuild(root, true, "axbuild");
        const working = checkSwiftToolBuild(root, false, "axbuild");
        if (mutation === "working-source-deleted") {
          assert.deepEqual(staged, []);
          assert.ok(working.length > 0);
        } else {
          assert.ok(staged.length > 0, mutation);
          assert.deepEqual(working, []);
        }
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
});

it("checks axbuild Codex bytes and executable mode alongside licensed xcproject", () => {
  const root = axbuildFixture();
  try {
    for (
      const file of ["tools/xcproject", "tools/axbuild", "licenses/xcproject.txt"]
    ) {
      const output = path.join(root, "axiom-codex", file);
      fs.mkdirSync(path.dirname(output), { recursive: true });
      fs.copyFileSync(
        path.join(root, ".claude-plugin/plugins/axiom", file),
        output,
      );
    }
    assert.deepEqual(checkCodexToolArtifacts(root, false), []);
    fs.appendFileSync(path.join(root, "axiom-codex/tools/axbuild"), "changed");
    assert.deepEqual(checkCodexToolArtifacts(root, false), [
      "axiom-codex/tools/axbuild differs from its canonical bytes or executable mode",
    ]);
    fs.copyFileSync(
      path.join(root, ".claude-plugin/plugins/axiom/tools/axbuild"),
      path.join(root, "axiom-codex/tools/axbuild"),
    );
    fs.chmodSync(path.join(root, "axiom-codex/tools/axbuild"), 0o644);
    assert.deepEqual(checkCodexToolArtifacts(root, false), [
      "axiom-codex/tools/axbuild differs from its canonical bytes or executable mode",
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
