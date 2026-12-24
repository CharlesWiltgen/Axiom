import { existsSync } from 'node:fs';
import { platform } from 'node:os';
import type { Config, Logger } from '../config.js';
import type { BinaryToolProvider, McpTool, ToolResponse } from './handler.js';
import {
  type BinaryExec,
  type BinaryExecResult,
  asStringArray,
  failureText,
  isNonEmpty,
  makeDefaultExec,
  requireString,
  resolveToolPath,
  text,
} from './binary-exec.js';
import { MCP_TOOL_NAMES } from './binaries.js';

// Ceiling on a single axsym invocation. Parsing/symbolication is seconds;
// list-dsyms/find-dsym can fan out to Spotlight (mdfind) and atos across large
// dSYM stores, so 120s gives headroom. Raise via AXIOM_AXSYM_TIMEOUT (seconds).
const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_BUFFER = 64 * 1024 * 1024;

const FORMATS = ['summary', 'standard', 'full'];
const SOURCES = ['archives', 'deriveddata', 'downloads', 'toolchain', 'frameworks', 'env', 'all'];

// Re-exported aliases keep this file the home for axsym's exec types (imported
// by axsym.test.ts) while the implementation lives in binary-exec.
export type AxsymExecResult = BinaryExecResult;
export type AxsymExec = BinaryExec;

/**
 * The server's axsym settings (ADR-006 item 1). The retired AXIOM_XCSYM_TIMEOUT still works for
 * one minor release; the retired AXIOM_XCSYM_PATH is ignored, since it names the Go xcsym binary.
 */
export function axsymEnvironment(env: NodeJS.ProcessEnv = process.env): {
  path: string | undefined;
  timeout: string | undefined;
  warnings: string[];
} {
  const warnings: string[] = [];
  const read = (name: string) => env[name]?.trim() || undefined;
  if (read('AXIOM_XCSYM_PATH')) {
    warnings.push('AXIOM_XCSYM_PATH is retired and ignored; set AXIOM_AXSYM_PATH to an axsym binary');
  }
  let timeout = read('AXIOM_AXSYM_TIMEOUT');
  const retiredTimeout = read('AXIOM_XCSYM_TIMEOUT');
  if (retiredTimeout) {
    warnings.push(timeout
      ? 'AXIOM_XCSYM_TIMEOUT is retired and ignored because AXIOM_AXSYM_TIMEOUT is set'
      : 'AXIOM_XCSYM_TIMEOUT is retired; rename it AXIOM_AXSYM_TIMEOUT');
    timeout ??= retiredTimeout;
  }
  return { path: read('AXIOM_AXSYM_PATH'), timeout, warnings };
}

/** Warnings in their own content item, so the item before it stays exactly what axsym printed. */
function withWarnings(response: ToolResponse, warnings: string[]): ToolResponse {
  if (!warnings.length) return response;
  return {
    ...response,
    content: [...response.content, { type: 'text', text: `axsym warnings (not part of the output above):\n${warnings.join('\n')}` }],
  };
}

const WARNING_LINE = /^[a-z-]+: warning: (.*)$/m;

/**
 * crash lists its warnings in the report's warnings[] and repeats each on stderr as
 * "<verb>: warning: <text>". Keep only the stderr lines the report doesn't already carry.
 */
function stderrNotInReport(stdout: string, stderr: string): string {
  if (!WARNING_LINE.test(stderr)) return stderr;
  let listed: unknown;
  try {
    listed = JSON.parse(stdout)?.warnings;
  } catch {
    return stderr;
  }
  if (!Array.isArray(listed) || listed.length === 0) return stderr;
  const inReport = new Set(listed.filter((w): w is string => typeof w === 'string'));
  return stderr.split('\n').filter((line) => {
    const m = WARNING_LINE.exec(line);
    return !(m && inReport.has(m[1]));
  }).join('\n');
}

/**
 * Resolve the axsym binary: explicit env override → dev plugin bin → the binary
 * bundled into dist/bin at publish time.
 */
export function resolveAxsymPath(
  config: Pick<Config, 'mode' | 'devSourcePath'>,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolveToolPath('axsym', 'AXIOM_AXSYM_PATH', config, { AXIOM_AXSYM_PATH: axsymEnvironment(env).path });
}

function timeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(axsymEnvironment(env).timeout);
  return Number.isFinite(n) && n > 0 ? n * 1000 : DEFAULT_TIMEOUT_MS;
}

function defaultExec(env: NodeJS.ProcessEnv = process.env): AxsymExec {
  return makeDefaultExec(timeoutMs(env), MAX_BUFFER);
}

/**
 * Wraps the bundled `axsym` CLI as MCP tools so non-Claude-Code clients (Cursor,
 * Codex, Gemini) can symbolicate and triage crashes. Every verb is read-only
 * analysis — parse/symbolicate/inspect — never mutating the input report. JSON
 * output (the CLI default) is left as-is for LLM consumption. dSYM discovery and
 * symbolication lean on atos and Spotlight, so the tools are macOS-only.
 */
export class AxsymTools implements BinaryToolProvider {
  static readonly toolNames = MCP_TOOL_NAMES.axsym;

  private readonly binaryPath: string;
  private readonly exec: AxsymExec;
  private readonly logger?: Logger;
  private readonly envWarnings: string[];

  constructor(opts: { binaryPath: string; exec?: AxsymExec; logger?: Logger; env?: NodeJS.ProcessEnv }) {
    const env = opts.env ?? process.env;
    this.binaryPath = opts.binaryPath;
    this.exec = opts.exec ?? defaultExec(env);
    this.logger = opts.logger;
    this.envWarnings = axsymEnvironment(env).warnings;
  }

  handles(name: string): boolean {
    return (AxsymTools.toolNames as readonly string[]).includes(name);
  }

  listTools(): McpTool[] {
    const readOnly = {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    };
    const dsymPaths = { type: 'string', description: 'Extra dSYM search roots, colon-separated.' };
    const arch = { type: 'string', description: 'Preferred architecture slice: arm64, arm64e, or x86_64.' };
    return [
      {
        name: 'axiom_axsym_crash',
        description: 'Symbolicate and categorize one crash file end-to-end: parse, discover dSYMs, run atos, classify the cause. Accepts .ips (v1/v2), MetricKit MXCrashDiagnostic JSON, legacy .crash, and .xccrashpoint bundles (auto-detected). Returns a JSON report. Exits 3, 4 and 7 mean symbolication was incomplete, not that the tool failed (3=UUID mismatch, 4=arch mismatch — on the main binary, or on another image when the main binary could not be checked — 7=other images missing, or mismatched while the main binary matched); 2 means the input is missing, unreadable or unsupported, or the main-binary dSYM is missing; 1 is a usage error, or a JetsamEvent (memory kill) or non-fatal EXC_RESOURCE report rejected with JSON whose error field (jetsam_report, non_fatal_resource) says what it is; 5, 6 and 8 are real failures (tool, timeout, output); a status above 128 means axsym was killed by a signal (128 + the signal number), its own crash when the text says crashed. When a report was written it is still returned, followed by the exit code. macOS + Xcode only.',
        inputSchema: {
          type: 'object',
          properties: {
            file: { type: 'string', description: 'Path to the crash file or .xccrashpoint bundle.' },
            format: { type: 'string', enum: FORMATS, description: 'Output tier (default standard).' },
            dsym: { type: 'string', description: 'Explicit dSYM path override. Applies to every image, so the others report a UUID mismatch instead of being searched.' },
            dsymPaths,
            filter: { type: 'string', description: 'For .xccrashpoint inputs: pick the Filter_* dir whose name contains this substring (default: most-recent mtime).' },
            preferLocallySymbolicated: { type: 'boolean', description: 'For .xccrashpoint inputs: prefer Logs/LocallySymbolicated/*.crash over the raw .crash.' },
            fromMetrickit: { type: 'boolean', description: 'Force MetricKit format (skip auto-detect).' },
            noSymbolicate: { type: 'boolean', description: 'Skip atos; keep frames as parsed (works without dSYMs / off-device).' },
            noCache: { type: 'boolean', description: 'Skip the persistent UUID cache.' },
            noSpotlight: { type: 'boolean', description: 'Skip Spotlight (mdfind) dSYM lookups.' },
            noDefaults: { type: 'boolean', description: 'Skip default dSYM search roots (Archives, DerivedData, Downloads, toolchain, frameworks); dsym, the UUID cache, Spotlight and dsymPaths (else $AXSYM_DSYM_PATHS) still apply.' },
          },
          required: ['file'],
        },
        annotations: { title: 'axsym: Symbolicate Crash', ...readOnly },
      },
      {
        name: 'axiom_axsym_triage',
        description: 'Triage a corpus of NormalizedReport JSONL (one report per line): classify each, flag suspension/idle-runloop noise, and cluster into root-cause families. Returns a JSON TriageResult. Network-free (no symbolication or dSYM discovery). Requires a file path — stdin piping is not available over MCP. macOS only.',
        inputSchema: {
          type: 'object',
          properties: {
            file: { type: 'string', description: 'Path to the NormalizedReport JSONL corpus.' },
            latestVersion: { type: 'string', description: 'Marketing version of the latest shipped build (for noise/enrichment).' },
            osFloor: { type: 'string', description: 'Lowest supported OS version.' },
            minUsers: { type: 'number', description: 'Issues below this user count are flagged long_tail (0 disables).' },
          },
          required: ['file'],
        },
        annotations: { title: 'axsym: Triage Crash Corpus', ...readOnly },
      },
      {
        name: 'axiom_axsym_resolve',
        description: 'Resolve one or more runtime addresses to symbols against a specific dSYM at a given load address (atos). Returns JSON. macOS + Xcode only.',
        inputSchema: {
          type: 'object',
          properties: {
            addresses: { type: 'array', items: { type: 'string' }, description: 'Runtime address(es) to resolve, e.g. ["0x100abc000"].' },
            dsym: { type: 'string', description: 'dSYM or Mach-O binary path.' },
            loadAddr: { type: 'string', description: 'Load address of the image, e.g. "0x100a00000".' },
            arch,
          },
          required: ['addresses', 'dsym', 'loadAddr'],
        },
        annotations: { title: 'axsym: Resolve Addresses', ...readOnly },
      },
      {
        name: 'axiom_axsym_find_dsym',
        description: 'Locate a dSYM by its Mach-O UUID across the cache, default roots, and Spotlight. Returns JSON. macOS + Xcode only.',
        inputSchema: {
          type: 'object',
          properties: {
            uuid: { type: 'string', description: 'Mach-O UUID to locate.' },
            arch,
            dsymPaths,
            noCache: { type: 'boolean', description: 'Skip the persistent UUID cache.' },
            noSpotlight: { type: 'boolean', description: 'Skip Spotlight (mdfind) lookups.' },
            noDefaults: { type: 'boolean', description: 'Skip default dSYM search roots (Archives, DerivedData, Downloads, toolchain, frameworks); the UUID cache, Spotlight and dsymPaths (else $AXSYM_DSYM_PATHS) still apply.' },
          },
          required: ['uuid'],
        },
        annotations: { title: 'axsym: Find dSYM by UUID', ...readOnly },
      },
      {
        name: 'axiom_axsym_list_dsyms',
        description: 'Inventory known dSYMs across Archives, DerivedData, Downloads, toolchains, frameworks, and env roots. Returns JSON. macOS + Xcode only.',
        inputSchema: {
          type: 'object',
          properties: {
            source: { type: 'string', enum: SOURCES, description: 'Which sources to scan (default all).' },
            dsymPaths,
          },
        },
        annotations: { title: 'axsym: List dSYMs', ...readOnly },
      },
      {
        name: 'axiom_axsym_verify',
        description: 'Verify that the discoverable dSYMs match each image in a crash file by UUID and architecture. Returns JSON. Exits 3 (UUID mismatch), 4 (arch mismatch) and 7 (missing images) flag dSYM problems and still return the report; 2 means the input is missing, unreadable or unsupported; 1, 5, 6 and 8 are real failures (usage, tool, timeout, output). macOS + Xcode only.',
        inputSchema: {
          type: 'object',
          properties: {
            file: { type: 'string', description: 'Path to the crash file or .xccrashpoint bundle.' },
            dsym: { type: 'string', description: 'Explicit dSYM path override (bypasses discovery).' },
            dsymPaths,
            noCache: { type: 'boolean', description: 'Skip the persistent UUID cache.' },
            noSpotlight: { type: 'boolean', description: 'Skip Spotlight (mdfind) lookups.' },
            noDefaults: { type: 'boolean', description: 'Skip default dSYM search roots (Archives, DerivedData, Downloads, toolchain, frameworks); dsym, the UUID cache, Spotlight and dsymPaths (else $AXSYM_DSYM_PATHS) still apply.' },
          },
          required: ['file'],
        },
        annotations: { title: 'axsym: Verify dSYM Match', ...readOnly },
      },
      {
        name: 'axiom_axsym_anonymize',
        description: 'Strip PII (paths, device names, identifiers) from a crash file to produce a shareable fixture. Returns the anonymized crash, or writes it to a path. Does not modify the source. macOS only.',
        inputSchema: {
          type: 'object',
          properties: {
            file: { type: 'string', description: 'Path to the crash file to anonymize.' },
            output: { type: 'string', description: 'Write the anonymized crash to this path instead of returning it.' },
          },
          required: ['file'],
        },
        annotations: { title: 'axsym: Anonymize Crash', ...readOnly },
      },
    ];
  }

  async callTool(name: string, args: Record<string, any>): Promise<ToolResponse> {
    if (platform() !== 'darwin') {
      return text('axsym requires macOS — dSYM discovery and symbolication rely on atos and Spotlight, which are macOS-only, so this tool is unavailable on the current platform.');
    }
    if (!existsSync(this.binaryPath)) {
      return withWarnings(text(`axsym binary not found at ${this.binaryPath}. Reinstall the Axiom plugin/package, or set AXIOM_AXSYM_PATH to a valid axsym binary.`), this.envWarnings);
    }

    const argv = this.buildArgv(name, args);
    this.logger?.debug(`Running axsym: ${argv.join(' ')}`);
    const result = await this.exec(this.binaryPath, argv);
    const { stdout, code } = result;
    const stderr = result.stderr.trim() ? stderrNotInReport(stdout, result.stderr) : result.stderr;

    if (code === 0) {
      // verify, find-dsym, list-dsyms and resolve warn only on stderr, so a success carries it too.
      return withWarnings(text(stdout.trim() || '(axsym produced no output)'), [...this.envWarnings, ...(stderr.trim() ? [stderr.trim()] : [])]);
    }
    // crash/verify exit non-zero to signal dSYM-match completeness while still
    // emitting a full JSON report — surface that report, not just the code.
    return withWarnings(failureText('axsym', { stdout, stderr, code }), this.envWarnings);
  }

  /**
   * Translate validated tool input into an axsym argv. Throws on bad input.
   *
   * Positional arguments (file/uuid/addresses) always go LAST, behind a `--`
   * terminator, so a value beginning with `-` can never be misparsed as a flag
   * (axsym's parser interprets a leading-dash positional as an unknown flag and
   * errors). Flags come first; the parser accepts any order.
   */
  private buildArgv(name: string, args: Record<string, any>): string[] {
    switch (name) {
      case 'axiom_axsym_crash': {
        const argv = ['crash'];
        if (isNonEmpty(args.format)) argv.push('--format', args.format);
        if (isNonEmpty(args.dsym)) argv.push('--dsym', args.dsym);
        if (isNonEmpty(args.dsymPaths)) argv.push('--dsym-paths', args.dsymPaths);
        if (isNonEmpty(args.filter)) argv.push('--filter', args.filter);
        if (args.preferLocallySymbolicated === true) argv.push('--prefer-locally-symbolicated');
        if (args.fromMetrickit === true) argv.push('--from-metrickit');
        if (args.noSymbolicate === true) argv.push('--no-symbolicate');
        if (args.noCache === true) argv.push('--no-cache');
        if (args.noSpotlight === true) argv.push('--no-spotlight');
        if (args.noDefaults === true) argv.push('--no-defaults');
        argv.push('--', requireString(args.file, 'file'));
        return argv;
      }

      case 'axiom_axsym_triage': {
        const argv = ['triage'];
        if (isNonEmpty(args.latestVersion)) argv.push('--latest-version', args.latestVersion);
        if (isNonEmpty(args.osFloor)) argv.push('--os-floor', args.osFloor);
        if (Number.isFinite(args.minUsers)) argv.push('--min-users', String(args.minUsers));
        argv.push('--', requireString(args.file, 'file'));
        return argv;
      }

      case 'axiom_axsym_resolve': {
        const addresses = asStringArray(args.addresses);
        if (addresses.length === 0) {
          throw new Error('Required parameter "addresses" must be a non-empty array of strings');
        }
        const dsym = requireString(args.dsym, 'dsym');
        const loadAddr = requireString(args.loadAddr, 'loadAddr');
        const argv = ['resolve', '--dsym', dsym, '--load-addr', loadAddr];
        if (isNonEmpty(args.arch)) argv.push('--arch', args.arch);
        argv.push('--', ...addresses);
        return argv;
      }

      case 'axiom_axsym_find_dsym': {
        const uuid = requireString(args.uuid, 'uuid');
        const argv = ['find-dsym'];
        if (isNonEmpty(args.arch)) argv.push('--arch', args.arch);
        if (args.noCache === true) argv.push('--no-cache');
        if (args.noSpotlight === true) argv.push('--no-spotlight');
        if (args.noDefaults === true) argv.push('--no-defaults');
        if (isNonEmpty(args.dsymPaths)) argv.push('--dsym-paths', args.dsymPaths);
        argv.push('--', uuid);
        return argv;
      }

      case 'axiom_axsym_list_dsyms': {
        const argv = ['list-dsyms'];
        if (isNonEmpty(args.source)) argv.push('--source', args.source);
        if (isNonEmpty(args.dsymPaths)) argv.push('--dsym-paths', args.dsymPaths);
        return argv;
      }

      case 'axiom_axsym_verify': {
        const file = requireString(args.file, 'file');
        const argv = ['verify'];
        if (isNonEmpty(args.dsym)) argv.push('--dsym', args.dsym);
        if (isNonEmpty(args.dsymPaths)) argv.push('--dsym-paths', args.dsymPaths);
        if (args.noCache === true) argv.push('--no-cache');
        if (args.noSpotlight === true) argv.push('--no-spotlight');
        if (args.noDefaults === true) argv.push('--no-defaults');
        argv.push('--', file);
        return argv;
      }

      case 'axiom_axsym_anonymize': {
        const file = requireString(args.file, 'file');
        const argv = ['anonymize'];
        if (isNonEmpty(args.output)) argv.push('--output', args.output);
        argv.push('--', file);
        return argv;
      }

      default:
        throw new Error(`Unknown axsym tool: ${name}`);
    }
  }
}
