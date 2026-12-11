import { execFile } from 'node:child_process';
import { constants } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../config.js';
import type { ToolResponse } from './handler.js';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const EBADARCH = 86;

export interface BinaryExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

/** Injectable runner; production uses execFile against the resolved binary. */
export type BinaryExec = (binaryPath: string, args: string[]) => Promise<BinaryExecResult>;

/**
 * Resolve a bundled tool binary: explicit env override → dev plugin bin →
 * the binary bundled into dist/bin at publish time. The packaged path is
 * relative to this module (dist/tools/binary-exec.js → dist/bin/<name>).
 *
 * Each tool wrapper passes its binary name as a string LITERAL at the call
 * site; the binary-coverage scanner keys off that literal, so the bundler can
 * never silently drop a binary a tool resolves. (Do not write a real binary
 * name as a literal argument here in a comment — the scanner would count it.)
 */
export function resolveToolPath(
  binaryName: string,
  envKey: string,
  config: Pick<Config, 'mode' | 'devSourcePath'>,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const override = env[envKey]?.trim();
  if (override) return override;
  if (config.mode === 'development' && config.devSourcePath) {
    return join(config.devSourcePath, 'tools', binaryName);
  }
  return join(MODULE_DIR, '..', 'bin', binaryName);
}

/**
 * Build the production execFile-backed runner. Each tool picks its own timeout
 * (record/streaming verbs need more headroom than a parse), so the bound is a
 * parameter rather than a shared constant.
 */
export function makeDefaultExec(timeoutMs: number, maxBuffer: number): BinaryExec {
  return (binaryPath, args) =>
    new Promise<BinaryExecResult>((resolve) => {
      const child = execFile(binaryPath, args, { timeout: timeoutMs, maxBuffer }, (err, stdout, stderr) => {
        // execFile sets err.code to the numeric exit status on a clean non-zero
        // exit; a signal/timeout/overflow leaves it non-numeric. Either way we
        // have the captured streams, so report them rather than throwing.
        const e = err as (NodeJS.ErrnoException & { killed?: boolean; signal?: string }) | null;
        const rawCode = e?.code;
        let code = typeof rawCode === 'number' ? rawCode : err ? 1 : 0;
        let out = stdout ?? '';
        let errStr = stderr ?? '';
        if (rawCode === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          // Output blew past maxBuffer — `out` holds a truncated prefix that is
          // almost certainly invalid JSON. Discard it and say so, rather than
          // handing the caller malformed JSON dressed as a real result.
          out = '';
          errStr = `output exceeded the ${Math.round(maxBuffer / (1024 * 1024))} MB limit and was truncated; narrow the request (e.g. a summary tier or a tighter scope).`;
        } else if (e?.killed && (e.signal === 'SIGTERM' || rawCode === 'ETIMEDOUT')) {
          // A kill on our own timeout — distinguish it from a real usage error so
          // the caller knows to narrow scope or raise the tool's *_TIMEOUT.
          // Always said: stderr the tool wrote before the kill (a warning) would otherwise read as the cause.
          errStr = [errStr.trim(), `timed out after ${Math.round(timeoutMs / 1000)}s; narrow the request or raise the tool's *_TIMEOUT (seconds).`].filter(Boolean).join('\n');
        } else if (e?.signal) {
          // Killed by a signal we didn't send (a trap, a stack overflow): Node gives no exit
          // status, and exit 1 would read as a usage error. Report the shell's 128+signal.
          code = 128 + (constants.signals[e.signal as keyof typeof constants.signals] ?? 0);
          errStr = [errStr.trim(), describeSignalDeath(basename(binaryPath), e.signal)].filter(Boolean).join('\n');
        }
        resolve({ stdout: out, stderr: errStr, code });
      });
      // Give any child that reads stdin (axsym crash/anonymize accept "-") an
      // immediate EOF, so an MCP call can never block on input we never send.
      child.stdin?.end();
    }).catch((err: NodeJS.ErrnoException) => {
      // The tools ship arm64-only. An Intel Mac refuses them with EBADARCH, which
      // execFile throws synchronously as the opaque "Unknown system error -86".
      if (err.errno !== -EBADARCH) throw err;
      return { stdout: '', stderr: `${basename(binaryPath)} is built for Apple Silicon (arm64); this Mac's CPU cannot run it.`, code: 1 };
    });
}

const TRAP_SIGNALS = new Set(['SIGTRAP', 'SIGSEGV', 'SIGBUS', 'SIGILL', 'SIGABRT', 'SIGFPE']);

/**
 * Only a trap is the tool's own crash. SIGKILL also comes from code-signing enforcement and
 * jetsam, and SIGTERM or SIGHUP from outside, so those name the signal without blaming the tool.
 */
export function describeSignalDeath(tool: string, signal: string): string {
  return TRAP_SIGNALS.has(signal) ? `${tool} crashed (killed by ${signal})` : `${tool} was killed by ${signal}`;
}

export function text(body: string): ToolResponse {
  return { content: [{ type: 'text', text: body }] };
}

/**
 * Response for a non-zero exit. A tool that wrote output before failing (a
 * partial capture, a report flagging incomplete symbolication) keeps it,
 * followed by the exit code; otherwise the error text stands alone.
 */
export function failureText(tool: string, { stdout, stderr, code }: BinaryExecResult): ToolResponse {
  if (stdout.trim()) return text(`${stdout.trim()}\n\n(${tool} exit ${code}: ${stderr.trim() || 'see output above'})`);
  return text(`${tool} failed (exit ${code}): ${stderr.trim() || `exited with status ${code}`}`);
}

export function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Required parameter "${field}" must be a non-empty string`);
  }
  return value;
}

export function isNonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.length > 0);
}
