import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AxsymTools, axsymEnvironment, resolveAxsymPath, type AxsymExec, type AxsymExecResult } from './axsym.js';

describe('resolveAxsymPath', () => {
  it('prefers an explicit AXIOM_AXSYM_PATH override', () => {
    const path = resolveAxsymPath({ mode: 'production' }, { AXIOM_AXSYM_PATH: '/custom/axsym' });
    expect(path).toBe('/custom/axsym');
  });

  it('resolves to the plugin tools/ in development mode', () => {
    const path = resolveAxsymPath({ mode: 'development', devSourcePath: '/plug' }, {});
    expect(path).toBe(join('/plug', 'tools', 'axsym'));
  });

  it('resolves to the packaged binary in production', () => {
    const path = resolveAxsymPath({ mode: 'production' }, {});
    expect(path.endsWith(join('bin', 'axsym'))).toBe(true);
  });

  // A retired path names the Go xcsym binary, which .7 deletes: honoring it would run the
  // old tool under the new names, or fail where ignoring it works.
  it('ignores the retired AXIOM_XCSYM_PATH', () => {
    expect(resolveAxsymPath({ mode: 'production' }, { AXIOM_XCSYM_PATH: '/old/xcsym' }).endsWith(join('bin', 'axsym'))).toBe(true);
  });
});

// The retired AXIOM_XCSYM_TIMEOUT still works for one minor release (ADR-006 item 1), with the
// wording axsym uses for its own retired XCSYM_* variables; the retired path is ignored.
describe('axsymEnvironment', () => {
  const ignoredPath = 'AXIOM_XCSYM_PATH is retired and ignored; set AXIOM_AXSYM_PATH to an axsym binary';
  it.each([
    ['nothing set', {}, { path: undefined, timeout: undefined, warnings: [] }],
    ['new names', { AXIOM_AXSYM_PATH: '/a', AXIOM_AXSYM_TIMEOUT: '30' }, { path: '/a', timeout: '30', warnings: [] }],
    ['retired names alone', { AXIOM_XCSYM_PATH: '/x', AXIOM_XCSYM_TIMEOUT: '30' }, {
      path: undefined, timeout: '30', warnings: [ignoredPath, 'AXIOM_XCSYM_TIMEOUT is retired; rename it AXIOM_AXSYM_TIMEOUT'],
    }],
    ['both names', { AXIOM_XCSYM_PATH: '/x', AXIOM_AXSYM_PATH: '/a', AXIOM_XCSYM_TIMEOUT: '9', AXIOM_AXSYM_TIMEOUT: '30' }, {
      path: '/a', timeout: '30', warnings: [ignoredPath, 'AXIOM_XCSYM_TIMEOUT is retired and ignored because AXIOM_AXSYM_TIMEOUT is set'],
    }],
    ['empty values as unset', { AXIOM_XCSYM_PATH: ' ', AXIOM_AXSYM_TIMEOUT: '' }, { path: undefined, timeout: undefined, warnings: [] }],
  ] as const)('reads %s', (_label, env, expected) => {
    expect(axsymEnvironment(env)).toEqual(expected);
  });
});

// Capture the argv each call would pass to the binary, with a canned result.
function recorder(result: Partial<AxsymExecResult> = {}) {
  const calls: string[][] = [];
  const exec: AxsymExec = async (_bin, args) => {
    calls.push(args);
    return { stdout: result.stdout ?? '{"ok":true}', stderr: result.stderr ?? '', code: result.code ?? 0 };
  };
  return { calls, exec };
}

// process.execPath always exists, so the existsSync guard passes and the
// injected exec (never the real node) handles the call.
function toolsWith(exec: AxsymExec, env: NodeJS.ProcessEnv = {}): AxsymTools {
  return new AxsymTools({ binaryPath: process.execPath, exec, env });
}

describe('AxsymTools.listTools', () => {
  const tools = new AxsymTools({ binaryPath: process.execPath }).listTools();
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

  it('exposes exactly the seven axsym tools, matching toolNames', () => {
    expect(tools.map((t) => t.name).sort()).toEqual([...AxsymTools.toolNames].sort());
  });

  it('marks every tool read-only (axsym only reads and symbolicates)', () => {
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true);
    }
  });

  it('gives every tool a title', () => {
    for (const tool of tools) {
      expect(typeof tool.annotations?.title).toBe('string');
    }
  });

  it('requires the expected parameters per tool', () => {
    expect(byName.axiom_axsym_crash.inputSchema.required).toEqual(['file']);
    expect(byName.axiom_axsym_triage.inputSchema.required).toEqual(['file']);
    expect(byName.axiom_axsym_resolve.inputSchema.required).toEqual(['addresses', 'dsym', 'loadAddr']);
    expect(byName.axiom_axsym_find_dsym.inputSchema.required).toEqual(['uuid']);
    expect(byName.axiom_axsym_verify.inputSchema.required).toEqual(['file']);
    expect(byName.axiom_axsym_anonymize.inputSchema.required).toEqual(['file']);
    expect(byName.axiom_axsym_list_dsyms.inputSchema.required).toBeUndefined();
  });

  it('says a status above 128 means axsym was killed by a signal', () => {
    expect(byName.axiom_axsym_crash.description).toContain('a status above 128 means axsym was killed by a signal (128 + the signal number)');
  });

  // crash exits 1 with a JSON reject for memory kills and non-fatal EXC_RESOURCE
  // reports; a description that calls exit 1 usage-only invites a retry
  // instead of following the routing.
  it('says crash exit 1 can carry a routable reject', () => {
    const description = byName.axiom_axsym_crash.description ?? '';
    const rejects = [...new Set(contractCases.flatMap(({ argv, exit, stdout }) =>
      argv[0] === 'crash' && exit === 1 && stdout.value?.error ? [stdout.value.error] : []))];
    expect(rejects).toContain('jetsam_report');
    expect(rejects.filter((e) => !description.includes(e))).toEqual([]);
  });
});

describe('AxsymTools.handles', () => {
  const tools = new AxsymTools({ binaryPath: process.execPath });
  it('owns its tool names and nothing else', () => {
    expect(tools.handles('axiom_axsym_crash')).toBe(true);
    expect(tools.handles('axiom_axsym_list_dsyms')).toBe(true);
    expect(tools.handles('axiom_xclog_show')).toBe(false);
    expect(tools.handles('axiom_xcprof_record')).toBe(false);
  });
});

// callTool short-circuits off macOS, so argv-mapping assertions only run on darwin.
const onMac = process.platform === 'darwin';

describe.runIf(onMac)('AxsymTools.callTool argv mapping', () => {
  it('crash maps flags then the file behind a -- terminator', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_crash', {
      file: 'crash.ips', format: 'full', dsym: 'A.dSYM', noSymbolicate: true,
    });
    expect(calls[0]).toEqual(['crash', '--format', 'full', '--dsym', 'A.dSYM', '--no-symbolicate', '--', 'crash.ips']);
  });

  it('crash maps xccrashpoint and discovery flags, file last behind --', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_crash', {
      file: 'sample.xccrashpoint', filter: 'iphoneos', preferLocallySymbolicated: true,
      noDefaults: true, dsymPaths: '/a:/b',
    });
    expect(calls[0]).toEqual([
      'crash', '--dsym-paths', '/a:/b', '--filter', 'iphoneos',
      '--prefer-locally-symbolicated', '--no-defaults', '--', 'sample.xccrashpoint',
    ]);
  });

  it('crash does not expose an --output flag (MCP returns the report inline)', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_crash', { file: 'crash.ips', output: '/tmp/out.json' });
    expect(calls[0]).toEqual(['crash', '--', 'crash.ips']);
  });

  it('triage maps threshold flags then the file behind --', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_triage', {
      file: 'corpus.jsonl', latestVersion: '3.2', osFloor: '17.0', minUsers: 5,
    });
    expect(calls[0]).toEqual([
      'triage', '--latest-version', '3.2', '--os-floor', '17.0', '--min-users', '5', '--', 'corpus.jsonl',
    ]);
  });

  it('resolve maps required flags then all addresses behind --', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_resolve', {
      addresses: ['0x100000000', '0x100000040'], dsym: 'A.dSYM', loadAddr: '0x100000000', arch: 'arm64e',
    });
    expect(calls[0]).toEqual([
      'resolve', '--dsym', 'A.dSYM', '--load-addr', '0x100000000', '--arch', 'arm64e', '--', '0x100000000', '0x100000040',
    ]);
  });

  it('find_dsym maps discovery flags then the uuid behind --', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_find_dsym', {
      uuid: 'D1B2C3D4', arch: 'arm64', noSpotlight: true, noCache: true,
    });
    expect(calls[0]).toEqual(['find-dsym', '--arch', 'arm64', '--no-cache', '--no-spotlight', '--', 'D1B2C3D4']);
  });

  it('list_dsyms maps source and search roots (no positional, no --)', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_list_dsyms', { source: 'archives', dsymPaths: '/a:/b' });
    expect(calls[0]).toEqual(['list-dsyms', '--source', 'archives', '--dsym-paths', '/a:/b']);
  });

  it('verify maps the dsym override then the file behind --', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_verify', { file: 'crash.ips', dsym: 'A.dSYM' });
    expect(calls[0]).toEqual(['verify', '--dsym', 'A.dSYM', '--', 'crash.ips']);
  });

  it('anonymize maps the output path then the file behind --', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_anonymize', { file: 'crash.ips', output: '/tmp/clean.ips' });
    expect(calls[0]).toEqual(['anonymize', '--output', '/tmp/clean.ips', '--', 'crash.ips']);
  });

  it('guards a leading-dash file path behind -- (never parsed as a flag)', async () => {
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool('axiom_axsym_crash', { file: '-weird.ips' });
    expect(calls[0]).toEqual(['crash', '--', '-weird.ips']);
  });

  it('throws when a required string parameter is missing', async () => {
    const { exec } = recorder();
    await expect(toolsWith(exec).callTool('axiom_axsym_crash', {})).rejects.toThrow(/file/);
    await expect(toolsWith(exec).callTool('axiom_axsym_find_dsym', {})).rejects.toThrow(/uuid/);
    await expect(toolsWith(exec).callTool('axiom_axsym_resolve', { dsym: 'A', loadAddr: '0x0' })).rejects.toThrow(/addresses/);
    await expect(toolsWith(exec).callTool('axiom_axsym_resolve', { addresses: ['0x0'], loadAddr: '0x0' })).rejects.toThrow(/dsym/);
  });
});

// The oracle records the exact argv of each MCP tool (cases.py mcp-*), and Axiom's contract test
// runs the shipped binary on it. These inputs must produce that argv, so the two can't drift.
const contractCases = JSON.parse(readFileSync(
  join(import.meta.dirname, '../../../scripts/fixtures/axsym-contract.noindex/cases.json'), 'utf8',
)) as { id: string; argv: string[]; exit: number; stdout: { value?: { error?: string } } }[];
const MCP_CASE_INPUTS: Record<string, [string, Record<string, unknown>]> = {
  'mcp-anonymize': ['axiom_axsym_anonymize', { file: '{FIX}/generated/ips/swift_forced_unwrap.ips', output: '{OUT}/anon.ips' }],
  'mcp-find-dsym': ['axiom_axsym_find_dsym', { uuid: '56689594-03D6-32F4-B133-F033912EE5E1', arch: 'arm64', noCache: true, noSpotlight: true, noDefaults: true, dsymPaths: '{FIX}/extra' }],
  'mcp-list-dsyms': ['axiom_axsym_list_dsyms', { source: 'archives', dsymPaths: '{FIX}/extra' }],
  'mcp-triage': ['axiom_axsym_triage', { file: '{FIX}/generated/triage/corpus.jsonl', latestVersion: '2.1.1', osFloor: '26.0', minUsers: 5 }],
  'mcp-verify': ['axiom_axsym_verify', { file: '{FIX}/generated/ips/main_only_image.ips', dsymPaths: '{FIX}/extra', noCache: true, noSpotlight: true, noDefaults: true }],
};

describe.runIf(onMac)('AxsymTools.callTool argv matches the contract', () => {
  const recorded = contractCases.filter((c) => c.id.startsWith('mcp-'));
  it('has an input for every mcp-* contract case, and no other', () => {
    expect(Object.keys(MCP_CASE_INPUTS).sort()).toEqual(recorded.map((c) => c.id).sort());
  });
  it.each(recorded)('$id', async ({ id, argv }) => {
    const [tool, args] = MCP_CASE_INPUTS[id];
    const { calls, exec } = recorder();
    await toolsWith(exec).callTool(tool, args);
    expect(calls[0]).toEqual(argv);
  });
});

describe.runIf(onMac)('AxsymTools.callTool results', () => {
  it('returns stdout on success', async () => {
    const { exec } = recorder({ stdout: '{"tool":"axsym","ok":true}' });
    const res = await toolsWith(exec).callTool('axiom_axsym_list_dsyms', {});
    expect(res.content[0].text).toBe('{"tool":"axsym","ok":true}');
  });

  // verify, find-dsym, list-dsyms and resolve report warnings only on stderr; on a
  // successful exit the server is the one channel that can carry them to the model. They go
  // in their own content item so the output (anonymize's crash text) stays exactly as printed.
  it('returns stderr from a successful run as a separate item', async () => {
    const { exec } = recorder({ stdout: '{"ok":true}\n', stderr: 'verify: warning: XCSYM_DSYM_PATHS is retired; rename it AXSYM_DSYM_PATHS\n' });
    const res = await toolsWith(exec).callTool('axiom_axsym_verify', { file: 'crash.ips' });
    expect(res.content).toEqual([
      { type: 'text', text: '{"ok":true}' },
      { type: 'text', text: 'axsym warnings (not part of the output above):\nverify: warning: XCSYM_DSYM_PATHS is retired; rename it AXSYM_DSYM_PATHS' },
    ]);
  });

  it('adds the server\'s own retired-variable warnings as a separate item, never as a failure\'s cause', async () => {
    const env = { AXIOM_XCSYM_TIMEOUT: '30' };
    const ok = await toolsWith(recorder({ stdout: '{"ok":true}' }).exec, env).callTool('axiom_axsym_list_dsyms', {});
    const failed = await toolsWith(recorder({ code: 5, stdout: '', stderr: 'boom' }).exec, env)
      .callTool('axiom_axsym_crash', { file: 'c.ips' });
    const missing = await new AxsymTools({ binaryPath: '/nonexistent/axsym', exec: recorder().exec, env })
      .callTool('axiom_axsym_list_dsyms', {});
    const note = { type: 'text', text: 'axsym warnings (not part of the output above):\nAXIOM_XCSYM_TIMEOUT is retired; rename it AXIOM_AXSYM_TIMEOUT' };
    expect([ok.content, failed.content, missing.content.slice(1)]).toEqual([
      [{ type: 'text', text: '{"ok":true}' }, note],
      [{ type: 'text', text: 'axsym failed (exit 5): boom' }, note],
      [note],
    ]);
  });

  // crash also lists its warnings in the report's own warnings[]; the stderr copy adds nothing.
  it('drops stderr warnings that the JSON report already lists, on success and on a non-zero exit', async () => {
    const report = '{"warnings":["XCSYM_DSYM_PATHS is retired; rename it AXSYM_DSYM_PATHS"]}';
    const stderr = 'crash: warning: XCSYM_DSYM_PATHS is retired; rename it AXSYM_DSYM_PATHS\ncrash: warning: something else\n';
    const ok = await toolsWith(recorder({ stdout: report, stderr }).exec).callTool('axiom_axsym_crash', { file: 'c.ips' });
    const partial = await toolsWith(recorder({ code: 2, stdout: report, stderr }).exec).callTool('axiom_axsym_crash', { file: 'c.ips' });
    expect([ok.content, partial.content]).toEqual([
      [{ type: 'text', text: report }, { type: 'text', text: 'axsym warnings (not part of the output above):\ncrash: warning: something else' }],
      [{ type: 'text', text: `${report}\n\n(axsym exit 2: crash: warning: something else)` }],
    ]);
  });

  it('surfaces the JSON report when crash exits non-zero for missing dSYMs', async () => {
    // exit 2 means "report produced, main-binary dSYM missing" — not a failure.
    const { exec } = recorder({ code: 2, stdout: '{"report":{"symbolicated":false}}' });
    const res = await toolsWith(exec).callTool('axiom_axsym_crash', { file: 'crash.ips' });
    expect(res.content[0].text).toContain('{"report":{"symbolicated":false}}');
    expect(res.content[0].text).toContain('exit 2');
  });

  it('surfaces stderr on a hard failure with no stdout', async () => {
    const { exec } = recorder({ code: 5, stdout: '', stderr: 'unsupported or unrecognized crash format' });
    const res = await toolsWith(exec).callTool('axiom_axsym_crash', { file: 'notes.txt' });
    expect(res.content[0].text).toContain('unsupported or unrecognized crash format');
    expect(res.content[0].text).toContain('exit 5');
  });

  it('reports an honest message when the binary is absent', async () => {
    const { exec } = recorder();
    const tools = new AxsymTools({ binaryPath: '/nonexistent/path/to/axsym', exec });
    const res = await tools.callTool('axiom_axsym_list_dsyms', {});
    expect(res.content[0].text).toContain('not found');
    expect(res.content[0].text).toContain('/nonexistent/path/to/axsym');
  });
});
