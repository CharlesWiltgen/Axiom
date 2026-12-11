/**
 * The shipped axsym binary against the oracle (ADR-006 item 8). axsym's source and its full
 * oracle live in the private Axiom-Private-Tools checkout; this test is what a release without
 * that checkout still runs. fixtures/axsym-contract.noindex/ is exported by the oracle's
 * export_contract.py: cases that never run atos, with what the Go oracle recorded, mapped to
 * axsym's names and its documented differences. Gated as oracle/run.py gates them, apart from
 * cache contents and write tracking: the exit code, parsed stdout, files written under $OUT,
 * whether stderr is empty, and the UUIDs and paths the recorded stderr named. Both sides are
 * normalized as run.py does (paths to $HOME/$CWD/$FIX/$OUT/$TMP/$XCODE, the tool and CLT
 * versions masked) and isolated the same way: fresh copies of the fixture home and working
 * directory with pinned mtimes, the system PATH, and fixed scan budgets and TTLs.
 *
 * AXSYM_CONTRACT_BINARY runs another build (axsym's `make test` passes its fresh one).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { describe, it } from "node:test";

type Output =
  | { kind: "empty" }
  | { kind: "json" | "jsonl" | "text"; value: unknown }
  | { kind: "framed"; header: unknown; value: unknown; payload_indent: number | null };
type ContractCase = {
  id: string;
  argv: string[];
  env: Record<string, string>;
  env_raw: Record<string, string>;
  home: "fixture" | "empty";
  exit: number;
  stdout: Output;
  stderr_nonempty: boolean;
  stderr_tokens: string[];
  files: Record<string, Output & { mode: string }>;
};

// Integers beyond 2^53 stay exact (ADR-006 item 3: anonymize keeps PAC register values).
function parseExact(text: string): unknown {
  return JSON.parse(text, (_key, value, context?: { source?: string }) =>
    typeof value === "number" && !Number.isSafeInteger(value) && context?.source && /^-?\d+$/.test(context.source)
      ? BigInt(context.source)
      : value);
}

const contract = path.join(import.meta.dirname, "fixtures/axsym-contract.noindex");
const fixtures = path.join(contract, "fixtures");
const binary = process.env.AXSYM_CONTRACT_BINARY ??
  path.join(import.meta.dirname, "../.claude-plugin/plugins/axiom/tools/axsym");
const cases = parseExact(fs.readFileSync(path.join(contract, "cases.json"), "utf8")) as ContractCase[];
// Update with a re-export that changes the count, so an empty or truncated export can't pass.
const exportedCases = 77;
// oracle/run.py's FIXTURE_MTIME: axsym treats broken DWARF changed in the last minute as mid-write.
const fixtureMtime = 1765000000;
const emptyDirs = ["cwd/Carthage/Build/iOS", "cwd/Pods", "home/Downloads", "home/Library/Caches"];
// run.py's UUID_RE, PATH_TOKEN_RE and DELIM.
const uuidPattern = /[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/;
const delimiter = String.raw`(?=$|[\s:'")\],;]|\.(?:\s|$))`;

function xcodeDir(): string | undefined {
  if (process.env.DEVELOPER_DIR) return process.env.DEVELOPER_DIR;
  try {
    return execFileSync("xcode-select", ["-p"], { encoding: "utf8" }).trim() || undefined;
  } catch {
    return undefined;
  }
}

function pinMtimes(root: string): void {
  for (const entry of fs.readdirSync(root, { withFileTypes: true, recursive: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (!entry.isSymbolicLink()) fs.utimesSync(file, fixtureMtime, fixtureMtime);
  }
  fs.utimesSync(root, fixtureMtime, fixtureMtime);
}

function normalizer(dirs: Record<string, string>, xcode: string | undefined) {
  const pairs: [string, string][] = [];
  for (const [name, dir] of Object.entries(dirs)) pairs.push([dir, name], [fs.realpathSync(dir), name]);
  if (xcode) pairs.push([xcode, "$XCODE"], [xcode.split("/Contents/Developer")[0], "$XCODE_APP"]);
  const unique = [...new Map(pairs.map((pair) => [pair.join("\0"), pair])).values()];
  unique.sort((a, b) => b[0].length - a[0].length);
  const text = (s: string) => unique.reduce((out, [from, to]) => out.replaceAll(from, to), s);
  const strings = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(strings)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [text(k), strings(x)]))
    : typeof v === "string" ? text(v)
    : v;
  const mask = (v: unknown, top = true): unknown => {
    if (Array.isArray(v)) return v.map((x) => mask(x, false));
    if (!v || typeof v !== "object") return v;
    const record = v as Record<string, unknown>;
    return Object.fromEntries(Object.entries(record).map(([k, x]) => [
      k,
      top && k === "version" && "tool" in record && typeof x === "string" ? "<tool-version>"
      : (k === "clt_version" || k === "clt_version_short") && typeof x === "string" ? "<clt-version>"
      : k === "size_warning" && typeof x === "string" ? x.replaceAll(/report size \d+ bytes/g, "report size <n> bytes")
      : mask(x, false),
    ]));
  };
  const json = (s: string) => mask(strings(parseExact(s)));
  // Python's str.splitlines boundaries.
  // From a string: Node's type stripping breaks a regex literal that holds the U+2028 escape.
  const lineBreak = new RegExp("\\r\\n|[\\n\\r\\v\\f\\x1c\\x1d\\x1e\\x85\\u2028\\u2029]");
  const lines = (s: string) => s.split(lineBreak);
  const output = (raw: string): Output => {
    const s = raw.trim();
    if (!s) return { kind: "empty" };
    try {
      return { kind: "json", value: json(s) };
    } catch { /* not one JSON value */ }
    const newline = s.indexOf("\n");
    if (newline >= 0) {
      try {
        const rest = s.slice(newline + 1);
        const payload = lines(rest);
        const indent = payload.length > 1 ? payload[1].length - payload[1].replace(/^ +/, "").length : null;
        return { kind: "framed", header: json(s.slice(0, newline)), value: json(rest), payload_indent: indent };
      } catch { /* not a header line and a payload */ }
    }
    try {
      return { kind: "jsonl", value: lines(s).filter((line) => line.trim()).map(json) };
    } catch {
      return { kind: "text", value: text(s) };
    }
  };
  return { text, output };
}

describe("axsym contract (shipped binary)", { skip: process.platform !== "darwin" && "axsym runs only on macOS" }, () => {
  const xcode = xcodeDir();

  it("has the exported cases and a binary to run them on", () => {
    assert.deepEqual(
      { cases: cases.length, executable: fs.existsSync(binary) && !!(fs.statSync(binary).mode & 0o111) },
      { cases: exportedCases, executable: true },
    );
  });

  for (const c of cases) {
    it(`${c.id} behaves as the oracle recorded`, () => {
      const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "axsym-contract-")));
      try {
        const dirs = {
          $OUT: path.join(tmp, "out"),
          $HOME: path.join(tmp, "home"),
          $CWD: path.join(tmp, "cwd"),
          $TMP: path.join(tmp, "tmp"),
          $FIX: fixtures,
        };
        for (const dir of [dirs.$OUT, dirs.$TMP]) fs.mkdirSync(dir);
        if (c.home === "empty") fs.mkdirSync(path.join(dirs.$HOME, "Library/Caches"), { recursive: true });
        else fs.cpSync(path.join(fixtures, "home"), dirs.$HOME, { recursive: true, verbatimSymlinks: true });
        fs.cpSync(path.join(fixtures, "cwd"), dirs.$CWD, { recursive: true, verbatimSymlinks: true });
        for (const dir of emptyDirs) {
          if (c.home !== "empty" || !dir.startsWith("home/")) fs.mkdirSync(path.join(tmp, dir), { recursive: true });
        }
        if (c.home !== "empty") pinMtimes(dirs.$HOME);
        pinMtimes(dirs.$CWD);
        const expand = (s: string) =>
          s.replaceAll("{FIX}", fixtures).replaceAll("{HOME}", dirs.$HOME).replaceAll("{CWD}", dirs.$CWD)
            .replaceAll("{OUT}", dirs.$OUT);
        const env: Record<string, string> = {
          PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
          HOME: dirs.$HOME,
          TMPDIR: dirs.$TMP,
          LANG: "en_US.UTF-8",
          TZ: "UTC",
          ...(xcode ? { DEVELOPER_DIR: xcode } : {}),
          AXSYM_NEG_CACHE_TTL: "3600",
          AXSYM_FRAMEWORK_SCAN_TIMEOUT: "30s",
          AXSYM_EXEC_TIMEOUT: "60",
          ...Object.fromEntries(Object.entries({ ...c.env, ...c.env_raw }).map(([k, v]) => [k, expand(v)])),
        };
        // run.py starts the binary with umask 022, which decides --output file modes.
        const run = spawnSync("/bin/sh", ["-c", 'umask 022 && exec "$@"', "sh", binary, ...c.argv.map(expand)], {
          cwd: dirs.$CWD,
          env,
          stdio: ["ignore", "pipe", "pipe"],
          encoding: "utf8",
          timeout: 120_000,
          maxBuffer: 64 * 1024 * 1024,
        });
        const { text, output } = normalizer(dirs, xcode);
        const stderr = text(run.stderr ?? "");
        const files: Record<string, unknown> = {};
        for (const entry of fs.readdirSync(dirs.$OUT, { withFileTypes: true, recursive: true })) {
          if (!entry.isFile()) continue;
          const file = path.join(entry.parentPath, entry.name);
          files[`$OUT/${path.relative(dirs.$OUT, file)}`] = {
            ...output(fs.readFileSync(file, "utf8")),
            mode: `0o${(fs.statSync(file).mode & 0o777).toString(8)}`,
          };
        }
        const escape = (token: string) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const named = c.stderr_tokens.filter((token) =>
          new RegExp(escape(token) + delimiter, uuidPattern.test(token) && token.length === 36 ? "mi" : "m").test(stderr));
        assert.deepEqual(
          { exit: run.status, stdout: output(run.stdout ?? ""), files, stderr_nonempty: !!stderr.trim(), stderr_tokens: named },
          { exit: c.exit, stdout: c.stdout, files: c.files, stderr_nonempty: c.stderr_nonempty, stderr_tokens: c.stderr_tokens },
          run.error?.message ?? run.stderr,
        );
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });
  }
});
