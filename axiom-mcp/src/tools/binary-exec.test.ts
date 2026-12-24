import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeSignalDeath, makeDefaultExec, resolveToolPath } from './binary-exec.js';

const NODE = process.execPath;
const MB = 1024 * 1024;

describe('resolveToolPath', () => {
  it('prefers an explicit env override', () => {
    expect(resolveToolPath('xctool', 'AXIOM_XCTOOL_PATH', { mode: 'production' }, { AXIOM_XCTOOL_PATH: '/custom/xctool' }))
      .toBe('/custom/xctool');
  });

  it('resolves to the plugin tools/ in development mode', () => {
    expect(resolveToolPath('xctool', 'AXIOM_XCTOOL_PATH', { mode: 'development', devSourcePath: '/plug' }, {}))
      .toBe(join('/plug', 'tools', 'xctool'));
  });

  it('resolves to the packaged binary in production', () => {
    const p = resolveToolPath('xctool', 'AXIOM_XCTOOL_PATH', { mode: 'production' }, {});
    expect(p.endsWith(join('bin', 'xctool'))).toBe(true);
  });
});

describe('makeDefaultExec', () => {
  it('reports stdout and exit 0 on success', async () => {
    const exec = makeDefaultExec(20_000, 64 * MB);
    const r = await exec(NODE, ['-e', "process.stdout.write('hello')"]);
    expect(r).toEqual({ stdout: 'hello', stderr: '', code: 0 });
  });

  it('relays a numeric non-zero exit with its streams', async () => {
    const exec = makeDefaultExec(20_000, 64 * MB);
    const r = await exec(NODE, ['-e', "process.stderr.write('boom');process.exit(3)"]);
    expect(r.code).toBe(3);
    expect(r.stderr).toContain('boom');
  });

  it('closes child stdin so a stdin-reading child gets EOF instead of hanging', async () => {
    // Without child.stdin.end() this child would block until the timeout and be
    // SIGTERM-killed; a clean EOF makes 'end' fire and the child exit normally.
    const exec = makeDefaultExec(20_000, 64 * MB);
    const r = await exec(NODE, [
      '-e',
      "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>process.stdout.write('end:'+d.length));process.stdin.resume()",
    ]);
    expect(r.code).toBe(0);
    expect(r.stdout).toBe('end:0');
  });

  it('reports truncation (not malformed JSON) when output exceeds maxBuffer', async () => {
    const exec = makeDefaultExec(20_000, 16); // tiny cap
    const r = await exec(NODE, ['-e', "process.stdout.write('x'.repeat(100000))"]);
    expect(r.stdout).toBe(''); // truncated prefix discarded, not surfaced
    expect(r.stderr).toContain('exceeded');
    expect(r.stderr).toContain('truncated');
  });

  // A tool killed by a signal leaves Node no numeric exit code; reported as exit 1 it reads as a
  // usage error, so it carries the shell's 128+signal status. SIGHUP, not a trap: a trap would
  // leave a crash report in DiagnosticReports on every test run.
  it('reports a signal death with status 128+signal, not as exit 1', async () => {
    const exec = makeDefaultExec(20_000, 64 * MB);
    const r = await exec(NODE, ['-e', "process.stderr.write('partial');process.kill(process.pid,'SIGHUP')"]);
    expect(r).toEqual({ stdout: '', stderr: 'partial\nnode was killed by SIGHUP', code: 129 });
  });

  // A tool that warned on stderr before hanging must still say it timed out: the warning alone
  // reads as the cause of a failure.
  it('keeps the timeout sentence after stderr the tool wrote before it was killed', async () => {
    // sh, which starts far faster than Node: the warning has to be out before the limit ends.
    const exec = makeDefaultExec(2000, 64 * MB);
    const r = await exec('/bin/sh', ['-c', "echo 'x: warning: retired' >&2; exec sleep 20"]);
    expect(r.stderr).toBe('x: warning: retired\ntimed out after 2s; narrow the request or raise the tool\'s *_TIMEOUT (seconds).');
  });

  it('labels a timeout kill distinctly from a usage error', async () => {
    const exec = makeDefaultExec(200, 64 * MB);
    const r = await exec(NODE, ['-e', 'setTimeout(() => {}, 5000)']);
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain('timed out');
  });

  // An Intel Mac refuses the arm64-only tools with EBADARCH, which Node throws
  // synchronously as "spawn Unknown system error -86". A PowerPC Mach-O header
  // makes every Mac refuse the same way, Rosetta or not.
  it.runIf(process.platform === 'darwin')('explains a binary built for a CPU this Mac cannot run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'axiom-badarch-'));
    try {
      const header = Buffer.alloc(32);
      header.writeUInt32LE(0xfeedfacf, 0); // MH_MAGIC_64
      header.writeInt32LE(0x01000012, 4); // CPU_TYPE_POWERPC64
      header.writeUInt32LE(2, 12); // MH_EXECUTE
      const binary = join(dir, 'xctool');
      writeFileSync(binary, header, { mode: 0o755 });
      const r = await makeDefaultExec(20_000, 64 * MB)(binary, []);
      expect(r).toEqual({ stdout: '', stderr: "xctool is built for Apple Silicon (arm64); this Mac's CPU cannot run it.", code: 1 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('still rejects on any other synchronous spawn failure', async () => {
    // An empty executable fails with ENOEXEC, as a truncated download can.
    const dir = mkdtempSync(join(tmpdir(), 'axiom-noexec-'));
    try {
      const binary = join(dir, 'xctool');
      writeFileSync(binary, '', { mode: 0o755 });
      await expect(makeDefaultExec(20_000, 64 * MB)(binary, [])).rejects.toMatchObject({ code: 'ENOEXEC' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// Only a trap is the tool's own crash. SIGKILL also comes from code-signing enforcement and
// jetsam, and SIGTERM/SIGHUP from outside, so those don't blame the tool or its input.
describe('describeSignalDeath', () => {
  it.each([
    ['SIGTRAP', 'axsym crashed (killed by SIGTRAP)'],
    ['SIGSEGV', 'axsym crashed (killed by SIGSEGV)'],
    ['SIGBUS', 'axsym crashed (killed by SIGBUS)'],
    ['SIGILL', 'axsym crashed (killed by SIGILL)'],
    ['SIGABRT', 'axsym crashed (killed by SIGABRT)'],
    ['SIGFPE', 'axsym crashed (killed by SIGFPE)'],
    ['SIGKILL', 'axsym was killed by SIGKILL'],
    ['SIGTERM', 'axsym was killed by SIGTERM'],
    ['SIGHUP', 'axsym was killed by SIGHUP'],
  ])('%s → %s', (signal, expected) => {
    expect(describeSignalDeath('axsym', signal)).toBe(expected);
  });
});
