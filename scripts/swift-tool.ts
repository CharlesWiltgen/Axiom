import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { diffTrees, readTree } from "./codex-output.js";

export const swiftToolNames = ["xcproject", "axbuild", "axsym"] as const;
export type SwiftToolName = typeof swiftToolNames[number];
type SwiftToolBuildError = Error & { readonly domain: "swift-tool-build" };
const plugin = ".claude-plugin/plugins/axiom";

function buildError(message: string): SwiftToolBuildError {
  return Object.assign(new Error(message), {
    domain: "swift-tool-build" as const,
  });
}
// axsym's source lives in the private Axiom-Private-Tools checkout. Its record also names
// the private commit, which the checkout must contain, so a stale checkout is never rebuilt
// over a newer binary.
const privateCheckout = ".private/src";
function definition(tool: SwiftToolName) {
  if (!swiftToolNames.includes(tool)) {
    throw buildError(`Unknown Swift tool: ${tool}`);
  }
  const privateRepo = tool === "axsym" ? privateCheckout : undefined;
  const sourceRoot = privateRepo ? `${privateRepo}/${tool}` : `tools/${tool}`;
  return {
    sourceRoot,
    privateRepo,
    // Only the targets the shipped product compiles: axsym's dev probe is not one.
    sourceDirs: (tool === "axsym" ? ["Sources/axsym", "Sources/AxSymCore"] : ["Sources"])
      .map((dir) => `${sourceRoot}/${dir}`),
    fixedInputs: [
      `${sourceRoot}/Package.swift`,
      `${sourceRoot}/Makefile`,
      ...(tool === "xcproject"
        ? [
          `${sourceRoot}/Package.resolved`,
          `${sourceRoot}/THIRD_PARTY_LICENSE.txt`,
        ]
        : []),
    ],
    recordPath: `${plugin}/build-info/${tool}.json`,
    binaryPath: `${plugin}/tools/${tool}`,
    licensePath: tool === "xcproject"
      ? `${plugin}/licenses/xcproject.txt`
      : undefined,
  };
}
export function swiftToolInstallCommand(tool: SwiftToolName): string {
  return `cd ${definition(tool).sourceRoot} && make install`;
}
function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
function productionSource(file: string): boolean {
  return file.endsWith(".swift") && !file.endsWith(".test.swift") &&
    !file.endsWith(".spec.swift") && !file.split("/").includes("Fixtures");
}
function readIndex(root: string, file: string): Buffer {
  return execFileSync("git", ["show", `:${file}`], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}
function privateGit(root: string, repo: string, args: string[]): string {
  const run = (argv: string[]) =>
    execFileSync("git", ["-C", path.join(root, repo), ...argv], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  // Inside an Axiom checkout that ignores it, a plain folder would answer for Axiom's repo.
  let top = "";
  try {
    top = fs.realpathSync(run(["rev-parse", "--show-toplevel"]).trim());
  } catch { /* not a repository at all */ }
  if (top !== fs.realpathSync(path.join(root, repo))) {
    throw buildError(`${repo} is not the root of its own git repository; check out Axiom-Private-Tools there`);
  }
  return run(args);
}
function privateHasCommit(root: string, repo: string, commit: string, descendant = "HEAD"): "missing" | "ancestor" | "unrelated" {
  try {
    privateGit(root, repo, ["cat-file", "-e", `${commit}^{commit}`]);
  } catch (error) {
    if ((error as SwiftToolBuildError).domain === "swift-tool-build") throw error;
    return "missing";
  }
  try {
    privateGit(root, repo, ["merge-base", "--is-ancestor", commit, descendant]);
    return "ancestor";
  } catch {
    return "unrelated";
  }
}
// A private tool's inputs are its checkout's HEAD: uncommitted source can never ship, so
// it must not fail unrelated Axiom commits, and recording refuses a tree that differs.
function buildInputs(
  root: string,
  tool: SwiftToolName,
  index: boolean,
): Record<string, string> {
  const spec = definition(tool);
  const repo = spec.privateRepo;
  const inRepo = (file: string) => repo ? path.relative(repo, file) : file;
  const read = (file: string): Buffer =>
    repo
      ? execFileSync("git", ["-C", path.join(root, repo), "show", `HEAD:${inRepo(file)}`], {
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 64 * 1024 * 1024,
      })
      : index
      ? readIndex(root, file)
      : fs.readFileSync(path.join(root, file));
  if (
    !/\.executableTarget\s*\(/.test(read(spec.fixedInputs[0]).toString("utf8"))
  ) throw buildError(`${tool} Package.swift has no executable target`);
  const files = [...spec.fixedInputs];
  if (repo) {
    files.push(
      ...privateGit(root, repo, ["ls-tree", "-r", "-z", "--name-only", "HEAD", "--", ...spec.sourceDirs.map(inRepo)])
        .split("\0").filter(Boolean).map((file) => `${repo}/${file}`).filter(productionSource),
    );
  } else if (index) {
    files.push(
      ...execFileSync("git", ["ls-files", "-z", "--", ...spec.sourceDirs], { cwd: root, encoding: "utf8" })
        .split("\0").filter(productionSource),
    );
  } else {
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && entry.name !== "Fixtures") walk(full);
        else if (entry.isFile() && productionSource(full)) {
          files.push(path.relative(root, full));
        }
      }
    };
    for (const dir of spec.sourceDirs) walk(path.join(root, dir));
  }
  return Object.fromEntries(
    files.sort().map((file) => [file, sha256(read(file))]),
  );
}
/** Refuses a private tool whose working tree differs from HEAD in anything the build compiles. */
export function assertPrivateInputsCommitted(root: string, tool: SwiftToolName): void {
  const spec = definition(tool);
  const repo = spec.privateRepo;
  if (!repo) return;
  const fixed = new Set(spec.fixedInputs);
  // -z porcelain: "XY path", and a rename or copy adds its source as the next bare field.
  const fields = privateGit(root, repo, [
    "status", "--porcelain=v1", "-z", "--untracked-files=all", "--ignored=traditional", "--",
    ...[...spec.fixedInputs, ...spec.sourceDirs].map((file) => path.relative(repo, file)),
  ]).split("\0");
  const dirty: string[] = [];
  for (let i = 0; i < fields.length; i++) {
    const entry = fields[i];
    if (entry.length < 4) continue;
    dirty.push(`${repo}/${entry.slice(3)}`);
    if (/^[RC]|^.[RC]/.test(entry) && fields[i + 1]) dirty.push(`${repo}/${fields[++i]}`);
  }
  const inputs = dirty.filter((file) => fixed.has(file) || productionSource(file));
  if (inputs.length) {
    throw buildError(
      `${tool} has uncommitted build inputs in Axiom-Private-Tools (${inputs.join(", ")}); commit them before recording`,
    );
  }
}
/** False when a private tool's checkout is absent, so only its binary could be compared. */
export function swiftToolSourceChecked(root: string, tool: SwiftToolName): boolean {
  return fs.existsSync(path.join(root, definition(tool).sourceRoot));
}
export function swiftToolInputs(
  root: string,
  tool: SwiftToolName = "xcproject",
): Record<string, string> {
  return buildInputs(root, tool, false);
}
export function recordSwiftToolBuild(
  root: string,
  snapshot: Record<string, string>,
  tool: SwiftToolName = "xcproject",
): void {
  const spec = definition(tool);
  if (!isDeepStrictEqual(snapshot, swiftToolInputs(root, tool))) {
    throw buildError(
      `${tool} build inputs changed during build; rebuild from a fresh snapshot`,
    );
  }
  assertPrivateInputsCommitted(root, tool);
  if (spec.privateRepo) {
    let previous: unknown;
    try {
      previous = JSON.parse(fs.readFileSync(path.join(root, spec.recordPath), "utf8"))?.commit;
    } catch { /* no earlier record */ }
    if (typeof previous === "string" && privateHasCommit(root, spec.privateRepo, previous) !== "ancestor") {
      throw buildError(
        `${tool} checkout does not contain the recorded build commit ${previous.slice(0, 12)}; pull Axiom-Private-Tools before recording`,
      );
    }
  }
  if (!(fs.statSync(path.join(root, spec.binaryPath)).mode & 0o111)) {
    throw buildError(`${tool} installed binary is not executable`);
  }
  let license: string | undefined;
  if (spec.licensePath) {
    const installed = fs.readFileSync(path.join(root, spec.licensePath));
    if (
      !installed.length ||
      !installed.equals(
        fs.readFileSync(
          path.join(root, spec.sourceRoot, "THIRD_PARTY_LICENSE.txt"),
        ),
      )
    ) throw buildError(`${tool} installed license differs from source`);
    license = sha256(installed);
  }
  const record = {
    schema: 1,
    inputs: snapshot,
    binary: sha256(fs.readFileSync(path.join(root, spec.binaryPath))),
    ...(license ? { license } : {}),
    ...(spec.privateRepo ? { commit: privateGit(root, spec.privateRepo, ["rev-parse", "HEAD"]).trim() } : {}),
  };
  fs.mkdirSync(path.dirname(path.join(root, spec.recordPath)), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(root, spec.recordPath),
    JSON.stringify(record, null, 2) + "\n",
  );
}
export function checkSwiftToolBuild(
  root: string,
  index = false,
  tool: SwiftToolName = "xcproject",
): string[] {
  const problems: string[] = [];
  try {
    const spec = definition(tool);
    const read = (file: string) =>
      index ? readIndex(root, file) : fs.readFileSync(path.join(root, file));
    const raw: unknown = JSON.parse(read(spec.recordPath).toString("utf8"));
    if (
      !raw || typeof raw !== "object" || !("schema" in raw) ||
      raw.schema !== 1 || !("inputs" in raw) || !("binary" in raw) ||
      typeof raw.binary !== "string" ||
      (spec.licensePath && !("license" in raw)) ||
      (spec.privateRepo && !("commit" in raw && typeof raw.commit === "string" && /^[0-9a-f]{40}$/.test(raw.commit)))
    ) throw buildError(`invalid ${tool} build record`);
    const privateRepo = spec.privateRepo;
    const commit = "commit" in raw && typeof raw.commit === "string" ? raw.commit : "";
    if (privateRepo && !fs.existsSync(path.join(root, spec.sourceRoot))) {
      // Without the checkout the record proves only that the binary is the recorded one.
      if (fs.existsSync(path.join(root, privateRepo))) {
        problems.push(
          `${tool} source is missing from the ${privateRepo} checkout; pull Axiom-Private-Tools to check the recorded inputs`,
        );
      }
    } else if (privateRepo && privateHasCommit(root, privateRepo, commit) === "missing") {
      problems.push(
        `${tool} recorded build commit ${commit.slice(0, 12)} is not in the ${privateRepo} checkout; fetch Axiom-Private-Tools`,
      );
    } else if (privateRepo && privateHasCommit(root, privateRepo, commit) === "unrelated") {
      // Rebuilding here would record older source over the shipped binary.
      problems.push(
        `${tool} checkout does not contain the recorded build commit ${commit.slice(0, 12)}; pull Axiom-Private-Tools rather than rebuilding older source`,
      );
    } else if (!isDeepStrictEqual(raw.inputs, buildInputs(root, tool, index))) {
      problems.push(`${tool} build inputs differ from the recorded build`);
    }
    if (raw.binary !== sha256(read(spec.binaryPath))) {
      problems.push(`${tool} binary differs from the recorded build`);
    }
    const executable = index
      ? execFileSync("git", ["ls-files", "--stage", "--", spec.binaryPath], {
        cwd: root,
        encoding: "utf8",
      }).startsWith("100755 ")
      : !!(fs.statSync(path.join(root, spec.binaryPath)).mode & 0o111);
    if (!executable) {
      problems.push(
        `${tool} binary is not executable in the ${
          index ? "index" : "working tree"
        }`,
      );
    }
    if (spec.licensePath) {
      const license = read(spec.licensePath);
      if (
        !license.length || !("license" in raw) ||
        raw.license !== sha256(license) ||
        !license.equals(read(`${spec.sourceRoot}/THIRD_PARTY_LICENSE.txt`))
      ) {
        problems.push(
          `${tool} license differs from the recorded build or source`,
        );
      }
    }
  } catch (err) {
    problems.push(
      `Cannot verify ${tool} ${index ? "index" : "working tree"} build: ${
        (err as Error).message
      }`,
    );
  }
  return problems;
}

const axuiRuntime = ".axui";
const axuiArchive = `${axuiRuntime}.zip`;
const axuiPartLimit = 4 * 1024 * 1024;
const launcherTemplate = new URL("./axui-codex-launcher.sh", import.meta.url);

function axuiPart(index: number): string {
  return `${axuiArchive}.${String(index).padStart(4, "0")}`;
}

export function isAxuiArchiveMember(member: string): boolean {
  return member.startsWith(`${axuiRuntime}/`) && !/[^a-zA-Z0-9._+/ -]/.test(member) &&
    member.split("/").slice(1).every((component) => component && component !== "." && component !== "..");
}

function renderAxuiLauncher(digest: string, entry: string, parts: string[]): string {
  return fs.readFileSync(launcherTemplate, "utf8")
    .replace("@ARCHIVE_SHA256@", digest).replace("@ENTRY@", entry)
    .replace("@ARCHIVE_PARTS@", parts.join(" "));
}

function validateAxuiRuntime(directory: string): void {
  const packageRoot = fs.realpathSync(directory);
  const inside = (file: string) => file === packageRoot || file.startsWith(packageRoot + path.sep);
  const validate = (dir: string) => {
    const contents = fs.readdirSync(dir, { withFileTypes: true });
    if (!contents.length) throw buildError(`${dir} is an empty runtime directory that Git cannot ship`);
    for (const entry of contents) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) validate(file);
      else if (entry.isSymbolicLink()) {
        const target = fs.readlinkSync(file);
        if (path.isAbsolute(target) || !inside(path.resolve(dir, target))) {
          throw buildError(`${file} links outside the bundled axui runtime`);
        }
        const resolved = fs.realpathSync(file);
        if (!inside(resolved)) throw buildError(`${file} resolves outside the bundled axui runtime`);
      } else if (!entry.isFile()) {
        throw buildError(`${file} is not a regular bundled axui asset`);
      }
    }
  };
  validate(packageRoot);
}

function codexTools(directory: string): { binaries: string[]; aliases: string[]; parts: string[] } {
  const binaries: string[] = [];
  const aliases: string[] = [];
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const runtime = entries.find(({ name }) => name === axuiRuntime);
  const parts = entries.map(({ name }) => name).filter((name) => name.startsWith(`${axuiArchive}.`)).sort();
  let packedLauncher: string | undefined;
  if (entries.some(({ name }) => name === axuiArchive) || (parts.length && runtime)) {
    throw buildError(`${directory} must not mix raw and packed axui assets or ship one unbounded ${axuiArchive}`);
  }
  if (parts.length) {
    const hash = createHash("sha256");
    for (const [index, name] of parts.entries()) {
      if (name !== axuiPart(index)) throw buildError(`${name} is out of order in ${directory}`);
      const file = path.join(directory, name);
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.mode & 0o100 || !stat.size ||
          stat.size > axuiPartLimit || (index < parts.length - 1 && stat.size !== axuiPartLimit)) {
        throw buildError(`${file} is not a valid axui archive part`);
      }
      hash.update(fs.readFileSync(file));
    }
    packedLauncher = renderAxuiLauncher(hash.digest("hex"), "axui", parts);
  }
  for (const entry of entries) {
    const { name } = entry;
    if (name.startsWith(".")) continue;
    const file = path.join(directory, name);
    if (name === "axui" && packedLauncher !== undefined) {
      if (!entry.isFile() || !(fs.statSync(file).mode & 0o100) || fs.readFileSync(file, "utf8") !== packedLauncher) {
        throw buildError(`${file} does not match the packed axui runtime`);
      }
      aliases.push(name);
      continue;
    }
    if (name === "axui" || (name === "xcui" && entry.isSymbolicLink())) {
      const target = `${axuiRuntime}/${name}`;
      if (!runtime?.isDirectory() || !entry.isSymbolicLink() || fs.readlinkSync(file) !== target) {
        throw buildError(`${file} must be the relative link ${target} into a bundled axui runtime`);
      }
      const binary = fs.lstatSync(path.join(directory, target), { throwIfNoEntry: false });
      if (!binary?.isFile() || !(binary.mode & 0o100)) {
        throw buildError(`${file} must link to a regular executable at ${target}`);
      }
      aliases.push(name);
    } else if (entry.isFile()) {
      binaries.push(name);
    } else {
      throw buildError(`${file} is not a regular bundled helper or a supported axui alias`);
    }
  }
  if (runtime || parts.length) {
    if (!aliases.includes("axui")) {
      throw buildError(`${directory} requires the axui executable entry point`);
    }
    if (runtime) validateAxuiRuntime(path.join(directory, axuiRuntime));
  }
  return { binaries, aliases, parts };
}

export function copyCodexTools(source: string, destination: string): void {
  const { binaries, aliases, parts } = codexTools(source);
  fs.mkdirSync(destination, { recursive: true });
  for (const binary of [...binaries, ...parts, ...(parts.length ? aliases : [])]) {
    const file = path.join(source, binary);
    const output = path.join(destination, binary);
    fs.copyFileSync(file, output);
    fs.chmodSync(output, fs.statSync(file).mode);
  }
  if (!parts.length) writeAxuiRuntime(path.join(source, axuiRuntime), destination, aliases, false);
}

export function packageAxuiRuntime(stage: string, destination: string): void {
  if (!fs.lstatSync(stage, { throwIfNoEntry: false })?.isDirectory()) {
    throw buildError(`${stage} must be a real stage directory`);
  }
  validateAxuiRuntime(stage);
  for (const retired of ["xcui", "xcui-voiceover-compat"]) {
    if (fs.lstatSync(path.join(stage, retired), { throwIfNoEntry: false })) {
      throw buildError("retired xcui wrapper cannot ship in the axui runtime");
    }
  }
  const renderer = fs.lstatSync(path.join(stage, "axui-computed-voiceover"), { throwIfNoEntry: false });
  if (renderer && (!renderer.isFile() || (renderer.mode & 0o100) === 0)) {
    throw buildError("axui computed renderer must be a regular executable");
  }
  const entry = fs.lstatSync(path.join(stage, "axui"), { throwIfNoEntry: false });
  if (!entry?.isFile() || !(entry.mode & 0o100)) {
    throw buildError(`${stage} must contain a regular executable axui`);
  }
  fs.mkdirSync(destination, { recursive: true });
  if (fs.readdirSync(destination).some((name) => name === "axui" || name === axuiRuntime ||
      name === axuiArchive || name.startsWith(`${axuiArchive}.`))) {
    throw buildError(`${destination} already contains axui assets`);
  }
  writeAxuiRuntime(stage, destination, ["axui"], true);
}

function writeAxuiRuntime(source: string, destination: string, entries: string[], split: boolean): void {
  if (!entries.length) return;
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "axiom-axui-archive-"));
  try {
    const runtime = path.join(staging, axuiRuntime);
    fs.cpSync(source, runtime, { recursive: true, verbatimSymlinks: true });
    const files = [...readTree(runtime).keys()].sort();
    const epoch = new Date("2000-01-01T00:00:00Z");
    for (const relative of files) {
      if (!isAxuiArchiveMember(`${axuiRuntime}/${relative}`)) throw buildError(`Unsupported axui runtime path ${relative}`);
      const file = path.join(runtime, relative);
      const info = fs.lstatSync(file);
      if (info.isSymbolicLink()) fs.lutimesSync(file, epoch, epoch);
      else {
        fs.chmodSync(file, info.mode & 0o100 ? 0o755 : 0o644);
        fs.utimesSync(file, epoch, epoch);
      }
    }
    const archive = path.join(staging, axuiArchive);
    execFileSync("/usr/bin/zip", ["-q", "-X", "-9", "-y", archive, "-@"], {
      cwd: staging,
      env: { TZ: "UTC", LC_ALL: "C" },
      input: files.map((file) => `${axuiRuntime}/${file}\n`).join(""),
    });
    const bytes = fs.readFileSync(archive);
    const digest = sha256(bytes);
    const parts: string[] = [];
    const step = split ? axuiPartLimit : bytes.length;
    for (let offset = 0; offset < bytes.length; offset += step) {
      const name = split ? axuiPart(parts.length) : axuiArchive;
      fs.writeFileSync(path.join(destination, name), bytes.subarray(offset, offset + step), { mode: 0o644, flag: "wx" });
      parts.push(name);
    }
    for (const entry of entries) {
      const launcher = renderAxuiLauncher(digest, entry, parts);
      fs.writeFileSync(path.join(destination, entry), launcher, { mode: 0o755, flag: "wx" });
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

export const axuiExecutables = [
  "axui", "axui-computed-voiceover", "axui-legacy-tree-worker", "axui-mac-worker", "axui-simulator-worker",
  "Audit/Debug-iphonesimulator/NativeAudit-Runner.app/NativeAudit-Runner",
  "Audit/Debug-iphonesimulator/NativeAudit-Runner.app/PlugIns/NativeAudit.xctest/NativeAudit",
  "Observer/Debug-iphonesimulator/DialogObserver-Runner.app/DialogObserver-Runner",
  "Observer/Debug-iphonesimulator/DialogObserver-Runner.app/PlugIns/DialogObserver.xctest/DialogObserver",
  "Resources/SimulatorFrameworkBridge-iOS",
] as const;
export const axuiFiles = [
  "Audit/NativeAudit.xctestrun", "Observer/DialogObserver.xctestrun", "THIRD_PARTY_NOTICES",
  "AccessibilityPlatformTranslationStub.framework/Versions/A/AccessibilityPlatformTranslationStub",
  "CoreSimulatorStub.framework/Versions/A/CoreSimulatorStub",
] as const;

// Run after packing; `sourceSHA256` identifies the renderer's source tree.
export function recordAxuiBuild(root: string, sourceSHA256: string): void {
  const tools = path.join(root, plugin, "tools");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "axui-build-record-"));
  try {
    const zip = path.join(temp, "runtime.zip");
    for (const part of codexTools(tools).parts) fs.appendFileSync(zip, fs.readFileSync(path.join(tools, part)));
    const renderer = execFileSync("/usr/bin/unzip", ["-p", zip, `${axuiRuntime}/axui-computed-voiceover`], {
      env: { LC_ALL: "C" }, maxBuffer: 16 * 1024 * 1024,
    });
    const record = {
      archiveSHA256: sha256(fs.readFileSync(zip)), rendererSHA256: sha256(renderer), schema: 2, sourceSHA256,
    };
    fs.writeFileSync(path.join(root, plugin, "build-info/axui-computed.json"), `${JSON.stringify(record, null, 2)}\n`);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

export function checkAxuiRendererBuild(root: string, checkIndex: boolean): string[] {
  const tools = `${plugin}/tools`;
  const record = `${plugin}/build-info/axui-computed.json`;
  const renderer = `${axuiRuntime}/axui-computed-voiceover`;
  const problems: string[] = [];
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "axui-renderer-build-"));
  try {
    const zip = path.join(temp, "runtime.zip");
    const options = { env: { LC_ALL: "C" }, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 };
    for (const index of [false, ...(checkIndex ? [true] : [])]) {
      const scope = index ? "index" : "worktree";
      try {
        const read = (file: string) => index ? readIndex(root, file) : fs.readFileSync(path.join(root, file));
        const pin = JSON.parse(read(record).toString("utf8"));
        if (pin?.schema !== 2 || !["archiveSHA256", "rendererSHA256", "sourceSHA256"].every(
          (key) => typeof pin[key] === "string" && /^[a-f0-9]{64}$/.test(pin[key]),
        )) throw buildError("invalid axui renderer build record");
        const toolsPath = path.join(root, tools);
        const names = index
          ? execFileSync("git", ["ls-files", "-z", "--", `${tools}/`], { cwd: root, encoding: "utf8" })
            .split("\0").filter(Boolean).map((file) => file.slice(tools.length + 1))
          : fs.readdirSync(toolsPath);
        if (names.includes("xcui") || names.includes("xcui-voiceover-compat")) {
          throw buildError("retired xcui launcher or wrapper cannot ship with axui");
        }
        const parts = names.filter((name) => name.startsWith(`${axuiArchive}.`)).sort();
        if (!parts.length) throw buildError("packed axui archive parts are missing");
        fs.writeFileSync(zip, "", { mode: 0o600 });
        const hash = createHash("sha256");
        for (const [position, part] of parts.entries()) {
          if (part !== axuiPart(position)) throw buildError("axui archive parts are not consecutive");
          const bytes = read(`${tools}/${part}`);
          if (!bytes.length || bytes.length > axuiPartLimit ||
              (position < parts.length - 1 && bytes.length !== axuiPartLimit)) {
            throw buildError(`invalid axui archive part size: ${part}`);
          }
          fs.appendFileSync(zip, bytes);
          hash.update(bytes);
        }
        if (hash.digest("hex") !== pin.archiveSHA256) throw buildError("axui archive digest differs from its build record");
        const members = execFileSync("/usr/bin/unzip", ["-Z", "-1", zip], { ...options, encoding: "utf8" })
          .trimEnd().split("\n");
        if (members.includes(`${axuiRuntime}/xcui-voiceover-compat`) || members.includes(`${axuiRuntime}/xcui`)) {
          throw buildError("retired xcui wrapper cannot ship in the axui runtime");
        }
        for (const name of [...axuiExecutables, ...axuiFiles]) {
          if (members.filter((member) => member === `${axuiRuntime}/${name}`).length !== 1) {
            throw buildError(`axui archive needs exactly one ${name}`);
          }
        }
        const details = execFileSync("/usr/bin/unzip", ["-Z", "-l", zip], { ...options, encoding: "utf8" }).split("\n");
        for (const name of axuiExecutables) {
          const attributes = details.find((line) => line.endsWith(` ${axuiRuntime}/${name}`))?.split(/\s+/, 1)[0];
          if (!attributes || !/^-[rwxstST-]{9}$/.test(attributes) || attributes[3] !== "x") {
            const label = `${axuiRuntime}/${name}` === renderer ? "axui computed renderer" : name;
            throw buildError(`${label} must be a regular executable in the archive`);
          }
        }
        if (sha256(execFileSync("/usr/bin/unzip", ["-p", zip, renderer], options)) !== pin.rendererSHA256) {
          throw buildError("axui renderer digest differs from its build record");
        }
      } catch (error) {
        problems.push(`${scope}: ${(error as Error).message}`);
      }
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  return problems;
}

export function checkCodexToolArtifacts(
  root: string,
  index: boolean,
): string[] {
  const problems: string[] = [];
  let files: string[];
  try {
    const sourceDir = `${plugin}/tools`;
    const outputDir = "axiom-codex/tools";
    const source = codexTools(path.join(root, sourceDir));
    files = source.binaries.map((name) => `tools/${name}`);
    const aliases = new Set(["axui", "xcui", "xcui-voiceover-compat"]);
    const shipped = (file: string) => aliases.has(file) || file === axuiArchive || file === axuiRuntime ||
      file.startsWith(`${axuiArchive}.`) || file.startsWith(`${axuiRuntime}/`);
    const indexed = (directory: string, bundled: ReturnType<typeof readTree>) => {
      if (index) {
        const staged = execFileSync("git", ["ls-files", "--stage", "-z", "--",
          `${directory}/${axuiRuntime}`, `${directory}/${axuiArchive}`, `${directory}/${axuiArchive}.*`,
          `${directory}/axui`, `${directory}/xcui`, `${directory}/xcui-voiceover-compat`,
        ], { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
        const expected = new Set([...bundled].map(([file, { mode, blob }]) =>
          `${mode} ${blob} 0\t${directory}/${file}`));
        for (const entry of staged) {
          if (!expected.delete(entry)) {
            problems.push(`${entry.slice(entry.indexOf("\t") + 1)} differs from the bundled runtime in the Git index`);
          }
        }
        for (const entry of expected) {
          problems.push(`${entry.slice(entry.indexOf("\t") + 1)} is missing or modified in the Git index`);
        }
      }
    };
    const canonical = readTree(path.join(root, sourceDir), shipped);
    indexed(sourceDir, canonical);
    const rendered = fs.mkdtempSync(path.join(os.tmpdir(), "axiom-axui-render-"));
    try {
      if (!source.parts.length) writeAxuiRuntime(path.join(root, sourceDir, axuiRuntime), rendered, source.aliases, false);
      const expected = source.parts.length ? canonical : readTree(rendered, shipped);
      const legacy = canonical.get("xcui");
      if (legacy && !source.aliases.includes("xcui")) expected.set("xcui", legacy);
      const actual = readTree(path.join(root, outputDir), shipped);
      indexed(outputDir, actual);
      const diff = diffTrees(expected, actual);
      for (const file of [...diff.added, ...diff.removed, ...diff.changed]) {
        problems.push(`${outputDir}/${file} differs from the canonical bundled runtime`);
      }
    } finally {
      fs.rmSync(rendered, { recursive: true, force: true });
    }
  } catch (err) {
    return [
      `Cannot enumerate canonical helper binaries: ${(err as Error).message}`,
    ];
  }
  files.push("licenses/xcproject.txt");
  for (const file of files) {
    const canonical = `${plugin}/${file}`;
    const generated = `axiom-codex/${file}`;
    try {
      const outputStat = fs.lstatSync(path.join(root, generated));
      if (file.startsWith("tools/") && !outputStat.isFile()) {
        problems.push(`${generated} is not a regular bundled helper`);
        continue;
      }
      const source = fs.readFileSync(path.join(root, canonical));
      const output = fs.readFileSync(path.join(root, generated));
      const sourceMode = fs.statSync(path.join(root, canonical)).mode & 0o777;
      const outputMode = outputStat.mode & 0o777;
      if (
        !source.equals(output) ||
        (file.startsWith("tools/") &&
          (sourceMode !== outputMode || !(outputMode & 0o111)))
      ) {
        problems.push(
          `${generated} differs from its canonical bytes or executable mode`,
        );
      }
      if (index) {
        const entries = execFileSync("git", [
          "ls-files",
          "--stage",
          "--",
          canonical,
          generated,
        ], { cwd: root, encoding: "utf8" }).trim().split("\n");
        if (
          entries.length !== 2 ||
          (file.startsWith("tools/") &&
            entries.some((entry) => entry.split(" ")[0] !== "100755")) ||
          entries[0].split(" ")[0] !== entries[1].split(" ")[0] ||
          // Blob SHAs from the same ls-files call; equal SHAs mean equal bytes,
          // without reading ~30 MB of binaries through git show.
          entries[0].split(" ")[1] !== entries[1].split(" ")[1]
        ) problems.push(`${generated} differs from canonical in the Git index`);
      }
    } catch (err) {
      problems.push(`Cannot verify ${generated}: ${(err as Error).message}`);
    }
  }
  return problems;
}

function parseTool(value: string | undefined): SwiftToolName {
  const selected = value ?? "xcproject";
  if (selected === "xcproject" || selected === "axbuild" || selected === "axsym") return selected;
  throw buildError(`Unknown Swift tool: ${selected}`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(import.meta.dirname, "..");
  if (process.argv[2] === "snapshot" && process.argv.length <= 4) {
    const tool = parseTool(process.argv[3]);
    assertPrivateInputsCommitted(root, tool);
    process.stdout.write(JSON.stringify(swiftToolInputs(root, tool)) + "\n");
  } else if (
    process.argv[2] === "record" && process.argv[3] && process.argv.length <= 5
  ) {
    recordSwiftToolBuild(
      root,
      JSON.parse(fs.readFileSync(process.argv[3], "utf8")),
      parseTool(process.argv[4]),
    );
  } else if (process.argv[2] === "package-axui" && process.argv.length === 5) {
    packageAxuiRuntime(process.argv[3], process.argv[4]);
  } else if (process.argv[2] === "record-axui" && /^[a-f0-9]{64}$/.test(process.argv[3] ?? "") && process.argv.length === 4) {
    recordAxuiBuild(root, process.argv[3]);
  } else {throw buildError(
      "Usage: swift-tool.ts snapshot [tool] | record <pre-build-snapshot.json> [tool] | package-axui <signed-stage> <destination-tools-dir> | record-axui <renderer-source-sha256>",
    );}
}
