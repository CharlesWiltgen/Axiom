// Runs the Python hook test suites (hooks/*_test.py).
//
// Shared by pre-deploy (phase 1) and `npm run test:hooks` (check:ci) so a
// maintainer's machine and CI execute exactly the same suites. Offline-only;
// each module runs under a 120s cap and reports its unittest count.
import { stripVTControlCharacters } from "node:util";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface HookSuiteRun {
  file: string;
  ran: string;
}

export interface HookSuiteFailure {
  file: string;
  message: string;
}

/** True when `execSync` gave up on its `timeout`. It never sets `killed` (only
 * the async `exec`/`execFile` do); a timeout surfaces as code ETIMEDOUT. */
export function isExecSyncTimeout(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "ETIMEDOUT";
}

/** What a failed `execSync` left behind: why it stopped, when that wasn't an ordinary
 * failing exit, then stderr and stdout. */
export function execSyncFailureOutput(error: unknown, timeoutMs: number): string {
  const err = error as { stdout?: Buffer; stderr?: Buffer; code?: unknown; signal?: string | null; message?: string } | null;
  const output = [err?.stderr, err?.stdout].map((b) => b?.toString().trim()).filter(Boolean);
  const message = String(err?.message ?? error).split("\n")[0];
  const notice = isExecSyncTimeout(error) ? `timed out after ${timeoutMs / 1000}s`
    : typeof err?.code === "string" ? `could not finish: ${message}`
    : err?.signal ? `killed by ${err.signal}`
    : output.length === 0 ? message
    : "";
  return [notice, ...output].filter(Boolean).join("\n");
}

/** An error message with the indented lines it lists, without its stack frames. */
export const ERROR_WITH_DETAILS = /^.*Error: .*(?:\n(?!\s*at )[ \t]+.*)*/gm;

const STOP_NOTICE = /^(?:timed out after|could not finish:|killed by) .*/;
const MAX_DETAIL_LINES = 12;

/** The lines of a failed command's output worth showing: any notice of why it stopped and
 * the lines matching `pattern`, or the start and end of the output when nothing matches. */
export function failureDetail(output: string, pattern: RegExp): string {
  const plain = stripVTControlCharacters(output).trim();
  const notice = plain.match(STOP_NOTICE)?.[0] ?? "";
  const rest = plain.slice(notice.length).trim();
  const matches = rest.match(pattern) ?? [rest.length > 600 ? `${rest.slice(0, 300)}\n…\n${rest.slice(-300)}` : rest];
  const lines = matches.slice(0, MAX_DETAIL_LINES).map((line) => line.trim());
  if (matches.length > MAX_DETAIL_LINES) lines.push(`… and ${matches.length - MAX_DETAIL_LINES} more`);
  return [notice, ...lines].filter(Boolean).join("\n    ");
}

/** What the gate prints when Phase 2 stops early: the recorded errors, then what to do. */
export function phase2FailureReport(errors: string[], fix: string): string {
  return [...errors, `\n✗ Phase 2 FAILED. ${fix}`].join("\n");
}

export function runHookSuites(pluginDir: string, timeoutMs = 120_000): {
  runs: HookSuiteRun[];
  failures: HookSuiteFailure[];
} {
  const hooksDir = path.join(pluginDir, "hooks");
  const testFiles = fs
    .readdirSync(hooksDir)
    .filter((f: string) => f.endsWith("_test.py"))
    .sort();
  const runs: HookSuiteRun[] = [];
  const failures: HookSuiteFailure[] = [];

  for (const testFile of testFiles) {
    const moduleName = testFile.replace(/\.py$/, "");
    try {
      // unittest writes its dots + summary to stderr; merge it so we can
      // report the test count on success.
      const out = execSync(`python3 -m unittest "${moduleName}" 2>&1`, {
        stdio: ["pipe", "pipe", "pipe"],
        timeout: timeoutMs,
        cwd: hooksDir,
      }).toString();
      runs.push({ file: testFile, ran: out.match(/Ran \d+ tests?/)?.[0] ?? "ran" });
    } catch (e: unknown) {
      failures.push({
        file: testFile,
        message: isExecSyncTimeout(e)
          ? `${testFile} ${execSyncFailureOutput(e, timeoutMs)}`
          : `${testFile} FAILED:\n${execSyncFailureOutput(e, timeoutMs)}`,
      });
    }
  }

  return { runs, failures };
}
